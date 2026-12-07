import { addMonths } from '@forget-me/core';
import { auditEvents, enqueue, identifiers, jobs, messages, users } from '@forget-me/db';
import { cleanupExpired, QUEUES } from '@forget-me/platform';
import { and, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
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
    .where(lt(auditEvents.createdAt, addMonths(now, -ctx.config.FM_RETENTION_SECURITY_LOG_MONTHS)))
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
