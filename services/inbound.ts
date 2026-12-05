import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, log, now, setStatus, transaction, unseal } from './store.ts';
import { problem } from './flow.ts';
import { recordMailEvidence } from './broker-mail-evidence.ts';
import { brokerDeliveryTag, isReceiptId } from './resend-delivery.ts';
import { acceptDelivery } from './delivery.ts';
import { deliveryIdFormat } from './dispatch-config.ts';
import { terminalOutcomes } from './case-outcomes.ts';
import { enqueueBrokerReply } from './broker-reply-queue.ts';
import { initialReviewDeadline } from './followup-clock.ts';

function addressedDelivery(recipients) {
  if (!Array.isArray(recipients)) return null;
  const addresses = new Set(recipients.filter((a) => typeof a === 'string').map((a) => a.trim().toLowerCase()));
  const matches = [];
  for (const address of addresses) {
    const [job] = address.split('@');
    if (!deliveryIdFormat.test(job)) continue;
    const envelope = db.prepare('SELECT payload FROM broker_delivery_envelopes WHERE job=?').get(job);
    if (envelope && unseal(envelope.payload).reply_to?.toLowerCase() === address)
      matches.push({ job, address });
  }
  return matches.length === 1 ? matches[0] : null;
}

function addressedTo(recipients, to) {
  return Array.isArray(recipients) && recipients.length === 1 &&
    typeof recipients[0] === 'string' && typeof to === 'string' &&
    recipients[0].toLowerCase() === to.toLowerCase();
}

function senderAddress(value) {
  if (typeof value !== 'string') return null;
  return (value.match(/<([^<>]+)>\s*$/)?.[1] ?? value).trim().toLowerCase();
}

// Reconcile only an exact signed reference to a frozen, potentially submitted envelope.
function reconcileReceipt(jobId, data) {
  if (typeof jobId !== 'string' || !deliveryIdFormat.test(jobId)) return null;
  const job = db.prepare(`
    SELECT j.id,j.case_id,j.mode,j.kind,j.stage,j.lease,c.space,e.payload FROM jobs j
    JOIN cases c ON c.id=j.case_id JOIN broker_delivery_envelopes e ON e.job=j.id
    WHERE j.id=? AND j.mode='live' AND j.stage IN ('leased','waiting','failed') AND j.tries>0
    AND (NOT EXISTS (SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id) OR EXISTS (
      SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id AND l.released_at IS NOT NULL))
  `).get(jobId);
  if (!job) return null;
  const payload = unseal(job.payload);
  if (!addressedTo(data.to, payload.to) || !payload.from || senderAddress(data.from) !== senderAddress(payload.from) ||
    !payload.tags?.some(({ name, value }) => name === brokerDeliveryTag && value === jobId)) return null;
  return acceptDelivery(job, data.email_id, job.stage) ? jobId : null;
}

function waitingForLegacyReceipt(recipients, at) {
  // Old envelopes retain their original idempotent payload, including the absence of a tag.
  const pending = db.prepare(`
    SELECT e.payload FROM jobs j JOIN broker_delivery_envelopes e ON e.job=j.id
    WHERE j.mode='live' AND j.stage='leased' AND j.next_at>?
  `).iterate(at);
  for (const { payload: sealed } of pending) {
    const payload = unseal(sealed);
    if (!payload.tags && (recipients === undefined || addressedTo(recipients, payload.to))) return true;
  }
  return false;
}

