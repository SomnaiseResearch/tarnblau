import {
  AUTOMATIC_CONFIDENCE,
  type CaseSnapshot,
  type Classification,
  classifyReply,
  detailKindsFor,
  emailDomain,
  extractRedirectEmail,
  onDeadline,
  onReply,
  type RequestedDetailKind,
  type RequestSnapshot,
  type ReviewReason,
  requestedDetails,
  responseDeadline,
  senderMatchesDomains,
} from '@tarnblau/core';
import { brokerOverrides, caseEvents, cases, type Db, enqueue, messages, profiles, requests } from '@tarnblau/db';
import { type InboundContent, loadSubject, messageContent, type OutboundContent, QUEUES } from '@tarnblau/platform';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { EngineContext } from './context.ts';
import { applyTransition, brokerDomains, type CaseRow, loadRequest, type RequestRow, recordEvent } from './state.ts';

function snapshot(
  row: { case: CaseRow; request: RequestRow },
  extra: { formRepliesSent?: number } = {},
): { case: CaseSnapshot; request: RequestSnapshot } {
  return {
    case: { status: row.case.status, outcome: row.case.outcome, round: row.case.round },
    request: {
      status: row.request.status,
      jurisdiction: row.request.jurisdiction,
      sentAt: row.request.sentAt,
      dueAt: row.request.dueAt,
      followupsSent: row.request.followupsSent,
      identityRepliesSent: row.request.identityRepliesSent,
      formRepliesSent: extra.formRepliesSent ?? 0,
    },
  };
}

async function intervalOf(db: Db, userId: string): Promise<number> {
  const [profile] = await db
    .select({ intervalMonths: profiles.intervalMonths })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return profile?.intervalMonths ?? 3;
}

const WAITING_EVENT_TYPES = [
  'reply.confirmation-link',
  'reply.form-required',
  'reply.authorization-original',
  'reply.identity-insisted',
  'reply.review',
  'reply.extension',
  'request.bounced',
  'request.failed',
  'request.held',
  'request.assisted',
] as const;

async function latestWaitingEvent(db: Db, caseId: string): Promise<string | null> {
  const [latest] = await db
    .select({ type: caseEvents.type })
    .from(caseEvents)
    .where(and(eq(caseEvents.caseId, caseId), inArray(caseEvents.type, [...WAITING_EVENT_TYPES])))
    .orderBy(desc(caseEvents.createdAt))
    .limit(1);
  return latest?.type ?? null;
}

const BOUNCE_WINDOW_MS = 30 * 86_400_000;

/**
 * Circuit breaker for broken broker addresses: once a broker accumulates `TB_BOUNCE_PAUSE_AFTER` hard bounces within
 * 30 days, automatically pause it in `broker_overrides` so further users are not hit by the same dead address. Never
 * overwrites an existing operator decision (`onConflictDoNothing`).
 */
async function maybePauseBouncingBroker(ctx: EngineContext, brokerId: string, now: Date): Promise<boolean> {
  const threshold = ctx.config.TB_BOUNCE_PAUSE_AFTER;
  if (threshold <= 0) return false;
  const since = new Date(now.getTime() - BOUNCE_WINDOW_MS);
  const [counts] = await ctx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(caseEvents)
    .innerJoin(cases, eq(cases.id, caseEvents.caseId))
    .where(and(eq(cases.brokerId, brokerId), eq(caseEvents.type, 'request.bounced'), gte(caseEvents.createdAt, since)));
  const bounces = counts?.n ?? 0;
  if (bounces < threshold) return false;
  const inserted = await ctx.db
    .insert(brokerOverrides)
    .values({
      brokerId,
      paused: true,
      reason: `bounce-monitor: ${bounces} delivery failures in 30 days`,
      updatedBy: null,
      updatedAt: now,
    })
    .onConflictDoNothing()
    .returning({ brokerId: brokerOverrides.brokerId });
  if (inserted.length) {
    ctx.logger.warn('broker paused automatically after repeated bounces', { brokerId, bounces });
    return true;
  }
  return false;
}

/**
 * Delivery outcome of an outbound message. "sent" starts the statutory deadline of an initial request, failures
 * send the case to operator review.
 */
