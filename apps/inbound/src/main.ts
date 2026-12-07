import { connect } from '@forget-me/db';
import { createLogger, loadConfig, Vault } from '@forget-me/platform';
import { serviceKeysFromEnv } from '@forget-me/security';
import { serve } from '@hono/node-server';
import { inboundApp } from './http.ts';
import { afterIngestFrom, pollImap } from './imap.ts';
import type { InboundContext } from './ingest.ts';

/** Inbound service: receives broker replies and provider delivery events. */
const config = loadConfig();
const logger = createLogger('inbound');
const database = connect(config.DATABASE_URL, { application: 'forget-me-inbound' });
const ctx: InboundContext = {
  db: database.db,
  vault: new Vault(database.db, serviceKeysFromEnv()),
  logger,
  inboundDomain: config.FM_INBOUND_DOMAIN,
  now: () => new Date(),
};
const controller = new AbortController();
const app = inboundApp(ctx, {
  relaySecret: process.env.FM_INBOUND_RELAY_SECRET,
  resendWebhookSecret: process.env.FM_RESEND_WEBHOOK_SECRET,
  resendApiKey: process.env.FM_RESEND_INBOUND_KEY,
});
const port = Number(process.env.PORT ?? 4002);
const server = serve({ fetch: app.fetch, port, hostname: process.env.FM_BIND ?? '127.0.0.1' }, () =>
  logger.info('inbound listening', { port }),
);
if (process.env.FM_IMAP_URL) {
  void pollImap(ctx, process.env.FM_IMAP_URL, controller.signal, {
    afterIngest: afterIngestFrom(process.env.FM_IMAP_AFTER_INGEST),
  });
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    controller.abort();
    server.close(() => void database.close());
  });
}
