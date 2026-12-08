import type { IdentifierKind } from '@tarnblau/catalog';
import {
  composeLetter,
  detailKindsFor,
  formatAddress,
  jurisdictionFor,
  type LetterContext,
  type LetterKind,
  type LetterLanguage,
  type RequestedDetailKind,
  requestReference,
  type SubjectIdentifier,
} from '@tarnblau/core';
import { cases, type Db, messages, profiles, requests } from '@tarnblau/db';
import { replyAddress } from '@tarnblau/mail';
import { type FormalLetter, renderLetter } from '@tarnblau/mail/html';
import {
  agentFrom,
  type Config,
  currentAuthorization,
  fullName,
  loadSubject,
  mailSettings,
  messageContent,
  type OutboundContent,
  queueOutbound,
} from '@tarnblau/platform';
import { randomMailToken } from '@tarnblau/security';
import { and, asc, desc, eq, isNotNull, lt } from 'drizzle-orm';
import { type EngineContext, messageIdDomain } from './context.ts';
import { loadRequest, recordEvent } from './state.ts';

function display(identifier: SubjectIdentifier): { kind: IdentifierKind; value: string } {
  switch (identifier.kind) {
    case 'address':
      return { kind: 'address', value: formatAddress(identifier.value) };
    case 'advertisingId':
      return {
        kind: 'advertisingId',
        value: `${identifier.value.id} (${identifier.value.platform === 'ios' ? 'iOS' : 'Android'})`,
      };
    default:
      return { kind: identifier.kind, value: identifier.value };
  }
}

/**
 * The HTML part of a letter: the same words as the plain text in the formal layout, with the broker as recipient
 * and, under a reminder, the original request quoted exactly as in the text part.
 */
function letterHtml(
  config: Config,
  letter: Pick<FormalLetter, 'language' | 'subject' | 'title' | 'reference' | 'blocks'>,
  broker: { name: string; legalName: string | null; email: string },
  quoted: FormalLetter['quoted'] = null,
): string {
  return renderLetter(
    { ...letter, recipient: { name: broker.legalName ?? broker.name, address: broker.email }, quoted },
    mailSettings(config),
  );
}

/** Marks a request that can no longer be sent and moves the case to operator review. */
async function hold(db: Db, request: { id: string; caseId: string }, userId: string, reason: string, now: Date) {
  await db.update(requests).set({ status: 'failed' }).where(eq(requests.id, request.id));
  await db
    .update(cases)
    .set({ status: 'action-needed', updatedAt: now, lastEventAt: now })
    .where(eq(cases.id, request.caseId));
  await recordEvent(db, { id: request.caseId, userId }, 'request.held', { reason }, now);
}

/**
 * Writes the letter for a request and hands it to the dispatcher. Everything is re-checked first: the profile
 * must still be active, the authorisation valid and the broker still automated, because time passes between
 * planning and composing.
 */

/**
 * The reply address of a letter: its own address on the inbound domain, or none in mailbox mode, where brokers answer
 * the sending mailbox and the replies are matched through the thread headers or the reference in the subject.
 */
export function replyTo(config: Pick<Config, 'TB_MAIL_MODE' | 'TB_INBOUND_DOMAIN'>, token: string): string | null {
  return config.TB_MAIL_MODE === 'mailbox' ? null : replyAddress(token, config.TB_INBOUND_DOMAIN);
}

export async function composeRequest(ctx: EngineContext, requestId: string): Promise<'queued' | 'skipped' | 'held'> {
  const { db, vault, config } = ctx;
  const now = ctx.now();
  const loaded = await loadRequest(db, requestId);
  if (loaded?.request.status !== 'queued' || loaded.case.status === 'cancelled') return 'skipped';
  const { request, case: row } = loaded;
  const existing = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.requestId, requestId), eq(messages.kind, 'request')));
  if (existing.length) return 'skipped';

  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, row.userId));
  const authorization = await currentAuthorization(db, row.userId);
  const broker = ctx.brokerById.get(row.brokerId);
  if (profile?.status === 'paused') return 'skipped';
  if (profile?.status !== 'active' || !authorization) {
    await db.update(requests).set({ status: 'closed', closedAt: now }).where(eq(requests.id, requestId));
    await db.update(cases).set({ status: 'cancelled', updatedAt: now }).where(eq(cases.id, row.id));
    return 'skipped';
  }
  if (!broker?.removal.email || broker.automation !== 'email' || broker.status !== 'active') {
    await hold(db, request, row.userId, 'broker-changed', now);
    return 'held';
  }
  const subject = await loadSubject(db, vault, row.userId);
  if (!subject) return 'skipped';
  const included = subject.identifiers.filter((identifier) => request.identifierIds.includes(identifier.id));
  const required = broker.removal.identifiers.filter((kind) => kind !== 'name' && kind !== 'birthDate');
  if (!required.every((kind) => included.some((identifier) => identifier.kind === kind))) {
    await hold(db, request, row.userId, 'identifiers-removed', now);
    return 'held';
  }
  const identifiers: LetterContext['identifiers'] = included.map(display);
  // Earlier names (maiden name and the like) are entered to find records filed under them.
  if (subject.name.alternates.length)
    identifiers.push({ kind: 'otherNames', value: subject.name.alternates.join(', ') });
  // The birth date only where the broker needs it, or lists it as helpful and the person allowed that.
  if (subject.birthDate && detailKindsFor(broker, subject.optionalKinds).sent.has('birthDate')) {
    identifiers.push({ kind: 'birthDate', value: subject.birthDate });
  }
  // Later rounds refer to the request of the round before, if it went out under the same law.
  const [previous] =
    request.round > 1
      ? await db
          .select({ sentAt: requests.sentAt, jurisdiction: requests.jurisdiction })
          .from(requests)
          .where(and(eq(requests.caseId, row.id), lt(requests.round, request.round), isNotNull(requests.sentAt)))
          .orderBy(desc(requests.round))
          .limit(1)
      : [];
  const letter = composeLetter('request', request.jurisdiction, request.language as LetterLanguage, {
    reference: requestReference(request.id),
    brokerName: broker.name,
    subjectName: fullName(subject),
    identifiers,
    agent: agentFrom(config),
    // A UK or Swiss broker may be bound by the GDPR as well when the person lives in the EU or the EEA.
    gdprAlso: jurisdictionFor(subject.country, subject.california) === 'gdpr',
    previousRequestDate:
      previous?.sentAt && previous.jurisdiction === request.jurisdiction ? previous.sentAt : undefined,
  });
  const token = randomMailToken();
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await queueOutbound(t, vault, {
      userId: row.userId,
      caseId: row.id,
      requestId: request.id,
      kind: 'request',
      replyToken: token,
      messageIdDomain: messageIdDomain(config),
      content: {
        from: { name: config.TB_BRAND_NAME, address: config.TB_REQUESTS_FROM },
        to: [broker.removal.email!],
        replyTo: replyTo(config, token),
        subject: letter.subject,
        text: letter.text,
        html: letterHtml(config, letter.document, {
          name: broker.name,
          legalName: broker.legalName,
          email: broker.removal.email!,
        }),
        inReplyTo: null,
        references: [],
        attachAuthorization: authorization.id,
      },
    });
    await recordEvent(t, row, 'request.composed', { round: request.round, language: request.language }, now);
  });
  return 'queued';
}

