import { serve } from '@hono/node-server';
import { brokerById, brokers } from '@tarnblau/catalog';
import { connect, runMigrations } from '@tarnblau/db';
import { createLogger, loadConfig, Vault } from '@tarnblau/platform';
import { serviceKeysFromEnv } from '@tarnblau/security';
import { createApp } from './app.ts';

const config = loadConfig();
const logger = createLogger('api');
const database = connect(config.DATABASE_URL, { application: 'tarnblau-api' });
if (process.env.TB_MIGRATE_ON_START !== '0') await runMigrations(config.DATABASE_URL);
const app = createApp({
  db: database.db,
  vault: new Vault(database.db, serviceKeysFromEnv()),
  config,
  logger,
  catalog: brokers,
  brokerById,
  now: () => new Date(),
  trustProxy: process.env.TB_TRUST_PROXY === '1',
});
const port = Number(process.env.PORT ?? 4001);
const server = serve({ fetch: app.fetch, port, hostname: process.env.TB_BIND ?? '127.0.0.1' }, () =>
  logger.info('api listening', { port }),
);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => void database.close()));
}
