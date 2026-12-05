import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { deliveryIdFormat, dispatchClientConfig } from './dispatch-config.ts';
import { sendBrokerMail } from './resend-delivery.ts';
import { isRecord } from './validation.ts';
import type { BrokerWorkerConfig } from './dispatch-config.ts';
import type { DeliveryFailure, DeliveryGrant, DeliveryResult } from './engine-types.ts';
import type { BrokerMailPayload } from './resend-delivery.ts';

const mailFields = new Set(['to', 'from', 'subject', 'text', 'reply_to', 'headers', 'attachments', 'tags']);
const threadingFields = new Set(['in-reply-to', 'references']);
const singleMailbox = /^[^\s\x00-\x1f\x7f,;<>@]+@[^\s\x00-\x1f\x7f,;<>@]+$/;

function isBrokerMail(value: unknown): value is BrokerMailPayload {
  if (!isRecord(value) || !Object.keys(value).every(key => mailFields.has(key))) return false;
  const { to, from, subject, text, reply_to, headers, attachments, tags } = value;
  return typeof to === 'string' && singleMailbox.test(to) &&
    typeof from === 'string' && from.length > 0 && typeof subject === 'string' && typeof text === 'string' &&
    (reply_to === undefined || (typeof reply_to === 'string' && singleMailbox.test(reply_to))) &&
    (headers === undefined || (isRecord(headers) && Object.entries(headers).every(([key, header]) =>
      threadingFields.has(key.toLowerCase()) && typeof header === 'string' && !/[\r\n]/.test(header)))) &&
    (attachments === undefined || (Array.isArray(attachments) && attachments.every((part: unknown) =>
      isRecord(part) && Object.keys(part).length === 2 &&
      typeof part.filename === 'string' && typeof part.content === 'string'))) &&
    (tags === undefined || (Array.isArray(tags) && tags.every((tag: unknown) =>
      isRecord(tag) && Object.keys(tag).length === 2 && typeof tag.name === 'string' && typeof tag.value === 'string')));
}

function gateway(config: BrokerWorkerConfig, path: '/claim' | '/permit' | '/result', input: object) {
  return fetch(config.origin + path, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + config.token,
      'X-Dispatch-Worker': config.name,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
    body: JSON.stringify(input),
  });
}
async function send(config: BrokerWorkerConfig, grant: DeliveryGrant): Promise<DeliveryResult> {
  if (Date.now() >= grant.sendBefore) return { outcome: 'not-started' };
  const released = await gateway(config, '/permit', {
    id: grant.id,
    lease: grant.lease,
    providerKey: config.providerKey,
  });
  if (released.status === 409) return { outcome: 'not-started' };
  if (!released.ok) throw new Error('Zentrale Versandfreigabe fehlgeschlagen.');
  const permit: unknown = await released.json();
  if (!isRecord(permit) || typeof permit.sendBefore !== 'number' || !Number.isFinite(permit.sendBefore) ||
    !isBrokerMail(permit.payload))
    throw new Error('Die Versandfreigabe ist unvollständig.');
  if (Date.now() >= Math.min(grant.sendBefore, permit.sendBefore)) return { outcome: 'not-started' };
  try {
    // Keep an approved envelope intact, including field order, when Resend sees the same idempotency key again.
    const receipt = await sendBrokerMail(permit.payload, grant.id, config.key);
    return receipt ? { outcome: 'accepted', receipt: receipt.id } : { outcome: 'retry' };
  } catch (error) {
    const failure: DeliveryFailure = error && typeof error === 'object' ? error : {};
    if (failure.retryAfterMs !== undefined) return { outcome: 'throttled', retryAfterMs: failure.retryAfterMs };
    return { outcome: failure.permanent ? 'failed' : 'retry' };
  }
}
export async function brokerDeliveryTick(config: BrokerWorkerConfig) {
  const response = await gateway(config, '/claim', { providerKey: config.providerKey });
  if (response.status === 204) return false;
  if (!response.ok) throw new Error('Broker-Worker erhält keine Versandfreigabe.');
  const grant: unknown = await response.json();
  if (
    !isRecord(grant) || typeof grant.id !== 'string' || !deliveryIdFormat.test(grant.id) ||
    typeof grant.lease !== 'string' || !deliveryIdFormat.test(grant.lease) ||
    typeof grant.sendBefore !== 'number' ||
    !Number.isFinite(grant.sendBefore)
  )
    throw new Error('Die Versandfreigabe ist unvollständig.');
  const { id, lease, sendBefore } = grant;
  const result = { id, lease, ...(await send(config, { id, lease, sendBefore })) };
  // Retry transmitting the receipt itself while the appointment is still likely to be current.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const settled = await gateway(config, '/result', result);
      if (settled.ok || settled.status === 409) return true;
      if (settled.status < 500) break;
    } catch {}
  }
  throw new Error('Versandbeleg konnte nicht zentral gespeichert werden.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = dispatchClientConfig();
  if (!config)
    throw new Error('Broker-Worker: HTTPS-Herkunft, Worker-Schlüssel und Resend-Zugang konfigurieren.');
  console.log('Broker-Worker bereit.');
  let failing = false;
  for (;;) {
    try {
      await brokerDeliveryTick(config);
      if (failing) console.log('Broker-Worker verarbeitet Aufträge wieder.');
      failing = false;
    } catch {
      if (!failing) console.error('Broker-Worker wartet auf die zentrale Versandfreigabe oder Belegannahme.');
      failing = true;
    }
    await delay(failing ? 5000 : 1200);
  }
}
