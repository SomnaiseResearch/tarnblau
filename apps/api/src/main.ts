import { brokerById, brokers } from '@forget-me/catalog';
import { connect, runMigrations } from '@forget-me/db';
import { createLogger, loadConfig, Vault } from '@forget-me/platform';
import { serviceKeysFromEnv } from '@forget-me/security';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';

const config = loadConfig();
const logger = createLogger('api');
const database = connect(config.DATABASE_URL, { application: 'forget-me-api' });
if (process.env.FM_MIGRATE_ON_START !== '0') await runMigrations(config.DATABASE_URL);
const app = createApp({
  db: database.db,
  vault: new Vault(database.db, serviceKeysFromEnv()),
  config,
  logger,
  catalog: brokers,
  brokerById,
  now: () => new Date(),
  trustProxy: process.env.FM_TRUST_PROXY === '1',
});
const port = Number(process.env.PORT ?? 4001);
const server = serve({ fetch: app.fetch, port, hostname: process.env.FM_BIND ?? '127.0.0.1' }, () =>
  logger.info('api listening', { port }),
);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => void database.close()));
}
