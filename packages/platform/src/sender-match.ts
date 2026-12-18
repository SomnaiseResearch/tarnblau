import { type Broker, brokers } from '@tarnblau/catalog';
import {
  brokerDomains,
  emailDomain,
  findReference,
  findReferences,
  isSharedMailDomain,
  referenceTail,
  senderMatchesDomains,
} from '@tarnblau/core';
import { brokerOverrides, cases, type Db, messages, requests } from '@tarnblau/db';
import { replyTokenFrom } from '@tarnblau/mail';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { fullName, loadSubject } from './subjects.ts';
import type { Vault } from './vault.ts';

/** Request states in which a broker may still answer. */
const OPEN = ['sent', 'delivered', 'replied', 'overdue'] as const;
/** At most this many open requests are compared by name; more would make a match by name a guess anyway. */
const MAX_CANDIDATES = 200;

export type SenderMatch =
  | { status: 'matched'; requestId: string; caseId: string; userId: string }
  | { status: 'ambiguous'; brokerIds: string[] }
  | { status: 'none' };

/** Lower case without accents and with single spaces, so "Müller" in a reply finds "MÜLLER" or "Mueller" alike. */
function plain(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Finds the request a reply belongs to when it carries neither our reply address, nor our thread, nor a reference:
 * a broker that answers from its own privacy address with a new subject, or a group parent that writes for it.
 *
 * - The sender's domain must be one of a broker's own (privacy address, website, catalog or operator confirmed reply
 *   domains), never a public mailbox provider.
 * - Among the open requests at such a broker, the reply belongs to the one person whose full name or verified e-mail
 *   address it names. Even a single open request needs that: a late answer about somebody else must never show up in
 *   another person's account.
 * - Names in `ignoreNames` never count: the operator's name is in every letter it sends as the person's agent, so a
 *   reply about anybody quotes it. Whoever carries that name is found by their verified e-mail address only.
 * - Otherwise the reply stays unassigned. A receipt without a name changes nothing anyway, and for an answer the
 *   reminder at the deadline carries the reference, so the broker's next answer finds its request.
 */
export async function matchBySender(
  db: Db,
  vault: Vault,
  catalog: readonly Broker[],
  mail: { from: string; text: string },
  options: { ignoreNames?: readonly string[] } = {},
): Promise<SenderMatch> {
  const ignored = new Set((options.ignoreNames ?? []).map(plain).filter(Boolean));
  const domain = mail.from.includes('@') ? emailDomain(mail.from) : '';
  if (!domain || isSharedMailDomain(domain)) return { status: 'none' };
  const overrides = await db.select().from(brokerOverrides);
  const confirmed = new Map(overrides.map((row) => [row.brokerId, row.replyDomains ?? []]));
  const brokerIds = catalog
    .filter((broker) => senderMatchesDomains(mail.from, brokerDomains(broker, [], confirmed.get(broker.id) ?? [])))
    .map((broker) => broker.id);
  if (!brokerIds.length) return { status: 'none' };
  const open = await db
    .select({ requestId: requests.id, caseId: cases.id, userId: cases.userId })
    .from(requests)
    .innerJoin(cases, eq(cases.id, requests.caseId))
    .where(
      and(
        inArray(cases.brokerId, brokerIds),
        ne(cases.status, 'cancelled'),
        inArray(requests.status, [...OPEN]),
        eq(cases.round, requests.round),
      ),
    )
    .orderBy(asc(requests.sentAt))
    .limit(MAX_CANDIDATES + 1);
  if (!open.length || open.length > MAX_CANDIDATES) return { status: 'ambiguous', brokerIds };
  const text = plain(mail.text);
  const named: typeof open = [];
  for (const candidate of open) {
    const subject = await loadSubject(db, vault, candidate.userId);
    if (!subject) continue;
    const names = [fullName(subject), ...subject.name.alternates]
      .map(plain)
      .filter((name) => name.includes(' ') && !ignored.has(name));
    const addresses = subject.identifiers.flatMap((identifier) =>
      (identifier.kind === 'email' || identifier.kind === 'workEmail') && identifier.verified
        ? [plain(identifier.value)]
        : [],
    );
    if ([...names, ...addresses].some((value) => text.includes(value))) named.push(candidate);
  }
  if (named.length === 1) return { status: 'matched', ...named[0]! };
  return { status: 'ambiguous', brokerIds };
}

/** The outbound request letter of a request: the message a matched reply hangs under. */
export async function requestLetter(db: Db, requestId: string) {
  const [letter] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.requestId, requestId), eq(messages.direction, 'outbound')))
    .orderBy(asc(messages.createdAt))
    .limit(1);
  return letter ?? null;
}

