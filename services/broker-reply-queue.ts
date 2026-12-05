import { randomUUID } from 'node:crypto';
import { db, now, privateIndex, seal } from './store.ts';

// A prepared single-identifier round has no current mail reference until its own draft exists.
export const latestSingleTargetOfficeTask = `(SELECT t.id FROM office_tasks t WHERE t.case_id=c.id
  AND t.kind='initial' AND t.stage<>'closed' ORDER BY t.rowid DESC LIMIT 1)`;
export const latestMailRound = `(CASE WHEN EXISTS (SELECT 1 FROM office_postal_progress q WHERE q.case_id=c.id)
  AND EXISTS (SELECT 1 FROM office_tasks t WHERE t.id=${latestSingleTargetOfficeTask}
    AND NOT EXISTS (SELECT 1 FROM office_outbox o WHERE o.task=t.id)) THEN NULL
  ELSE (SELECT MAX(i.rowid) FROM jobs i WHERE i.case_id=c.id AND i.kind='initial') END)`;
export const pendingMailReply = `EXISTS (
  SELECT 1 FROM jobs rj JOIN broker_replies r ON r.job=rj.id
  WHERE rj.case_id=c.id AND rj.kind<>'recipient-followup' AND rj.rowid>=${latestMailRound} AND r.stage<>'closed'
)`;

export function currentDirectorySubmission(caseId: string) {
  const row = db.prepare(`
    SELECT t.id,s.target,s.evidence FROM cases c
    JOIN office_tasks t ON t.id=${latestSingleTargetOfficeTask}
    JOIN office_directory_submissions s ON s.task=t.id
    WHERE c.id=? AND c.broker='dastelefonbuch' AND t.stage='submitted' AND s.submitted_at IS NOT NULL
  `).get(caseId);
  return row && typeof row.id === 'string' && typeof row.target === 'string' && typeof row.evidence === 'string'
    ? { id: row.id, target: row.target, evidence: row.evidence } : null;
}

export function matchesCurrentDelivery(caseId: unknown, deliveryId: unknown): boolean {
  return typeof caseId === 'string' && typeof deliveryId === 'string' && !!db.prepare(`
    SELECT 1 FROM jobs j JOIN cases c ON c.id=j.case_id JOIN provider_receipts p ON p.job=j.id
    WHERE c.id=? AND j.id=? AND j.stage='done' AND j.mode='live' AND j.kind IN ('initial','followup')
      AND j.rowid>=${latestMailRound}
  `).get(caseId, deliveryId);
}

export const isBrokerReplyId = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/.test(id);
export function enqueueBrokerReply(job: string, receipt: unknown, address: string): boolean {
  if (!isBrokerReplyId(receipt)) return false;
  return !!db.prepare(`
    INSERT INTO broker_replies(id,receipt_key,job,receipt,received_at) VALUES(?,?,?,?,?)
    ON CONFLICT(receipt_key) DO NOTHING
  `).run(randomUUID(), privateIndex('resend-inbound', receipt), job, seal({ receipt, address }), now())
    .changes;
}
