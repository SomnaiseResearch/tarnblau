import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { getRequestListener, RequestError as AdapterRequestError } from '@hono/node-server';
import type { HttpBindings, Http2Bindings } from '@hono/node-server';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import { brokerSender, deliveryIdFormat, dispatchGatewayConfig, verifyWorker } from './dispatch-config.ts';
import type { GatewayConfig } from './dispatch-config.ts';
import { acceptResult, claim, releasePayload } from './dispatch/leases.ts';
import type { DeliveryGrant, DeliveryPermit } from './engine-types.ts';
import { readJson, RequestError } from './http/request.ts';
import { listenAddress } from './production-health.ts';
import { isReceiptId, maxResendRetryAfterMs, minResendRetryAfterMs } from './resend-delivery.ts';

type DispatchEnvironment = {
  Bindings: HttpBindings | Http2Bindings;
  Variables: { worker: string; input: Record<string, unknown> };
};

const leaseSchema = z.object({ id: z.string().regex(deliveryIdFormat), lease: z.string().regex(deliveryIdFormat) });
const resultSchema = z.discriminatedUnion('outcome', [
  leaseSchema.extend({
    outcome: z.literal('accepted'), receipt: z.string().refine(isReceiptId), retryAfterMs: z.undefined().optional(),
  }),
  leaseSchema.extend({
    outcome: z.literal('throttled'), receipt: z.undefined().optional(),
    retryAfterMs: z.int().min(minResendRetryAfterMs).max(maxResendRetryAfterMs),
  }),
  leaseSchema.extend({
    outcome: z.enum(['retry', 'failed', 'not-started']), receipt: z.undefined().optional(), retryAfterMs: z.undefined().optional(),
  }),
]);

function gatewayResponse(status: number, data?: DeliveryGrant | DeliveryPermit) {
  return new Response(data === undefined ? null : JSON.stringify(data), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function dispatchServer(config: GatewayConfig | null = dispatchGatewayConfig()) {
  if (!config || !brokerSender())
    throw new Error('Zentrale Versandfreigabe und Worker-Schlüssel konfigurieren.');
  const app = new Hono<DispatchEnvironment>({
    // These private endpoints match the original request target, including an empty query suffix.
    getPath: (_request, options) => options?.env?.incoming.url ?? '',
  });
  app.notFound(() => gatewayResponse(404));
  app.onError(() => gatewayResponse(500));

  const verifiedRequest = createMiddleware<DispatchEnvironment>(async (c, next) => {
    const headers = c.env.incoming.headers;
    const worker = headers['x-dispatch-worker'];
    if (!verifyWorker(config, worker, headers.authorization)) return gatewayResponse(401);
    if (headers['content-type'] !== 'application/json') return gatewayResponse(415);
    try {
      c.set('input', await readJson(c, 1600));
    } catch (error) {
      // Malformed and oversized bodies both use the established empty 400 response.
      if (error instanceof RequestError) return gatewayResponse(400);
      throw error;
    }
    c.set('worker', worker);
    return next();
  });

  app.all('/healthz', (c) => c.req.method === 'GET' || c.req.method === 'HEAD'
    ? c.body(null, 204, { 'Cache-Control': 'no-store' })
    : c.body(null, 405, { 'Cache-Control': 'no-store', Allow: 'GET, HEAD' }));
  app.post('/claim', verifiedRequest, (c) => {
    if (c.var.input.providerKey !== config.providerKey) return gatewayResponse(403);
    const granted = claim(c.var.worker, config.providerKey);
    return granted ? gatewayResponse(200, granted) : gatewayResponse(204);
  });
  app.post('/permit', verifiedRequest, (c) => {
    if (c.var.input.providerKey !== config.providerKey) return gatewayResponse(403);
    const lease = leaseSchema.safeParse(c.var.input);
    if (!lease.success) return gatewayResponse(400);
    const permit = releasePayload(c.var.worker, lease.data, config.providerKey);
    return permit ? gatewayResponse(200, permit) : gatewayResponse(409);
  });
  app.post('/result', verifiedRequest, (c) => {
    const result = resultSchema.safeParse(c.var.input);
    return gatewayResponse(result.success ? acceptResult(c.var.worker, result.data) : 400);
  });
  app.on('ALL', ['/claim', '/permit', '/result'], () => gatewayResponse(405));

  return createServer(getRequestListener(app.fetch, {
    hostname: 'localhost',
    overrideGlobalObjects: false,
    errorHandler: (error) => gatewayResponse(error instanceof AdapterRequestError ? 404 : 500),
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PRIVACY_DISPATCH_PORT || 4389);
  dispatchServer().listen(port, listenAddress(), () =>
    console.log('Interne Schnittstelle für den Broker-Versand bereit.'),
  );
}