type MessageRow = typeof messages.$inferSelect;

/**
 * How an inbound mail found its request. `orphan`: the mail carries our reply address or a request reference, but no
 * request of ours has it any more (its account was deleted); such mail belongs to nobody and is dropped.
 */
export type MatchVia = 'report' | 'token' | 'thread' | 'reference' | 'body-reference' | 'sender' | 'orphan' | 'none';

/** What the matching needs from an inbound mail, also from one stored earlier. */
export interface MatchableMail {
  from: string;
  to: readonly string[];
  cc: readonly string[];
  subject: string;
  text: string;
  inReplyTo: string | null;
  references: readonly string[];
  /** Message-ID of the letter a delivery report is about. */
  reportedMessageId?: string | null;
}

/** Matches an unambiguous request reference tail against our outbound request letters. */
async function matchByReferenceTail(db: Db, tail: string): Promise<MessageRow | undefined> {
  const letters = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.direction, 'outbound'),
        eq(messages.kind, 'request'),
        sql`right(${messages.requestId}::text, 10) = ${tail}`,
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(5);
  // A reference names one request; two requests with the same tail would be ambiguous, so neither is taken.
  return letters.length && letters.every((letter) => letter.requestId === letters[0]!.requestId)
    ? letters[0]
    : undefined;
}

/**
 * Finds the outbound message an inbound mail answers: through a delivery report, the per-message reply address
 * (unguessable token), In-Reply-To/References against our Message-IDs, the request reference in the subject or
 * unambiguously in the body, and last the sender's broker domain together with the person's name (`matchBySender`).
 *
 * A mail that carries our reply address or a request reference is about that request and no other. When none of
 * them leads to a request of ours, it is an `orphan` and is never matched by name, which could land a reply about a
 * deleted account in somebody else's.
 */
export async function findOrigin(
  db: Db,
  vault: Vault,
  mail: MatchableMail,
  inboundDomain: string,
  catalog: readonly Broker[] = brokers,
  options: { ignoreNames?: readonly string[] } = {},
): Promise<{ origin: MessageRow | undefined; via: MatchVia }> {
  if (mail.reportedMessageId) {
    const [origin] = await db
      .select()
      .from(messages)
      .where(and(eq(messages.direction, 'outbound'), eq(messages.messageIdHeader, mail.reportedMessageId)));
    if (origin) return { origin, via: 'report' };
  }
  const token = replyTokenFrom([...mail.to, ...mail.cc], inboundDomain);
  if (token) {
    const [origin] = await db.select().from(messages).where(eq(messages.replyToken, token));
    if (origin) return { origin, via: 'token' };
  }
  const ids = [mail.inReplyTo, ...mail.references].filter((id): id is string => !!id);
  if (ids.length) {
    const [origin] = await db
      .select()
      .from(messages)
      .where(and(eq(messages.direction, 'outbound'), inArray(messages.messageIdHeader, ids)));
    if (origin) return { origin, via: 'thread' };
  }
  const tail = referenceTail(findReference(mail.subject) ?? '');
  if (tail) {
    const origin = await matchByReferenceTail(db, tail);
    if (origin) return { origin, via: 'reference' };
  }
  const bodyTails = [...new Set(findReferences(mail.text).flatMap((ref) => referenceTail(ref) ?? []))];
  const found = (await Promise.all(bodyTails.map((bodyTail) => matchByReferenceTail(db, bodyTail)))).filter(
    (origin): origin is MessageRow => !!origin,
  );
  const named = [...new Set(found.map((origin) => origin.requestId))];
  if (named.length === 1) return { origin: found[0], via: 'body-reference' };
  // References to more than one of our requests: which one is meant is unclear, and a name would only guess.
  if (named.length > 1) return { origin: undefined, via: 'none' };
  if (token || tail || bodyTails.length) return { origin: undefined, via: 'orphan' };
  const sender = await matchBySender(db, vault, catalog, mail, options);
  if (sender.status === 'matched') {
    const origin = await requestLetter(db, sender.requestId);
    if (origin) return { origin, via: 'sender' };
  }
  return { origin: undefined, via: 'none' };
}
