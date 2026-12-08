import { AUTOMATIC_CONFIDENCE, addMonths } from '@tarnblau/core';
import { auditEvents, cases, enqueue, identifiers, jobs, messages, profiles, requests, users } from '@tarnblau/db';
import { cleanupExpired, QUEUES } from '@tarnblau/platform';
import { and, desc, eq, inArray, isNotNull, isNull, lt, lte, notExists } from 'drizzle-orm';
import type { EngineContext } from './context.ts';
import { dueProfiles } from './planning.ts';

/**
 * Retention periods in days, as the privacy notice states them (docs/privacy/retention.md). Metadata (dates, states,
 * digests) stays while the account exists; the letter and reply texts go after their period.
 */
export const RETENTION = {
  outboundDays: 400,
  inboundDays: 180,
  unmatchedInboundDays: 30,
  deadJobDays: 30,
  unverifiedAccountDays: 7,
  unverifiedIdentifierDays: 30,
} as const;

/** Queues planning for every profile whose cycle is due. */
export async function scheduleCycles(ctx: EngineContext): Promise<number> {
  const due = await dueProfiles(ctx.db, ctx.now());
  for (const userId of due) await enqueue(ctx.db, QUEUES.planUser, { userId }, { uniqueKey: `plan:${userId}` });
  return due.length;
}

const WATCHDOG_GRACE_MS = 15 * 60_000;
const UNCOMPOSED_GRACE_MS = 3600_000;

/**
 * Self-healing watchdog for work that could otherwise sit silently stranded (for example after a dead-lettered job or
 * transient outage): re-queues overdue request deadlines, due repeat rounds and uncomposed queued requests for active
 * profiles. Uses day-bucketed unique keys so each case is nudged at most once per UTC day.
 */
export async function sweepStalled(
  ctx: EngineContext,
  limit = 200,
): Promise<{ deadlines: number; rounds: number; compositions: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const dayKey = now.toISOString().slice(0, 10);
  const graceCutoff = new Date(now.getTime() - WATCHDOG_GRACE_MS);
  const composeCutoff = new Date(now.getTime() - UNCOMPOSED_GRACE_MS);

  const overdue = await db
    .select({ requestId: requests.id })
    .from(requests)
    .innerJoin(cases, eq(cases.id, requests.caseId))
    .innerJoin(profiles, eq(profiles.userId, cases.userId))
    .where(
      and(
        eq(profiles.status, 'active'),
        eq(cases.status, 'awaiting-reply'),
        inArray(requests.status, ['sent', 'delivered', 'replied', 'overdue']),
        isNotNull(requests.dueAt),
        lte(requests.dueAt, graceCutoff),
      ),
    )
    .limit(limit);
  let deadlines = 0;
  for (const row of overdue) {
    if (
      await enqueue(
        db,
        QUEUES.requestDeadline,
        { requestId: row.requestId },
        { uniqueKey: `watchdog:deadline:${row.requestId}:${dayKey}` },
      )
    ) {
      deadlines++;
    }
  }

  const dueRounds = await db
    .select({ caseId: cases.id, round: cases.round })
    .from(cases)
    .innerJoin(profiles, eq(profiles.userId, cases.userId))
    .where(
      and(
        eq(profiles.status, 'active'),
        eq(cases.status, 'completed'),
        isNotNull(cases.nextActionAt),
        lte(cases.nextActionAt, graceCutoff),
      ),
    )
    .limit(limit);
  let rounds = 0;
  for (const row of dueRounds) {
    if (
      await enqueue(
        db,
        QUEUES.caseRound,
        { caseId: row.caseId },
        { uniqueKey: `watchdog:round:${row.caseId}:${row.round + 1}:${dayKey}` },
      )
    ) {
      rounds++;
    }
  }

  const uncomposed = await db
    .select({ requestId: requests.id })
    .from(requests)
    .innerJoin(cases, eq(cases.id, requests.caseId))
    .innerJoin(profiles, eq(profiles.userId, cases.userId))
    .where(
      and(
        eq(profiles.status, 'active'),
        eq(cases.status, 'queued'),
        eq(requests.status, 'queued'),
        eq(requests.channel, 'email'),
        lte(requests.createdAt, composeCutoff),
        notExists(
          db
            .select({ id: messages.id })
            .from(messages)
            .where(
              and(
                eq(messages.requestId, requests.id),
                eq(messages.direction, 'outbound'),
                eq(messages.kind, 'request'),
              ),
            ),
        ),
      ),
    )
    .limit(limit);
  let compositions = 0;
  for (const row of uncomposed) {
    if (
      await enqueue(
        db,
        QUEUES.composeRequest,
        { requestId: row.requestId },
        { uniqueKey: `watchdog:compose:${row.requestId}:${dayKey}` },
      )
    ) {
      compositions++;
    }
  }

  return { deadlines, rounds, compositions };
}

/**
 * Self-healing team-queue reprocessor: picks up open `action-needed` cases whose latest broker reply is sitting in
 * `status = 'review'` with an unresolved `unknown` or low-confidence classification (for example replies that arrived
 * before `TB_LLM_MODE` was turned on or during a transient outage) and queues them once for automatic autopilot
 * classification + cross-model verification.
 */
