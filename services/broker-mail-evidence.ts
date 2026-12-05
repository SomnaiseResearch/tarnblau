import { db, seal, unseal } from './store.ts';

function messageId(value: unknown): string | null {
  return typeof value === 'string' &&
    value.length <= 254 &&
    /^<[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+>$/.test(value)
    ? value
    : null;
}

// Called only for an authenticated outbound-provider callback matched to a known receipt.
export function recordMailEvidence(job: string, type: string, rawMessageId: unknown, occurredAt: string) {
  const prior = db.prepare('SELECT delivered_at,failed_at FROM broker_mail_evidence WHERE job=?').get(job);
  const id = messageId(rawMessageId);
  const delivered = type === 'email.delivered' ? occurredAt : null;
  const failed = ['email.bounced', 'email.failed', 'email.suppressed'].includes(type) ? occurredAt : null;
  db.prepare(
    `
    INSERT INTO broker_mail_evidence(job,message_id,delivered_at,failed_at) VALUES(?,?,?,?)
    ON CONFLICT(job) DO UPDATE SET
      message_id=COALESCE(broker_mail_evidence.message_id,excluded.message_id),
      delivered_at=COALESCE(broker_mail_evidence.delivered_at,excluded.delivered_at),
      failed_at=COALESCE(broker_mail_evidence.failed_at,excluded.failed_at)
  `,
  ).run(job, id ? seal(id) : null, delivered, failed);
  return {
    delivered: !!delivered && !prior?.delivered_at && !prior?.failed_at,
    failed: !!failed && !prior?.failed_at,
  };
}

export function threadingHeaders(job: unknown) {
  if (typeof job !== 'string') return null;
  const stored = db.prepare('SELECT message_id FROM broker_mail_evidence WHERE job=?').get(job)?.message_id;
  const id = typeof stored === 'string' && stored ? messageId(unseal<unknown>(stored)) : null;
  return id ? { 'In-Reply-To': id, References: id } : null;
}
