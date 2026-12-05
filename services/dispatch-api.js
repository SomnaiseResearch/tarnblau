import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { db, digest, transaction } from './store.js';
import {
  acceptDelivery,
  authorizeBrokerEnvelope,
  hasDueLiveDelivery,
  leasedDelivery,
  rejectDelivery,
  reserveDelivery,
} from './delivery.js';
import { brokerSender, deliveryIdFormat, dispatchGatewayConfig, verifyWorker } from './dispatch-config.js';
import { isReceiptId, maxResendRetryAfterMs, minResendRetryAfterMs } from './resend-delivery.js';
import { listenAddress, serveHealth } from './production-health.js';

function claim(worker, providerKey) {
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
      if (!error.permanent) throw error;
      rejectDelivery(job, error, at);
      return null;
    }
  });
}
const leaseIdsValid = (id, lease) =>
  typeof id === 'string' &&
  typeof lease === 'string' &&
  deliveryIdFormat.test(id) &&
  deliveryIdFormat.test(lease);
function releasePayload(worker, { id, lease }, providerKey) {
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
      if (!error.permanent) throw error;
      // A worker that already received the payload can still report its delivery result.
      if (entry.released_at !== null) return null;
      rejectDelivery(attempt, error, at);
      return null;
    }
  });
}
function acceptResult(worker, input) {
  const { id, lease, outcome, retryAfterMs } = input;
  const throttled = outcome === 'throttled';
  if (
    !leaseIdsValid(id, lease) ||
    !['accepted', 'retry', 'failed', 'not-started', 'throttled'].includes(outcome) ||
    (outcome === 'accepted' ? !isReceiptId(input.receipt) : input.receipt !== undefined) ||
    (throttled
      ? !Number.isSafeInteger(retryAfterMs) || retryAfterMs < minResendRetryAfterMs || retryAfterMs > maxResendRetryAfterMs
      : retryAfterMs !== undefined)
  )
    return 400;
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
        if (!error.permanent) throw error;
        rejectDelivery(attempt, error);
      }
    } else
      rejectDelivery(attempt, {
        permanent: outcome === 'failed',
        waitForConnection: outcome === 'not-started',
        retryAfterMs,
      });
    db.prepare('UPDATE broker_delivery_leases SET result_hash=? WHERE lease_hash=?').run(
      resultHash,
      leaseHash,
    );
    return 200;
  });
}
async function readInput(req) {
  const chunks = [];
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
export function dispatchServer(config = dispatchGatewayConfig()) {
  if (!config || !brokerSender())
    throw new Error('Zentrale Versandfreigabe und Worker-Schlüssel konfigurieren.');
  return createServer(async (req, res) => {
    if (serveHealth(req, res)) return;
    const json = (status, data) =>
      res
        .writeHead(status, {
          'Cache-Control': 'no-store',
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        })
        .end(data === undefined ? undefined : JSON.stringify(data));
    try {
      if (!['/claim', '/permit', '/result'].includes(req.url)) return json(404);
      if (req.method !== 'POST') return json(405);
      const worker = req.headers['x-dispatch-worker'];
      if (!verifyWorker(config, worker, req.headers.authorization)) return json(401);
      if (req.headers['content-type'] !== 'application/json') return json(415);
      const input = await readInput(req);
      if (!input) return json(400);
      if (req.url === '/result') return json(acceptResult(worker, input));
      if (input.providerKey !== config.providerKey) return json(403);
      if (req.url === '/permit') {
        if (!leaseIdsValid(input.id, input.lease)) return json(400);
        const grant = releasePayload(worker, input, config.providerKey);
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
