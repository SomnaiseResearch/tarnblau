import { createHash, timingSafeEqual } from 'node:crypto';

const workerName = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/;
const workerToken = /^[A-Za-z0-9_-]{43}$/;
const fingerprint = /^[a-f0-9]{64}$/;
export const deliveryIdFormat = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const fingerprintKey = (key) => createHash('sha256').update(key).digest('hex');
export const remoteBrokerDelivery = () => process.env.PRIVACY_DISPATCH_KEYS !== undefined;

export function brokerSender() {
  const from = process.env.PRIVACY_FROM;
  const replyTo = process.env.PRIVACY_REPLY_TO;
  const inboundDomain = process.env.PRIVACY_INBOUND_DOMAIN;
  return from && (replyTo || inboundDomain) ? { from, replyTo, inboundDomain } : null;
}
export function dispatchGatewayConfig() {
  if (!remoteBrokerDelivery()) return null;
  try {
    const keys = JSON.parse(process.env.PRIVACY_DISPATCH_KEYS);
    const providerKey = process.env.PRIVACY_DISPATCH_RESEND_SHA256;
    if (!keys || typeof keys !== 'object' || Array.isArray(keys) || !fingerprint.test(providerKey ?? ''))
      return null;
    const entries = Object.entries(keys);
    if (
      !entries.length ||
      new Set(entries.map(([, key]) => key)).size !== entries.length ||
      entries.some(
        ([name, key]) => !workerName.test(name) || typeof key !== 'string' || !workerToken.test(key),
      )
    )
      return null;
    return { keys: new Map(entries), providerKey };
  } catch {
    return null;
  }
}
export function verifyWorker(config, name, authorization) {
  const expected = config.keys.get(name);
  const token =
    typeof authorization === 'string' && authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  return !!(
    expected &&
    workerToken.test(token) &&
    timingSafeEqual(Buffer.from(token), Buffer.from(expected))
  );
}
export function dispatchClientConfig() {
  const name = process.env.PRIVACY_DISPATCH_WORKER_ID;
  const token = process.env.PRIVACY_DISPATCH_WORKER_TOKEN;
  const key = process.env.RESEND_API_KEY;
  if (!workerName.test(name ?? '') || !workerToken.test(token ?? '') || !key) return null;
  try {
    const origin = new URL(process.env.PRIVACY_DISPATCH_ORIGIN);
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname);
    if (
      origin.href !== origin.origin + '/' ||
      !(origin.protocol === 'https:' || (local && origin.protocol === 'http:'))
    )
      return null;
    return { origin: origin.origin, name, token, key, providerKey: fingerprintKey(key) };
  } catch {
    return null;
  }
}