export async function onMessageEvent(
  ctx: EngineContext,
  messageId: string,
  event: 'sent' | 'delivered' | 'failed' | 'bounced',
): Promise<void> {
  const { db } = ctx;
  const now = ctx.now();
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!message?.requestId || message.kind === 'notification') return;
  const loaded = await loadRequest(db, message.requestId);
  if (!loaded) return;
  const { request, case: row } = loaded;

  if (event === 'sent' && message.kind === 'request') {
    const sentAt = message.sentAt ?? now;
    const dueAt = request.dueAt ?? responseDeadline(sentAt, request.jurisdiction);
    const requestFresh = request.status === 'queued' || request.status === 'draft';
    const caseFresh = row.status === 'queued' || row.status === 'sent';
    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      // Never regress a request or case that already moved ahead (e.g. an instant reply or bounce processed first).
      await t
        .update(requests)
        .set({
          ...(requestFresh ? { status: 'sent' as const } : {}),
          sentAt: request.sentAt ?? sentAt,
          dueAt,
        })
        .where(eq(requests.id, request.id));
      if (caseFresh) {
        await t
          .update(cases)
          .set({ status: 'awaiting-reply', nextActionAt: dueAt, lastEventAt: now, updatedAt: now })
          .where(eq(cases.id, row.id));
      }
      await recordEvent(t, row, 'request.sent', { round: request.round }, now);
      if (requestFresh && row.status !== 'completed' && row.status !== 'cancelled') {
        await enqueue(
          t,
          QUEUES.requestDeadline,
          { requestId: request.id },
          { runAt: dueAt, uniqueKey: `deadline:${request.id}:${dueAt.getTime()}` },
        );
      }
    });
    return;
  }
  if (event === 'delivered') {
    if (message.kind === 'request' && request.status === 'sent') {
      await db.update(requests).set({ status: 'delivered', deliveredAt: now }).where(eq(requests.id, request.id));
    }
    await recordEvent(db, row, 'message.delivered', { kind: message.kind }, now);
    return;
  }
  if (event === 'failed' || event === 'bounced') {
    // A late or forged bounce must not reopen a request the broker has already answered or that is closed,
    // except when a redirected letter itself bounces.
    const openForFailure =
      ['queued', 'sent', 'delivered', 'overdue'].includes(request.status) ||
      (request.status === 'replied' && message.kind === 'redirect');
    if (!openForFailure) {
      ctx.logger.warn('delivery failure for a settled request ignored', { requestId: request.id, event });
      return;
    }
    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await t.update(requests).set({ status: 'failed' }).where(eq(requests.id, request.id));
      await t
        .update(cases)
        .set({ status: 'action-needed', lastEventAt: now, updatedAt: now })
        .where(eq(cases.id, row.id));
      await recordEvent(t, row, event === 'bounced' ? 'request.bounced' : 'request.failed', {}, now);
    });
    if (event === 'bounced') await maybePauseBouncingBroker(ctx, row.brokerId, now);
  }
}

/** Minimum DMARC result for acting on a reply automatically; replies that fail it go to review. */
function authenticationProblem(message: typeof messages.$inferSelect, content: InboundContent): boolean {
  const results = (content.headers['authentication-results'] ?? '').toLowerCase();
  return /dmarc=fail/.test(results) || message.status === 'review';
}

/**
 * Classifies a broker reply that the inbound service matched to a request, stores the result and applies the
 * case transition. Replies that cannot be matched or classified with confidence wait for an operator.
 */
