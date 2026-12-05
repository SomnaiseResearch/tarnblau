import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, log, now, setStatus, transaction, unseal } from './store.js';
import { problem } from './flow.js';
import { recordMailEvidence } from './broker-mail-evidence.js';
import { isReceiptId } from './resend-delivery.js';
import { terminalOutcomes } from './case-outcomes.js';
import { enqueueBrokerReply } from './broker-reply-queue.js';
import { initialReviewDeadline } from './followup-clock.js';

function addressedDelivery(recipients) {
  if (!Array.isArray(recipients)) return null;
  const addresses = new Set(recipients.filter((a) => typeof a === 'string').map((a) => a.trim().toLowerCase()));
  const matches = [];
  for (const address of addresses) {
    const [job] = address.split('@');
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(job)) continue;
    const envelope = db.prepare('SELECT payload FROM broker_delivery_envelopes WHERE job=?').get(job);
    if (envelope && unseal(envelope.payload).reply_to?.toLowerCase() === address)
      matches.push({ job, address });
  }
  return matches.length === 1 ? matches[0] : null;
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
    const incoming = event.type === 'email.received';
    let jobId, answerAddress;
    if (incoming) {
      const delivery = addressedDelivery(data.to);
      if (!delivery) return { ignored: true };
      jobId = delivery.job;
      answerAddress = delivery.address;
    } else {
      jobId = db.prepare('SELECT job FROM provider_receipts WHERE receipt=?').get(data.email_id)?.job;
      // The provider may deliver its callback before the HTTP send response is committed.
      if (!jobId && db.prepare("SELECT 1 FROM jobs WHERE mode='live' AND stage='leased' LIMIT 1").get())
        problem('Versandbeleg noch in Bearbeitung.', 503);
    }
    const c = jobId
      ? db
          .prepare(
            "SELECT c.*,j.rowid AS job_seq,j.stage,j.kind,j.payload FROM jobs j JOIN cases c ON c.id=j.case_id WHERE j.id=? AND j.mode='live'",
          )
          .get(jobId)
      : null;
    if (!c) return { ignored: true };
    if (c.stage === 'leased') problem('Versandbeleg noch in Bearbeitung.', 503);
    if (c.stage !== 'done') return { ignored: true };
    if (!incoming && data.to !== undefined) {
      const { to } = unseal(c.payload);
      if (
        !Array.isArray(data.to) ||
        data.to.length !== 1 ||
        typeof data.to[0] !== 'string' ||
        data.to[0].toLowerCase() !== to.toLowerCase()
      )
        return { ignored: true };
    }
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