export function verifyEnvelope(raw, headers, secret) {
  const id = headers['svix-id'],
    time = headers['svix-timestamp'],
    sigs = headers['svix-signature'];
  if (
    typeof secret !== 'string' ||
    !secret.startsWith('whsec_') ||
    typeof id !== 'string' ||
    !/^[\w-]{1,160}$/.test(id) ||
    !/^\d{10}$/.test(time) ||
    Math.abs(Date.now() / 1000 - Number(time)) > 300 ||
    typeof sigs !== 'string'
  )
    problem('Webhook ohne gültige Signatur.', 403);
  const bytes = Buffer.from(secret.slice(6), 'base64');
  if (bytes.length < 16) problem('Webhook nicht eingerichtet.', 403);
  const mac = createHmac('sha256', bytes)
    .update(id + '.' + time + '.' + raw)
    .digest();
  const valid = sigs.split(' ').some((item) => {
    const [version, sig] = item.split(',');
    if (version !== 'v1' || !sig) return false;
    const value = Buffer.from(sig, 'base64');
    return value.length === mac.length && timingSafeEqual(value, mac);
  });
  if (!valid) problem('Webhook ohne gültige Signatur.', 403);
  return id;
}
export function providerEvent(raw, headers) {
  const token = verifyEnvelope(raw, headers, process.env.RESEND_WEBHOOK_SECRET);
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    problem('Ungültiges Ereignis.');
  }
  const supported = [
    'email.sent',
    'email.delivered',
    'email.bounced',
    'email.failed',
    'email.suppressed',
    'email.received',
  ];
  if (!event || !supported.includes(event.type)) return { ignored: true };
  const data = event.data;
  if (!data || !isReceiptId(data.email_id)) problem('E-Mail-Beleg fehlt.');
  return transaction(() => {
    const at = Date.now();
    const incoming = event.type === 'email.received';
    let jobId, answerAddress;
    if (incoming) {
      const delivery = addressedDelivery(data.to);
      if (!delivery) return { ignored: true };
      jobId = delivery.job;
      answerAddress = delivery.address;
    } else {
      jobId = db.prepare('SELECT job FROM provider_receipts WHERE receipt=?').get(data.email_id)?.job;
      const tagged = data.tags?.[brokerDeliveryTag];
      if (tagged !== undefined) {
        if (jobId && tagged !== jobId) return { ignored: true };
        jobId ??= reconcileReceipt(tagged, data);
      } else if (!jobId && waitingForLegacyReceipt(data.to, at)) {
        problem('Versandbeleg noch in Bearbeitung.', 503);
      }
    }
    const c = jobId
      ? db
          .prepare(
            "SELECT c.*,j.rowid AS job_seq,j.stage,j.kind,j.payload,j.next_at FROM jobs j JOIN cases c ON c.id=j.case_id WHERE j.id=? AND j.mode='live'",
          )
          .get(jobId)
      : null;
    if (!c) return { ignored: true };
    if (c.stage === 'leased' && c.next_at > at) problem('Versandbeleg noch in Bearbeitung.', 503);
    if (c.stage !== 'done') return { ignored: true };
    if (!incoming && data.to !== undefined && !addressedTo(data.to, unseal(c.payload).to))
      return { ignored: true };
    const latest = db
      .prepare("SELECT MAX(rowid) AS seq FROM jobs WHERE case_id=? AND kind='initial'")
      .get(c.id);
    const saved = db
      .prepare("INSERT OR IGNORE INTO callbacks(provider,token,case_id) VALUES('resend',?,?)")
      .run(token, c.id);
    if (!saved.changes) return { duplicate: true };
    const current = c.kind !== 'recipient-followup' && c.job_seq >= latest.seq && !terminalOutcomes.includes(c.status);
    if (incoming) {
      if (!enqueueBrokerReply(jobId, data.email_id, answerAddress)) return { duplicate: true };
      log(c.space, c.id, 'reply', 'Eine Antwort ist an der Falladresse eingegangen.');
    } else {
      const time = typeof event.created_at === 'string' ? Date.parse(event.created_at) : NaN;
      const occurredAt =
        Number.isFinite(time) && time <= Date.now() + 300000 ? new Date(time).toISOString() : now();
      const evidence = recordMailEvidence(jobId, event.type, data.message_id, occurredAt);
      if (evidence.delivered) {
        const note =
          c.kind === 'initial'
            ? 'Der empfangende Mailserver hat die Löschanfrage angenommen.'
            : 'Der empfangende Mailserver hat die Nachfrage angenommen.';
        if (current && c.kind === 'initial' && c.status === 'sent') {
          setStatus(c, 'delivered', note);
          db.prepare('UPDATE cases SET due=COALESCE(due,?) WHERE id=?')
            .run(initialReviewDeadline(c.space, occurredAt), c.id);
        } else log(c.space, c.id, 'delivered', note);
      } else if (evidence.failed) {
        const note = 'Der Versanddienst meldet eine fehlgeschlagene Zustellung. Postbeleg ' + data.email_id;
        if (current && !(c.kind === 'initial' && c.status === 'received')) setStatus(c, 'review', note);
        else log(c.space, c.id, 'delivery_error', note);
      }
    }
    return { accepted: true };
  });
}
