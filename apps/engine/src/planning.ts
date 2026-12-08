import { transferBasis } from '@tarnblau/catalog';
import { addMonths, isCreditBureau, type PlannedRequest, planRequests, uuidv7 } from '@tarnblau/core';
import {
  brokerExclusions,
  brokerOverrides,
  caseEvents,
  cases,
  type Db,
  enqueue,
  profiles,
  requests,
} from '@tarnblau/db';
import { currentAuthorization, loadSubject, QUEUES } from '@tarnblau/platform';
import { and, asc, desc, eq, inArray, lte, ne } from 'drizzle-orm';
import type { EngineContext } from './context.ts';
import { latestRequest, recordEvent } from './state.ts';

export async function pausedBrokers(db: Db): Promise<Set<string>> {
  const rows = await db.select().from(brokerOverrides).where(eq(brokerOverrides.paused, true));
  return new Set(rows.map((row) => row.brokerId));
}

export async function excludedBrokers(db: Db, userId: string): Promise<Set<string>> {
  const rows = await db.select().from(brokerExclusions).where(eq(brokerExclusions.userId, userId));
  return new Set(rows.map((row) => row.brokerId));
}

/** Creates a request round for a case and queues the letter (or the operator task for assisted routes). */
async function openRound(
  db: Db,
  caseId: string,
  userId: string,
  round: number,
  plan: PlannedRequest,
  now: Date,
): Promise<string> {
  const requestId = uuidv7(now.getTime());
  await db.insert(requests).values({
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
  if (plan.channel === 'email') {
    await enqueue(db, QUEUES.composeRequest, { requestId }, { uniqueKey: `compose:${requestId}` });
  }
  await recordEvent(
    db,
    { id: caseId, userId },
    plan.channel === 'email' ? 'request.queued' : 'request.assisted',
    { round },
    now,
  );
  return requestId;
}

/**
 * Plans the cases of one person: opens a case for every eligible broker without one, cancels open cases of brokers
 * the person excluded, and schedules the next planning cycle (which picks up new catalog entries and identifiers).
 */
export async function planUser(ctx: EngineContext, userId: string): Promise<{ opened: number; cancelled: number }> {
  const { db, vault, config } = ctx;
  const now = ctx.now();
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId));
  if (profile?.status !== 'active') return { opened: 0, cancelled: 0 };
  const authorization = await currentAuthorization(db, userId);
  if (!authorization) return { opened: 0, cancelled: 0 };
  const subject = await loadSubject(db, vault, userId);
  if (!subject) return { opened: 0, cancelled: 0 };

  const excluded = await excludedBrokers(db, userId);
  const paused = await pausedBrokers(db);
  const allowed = profile.includeNewBrokers ? null : new Set(authorization.scope.brokerIds);
  const catalog = allowed ? ctx.catalog.filter((broker) => allowed.has(broker.id)) : ctx.catalog;
  const thirdCountryConsent = !!profile.thirdCountryConsentAt;
  const creditBureaus = !!profile.creditBureausAt;
  const { planned } = planRequests(subject, catalog, {
    excluded,
    paused,
    allowUnverified: config.TB_SEND_TO_UNVERIFIED_BROKERS,
    thirdCountryConsent,
    creditBureaus,
  });
  // Without consent (never given or withdrawn), no further letters go to brokers outside the EEA without an
  // adequacy decision, and without the person's choice none go to credit bureaus: their open cases end like
  // excluded ones.
  const stopped = new Map<string, string>([...excluded].map((id) => [id, 'excluded']));
  for (const broker of ctx.catalog) {
    if (stopped.has(broker.id)) continue;
    if (!thirdCountryConsent && broker.automation === 'email' && transferBasis(broker) === 'consent') {
      stopped.set(broker.id, 'third-country');
    } else if (!creditBureaus && isCreditBureau(broker)) {
      stopped.set(broker.id, 'credit-bureau');
    }
  }

  let opened = 0;
  let cancelled = 0;
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const existing = await t.select().from(cases).where(eq(cases.userId, userId));
    const byBroker = new Map(existing.map((row) => [row.brokerId, row]));
    for (const plan of planned) {
      const current = byBroker.get(plan.broker.id);
      if (!current) {
        const caseId = uuidv7(now.getTime());
        await t.insert(cases).values({
          id: caseId,
          userId,
          brokerId: plan.broker.id,
          status: plan.channel === 'email' ? 'queued' : 'action-needed',
          round: 1,
          createdAt: now,
          lastEventAt: now,
        });
        await recordEvent(t, { id: caseId, userId }, 'case.created', { broker: plan.broker.id }, now);
        await openRound(t, caseId, userId, 1, plan, now);
        opened++;
      } else if (current.status === 'cancelled') {
        const round = current.round + 1;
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
          .where(eq(cases.id, current.id));
        await openRound(t, current.id, userId, round, plan, now);
        opened++;
      } else if (current.status === 'action-needed' && plan.channel === 'email') {
        // Self-heal cases that composeRequest previously held (for example because a required identifier was
        // temporarily removed or the broker temporarily changed): once the broker is eligible again, open the next
        // round automatically without requiring manual operator intervention.
        const previous = await latestRequest(t, current.id);
        if (previous?.status === 'failed') {
          const [lastEvent] = await t
            .select({ type: caseEvents.type })
            .from(caseEvents)
            .where(eq(caseEvents.caseId, current.id))
            .orderBy(desc(caseEvents.createdAt))
            .limit(1);
          if (lastEvent?.type === 'request.held') {
            const round = current.round + 1;
            await t
              .update(cases)
              .set({
                status: 'queued',
                outcome: null,
                round,
                nextActionAt: null,
                lastEventAt: now,
                updatedAt: now,
              })
              .where(eq(cases.id, current.id));
            await openRound(t, current.id, userId, round, plan, now);
            opened++;
          }
        }
      }
    }
    const openStatuses = ['queued', 'sent', 'awaiting-reply', 'action-needed'] as const;
    if (stopped.size) {
      const toCancel = await t
        .select({ id: cases.id, brokerId: cases.brokerId })
        .from(cases)
        .where(
          and(
            eq(cases.userId, userId),
            inArray(cases.brokerId, [...stopped.keys()]),
            inArray(cases.status, [...openStatuses]),
          ),
        );
      const openRequestStatuses = ['draft', 'queued', 'sent', 'delivered', 'replied', 'overdue'] as const;
      for (const row of toCancel) {
        await t
          .update(requests)
          .set({ status: 'closed', closedAt: now })
          .where(and(eq(requests.caseId, row.id), inArray(requests.status, [...openRequestStatuses])));
        await t
          .update(cases)
          .set({ status: 'cancelled', nextActionAt: null, lastEventAt: now, updatedAt: now })
          .where(eq(cases.id, row.id));
        await recordEvent(t, { id: row.id, userId }, 'case.cancelled', { reason: stopped.get(row.brokerId)! }, now);
        cancelled++;
      }
    }
    // Requests left waiting while the profile was paused get their letter now.
    const waiting = await t
      .select({ id: requests.id })
      .from(requests)
      .innerJoin(cases, eq(cases.id, requests.caseId))
      .where(
        and(
          eq(cases.userId, userId),
          ne(cases.status, 'cancelled'),
          eq(requests.status, 'queued'),
          eq(requests.channel, 'email'),
        ),
      );
    for (const { id } of waiting)
      await enqueue(t, QUEUES.composeRequest, { requestId: id }, { uniqueKey: `compose:${id}` });
    await t
      .update(profiles)
      .set({ nextCycleAt: addMonths(now, profile.intervalMonths), updatedAt: now })
      .where(eq(profiles.userId, userId));
  });
  ctx.logger.info('planned cases', { user: userId, opened, cancelled, eligible: planned.length });
  return { opened, cancelled };
}

