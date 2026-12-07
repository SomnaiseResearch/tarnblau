import { hostname } from 'node:os';
import { connect, runWorker } from '@tarnblau/db';
import { transportFromEnv } from '@tarnblau/mail';
import { createLogger, loadConfig, QUEUES, Vault } from '@tarnblau/platform';
import { serviceKeysFromEnv } from '@tarnblau/security';
import { type DispatcherContext, sendMessage } from './send.ts';

/** Dispatcher service: delivers queued messages through the configured mail transport. Scale it horizontally. */
const config = loadConfig();
const logger = createLogger('dispatcher');
const database = connect(config.DATABASE_URL, { application: 'tarnblau-dispatcher' });
const ctx: DispatcherContext = {
  db: database.db,
  vault: new Vault(database.db, serviceKeysFromEnv()),
  transport: transportFromEnv(),
  config,
  logger,
  perDomainHourly: Number(process.env.TB_SEND_PER_DOMAIN_HOURLY ?? 60),
  dailyLimit: Number(process.env.TB_SEND_DAILY_LIMIT ?? 0),
  now: () => new Date(),
};
const controller = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => controller.abort());

await runWorker({
  db: database.db,
  pool: database.pool,
  id: `dispatcher-${hostname()}-${process.pid}`,
  handlers: {
    [QUEUES.sendMessage]: async (job) => {
      const messageId = job.payload.messageId;
      if (typeof messageId !== 'string') throw new Error('job lacks messageId');
      await sendMessage(ctx, messageId, job);
    },
  },
  concurrency: Number(process.env.TB_DISPATCH_CONCURRENCY ?? 8),
  signal: controller.signal,
  logger,
});
await database.close();
