import type { Broker, IdentifierKind } from '@tarnblau/catalog';
import {
  composeLetter,
  detailKindsFor,
  extractRedirectEmail,
  formatAddress,
  jurisdictionFor,
  type LetterContext,
  type LetterKind,
  type LetterLanguage,
  normalizeEmail,
  ownEmailRequest,
  type ProfileDetailKind,
  type RequestedDetailKind,
  redactForClassifier,
  requestReference,
  type Subject,
  type SubjectIdentifier,
  senderMatchesDomains,
  validateOutboundLetter,
} from '@tarnblau/core';
import { cases, type Db, messages, profiles, requests } from '@tarnblau/db';
import { replyAddress } from '@tarnblau/mail';
import { type FormalLetter, renderLetter } from '@tarnblau/mail/html';
import {
  agentFrom,
  type Config,
  currentAuthorization,
  fullName,
  type InboundContent,
  loadSubject,
  mailSettings,
  messageContent,
  type OutboundContent,
  operatesForThemselves,
  queueOutbound,
} from '@tarnblau/platform';
import { randomMailToken } from '@tarnblau/security';
import { and, asc, desc, eq, isNotNull, lt } from 'drizzle-orm';
import { type EngineContext, messageIdDomain } from './context.ts';
import { brokerDomains, loadRequest, recordEvent, trustedReplyDomains } from './state.ts';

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

/**
 * Marks a request that can no longer be sent. The person's next planning cycle opens a new round once the broker is
 * eligible again, or ends the case quietly when it no longer can be reached automatically.
 */
async function hold(db: Db, request: { id: string; caseId: string }, userId: string, reason: string, now: Date) {
  await db.update(requests).set({ status: 'failed' }).where(eq(requests.id, request.id));
  await db
    .update(cases)
    .set({ status: 'awaiting-reply', nextActionAt: null, updatedAt: now, lastEventAt: now })
    .where(eq(cases.id, request.caseId));
  await recordEvent(db, { id: request.caseId, userId }, 'request.held', { reason }, now);
}

function buildRequestIdentifiers(
  subject: Subject,
  broker: Broker,
  identifierIds: readonly string[],
): LetterContext['identifiers'] {
  const included = subject.identifiers.filter((identifier) => identifierIds.includes(identifier.id));
  const identifiers: LetterContext['identifiers'] = included.map(display);
  // Earlier names (maiden name and the like) are entered to find records filed under them.
  if (subject.name.alternates.length) {
    identifiers.push({ kind: 'otherNames', value: subject.name.alternates.join(', ') });
  }
  // The birth date only where the broker needs it, or lists it as helpful and the person allowed that.
  if (subject.birthDate && detailKindsFor(broker, subject.optionalKinds).sent.has('birthDate')) {
    identifiers.push({ kind: 'birthDate', value: subject.birthDate });
  }
  return identifiers;
}

async function previousRoundFor(db: Db, caseId: string, round: number) {
  if (round <= 1) return undefined;
  const [previous] = await db
    .select({ sentAt: requests.sentAt, jurisdiction: requests.jurisdiction })
    .from(requests)
    .where(and(eq(requests.caseId, caseId), lt(requests.round, round), isNotNull(requests.sentAt)))
    .orderBy(desc(requests.round))
    .limit(1);
  return previous;
}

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
  const subject = await loadSubject(db, vault, row.userId);
  if (!subject) return 'skipped';
  // By e-mail: brokers that take requests that way, and those that take only the person's own request when the
  // person runs the service for themselves (as the planner decided).
  const byEmail =
    broker?.automation === 'email' || (!!broker && ownEmailRequest(broker, operatesForThemselves(subject, config)));
  if (!broker?.removal.email || !byEmail || broker.status !== 'active') {
    await hold(db, request, row.userId, 'broker-changed', now);
    return 'held';
  }
  const included = subject.identifiers.filter((identifier) => request.identifierIds.includes(identifier.id));
  const required = broker.removal.identifiers.filter((kind) => kind !== 'name' && kind !== 'birthDate');
  if (!required.every((kind) => included.some((identifier) => identifier.kind === kind))) {
    await hold(db, request, row.userId, 'identifiers-removed', now);
    return 'held';
  }
  const identifiers = buildRequestIdentifiers(subject, broker, request.identifierIds);
  // Later rounds refer to the request of the round before, if it went out under the same law.
  const previous = await previousRoundFor(db, row.id, request.round);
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

/**
 * Sends a follow-up letter (reminder, identity reply, Art. 12(2) form pushback, requested details or non-customer /
 * data-minimisation clarification) in-thread after passing Wall 3 deterministic outbound validation.
 */
