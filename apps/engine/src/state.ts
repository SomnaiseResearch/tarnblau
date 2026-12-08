import type { Broker } from '@tarnblau/catalog';
import { type EngineAction, emailDomain, knownHostDomains, type Transition, uuidv7 } from '@tarnblau/core';
import { caseEvents, cases, type Db, enqueue, requests } from '@tarnblau/db';
import { QUEUES } from '@tarnblau/platform';
import { eq } from 'drizzle-orm';

export type CaseRow = typeof cases.$inferSelect;
export type RequestRow = typeof requests.$inferSelect;

/**
 * Domains a genuine reply from a broker may arrive from: its website (including a safely stripped parent domain for
 * common web/country prefixes), its privacy mailbox, any configured `replyDomains`, and every domain a letter of this
 * request went to.
 */
export function brokerDomains(
  broker: Broker | undefined,
  sent: ReadonlyArray<{ recipientDomain: string | null }>,
): string[] {
  const domains = new Set<string>();
  for (const row of sent) {
    if (row.recipientDomain) domains.add(row.recipientDomain.toLowerCase());
  }
  if (broker) {
    for (const host of knownHostDomains(new URL(broker.website).hostname)) domains.add(host);
    if (broker.removal.email) domains.add(emailDomain(broker.removal.email));
    for (const extra of broker.removal.replyDomains ?? []) {
      for (const host of knownHostDomains(extra)) domains.add(host);
    }
  }
  return [...domains];
}

/** Loads a request together with its case. */
export async function loadRequest(db: Db, requestId: string): Promise<{ request: RequestRow; case: CaseRow } | null> {
  const [row] = await db
    .select({ request: requests, case: cases })
    .from(requests)
    .innerJoin(cases, eq(cases.id, requests.caseId))
    .where(eq(requests.id, requestId));
  return row ?? null;
}

/** The latest request round of a case. */
export async function latestRequest(db: Db, caseId: string): Promise<RequestRow | null> {
  const rows = await db.select().from(requests).where(eq(requests.caseId, caseId));
  return rows.sort((a, b) => b.round - a.round)[0] ?? null;
}

export async function recordEvent(
  db: Db,
  row: Pick<CaseRow, 'id' | 'userId'>,
  type: string,
  data: Record<string, string | number | boolean | null> = {},
  at = new Date(),
): Promise<void> {
  await db
    .insert(caseEvents)
    .values({ id: uuidv7(at.getTime()), caseId: row.id, userId: row.userId, type, data, createdAt: at });
}

/** Persists a transition and schedules its actions in the caller's transaction. */
export async function applyTransition(
  db: Db,
  current: { case: CaseRow; request: RequestRow },
  transition: Transition,
  now: Date,
  extra: { inReplyTo?: string | null } = {},
): Promise<EngineAction[]> {
  const { case: caseChanges, request: requestChanges } = transition;
  if (Object.keys(caseChanges).length) {
    await db
      .update(cases)
      .set({ ...caseChanges, lastEventAt: now, updatedAt: now })
      .where(eq(cases.id, current.case.id));
  }
  if (Object.keys(requestChanges).length) {
    const { jurisdiction: _jurisdiction, formRepliesSent: _formRepliesSent, ...rest } = requestChanges;
    if (Object.keys(rest).length) await db.update(requests).set(rest).where(eq(requests.id, current.request.id));
  }
  await recordEvent(db, current.case, transition.event.type, transition.event.data, now);
  for (const action of transition.actions) {
    switch (action.type) {
      case 'send-identity-reply':
        await enqueue(db, QUEUES.composeFollowup, {
          requestId: current.request.id,
          kind: 'identity-reply',
          inReplyTo: extra.inReplyTo ?? null,
        });
        break;
      case 'send-form-pushback':
        await enqueue(db, QUEUES.composeFollowup, {
          requestId: current.request.id,
          kind: 'form-pushback',
          inReplyTo: extra.inReplyTo ?? null,
        });
        break;
      case 'send-followup':
        await enqueue(db, QUEUES.composeFollowup, { requestId: current.request.id, kind: 'followup' });
        break;
      case 'schedule-deadline':
        await enqueue(
          db,
          QUEUES.requestDeadline,
          { requestId: current.request.id },
          { runAt: action.at, uniqueKey: `deadline:${current.request.id}:${action.at.getTime()}` },
        );
        break;
      case 'schedule-next-round':
        await enqueue(
          db,
          QUEUES.caseRound,
          { caseId: current.case.id },
          { runAt: action.at, uniqueKey: `round:${current.case.id}:${current.case.round + 1}` },
        );
        break;
      case 'review':
      case 'notify':
        // Review shows up through the case status in the operator queue; notifications through the timeline and
        // the weekly digest.
        break;
    }
  }
  return transition.actions;
}
