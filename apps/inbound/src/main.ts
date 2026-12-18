import { serve } from '@hono/node-server';
import { connect } from '@tarnblau/db';
import { createLogger, loadConfig, Vault } from '@tarnblau/platform';
import { serviceKeysFromEnv } from '@tarnblau/security';
import { inboundApp } from './http.ts';
import { afterIngestFrom, pollImap } from './imap.ts';
import type { InboundContext } from './ingest.ts';

/** Inbound service: receives broker replies and provider delivery events. */
const config = loadConfig();
const logger = createLogger('inbound');
const database = connect(config.DATABASE_URL, { application: 'tarnblau-inbound' });
const ctx: InboundContext = {
  db: database.db,
  vault: new Vault(database.db, serviceKeysFromEnv()),
  logger,
  inboundDomain: config.TB_INBOUND_DOMAIN,
  now: () => new Date(),
  // A shared mailbox may hold other mail; that stays where it is (TB_MAIL_MODE=mailbox).
  keepUnmatched: config.TB_MAIL_MODE !== 'mailbox',
  ignoreNames: [config.TB_OPERATOR_NAME, config.TB_OPERATOR_REPRESENTATIVE ?? ''].filter(Boolean),
};
const controller = new AbortController();
const app = inboundApp(ctx, {
  relaySecret: process.env.TB_INBOUND_RELAY_SECRET,
  resendWebhookSecret: process.env.TB_RESEND_WEBHOOK_SECRET,
  resendApiKey: process.env.TB_RESEND_INBOUND_KEY,
});
const port = Number(process.env.PORT ?? 4002);
const server = serve({ fetch: app.fetch, port, hostname: process.env.TB_BIND ?? '127.0.0.1' }, () =>
  logger.info('inbound listening', { port }),
);
if (process.env.TB_IMAP_URL) {
  void pollImap(ctx, process.env.TB_IMAP_URL, controller.signal, {
    afterIngest: afterIngestFrom(process.env.TB_IMAP_AFTER_INGEST),
  });
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    controller.abort();
    server.close(() => void database.close());
  });
}
