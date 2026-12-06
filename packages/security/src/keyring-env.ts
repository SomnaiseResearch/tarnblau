import { readFileSync } from 'node:fs';
import { CryptoError, KEY_BYTES, KeyRing } from './envelope.ts';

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

function readSecret(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const file = env[`${name}_FILE`]?.trim();
  if (file) return readFileSync(file, 'utf8').trim();
  return env[name]?.trim() || undefined;
}

function decodeKey(name: string, value: string): Uint8Array {
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.byteLength !== KEY_BYTES || bytes.toString('base64url') !== value.replace(/=+$/, '')) {
    throw new CryptoError(`${name} must be ${KEY_BYTES} random bytes in base64url`);
  }
  return bytes;
}