/**
 * Starts the next round of a completed case: brokers re-import data, so requests repeat at the chosen interval.
 * The broker and the identifiers are re-checked, because both may have changed since the last round.
 */
export async function nextRound(ctx: EngineContext, caseId: string): Promise<boolean> {
  const { db, vault, config } = ctx;
  const now = ctx.now();
  const [row] = await db.select().from(cases).where(eq(cases.id, caseId));
  if (row?.status !== 'completed') return false;
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, row.userId));
  if (profile?.status !== 'active' || !(await currentAuthorization(db, row.userId))) return false;
  const broker = ctx.brokerById.get(row.brokerId);
  const subject = await loadSubject(db, vault, row.userId);
  if (!broker || !subject) return false;
  const { planned } = planRequests(subject, [broker], {
    excluded: await excludedBrokers(db, row.userId),
    paused: await pausedBrokers(db),
    allowUnverified: config.TB_SEND_TO_UNVERIFIED_BROKERS,
    thirdCountryConsent: !!profile.thirdCountryConsentAt,
    creditBureaus: !!profile.creditBureausAt,
  });
  const plan = planned[0];
  const previous = await latestRequest(db, caseId);
  if (!plan || previous?.round !== row.round) return false;
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const round = row.round + 1;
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
    await openRound(t, caseId, row.userId, round, plan, now);
  });
  return true;
}

/** Profiles whose planning cycle is due. */
export async function dueProfiles(db: Db, now: Date, limit = 200): Promise<string[]> {
  const rows = await db
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(and(eq(profiles.status, 'active'), lte(profiles.nextCycleAt, now)))
    .orderBy(asc(profiles.nextCycleAt))
    .limit(limit);
  return rows.map((row) => row.userId);
}
