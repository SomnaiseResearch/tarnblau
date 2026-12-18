import {
  AUTOMATIC_CONFIDENCE,
  addDays,
  BOUNCE_RETRY_DAYS,
  type CaseSnapshot,
  type Classification,
  classifyReply,
  describePlannedAction,
  detailKindsFor,
  emailDomain,
  extractRedirectEmail,
  findReference,
  findReferences,
  isTrustedPrivacyPlatform,
  type LlmMode,
  type ModelPrediction,
  normalizeEmail,
  onDeadline,
  onReply,
  type ProfileDetailKind,
  type ReplyLabel,
  type RequestedDetailKind,
  type RequestSnapshot,
  redactForClassifier,
  referenceTail,
  replyLabels,
  requestedDetailKinds,
  requestedDetails,
  requiresSecondOpinion,
  responseDeadline,
  SAFE_AUTO_LABELS,
  senderMatchesDomains,
  verifyModelPrediction,
  verifyWithSecondOpinion,
} from '@tarnblau/core';
import {
  brokerOverrides,
  brokerTemplateCache,
  caseEvents,
  cases,
  type Db,
  enqueue,
  messages,
  profiles,
  requests,
  users,
} from '@tarnblau/db';
import { replyTokenFrom } from '@tarnblau/mail';
import { type InboundContent, loadSubject, messageContent, type OutboundContent, QUEUES } from '@tarnblau/platform';
import { and, asc, eq, gte, sql } from 'drizzle-orm';
import { ClassifierTransientError } from './classifier-client.ts';
import type { EngineContext } from './context.ts';
import { robotCanFile } from './form.ts';
import {
  applyTransition,
  brokerDomains,
  type CaseRow,
  loadRequest,
  type RequestRow,
  recordEvent,
  trustedReplyDomains,
} from './state.ts';

type StoredClassification = NonNullable<typeof messages.$inferSelect.classification>;
type ClassificationSuggestion = StoredClassification['suggestion'];
type StoredVerifier = StoredClassification['verifier'];

const MIN_TEMPLATE_CACHE_CHARS = 30;
const MAX_INFO_REPLIES_PER_REQUEST = 2;
const AUTOMATED_LOCAL =
  /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|postmaster|bounce|bounces|auto[-_.]?reply)$/i;

function isReplyLabel(value: string): value is ReplyLabel {
  return (replyLabels as readonly string[]).includes(value);
}

/** Labels that all mean "the broker has the request and is working on it": no state change between them. */
const WAITING_LABELS: ReadonlySet<string> = new Set(['acknowledged', 'auto-reply']);

function sameReading(a: string, b: string): boolean {
  return a === b || (WAITING_LABELS.has(a) && WAITING_LABELS.has(b));
}

/** Whether the model reads a reply as the rules did, or abstains (unknown, with no ask for details and no redirect). */
function readsLikeRules(prediction: ModelPrediction, ruleLabel: ReplyLabel): boolean {
  if (prediction.label === 'unknown') {
    return prediction.requestedDetails.length === 0 && !prediction.redirectEmailIndex;
  }
  return sameReading(prediction.label, ruleLabel);
}

function canApplyCachedTemplate(
  source: 'operator' | 'model',
  label: ReplyLabel,
  hasRequestedDetails: boolean,
  mode: LlmMode,
): boolean {
  // Human-verified broker templates always apply locally with zero API calls.
  if (source === 'operator') return true;
  if (mode === 'off' || mode === 'shadow') return false;
  if (mode === 'full') return true;
  return SAFE_AUTO_LABELS.has(label) || (label === 'unknown' && hasRequestedDetails);
}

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
      submittedBy: row.request.submittedBy ?? null,
      repliesTo: row.request.repliesTo ?? null,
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
 * Delivery outcome of an outbound message. "sent" starts the statutory deadline of an initial request. After a failure
 * the request goes out again after a while: the bounce breaker pauses a broker whose address keeps failing, and the
 * catalog monitor reports it, so nobody has to look at the single case.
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
    const retry = addDays(now, BOUNCE_RETRY_DAYS);
    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await t.update(requests).set({ status: 'failed' }).where(eq(requests.id, request.id));
      await t
        .update(cases)
        .set({ status: 'awaiting-reply', nextActionAt: retry, lastEventAt: now, updatedAt: now })
        .where(eq(cases.id, row.id));
      await recordEvent(t, row, event === 'bounced' ? 'request.bounced' : 'request.failed', {}, now);
      await enqueue(
        t,
        QUEUES.caseRound,
        { caseId: row.id },
        { runAt: retry, uniqueKey: `round:${row.id}:${row.round + 1}` },
      );
    });
    if (event === 'bounced') await maybePauseBouncingBroker(ctx, row.brokerId, now);
  }
}

