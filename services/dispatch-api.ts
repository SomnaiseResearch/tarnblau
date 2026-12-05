import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { pathToFileURL } from 'node:url';
import { db, digest, transaction } from './store.ts';
import {
  acceptDelivery,
  authorizeBrokerEnvelope,
  hasDueLiveDelivery,
  leasedDelivery,
  rejectDelivery,
  reserveDelivery,
} from './delivery.ts';
import { brokerSender, deliveryIdFormat, dispatchGatewayConfig, verifyWorker } from './dispatch-config.ts';
import type { GatewayConfig } from './dispatch-config.ts';
import type { DeliveryFailure, DeliveryGrant, DeliveryLease, DeliveryPermit } from './engine-types.ts';
import { isReceiptId, maxResendRetryAfterMs, minResendRetryAfterMs } from './resend-delivery.ts';
import { listenAddress, serveHealth } from './production-health.ts';

function permanentFailure(error: unknown): error is DeliveryFailure {
  return !!(error && typeof error === 'object' && 'permanent' in error && error.permanent);
}

function claim(worker: string, providerKey: string): DeliveryGrant | null {
  // Avoid a write lock on idle polls. A positive read is checked again inside the reservation transaction.
  if (!hasDueLiveDelivery()) return null;
  return transaction(() => {
    const at = Date.now();
    const job = reserveDelivery(['live'], at);
    if (!job) return null;
    try {
      const grant = authorizeBrokerEnvelope(job, providerKey, at, true);
      if (!grant) {
        rejectDelivery(job, { waitForConnection: true }, at);
        return null;
      }
      db.prepare('INSERT INTO broker_delivery_leases(lease_hash,job,worker) VALUES(?,?,?)').run(
        digest(job.lease),
        job.id,
        worker,
      );
      return { id: job.id, lease: job.lease, sendBefore: grant.sendBefore };
    } catch (error) {
      if (!permanentFailure(error)) throw error;
      rejectDelivery(job, error, at);
      return null;
    }
  });
}
function readLease({ id, lease }: Record<string, unknown>): DeliveryLease | null {
  return typeof id === 'string' && typeof lease === 'string' && deliveryIdFormat.test(id) && deliveryIdFormat.test(lease)
    ? { id, lease } : null;
}
function releasePayload(worker: string, { id, lease }: DeliveryLease, providerKey: string): DeliveryPermit | null {
  const leaseHash = digest(lease);
  return transaction(() => {
    const entry = db
      .prepare('SELECT worker,result_hash,released_at FROM broker_delivery_leases WHERE lease_hash=? AND job=?')
      .get(leaseHash, id);
    if (!entry || entry.worker !== worker || entry.result_hash) return null;
    const job = leasedDelivery(id, lease);
    if (!job || job.mode !== 'live') return null;
    const at = Date.now();
    const deadline = job.next_at - 48000;
    if (at >= deadline) return null;
    const attempt = { ...job, tries: job.tries - 1, leaseUntil: job.next_at };
    try {
      const grant = authorizeBrokerEnvelope(attempt, providerKey, at, true);
      if (!grant) return null;
      db.prepare(
        'UPDATE broker_delivery_leases SET released_at=COALESCE(released_at,?) WHERE lease_hash=?',
      ).run(at, leaseHash);
      return { payload: grant.payload, sendBefore: Math.min(deadline, grant.sendBefore) };
    } catch (error) {
      if (!permanentFailure(error)) throw error;
      // A worker that already received the payload can still report its delivery result.
      if (entry.released_at !== null) return null;
      rejectDelivery(attempt, error, at);
      return null;
    }
  });
}
function acceptResult(worker: string, input: Record<string, unknown>) {
  const reference = readLease(input);
  const { outcome, retryAfterMs } = input;
  const throttled = outcome === 'throttled';
  if (
    !reference ||
    typeof outcome !== 'string' || !['accepted', 'retry', 'failed', 'not-started', 'throttled'].includes(outcome) ||
    (outcome === 'accepted' ? !isReceiptId(input.receipt) : input.receipt !== undefined) ||
    (throttled
      ? typeof retryAfterMs !== 'number' || !Number.isSafeInteger(retryAfterMs) || retryAfterMs < minResendRetryAfterMs || retryAfterMs > maxResendRetryAfterMs
      : retryAfterMs !== undefined)
  )
    return 400;
  const { id, lease } = reference;
  const leaseHash = digest(lease);
  const resultHash = digest(JSON.stringify([outcome, throttled ? retryAfterMs : input.receipt ?? null]));
  return transaction(() => {
    const entry = db
      .prepare(
        'SELECT worker,result_hash,released_at FROM broker_delivery_leases WHERE lease_hash=? AND job=?',
      )
      .get(leaseHash, id);
    if (!entry || entry.worker !== worker) return 409;
    if (entry.result_hash) return entry.result_hash === resultHash ? 200 : 409;
    if (outcome !== 'not-started' && !entry.released_at) return 409;
    const job = leasedDelivery(id, lease);
    if (!job || job.mode !== 'live') return 409;
    const attempt = { ...job, tries: job.tries - 1 };
    if (outcome === 'accepted') {
      try {
        if (!acceptDelivery(attempt, input.receipt)) return 409;
      } catch (error) {
        if (!permanentFailure(error)) throw error;
        rejectDelivery(attempt, error);
      }
    } else
      rejectDelivery(attempt, {
        permanent: outcome === 'failed',
        waitForConnection: outcome === 'not-started',
        retryAfterMs: typeof retryAfterMs === 'number' ? retryAfterMs : undefined,
      });
    db.prepare('UPDATE broker_delivery_leases SET result_hash=? WHERE lease_hash=?').run(
      resultHash,
      leaseHash,
    );
    return 200;
  });
}
async function readInput(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 1600) return null;
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
export function dispatchServer(config: GatewayConfig | null = dispatchGatewayConfig()) {
  if (!config || !brokerSender())
    throw new Error('Zentrale Versandfreigabe und Worker-Schlüssel konfigurieren.');
  return createServer(async (req, res) => {
    if (serveHealth(req, res)) return;
    const json = (status: number, data?: unknown) =>
      res
        .writeHead(status, {
          'Cache-Control': 'no-store',
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        })
        .end(data === undefined ? undefined : JSON.stringify(data));
    try {
      if (!req.url || !['/claim', '/permit', '/result'].includes(req.url)) return json(404);
      if (req.method !== 'POST') return json(405);
      const worker = req.headers['x-dispatch-worker'];
      if (!verifyWorker(config, worker, req.headers.authorization)) return json(401);
      if (req.headers['content-type'] !== 'application/json') return json(415);
      const input = await readInput(req);
      if (!input) return json(400);
      if (req.url === '/result') return json(acceptResult(worker, input));
      if (input.providerKey !== config.providerKey) return json(403);
      if (req.url === '/permit') {
        const lease = readLease(input);
        if (!lease) return json(400);
        const grant = releasePayload(worker, lease, config.providerKey);
        return grant ? json(200, grant) : json(409);
      }
      const granted = claim(worker, config.providerKey);
      return granted ? json(200, granted) : json(204);
    } catch {
      return json(500);
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PRIVACY_DISPATCH_PORT || 4389);
  dispatchServer().listen(port, listenAddress(), () =>
    console.log('Interne Schnittstelle für den Broker-Versand bereit.'),
  );
}
