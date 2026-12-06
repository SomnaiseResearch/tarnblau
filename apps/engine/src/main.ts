import { hostname } from 'node:os';
import { brokerById, brokers } from '@forget-me/catalog';
import { connect, enqueue, runMigrations, runWorker } from '@forget-me/db';
import { createLogger, loadConfig, QUEUES, Vault } from '@forget-me/platform';
import { serviceKeysFromEnv } from '@forget-me/security';
import type { EngineContext } from './context.ts';
import { engineHandlers } from './handlers.ts';

/**
 * Engine service: plans cases, writes letters, applies replies and deadlines. Run as many replicas as needed;
 * the queue hands each job to one of them.
 */
const config = loadConfig();
const logger = createLogger('engine');
const database = connect(config.DATABASE_URL, { application: 'forget-me-engine' });
if (process.env.FM_MIGRATE_ON_START !== '0') await runMigrations(config.DATABASE_URL);
const vault = new Vault(database.db, serviceKeysFromEnv());
const ctx: EngineContext = {
  db: database.db,
  vault,
  config,
  logger,
  catalog: brokers,
  brokerById,
  now: () => new Date(),
};

const controller = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => controller.abort());

// One scheduler tick per minute. The unique key keeps replicas from piling up ticks.
const ticker = setInterval(() => {
  const minute = Math.floor(Date.now() / 60_000);
  enqueue(database.db, QUEUES.tick, {}, { uniqueKey: `tick:${minute}`, maxAttempts: 1 }).catch((error) =>
    logger.error('could not schedule tick', { error }),
  );
}, 60_000);
ticker.unref();

await runWorker({
  db: database.db,
  pool: database.pool,
  id: `engine-${hostname()}-${process.pid}`,
  handlers: engineHandlers(ctx),
  concurrency: Number(process.env.FM_ENGINE_CONCURRENCY ?? 4),
  signal: controller.signal,
  logger,
});
clearInterval(ticker);
await database.close();
