import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, log, now, setStatus, transaction, unseal } from './store.ts';
import { problem } from './flow.ts';
import { recordMailEvidence } from './broker-mail-evidence.ts';
import { brokerDeliveryTag, isReceiptId } from './resend-delivery.ts';
import { acceptDelivery } from './delivery.ts';
import { deliveryIdFormat } from './dispatch-config.ts';
import { terminalOutcomes } from './case-outcomes.ts';
import { enqueueBrokerReply, isBrokerReplyId } from './broker-reply-queue.ts';
import { initialReviewDeadline } from './followup-clock.ts';
import type { CaseRecord, DeliveryJob } from './engine-types.ts';

const eventTypes = [
  'email.sent', 'email.delivered', 'email.bounced', 'email.failed', 'email.suppressed', 'email.received',
] as const;
type EventType = (typeof eventTypes)[number];
type EventResult = { accepted: true } | { duplicate: true } | { ignored: true };
type ReconciliationJob = Pick<DeliveryJob, 'id' | 'case_id' | 'space' | 'mode' | 'kind' | 'stage' | 'lease' | 'payload'>;
type DeliveryCase = Pick<CaseRecord, 'id' | 'space' | 'status'> &
  Pick<DeliveryJob, 'kind' | 'stage' | 'next_at' | 'payload'> & { current_round: number };

interface ProviderEvent {
  type: EventType;
  receipt: string;
  recipients: string[] | undefined;
  sender: string | undefined;
  jobTag: string | undefined;
  messageId: string | undefined;
  createdAt: string | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseProviderEvent(raw: string): ProviderEvent | null {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    problem('Ungültiges Ereignis.');
  }
  if (!isRecord(body)) return null;
  const type = eventTypes.find((eventType) => eventType === body.type);
  if (!type) return null;
  const data = body.data;
  if (!isRecord(data) || !isReceiptId(data.email_id) ||
      (type === 'email.received' && !isBrokerReplyId(data.email_id))) problem('E-Mail-Beleg fehlt.');
  const { to, from, tags, message_id: messageId } = data;
  if (to !== undefined && (!Array.isArray(to) || !to.every((recipient) => typeof recipient === 'string')))
    problem('Ungültige Empfänger im E-Mail-Beleg.');
  if (from !== undefined && typeof from !== 'string') problem('Ungültiger Absender im E-Mail-Beleg.');
  if (tags !== undefined && (!isRecord(tags) || !Object.values(tags).every((tag) => typeof tag === 'string')))
    problem('Ungültige Kennzeichnungen im E-Mail-Beleg.');
  const jobTag = tags?.[brokerDeliveryTag];
  return {
    type,
    receipt: data.email_id,
    recipients: to,
    sender: from,
    jobTag: typeof jobTag === 'string' ? jobTag : undefined,
    messageId: typeof messageId === 'string' ? messageId : undefined,
    createdAt: typeof body.created_at === 'string' ? body.created_at : undefined,
  };
}

function addressedDelivery(recipients: readonly string[] | undefined) {
  if (!recipients) return null;
  const addresses = new Set(recipients.map((address) => address.trim().toLowerCase()));
  let match: { job: string; address: string } | null = null;
  for (const address of addresses) {
    const [job] = address.split('@');
    if (!deliveryIdFormat.test(job)) continue;
    const sealed = db.prepare('SELECT payload FROM broker_delivery_envelopes WHERE job=?').get(job)?.payload;
    if (typeof sealed !== 'string') continue;
    const envelope = unseal<unknown>(sealed);
    if (!isRecord(envelope) || typeof envelope.reply_to !== 'string' || envelope.reply_to.toLowerCase() !== address)
      continue;
    if (match) return null;
    match = { job, address };
  }
  return match;
}

function addressedTo(recipients: readonly string[] | undefined, to: unknown) {
  return recipients?.length === 1 && typeof to === 'string' && recipients[0].toLowerCase() === to.toLowerCase();
}

function senderAddress(value: unknown) {
  if (typeof value !== 'string') return null;
  return (value.match(/<([^<>]+)>\s*$/)?.[1] ?? value).trim().toLowerCase();
}

// Reconcile only an exact signed reference to a frozen, potentially submitted envelope.
function reconcileReceipt(jobId: string, event: ProviderEvent) {
  if (!deliveryIdFormat.test(jobId)) return null;
  const job = db.prepare(`
    SELECT j.id,j.case_id,j.mode,j.kind,j.stage,j.lease,c.space,e.payload FROM jobs j
    JOIN cases c ON c.id=j.case_id JOIN broker_delivery_envelopes e ON e.job=j.id
    WHERE j.id=? AND j.mode='live' AND j.stage IN ('leased','waiting','failed') AND j.tries>0
    AND (NOT EXISTS (SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id) OR EXISTS (
      SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id AND l.released_at IS NOT NULL))
  `).get(jobId) as ReconciliationJob | undefined;
  if (!job) return null;
  const payload = unseal<unknown>(job.payload);
  if (!isRecord(payload) || !addressedTo(event.recipients, payload.to)) return null;
  const sender = senderAddress(event.sender);
  if (!sender || sender !== senderAddress(payload.from) || !Array.isArray(payload.tags) ||
      !payload.tags.some((tag: unknown) => isRecord(tag) && tag.name === brokerDeliveryTag && tag.value === jobId))
    return null;
  return acceptDelivery(job, event.receipt, job.stage) ? jobId : null;
}

