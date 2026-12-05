import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { digest, eu, matches } from './store.js';

export const drpAgent = () => process.env.PRIVACY_DRP_AGENT_ID;
const idPattern = /^[A-Z_]{1,70}$/;
const configuredActions = new Set(['deletion']);
const allowedFields = new Set(['email', 'name']);

function secureUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password && !url.hash
      ? url
      : null;
  } catch {
    return null;
  }
}

export function drpConfigured() {
  return !!(
    idPattern.test(drpAgent() || '') &&
    process.env.PRIVACY_DRP_PRIVATE_KEY &&
    process.env.PRIVACY_DRP_PARTNERS
  );
}

export function drpTarget(broker, country) {
  if (!drpConfigured() || !broker || !matches(broker, country)) return null;
  let definition, key;
  try {
    definition = JSON.parse(process.env.PRIVACY_DRP_PARTNERS);
    key = createPrivateKey(process.env.PRIVACY_DRP_PRIVATE_KEY);
  } catch {
    return null;
  }
  if (!definition || typeof definition !== 'object' || key.asymmetricKeyType !== 'ed25519') return null;
  if (!Object.hasOwn(definition, broker.id)) return null;
  const config = definition[broker.id];
  if (
    !config?.business ||
    !idPattern.test(config.business) ||
    !configuredActions.has(config.action) ||
    !Array.isArray(config.countries) ||
    !config.countries.includes(country) ||
    !Array.isArray(config.fields) ||
    !config.fields.includes('email') ||
    !config.fields.every((f) => allowedFields.has(f)) ||
    !(country === 'US-CA' ? config.regime === 'ccpa' : eu.includes(country) && config.regime === 'voluntary')
  )
    return null;
  const base = secureUrl(config.base);
  if (!base || base.search) return null;
  const origins = config.verificationOrigins ?? [];
  if (!Array.isArray(origins) || !origins.every((value) => secureUrl(value)?.origin === value)) return null;
  const fields = [...new Set(config.fields)].sort();
  const target = {
    base: base.href.replace(/\/$/, ''),
    agent: drpAgent(),
    business: config.business,
    action: config.action,
    regime: config.regime,
    fields,
    country,
    origins: [...origins].sort(),
    publicKey: createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64'),
  };
  const pairing = digest(JSON.stringify([target.base, target.agent, target.business, target.publicKey]));
  return { ...target, key, pairing, fingerprint: digest(JSON.stringify(target)) };
}

export function signedBody(value, key) {
  const payload = Buffer.from(JSON.stringify(value), 'utf8');
  return Buffer.concat([sign(null, payload, key), payload]).toString('base64');
}

function envelope(target, at) {
  return {
    'agent-id': target.agent,
    'business-id': target.business,
    'drp.version': '1.0',
    'issued-at': new Date(at - 1000).toISOString(),
    'expires-at': new Date(at + 5 * 60000).toISOString(),
  };
}

async function request(target, path, { method = 'GET', token, body } = {}) {
  const response = await fetch(target.base + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'text/plain' } : {}),
    },
    ...(body ? { body: signedBody(body, target.key) } : {}),
  });
  if (!response.ok)
    throw Object.assign(new Error('Der Partner meldet HTTP ' + response.status + '.'), {
      status: response.status,
    });
  const bodyReader = response.body?.getReader();
  if (!bodyReader) throw new Error('Der Partner hat keine Antwort geliefert.');
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await bodyReader.read();
      if (done) break;
      size += value.length;
      if (size > 24000) throw new Error('Die Antwort des Partners überschreitet das Größenlimit.');
      chunks.push(Buffer.from(value));
    }
  } finally {
    await bodyReader.cancel().catch(() => {});
    bodyReader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function registerPair(target) {
  const result = await request(target, '/v1/agent/' + target.agent, {
    method: 'POST',
    body: envelope(target, Date.now()),
  });
  if (
    result?.['agent-id'] !== target.agent ||
    typeof result.token !== 'string' ||
    !/^[\x21-\x7e]{1,4096}$/.test(result.token)
  )
    throw new Error('Der Partner hat keine gültige Transportfreigabe geliefert.');
  return result.token;
}

export function startRemote(target, token, id, profile) {
  const identity = Object.fromEntries(target.fields.map((field) => [field, profile[field]]));
  return request(target, '/v1/data-rights-request', {
    method: 'POST',
    token,
    body: {
      ...envelope(target, Date.now()),
      'agent-request-id': id,
      exercise: target.action,
      ...(target.regime === 'ccpa' ? { regime: 'ccpa' } : {}),
      ...identity,
      email_verified: true,
    },
  });
}
const remotePattern = /^[A-Za-z0-9._~-]{1,140}$/;
const deniedReasons = new Set([
  'suspected_fraud',
  'insuf_verification',
  'no_match',
  'claim_not_covered',
  'outside_jurisdiction',
  'too_many_requests',
  'other',
]);
const timestamp = (value) => (typeof value === 'string' ? Date.parse(value) : NaN);
export function pollRemote(target, token, id) {
  return request(target, '/v1/data-rights-request/' + encodeURIComponent(id), { token });
}
export function revokeRemote(target, token, id) {
  return request(target, '/v1/data-rights-request/' + encodeURIComponent(id), {
    method: 'DELETE',
    token,
    body: { reason: 'The data subject withdrew the request.' },
  });
}

export function readRemoteStatus(response, localId, target, expectedId, at = Date.now()) {
  if (
    !response ||
    typeof response.request_id !== 'string' ||
    !remotePattern.test(response.request_id) ||
    ['.', '..'].includes(response.request_id) ||
    response.agent_request_id !== localId ||
    (expectedId && expectedId !== response.request_id) ||
    !['open', 'in_progress', 'fulfilled', 'revoked', 'denied', 'expired'].includes(response.status)
  )
    throw new Error('Der Partnerbeleg passt nicht zum aktuellen Antrag.');
  const reason =
    response.status === 'denied'
      ? deniedReasons.has(response.reason)
        ? response.reason
        : 'other'
      : response.status === 'in_progress' && response.reason === 'need_user_verification'
        ? response.reason
        : null;
  const verification = secureUrl(response.user_verification_url);
  const expires = timestamp(response.expires_at);
  let link = null;
  if (
    reason === 'need_user_verification' &&
    (!Number.isFinite(expires) || expires > at) &&
    verification &&
    target.origins.includes(verification.origin)
  ) {
    verification.searchParams.set('request_id', response.request_id);
    const returnUrl = secureUrl(process.env.PRIVACY_DRP_RETURN_URL);
    if (returnUrl) {
      verification.searchParams.set('redirect_to', returnUrl.href);
      link = verification.href;
    }
  }
  return {
    id: response.request_id,
    status: response.status,
    reason,
    link,
    expires: Number.isFinite(expires) ? expires : null,
    received: timestamp(response.received_at),
    expected: timestamp(response.expected_by),
  };
}
