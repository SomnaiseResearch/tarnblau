import { setTimeout as sleep } from 'node:timers/promises';
import type pg from 'pg';
import type { Db } from './client.ts';
import { claim, complete, fail, JOBS_CHANNEL, type Job, postpone } from './queue.ts';

/** Throw from a handler to retry at a given time without spending an attempt (provider pause, rate limit). */
export class PostponeJob extends Error {
  override name = 'PostponeJob';
  readonly until: Date;
  constructor(until: Date, reason = 'postponed') {
    super(reason);
    this.until = until;
  }
}

/** Throw from a handler when retrying cannot help; the job is marked dead immediately. */
export class PermanentJobError extends Error {
  override name = 'PermanentJobError';
}

export type JobHandler = (job: Job) => Promise<void>;

export interface WorkerLogger {
  info(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface WorkerOptions {
  db: Db;
  /** Pool used for LISTEN wake-ups. Without it the worker only polls. */
  pool?: pg.Pool;
  id: string;
  handlers: Readonly<Record<string, JobHandler>>;
  concurrency?: number;
  pollMs?: number;
  leaseSeconds?: number;
  signal: AbortSignal;
  logger?: WorkerLogger;
}

const consoleLogger: WorkerLogger = {
  info: (message, fields) => console.log(JSON.stringify({ level: 'info', message, ...fields })),
  error: (message, fields) => console.error(JSON.stringify({ level: 'error', message, ...fields })),
};

/**
 * Runs queue handlers until the signal aborts. Any number of replicas of the same worker may run: claiming uses
 * SKIP LOCKED and leases, so each job runs once at a time and is retried with backoff when a handler throws.
 */
export async function runWorker(options: WorkerOptions): Promise<void> {
  const { db, id, handlers, signal } = options;
  const logger = options.logger ?? consoleLogger;
  const queues = Object.keys(handlers);
  const concurrency = options.concurrency ?? 4;
  const pollMs = options.pollMs ?? 2000;
  const inFlight = new Set<Promise<void>>();
  let wake: (() => void) | undefined;
  const listener = options.pool ? await listen(options.pool, queues, () => wake?.(), logger) : undefined;

  logger.info('worker started', { worker: id, queues, concurrency });
  try {
    while (!signal.aborted) {
      const free = concurrency - inFlight.size;
      let claimed: Job[] = [];
      try {
        claimed = free > 0 ? await claim(db, queues, id, { limit: free, leaseSeconds: options.leaseSeconds }) : [];
      } catch (error) {
        // Database not reachable or not migrated yet: wait and try again instead of crashing the service.
        logger.error('claim failed, retrying', {
          worker: id,
          error: error instanceof Error ? error.message : String(error),
        });
        await sleep(pollMs * 5, undefined, { signal }).catch(() => undefined);
        continue;
      }
      for (const job of claimed) {
        const run = execute(db, job, handlers[job.queue]!, logger).finally(() => inFlight.delete(run));
        inFlight.add(run);
      }
      if (claimed.length === free && free > 0) continue;
      const waiters: Promise<unknown>[] = [
        sleep(pollMs, undefined, { signal }).catch(() => undefined),
        new Promise<void>((resolve) => {
          wake = resolve;
        }),
      ];
      if (inFlight.size >= concurrency) waiters.push(Promise.race(inFlight));
      await Promise.race(waiters);
      wake = undefined;
    }
  } finally {
    await Promise.allSettled(inFlight);
    await listener?.release();
    logger.info('worker stopped', { worker: id });
  }
}

async function execute(db: Db, job: Job, handler: JobHandler, logger: WorkerLogger): Promise<void> {
  const started = Date.now();
  try {
    await handler(job);
    await complete(db, job);
    logger.info('job done', { queue: job.queue, job: job.id, ms: Date.now() - started });
  } catch (error) {
    if (error instanceof PostponeJob) {
      await postpone(db, job, error.until);
      logger.info('job postponed', {
        queue: job.queue,
        job: job.id,
        until: error.until.toISOString(),
        reason: error.message,
      });
      return;
    }
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const permanent = error instanceof PermanentJobError;
    const result = await fail(db, permanent ? { ...job, attempts: job.maxAttempts } : job, message);
    logger.error('job failed', { queue: job.queue, job: job.id, attempt: job.attempts, result, error: message });
  }
}

async function listen(pool: pg.Pool, queues: string[], onWake: () => void, logger: WorkerLogger) {
  const client = await pool.connect();
  const handler = (message: pg.Notification) => {
    if (message.channel === JOBS_CHANNEL && message.payload && queues.includes(message.payload)) onWake();
  };
  client.on('notification', handler);
  client.on('error', (error) => logger.error('listen connection failed', { error: error.message }));
  await client.query(`LISTEN ${JOBS_CHANNEL}`);
  return {
    async release() {
      client.off('notification', handler);
      try {
        await client.query(`UNLISTEN ${JOBS_CHANNEL}`);
      } finally {
        client.release();
      }
    },
  };
}