export async function classifyInbound(
  ctx: EngineContext,
  messageId: string,
  override: { label: Classification['label']; operatorId: string } | null = null,
): Promise<Classification | null> {
  const { db, vault } = ctx;
  const now = ctx.now();
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (message?.direction !== 'inbound' || (message.classification && !override)) return null;
  if (!message.requestId || !message.userId) {
    await db.update(messages).set({ status: 'review' }).where(eq(messages.id, messageId));
    return null;
  }
  const loaded = await loadRequest(db, message.requestId);
  const content = await messageContent<InboundContent>(vault, message);
  if (!loaded || !content) return null;
  const sent = await db
    .select()
    .from(messages)
    .where(and(eq(messages.requestId, message.requestId), eq(messages.direction, 'outbound')))
    .orderBy(asc(messages.createdAt));
  const sentTexts = await Promise.all(sent.map((row) => messageContent<OutboundContent>(vault, row)));
  // The subject is part of what a reply may quote: the HTML part of a letter shows it as the heading.
  const sentText = sentTexts
    .filter((c): c is OutboundContent => !!c)
    .map((c) => `${c.subject}\n${c.subject.replace(/ · TB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/, '')}\n${c.text}`)
    .join('\n');
  let classification: Classification = override
    ? { label: override.label, confidence: 1, rule: 'operator' }
    : classifyReply(
        { from: content.from, subject: content.subject, text: content.text, headers: content.headers },
        sentText,
      );
  // A reply address can leak (forwarded letters, ticket systems), so state-changing actions require mail that passes
  // DMARC and comes from one of the broker's own domains. Harmless ticket acknowledgments from external helpdesks
  // (e.g. Zendesk, OneTrust) that pass DMARC keep the case in awaiting-reply so statutory reminders stay active.
  const authProblem = authenticationProblem(message, content);
  const allowedDomains = brokerDomains(ctx.brokerById.get(loaded.case.brokerId), sent);
  const foreignSender = !senderMatchesDomains(content.from, allowedDomains);
  let reviewReason: ReviewReason | undefined;
  if (
    !override &&
    classification.label !== 'auto-reply' &&
    (authProblem || (foreignSender && classification.label !== 'acknowledged'))
  ) {
    classification = { ...classification, confidence: Math.min(classification.confidence, 0.5) };
    reviewReason = 'unexpected-sender';
  }
  const latestRound = loaded.request.round === loaded.case.round;
  // A slow broker that confirms deletion after the unresponsive deadline resolves the case instead of staying stuck.
  const lateResolution =
    !override &&
    latestRound &&
    loaded.case.status === 'completed' &&
    loaded.case.outcome === 'unresponsive' &&
    classification.confidence >= AUTOMATIC_CONFIDENCE &&
    ['deleted', 'no-data', 'suppressed', 'rejected'].includes(classification.label);
  const operatorReclassify = Boolean(override) && loaded.case.status !== 'cancelled' && latestRound;
  if (
    (loaded.case.status === 'cancelled' || loaded.request.status === 'closed') &&
    !lateResolution &&
    !operatorReclassify
  ) {
    await db
      .update(messages)
      .set({ status: 'classified', classification: { ...classification, method: override ? 'operator' : 'rules' } })
      .where(eq(messages.id, messageId));
    await recordEvent(db, loaded.case, 'reply.late', { label: classification.label }, now);
    return classification;
  }
  const formRepliesSent = sent.filter((row) => row.kind === 'form-pushback').length;
  const infoRepliesSent = sent.filter((row) => row.kind === 'info-reply').length;
  const redirectsSent = sent.filter((row) => row.kind === 'redirect').length;
  const broker = ctx.brokerById.get(loaded.case.brokerId);
  const replyInput = { from: content.from, subject: content.subject, text: content.text, headers: content.headers };

  // When an unmonitored-mailbox auto-reply or redirect message points to a different privacy address on the broker's
  // own verified domains, automatically re-send the full request there once instead of stalling in operator review.
  if (
    !override &&
    !authProblem &&
    !foreignSender &&
    redirectsSent === 0 &&
    (classification.label === 'unknown' ||
      (classification.label === 'bounce' && Boolean(classification.rule?.startsWith('unmonitored#'))))
  ) {
    const alreadySentTo = [
      ...(broker?.removal.email ? [broker.removal.email] : []),
      ...sentTexts.flatMap((c) => c?.to ?? []),
    ];
    const targetEmail = extractRedirectEmail(replyInput, sentText, alreadySentTo, allowedDomains);
    if (targetEmail) {
      const restarted = responseDeadline(now, loaded.request.jurisdiction);
      const due = loaded.request.dueAt && loaded.request.dueAt > restarted ? loaded.request.dueAt : restarted;
      const redirectClassification: Classification = {
        label: classification.label,
        confidence: 0.85,
        rule: 'same-domain-redirect',
      };
      await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        await t
          .update(messages)
          .set({ status: 'classified', classification: { ...redirectClassification, method: 'rules' } })
          .where(eq(messages.id, messageId));
        await t
          .update(cases)
          .set({ status: 'awaiting-reply', nextActionAt: due, lastEventAt: now, updatedAt: now })
          .where(eq(cases.id, loaded.case.id));
        await t.update(requests).set({ status: 'replied', dueAt: due }).where(eq(requests.id, loaded.request.id));
        await recordEvent(t, loaded.case, 'request.redirected', { domain: emailDomain(targetEmail) }, now);
        await enqueue(t, QUEUES.composeFollowup, {
          requestId: loaded.request.id,
          kind: 'redirect',
          sourceMessageId: messageId,
          inReplyTo: message.messageIdHeader ?? null,
        });
        await enqueue(
          t,
          QUEUES.requestDeadline,
          { requestId: loaded.request.id },
          { runAt: due, uniqueKey: `deadline:${loaded.request.id}:${due.getTime()}` },
        );
      });
      ctx.logger.info('reply redirected request to verified broker address', {
        messageId,
        domain: emailDomain(targetEmail),
      });
      return redirectClassification;
    }
  }

  // When a verified broker asks for an additional detail we already hold on the user's profile (for example a postal
  // address or date of birth that was not sent initially under data minimisation), provide only that detail once so
  // the erasure finishes without bothering the user.
  if (!override && classification.label === 'unknown' && !authProblem && !foreignSender && infoRepliesSent === 0) {
    const asked = requestedDetails(replyInput, sentText);
    if (asked.length) {
      const subject = await loadSubject(db, vault, loaded.case.userId);
      if (subject && broker) {
        const sentBirthDate = detailKindsFor(broker, subject.optionalKinds).sent.has('birthDate');
        const sendable: RequestedDetailKind[] = asked.filter((kind) => {
          if (kind === 'birthDate') return subject.birthDate !== null && !sentBirthDate;
          return subject.identifiers.some(
            (identifier) =>
              identifier.verified && identifier.kind === kind && !loaded.request.identifierIds.includes(identifier.id),
          );
        });
        if (sendable.length) {
          const restarted = responseDeadline(now, loaded.request.jurisdiction);
          const due = loaded.request.dueAt && loaded.request.dueAt > restarted ? loaded.request.dueAt : restarted;
          const autoClassification: Classification = { label: 'unknown', confidence: 0.8, rule: 'info-auto-reply' };
          await db.transaction(async (tx) => {
            const t = tx as unknown as Db;
            await t
              .update(messages)
              .set({ status: 'classified', classification: { ...autoClassification, method: 'rules' } })
              .where(eq(messages.id, messageId));
            await t
              .update(cases)
              .set({ status: 'awaiting-reply', nextActionAt: due, lastEventAt: now, updatedAt: now })
              .where(eq(cases.id, loaded.case.id));
            await t.update(requests).set({ status: 'replied', dueAt: due }).where(eq(requests.id, loaded.request.id));
            await recordEvent(t, loaded.case, 'reply.info-provided', { kinds: sendable.join(',') }, now);
            await enqueue(t, QUEUES.composeFollowup, {
              requestId: loaded.request.id,
              kind: 'info-reply',
              inReplyTo: message.messageIdHeader ?? null,
              extraKinds: sendable,
            });
            await enqueue(
              t,
              QUEUES.requestDeadline,
              { requestId: loaded.request.id },
              { runAt: due, uniqueKey: `deadline:${loaded.request.id}:${due.getTime()}` },
            );
          });
          ctx.logger.info('reply answered with requested details', { messageId, kinds: sendable });
          return autoClassification;
        }
      }
    }
  }
  const waitingEvent =
    loaded.case.status === 'action-needed' && !override && !authProblem
      ? await latestWaitingEvent(db, loaded.case.id)
      : null;
  const transition = onReply(snapshot(loaded, { formRepliesSent }), classification, now, {
    intervalMonths: await intervalOf(db, loaded.case.userId),
    fromOperator: Boolean(override),
    reviewReason,
    waitingEvent,
  });
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t
      .update(messages)
      .set({
        status: transition.actions.some((a) => a.type === 'review') ? 'review' : 'classified',
        classification: { ...classification, method: override ? 'operator' : 'rules' },
      })
      .where(eq(messages.id, messageId));
    await applyTransition(t, loaded, transition, now, { inReplyTo: message.messageIdHeader });
  });
  if (transition.event.type === 'request.bounced') {
    await maybePauseBouncingBroker(ctx, loaded.case.brokerId, now);
  }
  ctx.logger.info('reply classified', {
    messageId,
    label: classification.label,
    confidence: classification.confidence,
  });
  return classification;
}

/** Checks a request at its deadline. */
export async function checkDeadline(ctx: EngineContext, requestId: string): Promise<boolean> {
  const { db } = ctx;
  const now = ctx.now();
  const loaded = await loadRequest(db, requestId);
  if (!loaded || loaded.case.status === 'cancelled') return false;
  const transition = onDeadline(snapshot(loaded), now, { intervalMonths: await intervalOf(db, loaded.case.userId) });
  if (!transition) return false;
  await db.transaction(async (tx) => {
    await applyTransition(tx as unknown as Db, loaded, transition, now);
  });
  return true;
}
