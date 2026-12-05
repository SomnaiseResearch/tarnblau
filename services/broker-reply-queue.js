import { randomUUID } from 'node:crypto';
import { db, now, privateIndex, seal } from './store.js';

// Associate a response with the request round it actually answers.
export const latestMailRound = "(SELECT MAX(i.rowid) FROM jobs i WHERE i.case_id=c.id AND i.kind='initial')";
export const pendingMailReply = `EXISTS (
  SELECT 1 FROM jobs rj JOIN broker_replies r ON r.job=rj.id
  WHERE rj.case_id=c.id AND rj.kind<>'recipient-followup' AND rj.rowid>=${latestMailRound} AND r.stage<>'closed'
)`;

export function matchesCurrentDelivery(caseId, deliveryId) {
  return typeof deliveryId === 'string' && !!db.prepare(`
    SELECT 1 FROM jobs j JOIN cases c ON c.id=j.case_id JOIN provider_receipts p ON p.job=j.id
    WHERE c.id=? AND j.id=? AND j.stage='done' AND j.mode='live' AND j.kind IN ('initial','followup')
      AND j.rowid>=${latestMailRound}
  `).get(caseId, deliveryId);
}

export const isBrokerReplyId = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/.test(id);
export function enqueueBrokerReply(job, receipt, address) {
  if (!isBrokerReplyId(receipt)) return false;
  return !!db.prepare(`
    INSERT INTO broker_replies(id,receipt_key,job,receipt,received_at) VALUES(?,?,?,?,?)
    ON CONFLICT(receipt_key) DO NOTHING
  `).run(randomUUID(), privateIndex('resend-inbound', receipt), job, seal({ receipt, address }), now())
    .changes;
}
