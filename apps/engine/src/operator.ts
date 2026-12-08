import { addMonths, type CaseOutcome, planRequests, responseDeadline, uuidv7 } from '@tarnblau/core';
import { cases, type Db, enqueue, profiles, requests } from '@tarnblau/db';
import { loadSubject, QUEUES } from '@tarnblau/platform';
import { eq } from 'drizzle-orm';
import type { EngineContext } from './context.ts';
import { excludedBrokers, pausedBrokers } from './planning.ts';
import { latestRequest, recordEvent } from './state.ts';

export type OperatorAction = 'submitted' | 'resolve' | 'cancel' | 'retry';

/**
 * Applies a decision from the review console. "submitted" records that an operator filed the request through the
 * broker's form, which starts the statutory deadline like a sent e-mail.
 */
export async function applyOperatorAction(
  ctx: EngineContext,
  caseId: string,
  action: OperatorAction,
  outcome: CaseOutcome | null,
): Promise<boolean> {
  const { db, vault } = ctx;
  const now = ctx.now();
  const [row] = await db.select().from(cases).where(eq(cases.id, caseId));
  if (!row) return false;
  const request = await latestRequest(db, caseId);
  const [profile] = await db
    .select({
      intervalMonths: profiles.intervalMonths,
      thirdCountryConsentAt: profiles.thirdCountryConsentAt,
      creditBureausAt: profiles.creditBureausAt,
    })
    .from(profiles)
    .where(eq(profiles.userId, row.userId));
  const interval = profile?.intervalMonths ?? 3;
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    if (action === 'submitted' && request) {
      const dueAt = responseDeadline(now, request.jurisdiction);
      await t
        .update(requests)
        .set({ status: 'sent', sentAt: now, dueAt, submittedBy: 'team' })
        .where(eq(requests.id, request.id));
      await t
        .update(cases)
        .set({ status: 'awaiting-reply', nextActionAt: dueAt, lastEventAt: now, updatedAt: now })
        .where(eq(cases.id, caseId));
      await enqueue(
        t,
        QUEUES.requestDeadline,
        { requestId: request.id },
        { runAt: dueAt, uniqueKey: `deadline:${request.id}:${dueAt.getTime()}` },
      );
      await recordEvent(t, row, 'request.submitted-by-team', { round: row.round }, now);
    } else if (action === 'resolve' && outcome) {
      // Refused and unsupported cases are not repeated automatically; the person can start a new round manually.
      const repeats = outcome !== 'rejected' && outcome !== 'unsupported';
      const next = repeats ? addMonths(now, interval) : null;
      if (request)
        await t.update(requests).set({ status: 'closed', outcome, closedAt: now }).where(eq(requests.id, request.id));
      await t
        .update(cases)
        .set({ status: 'completed', outcome, nextActionAt: next, lastEventAt: now, updatedAt: now })
        .where(eq(cases.id, caseId));
      if (next) {
        await enqueue(t, QUEUES.caseRound, { caseId }, { runAt: next, uniqueKey: `round:${caseId}:${row.round + 1}` });
      }
      await recordEvent(t, row, 'case.completed', { outcome, by: 'team' }, now);
    } else if (action === 'cancel') {
      if (request && request.status !== 'closed' && request.status !== 'failed') {
        await t.update(requests).set({ status: 'closed', closedAt: now }).where(eq(requests.id, request.id));
      }
      await t
        .update(cases)
        .set({ status: 'cancelled', nextActionAt: null, lastEventAt: now, updatedAt: now })
        .where(eq(cases.id, caseId));
      await recordEvent(t, row, 'case.cancelled', { reason: 'team' }, now);
    }
  });
  if (action === 'retry') {
    const broker = ctx.brokerById.get(row.brokerId);
    const subject = await loadSubject(db, vault, row.userId);
    if (!broker || !subject) return false;
    // A retry follows the person's choices like any round: exclusions, third-country consent, credit bureaus.
    const plan = planRequests(subject, [broker], {
      excluded: await excludedBrokers(db, row.userId),
      paused: await pausedBrokers(db),
      allowUnverified: ctx.config.TB_SEND_TO_UNVERIFIED_BROKERS,
      thirdCountryConsent: !!profile?.thirdCountryConsentAt,
      creditBureaus: !!profile?.creditBureausAt,
    }).planned[0];
    if (!plan) return false;
    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const round = row.round + 1;
      const requestId = uuidv7(now.getTime());
      if (request && request.status !== 'closed' && request.status !== 'failed') {
        await t.update(requests).set({ status: 'closed', closedAt: now }).where(eq(requests.id, request.id));
      }
      await t.insert(requests).values({
        id: requestId,
        caseId,
        round,
        channel: plan.channel,
        status: plan.channel === 'email' ? 'queued' : 'draft',
        language: plan.language,
        jurisdiction: plan.jurisdiction,
        identifierIds: plan.identifierIds,
        createdAt: now,
      });
      await t
        .update(cases)
        .set({
          status: plan.channel === 'email' ? 'queued' : 'action-needed',
          outcome: null,
          round,
          nextActionAt: null,
          lastEventAt: now,
          updatedAt: now,
        })
        .where(eq(cases.id, caseId));
      if (plan.channel === 'email')
        await enqueue(t, QUEUES.composeRequest, { requestId }, { uniqueKey: `compose:${requestId}` });
      await recordEvent(t, row, 'request.retried', { round }, now);
    });
  }
  return true;
}
