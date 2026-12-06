import { enqueue, jobs, messages } from '@forget-me/db';
import { cleanupExpired, QUEUES } from '@forget-me/platform';
import { and, eq, isNotNull, isNull, lt } from 'drizzle-orm';
import type { EngineContext } from './context.ts';
import { dueProfiles } from './planning.ts';

/** Retention periods in days. Metadata (dates, states, hashes) stays; the letter and reply texts go. */
export const RETENTION = {
  outboundDays: 400,
  inboundDays: 180,
  unmatchedInboundDays: 30,
  deadJobDays: 30,
} as const;

/** Queues planning for every profile whose cycle is due. */
export async function scheduleCycles(ctx: EngineContext): Promise<number> {
  const due = await dueProfiles(ctx.db, ctx.now());
  for (const userId of due) await enqueue(ctx.db, QUEUES.planUser, { userId }, { uniqueKey: `plan:${userId}` });
  return due.length;
}

/** Purges message bodies past their retention period and removes expired technical records. */
export async function sweepRetention(ctx: EngineContext): Promise<{ purged: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000);
  let purged = 0;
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
  await purge(
    and(
      eq(messages.direction, 'inbound'),
      isNull(messages.userId),
      lt(messages.createdAt, before(RETENTION.unmatchedInboundDays)),
    ),
  );
  await cleanupExpired(db, now);
  await db.delete(jobs).where(and(isNotNull(jobs.deadAt), lt(jobs.deadAt, before(RETENTION.deadJobDays))));
  return { purged };
}

/** Re-wraps data keys after a key rotation, in batches. */
export async function rotateKeys(ctx: EngineContext): Promise<number> {
  return ctx.vault.rotate();
}
