import { hostname } from 'node:os';
import { brokerById, brokers } from '@tarnblau/catalog';
import { connect, enqueue, runMigrations, runWorker } from '@tarnblau/db';
import { createLogger, loadConfig, QUEUES, Vault } from '@tarnblau/platform';
import { serviceKeysFromEnv } from '@tarnblau/security';
import { createHttpClassifier } from './classifier-client.ts';
import type { EngineContext } from './context.ts';
import { engineHandlers } from './handlers.ts';
import { createRobotClient } from './robot-client.ts';

/**
 * Engine service: plans cases, writes letters, applies replies and deadlines. Run as many replicas as needed;
 * the queue hands each job to one of them.
 */
const config = loadConfig();
const logger = createLogger('engine');
const database = connect(config.DATABASE_URL, { application: 'tarnblau-engine' });
if (process.env.TB_MIGRATE_ON_START !== '0') await runMigrations(config.DATABASE_URL);
const vault = new Vault(database.db, serviceKeysFromEnv());
const classifier =
  config.TB_LLM_MODE !== 'off' && config.TB_CLASSIFIER_URL
    ? createHttpClassifier({
        url: config.TB_CLASSIFIER_URL,
        token: config.TB_CLASSIFIER_TOKEN,
        timeoutMs: config.TB_LLM_TIMEOUT_MS,
        logger,
      })
    : null;
const robot = config.TB_ROBOT_URL
  ? createRobotClient({ url: config.TB_ROBOT_URL, token: config.TB_ROBOT_TOKEN })
  : null;
const ctx: EngineContext = {
  db: database.db,
  vault,
  config,
  logger,
  catalog: brokers,
  brokerById,
  now: () => new Date(),
  classifier,
  robot,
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
  concurrency: Number(process.env.TB_ENGINE_CONCURRENCY ?? 4),
  signal: controller.signal,
  logger,
});
clearInterval(ticker);
await database.close();
