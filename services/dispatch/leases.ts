import { db, digest, transaction } from '../store.ts';
import {
  acceptDelivery,
  authorizeBrokerEnvelope,
  hasDueLiveDelivery,
  leasedDelivery,
  rejectDelivery,
  reserveDelivery,
} from '../delivery.ts';
import type { DeliveryFailure, DeliveryGrant, DeliveryLease, DeliveryPermit } from '../engine-types.ts';

function permanentFailure(error: unknown): error is DeliveryFailure {
  return !!(error && typeof error === 'object' && 'permanent' in error && error.permanent);
}

export function claim(worker: string, providerKey: string): DeliveryGrant | null {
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
export function releasePayload(worker: string, { id, lease }: DeliveryLease, providerKey: string): DeliveryPermit | null {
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
type DeliveryResult = DeliveryLease & (
  | { outcome: 'accepted'; receipt: string }
  | { outcome: 'retry' | 'failed' | 'not-started' }
  | { outcome: 'throttled'; retryAfterMs: number }
);

export function acceptResult(worker: string, input: DeliveryResult) {
  const { id, lease, outcome } = input;
  const leaseHash = digest(lease);
  const evidence = outcome === 'throttled' ? input.retryAfterMs : outcome === 'accepted' ? input.receipt : null;
  const resultHash = digest(JSON.stringify([outcome, evidence]));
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
        retryAfterMs: outcome === 'throttled' ? input.retryAfterMs : undefined,
      });
    db.prepare('UPDATE broker_delivery_leases SET result_hash=? WHERE lease_hash=?').run(
      resultHash,
      leaseHash,
    );
    return 200;
  });
}