/** True when the receiving MTA explicitly recorded a DMARC failure. */
function dmarcFailed(content: InboundContent): boolean {
  return /dmarc=fail/.test((content.headers['authentication-results'] ?? '').toLowerCase());
}

/** True when the receiving MTA explicitly recorded a DMARC pass. */
function dmarcPassed(content: InboundContent): boolean {
  return /\bdmarc=pass\b/.test((content.headers['authentication-results'] ?? '').toLowerCase());
}

/** Minimum DMARC result for acting on a reply automatically; replies that fail it go to review. */
function authenticationProblem(
  message: typeof messages.$inferSelect,
  content: InboundContent,
  reprocess = false,
): boolean {
  if (reprocess) return dmarcFailed(content);
  return dmarcFailed(content) || message.status === 'review';
}

export interface ClassifyInboundOptions {
  /** Re-evaluate a previously uncategorised message sitting in `status = 'review'` with the active autopilot. */
  reprocess?: boolean;
  /** Re-throw transient proxy errors (429/502/503/504/network) so the Postgres job queue retries with backoff. */
  allowTransientThrow?: boolean;
}

/**
 * Classifies a broker reply that the inbound service matched to a request, stores the result and applies the
 * case transition. Uses deterministic rules, anonymized broker template cache, redacted primary LLM + independent
 * second-instance cross-model verifier, and Wall 3 outbound guardrails.
 */
