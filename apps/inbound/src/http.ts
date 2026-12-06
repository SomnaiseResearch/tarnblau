import { fromResendReceived, parseRawMail, verifyRelaySignature, verifySvix } from '@forget-me/mail';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deliveryEvent, type InboundContext, ingestMail } from './ingest.ts';

export interface InboundHttpOptions {
  relaySecret?: string;
  resendWebhookSecret?: string;
  resendApiKey?: string;
  fetch?: typeof fetch;
}

const MAX_BYTES = 5 * 1024 * 1024;

/** Webhook endpoints for inbound mail. Every endpoint requires a valid signature. */
export function inboundApp(ctx: InboundContext, options: InboundHttpOptions): Hono {
  const app = new Hono();
  app.get('/healthz', (c) => c.body(null, 204));
  app.use('/inbound/*', bodyLimit({ maxSize: MAX_BYTES, onError: (c) => c.json({ error: 'too-large' }, 413) }));

  app.post('/inbound/relay', async (c) => {
    if (!options.relaySecret) return c.json({ error: 'not-configured' }, 404);
    const body = Buffer.from(await c.req.arrayBuffer());
    if (!verifyRelaySignature(options.relaySecret, c.req.header('x-forget-me-signature'), body)) {
      return c.json({ error: 'invalid-signature' }, 401);
    }
    const result = await ingestMail(ctx, await parseRawMail(body));
    return c.json({ status: result.status }, 202);
  });

  app.post('/inbound/resend', async (c) => {
    if (!options.resendWebhookSecret) return c.json({ error: 'not-configured' }, 404);
    const raw = await c.req.text();
    const headers = {
      'svix-id': c.req.header('svix-id'),
      'svix-timestamp': c.req.header('svix-timestamp'),
      'svix-signature': c.req.header('svix-signature'),
    };
    if (!verifySvix(options.resendWebhookSecret, headers, raw)) return c.json({ error: 'invalid-signature' }, 401);
    const event = JSON.parse(raw) as { type?: string; data?: { email_id?: string } };
    const emailId = event.data?.email_id;
    if (!emailId || !/^[A-Za-z0-9-]{8,80}$/.test(emailId)) return c.json({ status: 'ignored' }, 202);
    switch (event.type) {
      case 'email.delivered':
        await deliveryEvent(ctx, 'resend', emailId, 'delivered');
        break;
      case 'email.bounced':
        await deliveryEvent(ctx, 'resend', emailId, 'bounced');
        break;
      case 'email.failed':
        await deliveryEvent(ctx, 'resend', emailId, 'failed');
        break;
      case 'email.received': {
        if (!options.resendApiKey) return c.json({ error: 'not-configured' }, 503);
        const response = await (options.fetch ?? fetch)(`https://api.resend.com/emails/receiving/${emailId}`, {
          headers: { authorization: `Bearer ${options.resendApiKey}` },
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) return c.json({ error: 'fetch-failed' }, 502);
        await ingestMail(ctx, fromResendReceived((await response.json()) as Record<string, unknown>));
        break;
      }
      default:
        return c.json({ status: 'ignored' }, 202);
    }
    return c.json({ status: 'accepted' }, 202);
  });
  return app;
}