export async function composeFollowup(
  ctx: EngineContext,
  requestId: string,
  kind: Exclude<LetterKind, 'request'>,
  inReplyTo: string | null,
  extraKinds: readonly RequestedDetailKind[] = [],
  options: { allowAlreadyDisclosed?: boolean } = {},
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
  // One clarification and one Art. 12(2) answer per request, also when two replies arrive at once.
  if ((kind === 'clarification-reply' || kind === 'form-pushback') && thread.some((message) => message.kind === kind)) {
    return 'skipped';
  }
  // If the request was redirected to another verified privacy mailbox on the broker's own domain, follow-ups go there.
  const redirected = [...thread].reverse().find((message) => message.kind === 'redirect');
  const redirectedContent = redirected ? await messageContent<OutboundContent>(vault, redirected) : null;
  const recipientEmail = redirectedContent?.to[0] ?? broker.removal.email;
  const allowedDomains = brokerDomains(broker, thread, await trustedReplyDomains(db, row.brokerId));
  const reference = requestReference(request.id);

  const identifiers: LetterContext['identifiers'] = [];
  const addedIds: string[] = [];
  let allowedDetailKinds: Set<ProfileDetailKind> | undefined;
  let alreadyDisclosedIds: Set<string> | undefined;

  if (kind === 'info-reply') {
    const requestedProfileKinds = extraKinds.filter((item): item is ProfileDetailKind => item !== 'customerNumber');
    const requested = new Set<ProfileDetailKind>(requestedProfileKinds);
    allowedDetailKinds = requested;
    for (const identifier of subject.identifiers) {
      if (!identifier.verified || !requested.has(identifier.kind)) continue;
      const alreadySent = request.identifierIds.includes(identifier.id);
      if (alreadySent && !options.allowAlreadyDisclosed) continue;
      identifiers.push(display(identifier));
      if (!alreadySent) addedIds.push(identifier.id);
    }
    if (requested.has('birthDate') && subject.birthDate) {
      identifiers.push({ kind: 'birthDate', value: subject.birthDate });
    }
    if (!identifiers.length) return 'skipped';
  } else if (kind === 'clarification-reply') {
    // Repeat ONLY details already disclosed in this request (zero new PII exposure).
    alreadyDisclosedIds = new Set(request.identifierIds);
    const alreadySentKinds = new Set<ProfileDetailKind>();
    for (const identifier of subject.identifiers) {
      if (!alreadyDisclosedIds.has(identifier.id)) continue;
      identifiers.push(display(identifier));
      alreadySentKinds.add(identifier.kind);
    }
    if (subject.name.alternates.length) {
      identifiers.push({ kind: 'otherNames', value: subject.name.alternates.join(', ') });
    }
    const birthDateAlreadySent = detailKindsFor(broker, subject.optionalKinds).sent.has('birthDate');
    if (subject.birthDate && birthDateAlreadySent) {
      identifiers.push({ kind: 'birthDate', value: subject.birthDate });
      alreadySentKinds.add('birthDate');
    }
    allowedDetailKinds = alreadySentKinds;
  }

  const originalContent = await messageContent<OutboundContent>(vault, original);
  const references = [
    original.messageIdHeader,
    ...(inReplyTo && inReplyTo !== original.messageIdHeader ? [inReplyTo] : []),
  ];
  const letter = composeLetter(kind, request.jurisdiction, request.language as LetterLanguage, {
    reference,
    brokerName: broker.name,
    subjectName: fullName(subject),
    identifiers,
    agent: agentFrom(config),
    requestDate: request.sentAt ?? original.createdAt,
  });

  // Wall 3 deterministic outbound validator: never transmit unrequested PII or send to unverified domains.
  const guard = validateOutboundLetter({
    kind,
    recipientEmail,
    allowedDomains,
    reference,
    letter,
    subject,
    includedIdentifiers: identifiers,
    allowedDetailKinds,
    alreadyDisclosedIds,
  });
  if (!guard.ok) {
    ctx.logger.error('outbound letter blocked by wall-3 safety guard', {
      requestId,
      kind,
      reasons: guard.reasons.join(','),
    });
    return 'skipped';
  }

  const quoted = originalContent ? `\n\n---\n${originalContent.subject}\n\n${originalContent.text}` : '';
  const token = randomMailToken();
  const eventType =
    kind === 'followup'
      ? 'request.reminder'
      : kind === 'identity-reply'
        ? 'request.identity-reply'
        : kind === 'form-pushback'
          ? 'request.form-pushback'
          : kind === 'clarification-reply'
            ? 'request.clarification-reply'
            : 'request.info-reply';
  const eventData: Record<string, string | number | boolean | null> =
    kind === 'info-reply' || kind === 'clarification-reply' ? { kinds: extraKinds.join(',') } : {};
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
        to: [recipientEmail],
        replyTo: replyTo(config, token),
        subject: letter.subject,
        text: kind === 'followup' ? `${letter.text}${quoted}` : letter.text,
        html: letterHtml(
          config,
          letter.document,
          { name: broker.name, legalName: broker.legalName, email: recipientEmail },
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

const AUTOMATED_LOCAL =
  /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|postmaster|bounce|bounces|auto[-_.]?reply)$/i;

/**
 * Re-sends the full erasure request to a replacement privacy mailbox on the broker's own verified domain after an
 * unmonitored-mailbox or redirect reply. Re-verifies the target address directly from the stored inbound message so
 * job payloads carry IDs only.
 */
export async function composeRedirect(
  ctx: EngineContext,
  requestId: string,
  sourceMessageId: string,
  inReplyTo: string | null,
  redirectEmailIndex?: number,
): Promise<'queued' | 'skipped'> {
  const { db, vault, config } = ctx;
  const loaded = await loadRequest(db, requestId);
  if (!loaded || loaded.case.status === 'cancelled' || loaded.request.status === 'closed') return 'skipped';
  const { request, case: row } = loaded;
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, row.userId));
  const authorization = await currentAuthorization(db, row.userId);
  const broker = ctx.brokerById.get(row.brokerId);
  const subject = await loadSubject(db, vault, row.userId);
  if (profile?.status !== 'active' || !authorization || !broker || !subject) return 'skipped';

  const thread = await db
    .select()
    .from(messages)
    .where(and(eq(messages.requestId, requestId), eq(messages.direction, 'outbound')))
    .orderBy(asc(messages.createdAt));
  if (thread.some((message) => message.kind === 'redirect')) return 'skipped';
  const [source] = await db.select().from(messages).where(eq(messages.id, sourceMessageId));
  if (!source || source.requestId !== requestId || source.direction !== 'inbound') return 'skipped';
  const sourceContent = await messageContent<InboundContent>(vault, source);
  if (!sourceContent) return 'skipped';

  const sentContents = await Promise.all(thread.map((item) => messageContent<OutboundContent>(vault, item)));
  const sentText = sentContents
    .filter((c): c is OutboundContent => !!c)
    .map((c) => `${c.subject}\n${c.subject.replace(/ · TB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/, '')}\n${c.text}`)
    .join('\n');
  const alreadySentTo = [
    ...(broker.removal.email ? [broker.removal.email] : []),
    ...sentContents.flatMap((c) => c?.to ?? []),
  ];
  const allowedDomains = brokerDomains(broker, thread, await trustedReplyDomains(db, row.brokerId));
  let targetEmail = extractRedirectEmail(
    {
      from: sourceContent.from,
      subject: sourceContent.subject,
      text: sourceContent.text,
      headers: sourceContent.headers,
    },
    sentText,
    alreadySentTo,
    allowedDomains,
  );
  if (!targetEmail && redirectEmailIndex && redirectEmailIndex > 0) {
    const redacted = redactForClassifier(
      { subject: sourceContent.subject, text: sourceContent.text },
      sentText,
      subject,
      allowedDomains,
    );
    const candidate = normalizeEmail(redacted.brokerEmails[redirectEmailIndex - 1] ?? '');
    const tried = new Set(alreadySentTo.map((a) => a.trim().toLowerCase()).filter(Boolean));
    const fromEmail = normalizeEmail(sourceContent.from);
    if (fromEmail) tried.add(fromEmail);
    if (
      candidate &&
      !tried.has(candidate) &&
      senderMatchesDomains(candidate, allowedDomains) &&
      !AUTOMATED_LOCAL.test(candidate.slice(0, candidate.indexOf('@')))
    ) {
      targetEmail = candidate;
    }
  }
  if (!targetEmail) return 'skipped';

  const identifiers = buildRequestIdentifiers(subject, broker, request.identifierIds);
  const previous = await previousRoundFor(db, row.id, request.round);
  const reference = requestReference(request.id);
  const letter = composeLetter('request', request.jurisdiction, request.language as LetterLanguage, {
    reference,
    brokerName: broker.name,
    subjectName: fullName(subject),
    identifiers,
    agent: agentFrom(config),
    gdprAlso: jurisdictionFor(subject.country, subject.california) === 'gdpr',
    previousRequestDate:
      previous?.sentAt && previous.jurisdiction === request.jurisdiction ? previous.sentAt : undefined,
  });
  const guard = validateOutboundLetter({
    kind: 'redirect',
    recipientEmail: targetEmail,
    allowedDomains,
    reference,
    letter,
    subject,
    includedIdentifiers: identifiers,
  });
  if (!guard.ok) {
    ctx.logger.error('redirect letter blocked by wall-3 safety guard', {
      requestId,
      reasons: guard.reasons.join(','),
    });
    return 'skipped';
  }

  const token = randomMailToken();
  await queueOutbound(db, vault, {
    userId: row.userId,
    caseId: row.id,
    requestId: request.id,
    kind: 'redirect',
    replyToken: token,
    messageIdDomain: messageIdDomain(config),
    content: {
      from: { name: config.TB_BRAND_NAME, address: config.TB_REQUESTS_FROM },
      to: [targetEmail],
      replyTo: replyTo(config, token),
      subject: letter.subject,
      text: letter.text,
      html: letterHtml(config, letter.document, {
        name: broker.name,
        legalName: broker.legalName,
        email: targetEmail,
      }),
      inReplyTo,
      references: inReplyTo ? [inReplyTo] : [],
      attachAuthorization: authorization.id,
    },
  });
  return 'queued';
}
