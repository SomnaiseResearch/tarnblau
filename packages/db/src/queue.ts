import { and, asc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { Db } from './client.ts';
import { jobs } from './schema.ts';

export type Job = typeof jobs.$inferSelect;

export interface EnqueueOptions {
  /** Earliest time the job may run. */
  runAt?: Date;
  /** Jobs with the same key are enqueued once until the first one finishes. */
  uniqueKey?: string;
  maxAttempts?: number;
}

/** Channel for LISTEN/NOTIFY wake-ups; workers also poll, so a lost notification only adds latency. */
export const JOBS_CHANNEL = 'tb_jobs';

/** Adds a job. Returns false when a job with the same unique key is already waiting. */
export async function enqueue(
  db: Db,
  queue: string,
  payload: Record<string, unknown>,
  options: EnqueueOptions = {},
): Promise<boolean> {
  const inserted = await db
    .insert(jobs)
    .values({
      queue,
      payload,
      uniqueKey: options.uniqueKey ?? null,
      runAt: options.runAt ?? new Date(),
      maxAttempts: options.maxAttempts ?? 8,
    })
    .onConflictDoNothing({ target: jobs.uniqueKey })
    .returning({ id: jobs.id });
  if (inserted.length && (!options.runAt || options.runAt.getTime() <= Date.now())) {
    await db.execute(sql`select pg_notify(${JOBS_CHANNEL}, ${queue})`);
  }
  return inserted.length > 0;
}

/**
 * Claims due jobs for a worker. Rows are locked with SKIP LOCKED, so concurrent workers never claim the same job,
 * and the lease lets another worker pick the job up if this one crashes.
 */
export async function claim(
  db: Db,
  queues: readonly string[],
  workerId: string,
  options: { limit?: number; leaseSeconds?: number } = {},
): Promise<Job[]> {
  if (!queues.length) return [];
  const now = new Date();
  const due = db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        inArray(jobs.queue, [...queues]),
        lte(jobs.runAt, now),
        isNull(jobs.deadAt),
        or(isNull(jobs.lockedUntil), lte(jobs.lockedUntil, now)),
      ),
    )
    .orderBy(asc(jobs.runAt), asc(jobs.id))
    .limit(options.limit ?? 10)
    .for('update', { skipLocked: true });
  return db
    .update(jobs)
    .set({
      lockedBy: workerId,
      lockedUntil: new Date(now.getTime() + (options.leaseSeconds ?? 120) * 1000),
      attempts: sql`${jobs.attempts} + 1`,
    })
    .where(inArray(jobs.id, due))
    .returning();
}

/** Removes a finished job. Only the worker holding the lease may complete it. */
export async function complete(db: Db, job: Pick<Job, 'id' | 'lockedBy'>): Promise<void> {
  await db.delete(jobs).where(and(eq(jobs.id, job.id), eq(jobs.lockedBy, job.lockedBy ?? '')));
}

/** Exponential backoff with jitter, from 30 seconds up to 6 hours. */
export function backoff(attempts: number, random = Math.random()): number {
  const base = Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 6 * 3600_000);
  return Math.round(base * (0.75 + random * 0.5));
}

/** Releases a failed job for a later retry, or marks it dead after its last attempt. */
export async function fail(
  db: Db,
  job: Pick<Job, 'id' | 'lockedBy' | 'attempts' | 'maxAttempts'>,
  error: string,
  delayMs = backoff(job.attempts),
): Promise<'retry' | 'dead'> {
  const dead = job.attempts >= job.maxAttempts;
  await db
    .update(jobs)
    .set({
      lockedBy: null,
      lockedUntil: null,
      lastError: error.slice(0, 2000),
      runAt: new Date(Date.now() + delayMs),
      deadAt: dead ? new Date() : null,
    })
    .where(and(eq(jobs.id, job.id), eq(jobs.lockedBy, job.lockedBy ?? '')));
  return dead ? 'dead' : 'retry';
}

/** Moves a job back to the queue at a later time without counting the attempt (rate limits, provider pauses). */
export async function postpone(db: Db, job: Pick<Job, 'id' | 'lockedBy'>, until: Date): Promise<void> {
  await db
    .update(jobs)
    .set({ lockedBy: null, lockedUntil: null, runAt: until, attempts: sql`greatest(${jobs.attempts} - 1, 0)` })
    .where(and(eq(jobs.id, job.id), eq(jobs.lockedBy, job.lockedBy ?? '')));
}
