import { hostname } from 'node:os';
import { connect, runWorker } from '@forget-me/db';
import { transportFromEnv } from '@forget-me/mail';
import { createLogger, loadConfig, QUEUES, Vault } from '@forget-me/platform';
import { serviceKeysFromEnv } from '@forget-me/security';
import { type DispatcherContext, sendMessage } from './send.ts';

/** Dispatcher service: delivers queued messages through the configured mail transport. Scale it horizontally. */
const config = loadConfig();
const logger = createLogger('dispatcher');
const database = connect(config.DATABASE_URL, { application: 'forget-me-dispatcher' });
const ctx: DispatcherContext = {
  db: database.db,
  vault: new Vault(database.db, serviceKeysFromEnv()),
  transport: transportFromEnv(),
  config,
  logger,
  perDomainHourly: Number(process.env.FM_SEND_PER_DOMAIN_HOURLY ?? 60),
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
  concurrency: Number(process.env.FM_DISPATCH_CONCURRENCY ?? 8),
  signal: controller.signal,
  logger,
});
await database.close();