/** Sends a follow-up letter (reminder, identity reply, Art. 12(2) form pushback or requested details) in-thread. */
export async function composeFollowup(
  ctx: EngineContext,
  requestId: string,
  kind: Exclude<LetterKind, 'request'>,
  inReplyTo: string | null,
  extraKinds: readonly RequestedDetailKind[] = [],
): Promise<'queued' | 'skipped'> {
  const { db, vault, config } = ctx;
  const now = ctx.now();
  const loaded = await loadRequest(db, requestId);
  if (!loaded || loaded.case.status === 'cancelled' || loaded.request.status === 'closed') return 'skipped';
  const { request, case: row } = loaded;
  const authorization = await currentAuthorization(db, row.userId);
  const broker = ctx.brokerById.get(row.brokerId);
  const subject = await loadSubject(db, vault, row.userId);
  if (!authorization || !broker?.removal.email || !subject) return 'skipped';
  const thread = await db
    .select()
    .from(messages)
    .where(and(eq(messages.requestId, requestId), eq(messages.direction, 'outbound')))
    .orderBy(asc(messages.createdAt));
  const original = thread.find((message) => message.kind === 'request');
  if (!original?.messageIdHeader) return 'skipped';
  const identifiers: LetterContext['identifiers'] = [];
  const addedIds: string[] = [];
  if (kind === 'info-reply') {
    const requested = new Set(extraKinds);
    for (const identifier of subject.identifiers) {
      if (!identifier.verified || !requested.has(identifier.kind)) continue;
      if (request.identifierIds.includes(identifier.id)) continue;
      identifiers.push(display(identifier));
      addedIds.push(identifier.id);
    }
    if (requested.has('birthDate') && subject.birthDate) {
      identifiers.push({ kind: 'birthDate', value: subject.birthDate });
    }
    if (!identifiers.length) return 'skipped';
  }
  const originalContent = await messageContent<OutboundContent>(vault, original);
  const references = [
    original.messageIdHeader,
    ...(inReplyTo && inReplyTo !== original.messageIdHeader ? [inReplyTo] : []),
  ];
  const letter = composeLetter(kind, request.jurisdiction, request.language as LetterLanguage, {
    reference: requestReference(request.id),
    brokerName: broker.name,
    subjectName: fullName(subject),
    identifiers,
    agent: agentFrom(config),
    requestDate: request.sentAt ?? original.createdAt,
  });
  const quoted = originalContent ? `\n\n---\n${originalContent.subject}\n\n${originalContent.text}` : '';
  const token = randomMailToken();
  const eventType =
    kind === 'followup'
      ? 'request.reminder'
      : kind === 'identity-reply'
        ? 'request.identity-reply'
        : kind === 'form-pushback'
          ? 'request.form-pushback'
          : 'request.info-reply';
  const eventData: Record<string, string | number | boolean | null> =
    kind === 'info-reply' ? { kinds: extraKinds.join(',') } : {};
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    if (addedIds.length) {
      await t
        .update(requests)
        .set({ identifierIds: [...request.identifierIds, ...addedIds] })
        .where(eq(requests.id, request.id));
    }
    await queueOutbound(t, vault, {
      userId: row.userId,
      caseId: row.id,
      requestId: request.id,
      kind,
      replyToken: token,
      messageIdDomain: messageIdDomain(config),
      content: {
        from: { name: config.TB_BRAND_NAME, address: config.TB_REQUESTS_FROM },
        to: [broker.removal.email!],
        replyTo: replyTo(config, token),
        subject: letter.subject,
        text: kind === 'followup' ? `${letter.text}${quoted}` : letter.text,
        html: letterHtml(
          config,
          letter.document,
          { name: broker.name, legalName: broker.legalName, email: broker.removal.email! },
          kind === 'followup' && originalContent
            ? { subject: originalContent.subject, text: originalContent.text }
            : null,
        ),
        inReplyTo: inReplyTo ?? original.messageIdHeader,
        references,
        attachAuthorization: authorization.id,
      },
    });
    await recordEvent(t, row, eventType, eventData, now);
  });
  return 'queued';
}
