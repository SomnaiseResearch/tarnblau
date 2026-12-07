import { randomBytes, type ScryptOptions, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Password hashing with scrypt (OWASP Password Storage Cheat Sheet, scrypt alternative to Argon2id).
 * N=2^15, r=8, p=3 needs 32 MiB per hash, one of the OWASP-equivalent parameter sets, and keeps a burst of
 * concurrent logins from exhausting memory. Stored as `scrypt$1$N,r,p$salt$hash` so the cost can be raised later.
 */
const CURRENT = { N: 2 ** 15, r: 8, p: 3 } as const;
const KEY_LENGTH = 32;
const SALT_BYTES = 16;
const MAX_MEMORY = 128 * 1024 * 1024;

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 256;

function derive(password: string, salt: Uint8Array, params: { N: number; r: number; p: number }): Promise<Buffer> {
  const options: ScryptOptions = { ...params, maxmem: MAX_MEMORY };
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/** Hashes a password for storage. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, CURRENT);
  return `scrypt$1$${CURRENT.N},${CURRENT.r},${CURRENT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

function parse(stored: string): { N: number; r: number; p: number; salt: Buffer; key: Buffer } | null {
  const parts = stored.split('$');
  if (parts.length !== 5 || parts[0] !== 'scrypt' || parts[1] !== '1') return null;
  const [N, r, p] = (parts[2] ?? '').split(',').map(Number);
  if (!N || !r || !p || !Number.isSafeInteger(N) || !Number.isSafeInteger(r) || !Number.isSafeInteger(p)) return null;
  const salt = Buffer.from(parts[3] ?? '', 'base64url');
  const key = Buffer.from(parts[4] ?? '', 'base64url');
  if (salt.byteLength !== SALT_BYTES || key.byteLength !== KEY_LENGTH) return null;
  return { N, r, p, salt, key };
}

/** Checks a password against a stored hash in constant time. Unknown formats never verify. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed || password.length > PASSWORD_MAX_LENGTH) return false;
  const key = await derive(password, parsed.salt, parsed);
  return timingSafeEqual(key, parsed.key);
}

/** True when a stored hash uses weaker parameters than the current ones. */
export function needsRehash(stored: string): boolean {
  const parsed = parse(stored);
  return !parsed || parsed.N < CURRENT.N || parsed.r < CURRENT.r || parsed.p < CURRENT.p;
}

/**
 * A hash of a random password, used to spend the same time on logins for unknown accounts as on real ones,
 * so response times do not reveal which e-mail addresses are registered.
 */
let decoy: Promise<string> | undefined;
export function decoyPasswordHash(): Promise<string> {
  decoy ??= hashPassword(randomBytes(24).toString('base64url'));
  return decoy;
}

const COMMON = new Set([
  'password123',
  'password1234',
  'passwort123',
  'passwort1234',
  'qwertz12345',
  'qwerty12345',
  'qwertyuiop',
  'qwertzuiop',
  '1234567890',
  '0123456789',
  '12345678910',
  'abcdefghij',
  'iloveyou123',
  'letmein1234',
  'welcome123',
  'willkommen1',
  'sommer2026!',
  'winter2026!',
  'tarnblau123',
  'admin12345',
]);

export type PasswordProblem = 'too-short' | 'too-long' | 'too-simple';

/**
 * Basic strength rules following NIST SP 800-63B: a minimum length, no composition rules, and a block list of
 * obvious choices. Returns null when the password is acceptable.
 */
export function passwordProblem(password: string, context: readonly string[] = []): PasswordProblem | null {
  const normalized = password.normalize('NFKC');
  if ([...normalized].length < PASSWORD_MIN_LENGTH) return 'too-short';
  if (normalized.length > PASSWORD_MAX_LENGTH) return 'too-long';
  const lower = normalized.toLowerCase();
  if (COMMON.has(lower) || new Set(lower).size <= 2) return 'too-simple';
  for (const word of context) {
    const w = word.toLowerCase().trim();
    if (w.length >= 4 && lower.includes(w)) return 'too-simple';
  }
  return null;
}