export async function classifyInbound(
  ctx: EngineContext,
  messageId: string,
  override: { label: Classification['label']; operatorId: string } | null = null,
  options: ClassifyInboundOptions = {},
): Promise<Classification | null> {
  const { db, vault } = ctx;
  const now = ctx.now();
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (message?.direction !== 'inbound') return null;
  if (message.classification && !override) {
    if (!options.reprocess) return null;
    if (message.status !== 'review' || message.classification.method === 'operator') return null;
  }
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
  // DMARC and comes from one of the broker's own domains (including domains the catalog or an operator confirmed), OR
  // mail from a curated privacy-portal / enterprise helpdesk domain that passes DMARC and answers on our per-message
  // reply address or in our own thread. Such mail may change the case's status, never triggers replies with details or
  // redirects, and is cross-verified when the model reads it. Anything else is kept in the timeline and changes nothing.
  const authProblem = authenticationProblem(message, content, Boolean(options.reprocess));
  const allowedDomains = brokerDomains(
    ctx.brokerById.get(loaded.case.brokerId),
    sent,
    await trustedReplyDomains(db, loaded.case.brokerId),
  );
  const foreignSender = !senderMatchesDomains(content.from, allowedDomains);
  const tokens = new Set(sent.flatMap((row) => (row.replyToken ? [row.replyToken] : [])));
  const replyToken = replyTokenFrom([...content.to, ...content.cc], ctx.config.TB_INBOUND_DOMAIN);
  const ourMessageIds = new Set(sent.flatMap((row) => (row.messageIdHeader ? [row.messageIdHeader] : [])));
  // Helpdesks often answer their own receipt rather than our letter: an earlier reply from the same domain that itself
  // answered our letter carries the thread on. Its Message-ID is as unknown to outsiders as ours.
  const relayedIds = new Set(
    (
      await db
        .select({ id: messages.messageIdHeader, inReplyTo: messages.inReplyTo, domain: messages.senderDomain })
        .from(messages)
        .where(
          and(
            eq(messages.requestId, message.requestId),
            eq(messages.direction, 'inbound'),
            sql`${messages.id} <> ${messageId}`,
          ),
        )
    ).flatMap((row) =>
      row.id && row.inReplyTo && ourMessageIds.has(row.inReplyTo) && row.domain && row.domain === message.senderDomain
        ? [row.id]
        : [],
    ),
  );
  const inReplyTo = message.inReplyTo;
  const ownThread =
    (replyToken !== null && tokens.has(replyToken)) ||
    (inReplyTo !== null && (ourMessageIds.has(inReplyTo) || relayedIds.has(inReplyTo)));
  const trustedPlatform =
    foreignSender && !authProblem && dmarcPassed(content) && ownThread && isTrustedPrivacyPlatform(content.from);
  // Whose request a reply is about: our reply address, our thread or this request's reference say it is this one. A
  // reply that instead carries another reply address or reference of ours is about another request (one of a deleted
  // account, say) and changes nothing here.
  const requestTail = loaded.request.id.slice(-10);
  const subjectTail = referenceTail(findReference(content.subject) ?? '');
  const bodyTails = findReferences(content.text).flatMap((reference) => referenceTail(reference) ?? []);
  const aboutThisRequest = ownThread || subjectTail === requestTail || bodyTails.includes(requestTail);
  const aboutAnotherRequest =
    !aboutThisRequest && ((replyToken !== null && !tokens.has(replyToken)) || !!subjectTail || bodyTails.length > 0);
  const untrusted = !override && (authProblem || aboutAnotherRequest || (foreignSender && !trustedPlatform));
  let classificationMethod: 'rules' | 'model' | 'operator' = override ? 'operator' : 'rules';
  let modelSuggestion: ClassificationSuggestion = null;
  let verifierRecord: StoredVerifier = null;

  const latestRound = loaded.request.round === loaded.case.round;
  const formRepliesSent = sent.filter((row) => row.kind === 'form-pushback').length;
  const infoRepliesSent = sent.filter((row) => row.kind === 'info-reply').length;
  const clarificationRepliesSent = sent.filter((row) => row.kind === 'clarification-reply').length;
  const redirectsSent = sent.filter((row) => row.kind === 'redirect').length;
  const broker = ctx.brokerById.get(loaded.case.brokerId);
  const replyInput = { from: content.from, subject: content.subject, text: content.text, headers: content.headers };
  const cacheDomain = (message.senderDomain ?? emailDomain(content.from) ?? allowedDomains[0] ?? '').toLowerCase();
  const caseOpenForAutomation =
    loaded.case.status !== 'cancelled' &&
    (loaded.request.status !== 'closed' ||
      (latestRound && loaded.case.status === 'completed' && loaded.case.outcome === 'unresponsive'));
  // Details, redirects and model-led answers go out only for replies that show they are about this request.
  const openForAutoAssist = !override && !authProblem && !foreignSender && caseOpenForAutomation && aboutThisRequest;
  const openForTrustedStatus = !override && trustedPlatform && caseOpenForAutomation;

  const queueSameDomainRedirect = async (
    targetEmail: string,
    label: ReplyLabel,
    method: 'rules' | 'model',
    rule: string,
    redirectEmailIndex?: number,
    verifier?: StoredVerifier,
  ): Promise<Classification> => {
    const restarted = responseDeadline(now, loaded.request.jurisdiction);
    const due = loaded.request.dueAt && loaded.request.dueAt > restarted ? loaded.request.dueAt : restarted;
    const redirectClassification: Classification = { label, confidence: 0.85, rule };
    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await t
        .update(messages)
        .set({
          status: 'classified',
          classification: {
            ...redirectClassification,
            method,
            ...(verifier ? { verifier } : {}),
            ...(options.reprocess ? { reprocessedAt: now.toISOString() } : {}),
          },
        })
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
        ...(redirectEmailIndex ? { redirectEmailIndex } : {}),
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
      method,
    });
    return redirectClassification;
  };

  /**
   * Answers broker requests for locating/account details automatically:
   * 1. Sends ONLY exact requested verified profile details not yet sent (up to 2 rounds per request).
   * 2. If the broker re-asks for details already sent in the initial letter, re-confirms them once (zero new PII).
   * 3. If the broker asks for a customer/contract/account number or optional details the user does not hold, sends
   *    one polite non-customer / data-minimisation clarification reply (zero new PII) so the case stays on autopilot.
   */
  const handleDetailRequest = async (
    asked: readonly RequestedDetailKind[],
    method: 'rules' | 'model',
    rule: string,
    verifier?: StoredVerifier,
  ): Promise<Classification | null> => {
    if (!asked.length || !broker || loaded.request.status === 'closed') return null;
    const subject = await loadSubject(db, vault, loaded.case.userId);
    if (!subject) return null;

    const askedProfileKinds = asked.filter((kind): kind is ProfileDetailKind => kind !== 'customerNumber');
    const askedCustomerNumber = asked.includes('customerNumber');
    const detailKinds = detailKindsFor(broker, subject.optionalKinds);
    const sentBirthDate = detailKinds.sent.has('birthDate');
    // New details go out only as far as the person agreed at setup: kinds the broker documents as needed and kinds
    // the person switched on for brokers that say they help (Art. 25(2) GDPR, privacy notice section 5). Any other
    // ask gets the clarification reply below, which discloses nothing new.
    const shareable = new Set<string>([...detailKinds.required, ...(subject.optionalKinds ?? [])]);

    const unsentSendable: ProfileDetailKind[] = askedProfileKinds.filter((kind) => {
      if (!shareable.has(kind)) return false;
      if (kind === 'birthDate') return subject.birthDate !== null && !sentBirthDate;
      return subject.identifiers.some(
        (identifier) =>
          identifier.verified && identifier.kind === kind && !loaded.request.identifierIds.includes(identifier.id),
      );
    });

    if (unsentSendable.length > 0 && infoRepliesSent < MAX_INFO_REPLIES_PER_REQUEST) {
      const restarted = responseDeadline(now, loaded.request.jurisdiction);
      const due = loaded.request.dueAt && loaded.request.dueAt > restarted ? loaded.request.dueAt : restarted;
      const autoClassification: Classification = { label: 'unknown', confidence: 0.85, rule };
      await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        await t
          .update(messages)
          .set({
            status: 'classified',
            classification: {
              ...autoClassification,
              method,
              ...(verifier ? { verifier } : {}),
              ...(options.reprocess ? { reprocessedAt: now.toISOString() } : {}),
            },
          })
          .where(eq(messages.id, messageId));
        await t
          .update(cases)
          .set({ status: 'awaiting-reply', nextActionAt: due, lastEventAt: now, updatedAt: now })
          .where(eq(cases.id, loaded.case.id));
        await t.update(requests).set({ status: 'replied', dueAt: due }).where(eq(requests.id, loaded.request.id));
        await recordEvent(t, loaded.case, 'reply.info-provided', { kinds: unsentSendable.join(',') }, now);
        await enqueue(t, QUEUES.composeFollowup, {
          requestId: loaded.request.id,
          kind: 'info-reply',
          inReplyTo: message.messageIdHeader ?? null,
          extraKinds: unsentSendable,
        });
        await enqueue(
          t,
          QUEUES.requestDeadline,
          { requestId: loaded.request.id },
          { runAt: due, uniqueKey: `deadline:${loaded.request.id}:${due.getTime()}` },
        );
      });
      ctx.logger.info('reply answered with requested details', { messageId, kinds: unsentSendable, method });
      return autoClassification;
    }

    // Broker macro re-asked for details already disclosed in the original letter (e.g. email or address): re-confirm
    // those exact already-disclosed details once with zero new PII exposure.
    const alreadyDisclosedSendable: ProfileDetailKind[] = askedProfileKinds.filter((kind) => {
      if (kind === 'birthDate') return subject.birthDate !== null && sentBirthDate;
      return subject.identifiers.some(
        (identifier) =>
          identifier.verified && identifier.kind === kind && loaded.request.identifierIds.includes(identifier.id),
      );
    });
    if (alreadyDisclosedSendable.length > 0 && !askedCustomerNumber && infoRepliesSent === 0) {
      const restarted = responseDeadline(now, loaded.request.jurisdiction);
      const due = loaded.request.dueAt && loaded.request.dueAt > restarted ? loaded.request.dueAt : restarted;
      const autoClassification: Classification = { label: 'unknown', confidence: 0.85, rule };
      await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        await t
          .update(messages)
          .set({
            status: 'classified',
            classification: {
              ...autoClassification,
              method,
              ...(verifier ? { verifier } : {}),
              ...(options.reprocess ? { reprocessedAt: now.toISOString() } : {}),
            },
          })
          .where(eq(messages.id, messageId));
        await t
          .update(cases)
          .set({ status: 'awaiting-reply', nextActionAt: due, lastEventAt: now, updatedAt: now })
          .where(eq(cases.id, loaded.case.id));
        await t.update(requests).set({ status: 'replied', dueAt: due }).where(eq(requests.id, loaded.request.id));
        await recordEvent(
          t,
          loaded.case,
          'reply.info-provided',
          { kinds: alreadyDisclosedSendable.join(','), reconfirmed: true },
          now,
        );
        await enqueue(t, QUEUES.composeFollowup, {
          requestId: loaded.request.id,
          kind: 'info-reply',
          inReplyTo: message.messageIdHeader ?? null,
          extraKinds: alreadyDisclosedSendable,
          allowAlreadyDisclosed: true,
        });
        await enqueue(
          t,
          QUEUES.requestDeadline,
          { requestId: loaded.request.id },
          { runAt: due, uniqueKey: `deadline:${loaded.request.id}:${due.getTime()}` },
        );
      });
      ctx.logger.info('reply reconfirmed already-disclosed details', {
        messageId,
        kinds: alreadyDisclosedSendable,
        method,
      });
      return autoClassification;
    }

    // Broker asked for a customer/contract/account number, for details not held on the profile or for details the
    // person has not agreed to share: answer once citing data minimisation (Art. 5(1)(c) GDPR) without disclosing new
    // PII and without any statement about the person's relationship with the broker.
    if ((askedCustomerNumber || askedProfileKinds.length > 0) && clarificationRepliesSent === 0) {
      const restarted = responseDeadline(now, loaded.request.jurisdiction);
      const due = loaded.request.dueAt && loaded.request.dueAt > restarted ? loaded.request.dueAt : restarted;
      const autoClassification: Classification = { label: 'unknown', confidence: 0.85, rule };
      await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        await t
          .update(messages)
          .set({
            status: 'classified',
            classification: {
              ...autoClassification,
              method,
              ...(verifier ? { verifier } : {}),
              ...(options.reprocess ? { reprocessedAt: now.toISOString() } : {}),
            },
          })
          .where(eq(messages.id, messageId));
        await t
          .update(cases)
          .set({ status: 'awaiting-reply', nextActionAt: due, lastEventAt: now, updatedAt: now })
          .where(eq(cases.id, loaded.case.id));
        await t.update(requests).set({ status: 'replied', dueAt: due }).where(eq(requests.id, loaded.request.id));
        await recordEvent(t, loaded.case, 'reply.clarification-provided', { kinds: asked.join(',') }, now);
        await enqueue(t, QUEUES.composeFollowup, {
          requestId: loaded.request.id,
          kind: 'clarification-reply',
          inReplyTo: message.messageIdHeader ?? null,
          extraKinds: [...asked],
        });
        await enqueue(
          t,
          QUEUES.requestDeadline,
          { requestId: loaded.request.id },
          { runAt: due, uniqueKey: `deadline:${loaded.request.id}:${due.getTime()}` },
        );
      });
      ctx.logger.info('reply answered with non-customer / data-minimisation clarification', {
        messageId,
        kinds: asked,
        method,
      });
      return autoClassification;
    }

    return null;
  };

  // When an unmonitored-mailbox auto-reply or redirect message points to a different privacy address on the broker's
  // own verified domains, automatically re-send the full request there once instead of stalling in operator review.
  if (
    openForAutoAssist &&
    loaded.request.status !== 'closed' &&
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
      return queueSameDomainRedirect(targetEmail, classification.label, 'rules', 'same-domain-redirect');
    }
  }

  // Deterministic detail & customer-number auto-reply on verified broker domains.
  if (openForAutoAssist && classification.label === 'unknown') {
    const ruleAuto = await handleDetailRequest(requestedDetails(replyInput, sentText), 'rules', 'info-auto-reply');
    if (ruleAuto) return ruleAuto;
  }

  // Fallback for unclear OR low-confidence conflict replies (and suggestion-only pre-analysis for non-DMARC-fail
  // foreign senders so operators never face a blank queue card):
  // 1. Deterministically redact all profile details and generic PII before hashing or calling the isolated proxy.
  // 2. Check the zero-cost anonymized broker template cache (verified broker domains only, non-conflict only).
  // 3. Call the primary model via classifier-proxy (Bienenelfe-1 DE/EN, GLM-5.3-Flash multilingual).
  // 4. For any action, outbound detail disclosure, redirect, terminal closure, rule conflict or trusted-platform
  //    reply, run the independent second-instance cross-model verifier (/verify) and enforce strict consensus.
  // With TB_LLM_SCOPE=all the model also reads replies the rules placed with confidence. If it reads them the same way
  // (or abstains), the rules' result stands; if not, the disagreement is a conflict that only the second model can
  // settle in the model's favour, and otherwise a person decides (see crossCheckContest below).
  const crossCheck =
    ctx.config.TB_LLM_SCOPE === 'all' &&
    !override &&
    !untrusted &&
    classification.label !== 'unknown' &&
    classification.label !== 'bounce' &&
    classification.confidence >= AUTOMATIC_CONFIDENCE;
  let crossCheckContest: { verified: boolean; verifierLabel: string | null } | null = null;
  const needsModelAnalysis =
    crossCheck || classification.label === 'unknown' || classification.confidence < AUTOMATIC_CONFIDENCE;

  if (needsModelAnalysis && (openForAutoAssist || openForTrustedStatus)) {
    const hasConflictSignal =
      classification.label !== 'unknown' &&
      classification.label !== 'auto-reply' &&
      classification.confidence < AUTOMATIC_CONFIDENCE;
    const subject = await loadSubject(db, vault, loaded.case.userId);
    const redacted = redactForClassifier(replyInput, sentText, subject, allowedDomains);
    let resolvedByCache = false;

    if (
      openForAutoAssist &&
      !hasConflictSignal &&
      !crossCheck &&
      cacheDomain &&
      redacted.text.length >= MIN_TEMPLATE_CACHE_CHARS
    ) {
      const [cached] = await db
        .select()
        .from(brokerTemplateCache)
        .where(
          and(
            eq(brokerTemplateCache.brokerDomain, cacheDomain),
            eq(brokerTemplateCache.templateHash, redacted.templateKey),
          ),
        );
      if (cached && isReplyLabel(cached.label)) {
        const cachedDetails = cached.requestedDetails.filter((kind): kind is RequestedDetailKind =>
          (requestedDetailKinds as readonly string[]).includes(kind),
        );
        if (canApplyCachedTemplate(cached.source, cached.label, cachedDetails.length > 0, ctx.config.TB_LLM_MODE)) {
          await db
            .update(brokerTemplateCache)
            .set({ hits: sql`${brokerTemplateCache.hits} + 1`, updatedAt: now })
            .where(
              and(
                eq(brokerTemplateCache.brokerDomain, cacheDomain),
                eq(brokerTemplateCache.templateHash, redacted.templateKey),
              ),
            );
          if (cached.label === 'unknown' && cachedDetails.length > 0) {
            const cachedAuto = await handleDetailRequest(
              cachedDetails,
              cached.source === 'operator' ? 'rules' : 'model',
              `template-cache:${cached.source}`,
            );
            if (cachedAuto) return cachedAuto;
          } else if (cached.label !== 'unknown') {
            classification = {
              label: cached.label,
              confidence: 0.9,
              rule: `template-cache:${cached.source}`,
            };
            classificationMethod = cached.source === 'operator' ? 'rules' : 'model';
            resolvedByCache = true;
          }
        }
      }
    }

    if (!resolvedByCache && ctx.config.TB_LLM_MODE !== 'off' && ctx.classifier && redacted.text.length >= 20) {
      const [userRow] = await db
        .select({ aiClassification: users.aiClassification })
        .from(users)
        .where(eq(users.id, loaded.case.userId));
      if (userRow?.aiClassification ?? true) {
        let prediction = null;
        try {
          prediction = await ctx.classifier.classify({
            text: redacted.text,
            language: redacted.language,
            brokerDomain: cacheDomain || 'unknown',
          });
        } catch (error) {
          if (error instanceof ClassifierTransientError && options.allowTransientThrow) {
            throw error;
          }
          ctx.logger.warn('model classifier call failed closed', {
            messageId,
            error: error instanceof Error ? error.message : 'unknown-error',
          });
        }

        if (prediction && crossCheck && readsLikeRules(prediction, classification.label)) {
          ctx.logger.info('reply cross-checked', { messageId, label: classification.label, model: prediction.model });
          prediction = null;
        }

        if (prediction) {
          const effectiveMode: LlmMode = ctx.config.TB_LLM_MODE;
          // A confident rule the model reads differently is a conflict like a low-confidence rule.
          const conflict = hasConflictSignal || crossCheck;
          let verification = verifyModelPrediction(prediction, redacted, effectiveMode, {
            hasConflictSignal: conflict,
          });

          // Independent second-instance cross-model verifier gate.
          const needsVerifier =
            Boolean(ctx.classifier.verify) &&
            effectiveMode !== 'shadow' &&
            (verification.apply || verification.reason === 'rule-conflict-needs-verifier') &&
            requiresSecondOpinion(prediction, ctx.config.TB_LLM_VERIFIER_MODE, {
              hasConflictSignal: conflict,
              viaTrustedPlatform: trustedPlatform,
            });

          if (needsVerifier) {
            let verifierDecision = null;
            try {
              verifierDecision = await ctx.classifier.verify!({
                text: redacted.text,
                language: redacted.language,
                brokerDomain: cacheDomain || 'unknown',
                prediction,
                plannedAction: describePlannedAction(prediction),
              });
            } catch (error) {
              if (error instanceof ClassifierTransientError && options.allowTransientThrow) {
                throw error;
              }
              ctx.logger.warn('second-instance verifier failed closed', {
                messageId,
                error: error instanceof Error ? error.message : 'unknown-error',
              });
            }
            verification = verifyWithSecondOpinion(verification, verifierDecision, redacted, effectiveMode);
            if (verifierDecision) {
              verifierRecord = {
                approved: verifierDecision.approved,
                model: verifierDecision.model,
                confidence: verifierDecision.confidence,
                rationale: verifierDecision.rationale,
              };
            }
          }
          if (crossCheck) {
            crossCheckContest = {
              verified: verification.verified,
              verifierLabel: verification.verifier?.label ?? null,
            };
          }

          if (verification.apply) {
            if (
              prediction.label === 'unknown' &&
              (prediction.redirectEmailIndex ?? 0) > 0 &&
              openForAutoAssist &&
              redirectsSent === 0 &&
              loaded.request.status !== 'closed'
            ) {
              const idx = prediction.redirectEmailIndex!;
              const candidate = normalizeEmail(redacted.brokerEmails[idx - 1] ?? '');
              const alreadySentTo = new Set(
                [...(broker?.removal.email ? [broker.removal.email] : []), ...sentTexts.flatMap((c) => c?.to ?? [])]
                  .map((a) => a.trim().toLowerCase())
                  .filter(Boolean),
              );
              const fromEmail = normalizeEmail(content.from);
              if (fromEmail) alreadySentTo.add(fromEmail);
              if (
                candidate &&
                !alreadySentTo.has(candidate) &&
                senderMatchesDomains(candidate, allowedDomains) &&
                !AUTOMATED_LOCAL.test(candidate.slice(0, candidate.indexOf('@')))
              ) {
                return queueSameDomainRedirect(
                  candidate,
                  'unknown',
                  'model',
                  `${prediction.model}:redirect`,
                  idx,
                  verifierRecord,
                );
              }
            } else if (prediction.label === 'unknown' && prediction.requestedDetails.length > 0 && openForAutoAssist) {
              const modelAuto = await handleDetailRequest(
                prediction.requestedDetails,
                'model',
                prediction.model,
                verifierRecord,
              );
              if (modelAuto) {
                if (cacheDomain && redacted.text.length >= MIN_TEMPLATE_CACHE_CHARS) {
                  await db
                    .insert(brokerTemplateCache)
                    .values({
                      brokerDomain: cacheDomain,
                      templateHash: redacted.templateKey,
                      label: 'unknown',
                      requestedDetails: prediction.requestedDetails,
                      source: 'model',
                      hits: 0,
                      createdAt: now,
                      updatedAt: now,
                    })
                    .onConflictDoNothing();
                }
                return modelAuto;
              }
              modelSuggestion = {
                label: prediction.label,
                confidence: prediction.confidence,
                model: prediction.model,
                evidenceQuote: prediction.evidenceQuote,
                requestedDetails: prediction.requestedDetails,
                ...(verification.verifier
                  ? {
                      verifier: {
                        approved: verification.verifier.approved,
                        label: verification.verifier.label,
                        confidence: verification.verifier.confidence,
                        model: verification.verifier.model,
                        rationale: verification.verifier.rationale,
                        ...(verification.verifier.requestedDetails.length
                          ? { requestedDetails: verification.verifier.requestedDetails }
                          : {}),
                      },
                    }
                  : {}),
                reason: 'detail-replies-exhausted',
              };
            } else if (prediction.label !== 'unknown') {
              classification = {
                label: prediction.label,
                confidence: prediction.confidence,
                rule: prediction.model,
              };
              classificationMethod = 'model';
              if (openForAutoAssist && cacheDomain && redacted.text.length >= MIN_TEMPLATE_CACHE_CHARS) {
                await db
                  .insert(brokerTemplateCache)
                  .values({
                    brokerDomain: cacheDomain,
                    templateHash: redacted.templateKey,
                    label: prediction.label,
                    requestedDetails: [],
                    source: 'model',
                    hits: 0,
                    createdAt: now,
                    updatedAt: now,
                  })
                  .onConflictDoNothing();
              }
            }
          } else if (verification.verified) {
            modelSuggestion = {
              label: prediction.label,
              confidence: prediction.confidence,
              model: prediction.model,
              evidenceQuote: prediction.evidenceQuote,
              ...(prediction.requestedDetails.length ? { requestedDetails: prediction.requestedDetails } : {}),
              ...(prediction.redirectEmailIndex ? { redirectEmailIndex: prediction.redirectEmailIndex } : {}),
              ...(verification.verifier
                ? {
                    verifier: {
                      approved: verification.verifier.approved,
                      label: verification.verifier.label,
                      confidence: verification.verifier.confidence,
                      model: verification.verifier.model,
                      rationale: verification.verifier.rationale,
                      ...(verification.verifier.requestedDetails.length
                        ? { requestedDetails: verification.verifier.requestedDetails }
                        : {}),
                    },
                  }
                : {}),
              reason: verification.reason,
            };
          }
        }
      }
    }
  }

  // A confident rule the model contested stands only if the model's reading did not hold up on its own or the second
  // model read the reply like the rule; otherwise the reply counts as unclear and gets the clarification letter.
  // Shadow mode only observes.
  if (
    crossCheckContest?.verified &&
    classificationMethod === 'rules' &&
    ctx.config.TB_LLM_MODE !== 'shadow' &&
    !(crossCheckContest.verifierLabel && sameReading(crossCheckContest.verifierLabel, classification.label))
  ) {
    ctx.logger.info('reply cross-check contested', { messageId, label: classification.label });
    classification = { ...classification, confidence: Math.min(classification.confidence, 0.5) };
  }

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
      .set({
        status: 'classified',
        classification: {
          ...classification,
          method: classificationMethod,
          ...(verifierRecord ? { verifier: verifierRecord } : {}),
          ...(modelSuggestion ? { suggestion: modelSuggestion } : {}),
          ...(options.reprocess ? { reprocessedAt: now.toISOString() } : {}),
        },
      })
      .where(eq(messages.id, messageId));
    await recordEvent(db, loaded.case, 'reply.late', { label: classification.label }, now);
    return classification;
  }

  // Our robot takes over when the broker insists on its form and the robot can file there for this person.
  const formRobot =
    !untrusted &&
    classification.label === 'use-form' &&
    !sent.some((row) => row.kind === 'form-submission') &&
    (await robotCanFile(ctx, loaded.case.userId, broker));
  const transition = onReply(snapshot(loaded, { formRepliesSent }), classification, now, {
    intervalMonths: await intervalOf(db, loaded.case.userId),
    fromOperator: Boolean(override),
    untrusted,
    formRobot,
    clarificationSent: clarificationRepliesSent > 0,
  });
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t
      .update(messages)
      .set({
        status: 'classified',
        classification: {
          ...classification,
          method: classificationMethod,
          ...(verifierRecord ? { verifier: verifierRecord } : {}),
          ...(modelSuggestion ? { suggestion: modelSuggestion } : {}),
          ...(options.reprocess ? { reprocessedAt: now.toISOString() } : {}),
        },
      })
      .where(eq(messages.id, messageId));
    await applyTransition(t, loaded, transition, now, { inReplyTo: message.messageIdHeader });
  });

  // When an operator classifies a clean broker-domain reply, seed the anonymized structural template cache so the
  // next user receiving the exact same broker macro is handled locally with zero external model calls.
  if (
    override &&
    !dmarcFailed(content) &&
    !foreignSender &&
    override.label !== 'unknown' &&
    override.label !== 'bounce'
  ) {
    const subject = await loadSubject(db, vault, loaded.case.userId);
    const redacted = redactForClassifier(replyInput, sentText, subject, allowedDomains);
    if (cacheDomain && redacted.text.length >= MIN_TEMPLATE_CACHE_CHARS) {
      await db
        .insert(brokerTemplateCache)
        .values({
          brokerDomain: cacheDomain,
          templateHash: redacted.templateKey,
          label: override.label,
          requestedDetails: [],
          source: 'operator',
          hits: 0,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [brokerTemplateCache.brokerDomain, brokerTemplateCache.templateHash],
          set: { label: override.label, requestedDetails: [], source: 'operator', updatedAt: now },
        });
    }
  }

  if (transition.event.type === 'request.bounced') {
    await maybePauseBouncingBroker(ctx, loaded.case.brokerId, now);
  }
  ctx.logger.info('reply classified', {
    messageId,
    label: classification.label,
    confidence: classification.confidence,
    method: classificationMethod,
    ...(verifierRecord ? { verifierApproved: verifierRecord.approved, verifierModel: verifierRecord.model } : {}),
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
