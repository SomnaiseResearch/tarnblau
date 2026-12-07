import { readFileSync } from 'node:fs';
import { type KeyCustodian, LocalCustodian, RemoteCustodian } from './custodian.ts';
import { BlindIndex, CryptoError, KEY_BYTES, KeyRing } from './envelope.ts';

/**
 * Loads the deployment key ring from the environment.
 *
 * - `FM_MASTER_KEYS` (or `FM_MASTER_KEYS_FILE`): JSON object of key id to base64url key, for example
 *   `{"k2026a":"..."}`. Several keys allow rotation: new DEKs use the active key, old ones stay readable.
 * - `FM_MASTER_KEY_ID`: the active key id.
 * - `FM_INDEX_KEY` (or `FM_INDEX_KEY_FILE`): base64url secret for blind indexes.
 *
 * `npm run keys --workspace @forget-me/security` prints a fresh set.
 */
export function keyRingFromEnv(env: NodeJS.ProcessEnv = process.env): KeyRing {
  const keysJson = readSecret(env, 'FM_MASTER_KEYS');
  const indexKey = readSecret(env, 'FM_INDEX_KEY');
  const activeKeyId = env.FM_MASTER_KEY_ID?.trim();
  if (!keysJson || !indexKey || !activeKeyId) {
    throw new CryptoError(
      'FM_MASTER_KEYS, FM_MASTER_KEY_ID and FM_INDEX_KEY must be set (run `npm run keys --workspace @forget-me/security`)',
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(keysJson);
  } catch {
    throw new CryptoError('FM_MASTER_KEYS is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CryptoError('FM_MASTER_KEYS must be a JSON object of key id to base64url key');
  }
  const keys: Record<string, Uint8Array> = {};
  for (const [id, value] of Object.entries(parsed)) {
    if (typeof value !== 'string') throw new CryptoError(`FM_MASTER_KEYS.${id} must be a string`);
    keys[id] = decodeKey(`FM_MASTER_KEYS.${id}`, value);
  }
  return new KeyRing({ keys, activeKeyId, indexKey: decodeKey('FM_INDEX_KEY', indexKey) });
}

/** What a service needs for its vault: a custodian for data keys and the blind index secret. */
export interface ServiceKeys {
  custodian: KeyCustodian;
  index: BlindIndex;
}

/**
 * Keys of a service. With `FM_VAULT_URL` (and `FM_VAULT_TOKEN` or `FM_VAULT_TOKEN_FILE`) the vault service holds
 * the key encryption keys and this process must not have them; otherwise the KEKs are loaded locally from
 * `FM_MASTER_KEYS`. The blind index secret `FM_INDEX_KEY` is always local.
 */
export function serviceKeysFromEnv(env: NodeJS.ProcessEnv = process.env): ServiceKeys {
  const url = env.FM_VAULT_URL?.trim();
  if (!url) {
    const ring = keyRingFromEnv(env);
    return { custodian: new LocalCustodian(ring), index: ring.index };
  }
  if (readSecret(env, 'FM_MASTER_KEYS')) {
    throw new CryptoError('FM_MASTER_KEYS must not be set when FM_VAULT_URL is used: only the vault holds them');
  }
  const token = readSecret(env, 'FM_VAULT_TOKEN');
  if (!token || token.length < 32) throw new CryptoError('FM_VAULT_TOKEN must be set to at least 32 characters');
  const indexKey = readSecret(env, 'FM_INDEX_KEY');
  if (!indexKey) throw new CryptoError('FM_INDEX_KEY must be set');
  return {
    custodian: new RemoteCustodian({ url, token }),
    index: new BlindIndex(decodeKey('FM_INDEX_KEY', indexKey)),
  };
}

function readSecret(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const file = env[`${name}_FILE`]?.trim();
  if (file) return readFileSync(file, 'utf8').trim();
  return env[name]?.trim() || undefined;
}

function decodeKey(name: string, value: string): Uint8Array {
  const bytes = Buffer.from(value, 'base64url');
  let end = value.length;
  while (end > 0 && value[end - 1] === '=') end--;
  if (bytes.byteLength !== KEY_BYTES || bytes.toString('base64url') !== value.slice(0, end)) {
    throw new CryptoError(`${name} must be ${KEY_BYTES} random bytes in base64url`);
  }
  return bytes;
}