function waitingForLegacyReceipt(recipients: readonly string[] | undefined, at: number) {
  // Old envelopes retain their original idempotent payload, including the absence of a tag.
  const pending = db.prepare(`
    SELECT e.payload FROM jobs j JOIN broker_delivery_envelopes e ON e.job=j.id
    WHERE j.mode='live' AND j.stage='leased' AND j.next_at>?
  `).iterate(at);
  for (const { payload: sealed } of pending) {
    if (typeof sealed !== 'string') continue;
    const payload = unseal<unknown>(sealed);
    if (isRecord(payload) && !payload.tags && (recipients === undefined || addressedTo(recipients, payload.to)))
      return true;
  }
  return false;
}

function outgoingDelivery(event: ProviderEvent, at: number) {
  const existing = db.prepare('SELECT job FROM provider_receipts WHERE receipt=?').get(event.receipt)?.job;
  const job = typeof existing === 'string' ? existing : null;
  if (event.jobTag !== undefined) {
    if (job && event.jobTag !== job) return null;
    return job ?? reconcileReceipt(event.jobTag, event);
  }
  if (!job && waitingForLegacyReceipt(event.recipients, at)) problem('Versandbeleg noch in Bearbeitung.', 503);
  return job;
}

export function verifyEnvelope(raw: string, headers: Readonly<Record<string, unknown>>, secret: unknown): string {
  const id = headers['svix-id'],
    time = headers['svix-timestamp'],
    sigs = headers['svix-signature'];
  if (
    typeof secret !== 'string' ||
    !secret.startsWith('whsec_') ||
    typeof id !== 'string' ||
    !/^[\w-]{1,160}$/.test(id) ||
    typeof time !== 'string' ||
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
export function providerEvent(raw: string, headers: Readonly<Record<string, unknown>>): EventResult {
  const token = verifyEnvelope(raw, headers, process.env.RESEND_WEBHOOK_SECRET);
  const event = parseProviderEvent(raw);
  if (!event) return { ignored: true };
  return transaction(() => {
    const at = Date.now();
    const incoming = event.type === 'email.received';
    const answer = incoming ? addressedDelivery(event.recipients) : null;
    const jobId = incoming ? answer?.job : outgoingDelivery(event, at);
    if (!jobId) return { ignored: true };
    const c = db.prepare(`
      SELECT c.id,c.space,c.status,j.stage,j.kind,j.payload,j.next_at,
        j.rowid>=COALESCE((SELECT MAX(rowid) FROM jobs WHERE case_id=c.id AND kind='initial'),0) AS current_round
      FROM jobs j JOIN cases c ON c.id=j.case_id WHERE j.id=? AND j.mode='live'
    `).get(jobId) as DeliveryCase | undefined;
    if (!c) return { ignored: true };
    if (c.stage === 'leased' && c.next_at > at) problem('Versandbeleg noch in Bearbeitung.', 503);
    if (c.stage !== 'done') return { ignored: true };
    if (!incoming && event.recipients !== undefined) {
      const draft = unseal<unknown>(c.payload);
      if (!isRecord(draft) || !addressedTo(event.recipients, draft.to)) return { ignored: true };
    }
    const saved = db
      .prepare("INSERT OR IGNORE INTO callbacks(provider,token,case_id) VALUES('resend',?,?)")
      .run(token, c.id);
    if (!saved.changes) return { duplicate: true };
    const current = c.kind !== 'recipient-followup' && c.current_round === 1 && !terminalOutcomes.includes(c.status);
    if (answer) {
      if (!enqueueBrokerReply(jobId, event.receipt, answer.address)) return { duplicate: true };
      log(c.space, c.id, 'reply', 'Eine Antwort ist an der Falladresse eingegangen.');
    } else {
      const time = event.createdAt ? Date.parse(event.createdAt) : NaN;
      const occurredAt =
        Number.isFinite(time) && time <= at + 300000 ? new Date(time).toISOString() : now();
      const evidence = recordMailEvidence(jobId, event.type, event.messageId, occurredAt);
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
        const note = 'Der Versanddienst meldet eine fehlgeschlagene Zustellung. Postbeleg ' + event.receipt;
        if (current && !(c.kind === 'initial' && c.status === 'received')) setStatus(c, 'review', note);
        else log(c.space, c.id, 'delivery_error', note);
      }
    }
    return { accepted: true };
  });
}
