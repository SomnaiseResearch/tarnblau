import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { z } from 'zod';
import { digest, eu, matches } from './store.ts';
import type { Broker, Profile } from './engine-types.ts';

export const drpAgent = () => process.env.PRIVACY_DRP_AGENT_ID;
const idPattern = /^[A-Z_]{1,70}$/;
const identityField = z.enum(['email', 'name']);
const partnerConfig = z.object({
  business: z.string().regex(idPattern),
  action: z.literal('deletion'),
  countries: z.array(z.string()),
  fields: z.array(identityField),
  regime: z.enum(['ccpa', 'voluntary']),
  base: z.string(),
  verificationOrigins: z.array(z.string()).nullish(),
});

export interface DrpTarget {
  base: string;
  agent: string;
  business: string;
  action: 'deletion';
  regime: 'ccpa' | 'voluntary';
  fields: z.infer<typeof identityField>[];
  country: string;
  origins: string[];
  publicKey: string;
  key: KeyObject;
  pairing: string;
  fingerprint: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function secureUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password && !url.href.includes('#')
      ? url
      : null;
  } catch {
    return null;
  }
}

function drpConfiguration() {
  const agent = drpAgent();
  const privateKey = process.env.PRIVACY_DRP_PRIVATE_KEY;
  const partners = process.env.PRIVACY_DRP_PARTNERS;
  return agent && idPattern.test(agent) && privateKey && partners ? { agent, privateKey, partners } : null;
}

export function drpConfigured(): boolean {
  return drpConfiguration() !== null;
}

export function drpTarget(broker: Pick<Broker, 'id' | 'regions'> | undefined, country: string): DrpTarget | null {
  const source = drpConfiguration();
  if (!source || !broker || !matches(broker, country)) return null;
  let definition: unknown;
  let key: KeyObject;
  try {
    definition = JSON.parse(source.partners);
    key = createPrivateKey(source.privateKey);
  } catch {
    return null;
  }
  if (!isRecord(definition) || key.asymmetricKeyType !== 'ed25519') return null;
  if (!Object.hasOwn(definition, broker.id)) return null;
  const parsed = partnerConfig.safeParse(definition[broker.id]);
  if (!parsed.success) return null;
  const config = parsed.data;
  if (!config.countries.includes(country) || !config.fields.includes('email') ||
      !(country === 'US-CA' ? config.regime === 'ccpa' : eu.includes(country) && config.regime === 'voluntary'))
    return null;
  const base = secureUrl(config.base);
  if (!base || base.href.includes('?')) return null;
  const origins = config.verificationOrigins ?? [];
  if (!origins.every((value) => secureUrl(value)?.origin === value)) return null;
  const fields = [...new Set(config.fields)].sort();
  const target = {
    base: base.href.replace(/\/$/, ''),
    agent: source.agent,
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

export function signedBody(value: Record<string, unknown>, key: KeyObject): string {
  const payload = Buffer.from(JSON.stringify(value), 'utf8');
  return Buffer.concat([sign(null, payload, key), payload]).toString('base64');
}

function envelope(target: DrpTarget, at: number) {
  return {
    'agent-id': target.agent,
    'business-id': target.business,
    'drp.version': '1.0',
    'issued-at': new Date(at - 1000).toISOString(),
    'expires-at': new Date(at + 5 * 60000).toISOString(),
  };
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  token?: string;
  body?: Record<string, unknown>;
}

async function request(target: DrpTarget, path: string, { method = 'GET', token, body }: RequestOptions = {}): Promise<unknown> {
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
  const chunks: Buffer[] = [];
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

export function isDrpToken(token: unknown): token is string {
  return typeof token === 'string' && /^[\x21-\x7e]{1,4096}$/.test(token);
}

export async function registerPair(target: DrpTarget): Promise<string> {
  const result = await request(target, '/v1/agent/' + target.agent, {
    method: 'POST',
    body: envelope(target, Date.now()),
  });
  if (
    !isRecord(result) ||
    result['agent-id'] !== target.agent ||
    !isDrpToken(result.token)
  )
    throw new Error('Der Partner hat keine gültige Transportfreigabe geliefert.');
  return result.token;
}

export function startRemote(target: DrpTarget, token: string, id: string, profile: Pick<Profile, 'name' | 'email'>) {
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
const deniedReason = z.enum([
  'suspected_fraud',
  'insuf_verification',
  'no_match',
  'claim_not_covered',
  'outside_jurisdiction',
  'too_many_requests',
  'other',
]);
const statusResponse = z.object({
  request_id: z.string().regex(remotePattern).refine((value) => value !== '.' && value !== '..'),
  agent_request_id: z.string(),
  status: z.enum(['open', 'in_progress', 'fulfilled', 'revoked', 'denied', 'expired']),
  reason: z.unknown().optional(),
  user_verification_url: z.unknown().optional(),
  expires_at: z.unknown().optional(),
  received_at: z.unknown().optional(),
  expected_by: z.unknown().optional(),
});

export interface DrpOutcome {
  id: string;
  status: z.infer<typeof statusResponse>['status'];
  reason: z.infer<typeof deniedReason> | 'need_user_verification' | null;
  link: string | null;
  expires: number | null;
  received: number;
  expected: number;
}

const timestamp = (value: unknown) => typeof value === 'string' ? Date.parse(value) : NaN;

function remotePath(id: string): string {
  if (!remotePattern.test(id) || id === '.' || id === '..')
    throw new Error('Der Partnerbeleg enthält keine gültige Vorgangsnummer.');
  return '/v1/data-rights-request/' + encodeURIComponent(id);
}

export function pollRemote(target: DrpTarget, token: string, id: string) {
  return request(target, remotePath(id), { token });
}
export function revokeRemote(target: DrpTarget, token: string, id: string) {
  return request(target, remotePath(id), {
    method: 'DELETE',
    token,
    body: { reason: 'The data subject withdrew the request.' },
  });
}

export function readRemoteStatus(
  input: unknown, localId: string, target: DrpTarget, expectedId: string | null, at = Date.now(),
): DrpOutcome {
  const parsed = statusResponse.safeParse(input);
  if (
    !parsed.success ||
    parsed.data.agent_request_id !== localId ||
    (expectedId && expectedId !== parsed.data.request_id)
  )
    throw new Error('Der Partnerbeleg passt nicht zum aktuellen Antrag.');
  const response = parsed.data;
  const reason =
    response.status === 'denied'
      ? (deniedReason.safeParse(response.reason).data ?? 'other')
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