export async function sweepReviewQueue(ctx: EngineContext, limit = 50): Promise<number> {
  const mode = ctx.config.TB_LLM_MODE;
  if (mode !== 'safe' && mode !== 'full') return 0;
  if (!ctx.classifier) return 0;
  const { db } = ctx;
  const candidates = await db
    .select({
      messageId: messages.id,
      classification: messages.classification,
    })
    .from(messages)
    .innerJoin(cases, eq(cases.id, messages.caseId))
    .innerJoin(profiles, eq(profiles.userId, cases.userId))
    .where(
      and(
        eq(profiles.status, 'active'),
        eq(cases.status, 'action-needed'),
        eq(messages.direction, 'inbound'),
        eq(messages.kind, 'broker-reply'),
        eq(messages.status, 'review'),
        isNotNull(messages.userId),
        isNotNull(messages.requestId),
        isNotNull(messages.contentEnc),
      ),
    )
    .orderBy(desc(messages.receivedAt))
    .limit(limit * 3);

  let queued = 0;
  for (const row of candidates) {
    if (queued >= limit) break;
    const c = row.classification;
    if (c?.method === 'operator') continue;
    if (c?.reprocessedAt) continue;
    const unresolved = !c || c.label === 'unknown' || c.confidence < AUTOMATIC_CONFIDENCE;
    if (!unresolved) continue;
    const inserted = await enqueue(
      db,
      QUEUES.classifyReply,
      { messageId: row.messageId, reprocess: true },
      { uniqueKey: `reprocess:${row.messageId}:${mode}` },
    );
    if (inserted) queued += 1;
  }
  return queued;
}

/**
 * Applies the retention periods: purges message bodies past their period, deletes sign-ups and e-mail addresses that
 * were never confirmed, mail that matched no case, old security log entries, and expired technical records.
 */
export async function sweepRetention(ctx: EngineContext): Promise<{ purged: number; deleted: number }> {
  const { db, vault } = ctx;
  const now = ctx.now();
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000);
  let purged = 0;
  let deleted = 0;
  const purge = async (condition: ReturnType<typeof and>) => {
    const rows = await db
      .update(messages)
      .set({ contentEnc: null, contentPurgedAt: now })
      .where(and(condition, isNotNull(messages.contentEnc)))
      .returning({ id: messages.id });
    purged += rows.length;
  };
  await purge(and(eq(messages.direction, 'outbound'), lt(messages.createdAt, before(RETENTION.outboundDays))));
  await purge(and(eq(messages.direction, 'inbound'), lt(messages.createdAt, before(RETENTION.inboundDays))));
  // Account mail that finally failed is never needed again.
  await purge(and(eq(messages.kind, 'notification'), eq(messages.status, 'failed')));

  // Mail to our reply addresses that matched no case, including replies after an account was deleted: gone completely.
  const unmatched = await db
    .delete(messages)
    .where(
      and(
        eq(messages.direction, 'inbound'),
        isNull(messages.userId),
        lt(messages.createdAt, before(RETENTION.unmatchedInboundDays)),
      ),
    )
    .returning({ id: messages.id });
  deleted += unmatched.length;

  // System mail without an owner (the confirmation after an account deletion) that could not be sent.
  const orphaned = await db
    .delete(messages)
    .where(and(eq(messages.kind, 'notification'), isNull(messages.userId), lt(messages.createdAt, before(1))))
    .returning({ id: messages.id });
  deleted += orphaned.length;

  // Sign-ups that were never confirmed: the account and its data key.
  const unverified = await db
    .select({ id: users.id })
    .from(users)
    .where(and(isNull(users.emailVerifiedAt), lt(users.createdAt, before(RETENTION.unverifiedAccountDays))))
    .limit(500);
  for (const { id } of unverified) {
    await db.transaction(async (tx) => {
      await tx.delete(users).where(eq(users.id, id));
      await vault.shred(id, tx as unknown as typeof db);
    });
  }
  deleted += unverified.length;

  // E-mail addresses added to a profile but never confirmed.
  const stale = await db
    .delete(identifiers)
    .where(
      and(
        isNull(identifiers.verifiedAt),
        inArray(identifiers.kind, ['email', 'workEmail']),
        lt(identifiers.createdAt, before(RETENTION.unverifiedIdentifierDays)),
      ),
    )
    .returning({ id: identifiers.id });
  deleted += stale.length;

  // Security log entries after the period the privacy notice names.
  const logged = await db
    .delete(auditEvents)
    .where(lt(auditEvents.createdAt, addMonths(now, -ctx.config.TB_RETENTION_SECURITY_LOG_MONTHS)))
    .returning({ id: auditEvents.id });
  deleted += logged.length;

  await cleanupExpired(db, now);
  await db.delete(jobs).where(and(isNotNull(jobs.deadAt), lt(jobs.deadAt, before(RETENTION.deadJobDays))));
  return { purged, deleted };
}

/** Re-wraps data keys after a key rotation, in batches. */
export async function rotateKeys(ctx: EngineContext): Promise<number> {
  return ctx.vault.rotate();
}
