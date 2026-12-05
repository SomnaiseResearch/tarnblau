import { randomUUID } from 'node:crypto';
import { db, now, privateIndex, seal } from './store.js';

// Associate a response with the request round it actually answers.
export const latestMailRound = "(SELECT MAX(i.rowid) FROM jobs i WHERE i.case_id=c.id AND i.kind='initial')";
export const pendingMailReply = `EXISTS (
  SELECT 1 FROM jobs rj JOIN broker_replies r ON r.job=rj.id
  WHERE rj.case_id=c.id AND rj.kind<>'recipient-followup' AND rj.rowid>=${latestMailRound} AND r.stage<>'closed'
)`;

export function enqueueBrokerReply(job, receipt, address) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/.test(receipt)) return false;
  return !!db.prepare(`
    INSERT INTO broker_replies(id,receipt_key,job,receipt,received_at) VALUES(?,?,?,?,?)
    ON CONFLICT(receipt_key) DO NOTHING
  `).run(randomUUID(), privateIndex('resend-inbound', receipt), job, seal({ receipt, address }), now())
    .changes;
}
