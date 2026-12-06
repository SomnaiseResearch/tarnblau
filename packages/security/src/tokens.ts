import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * Bearer secrets that nobody chooses (sessions, verification links, reply tokens) carry 256 bits from the CSPRNG and
 * are stored as SHA-256 digests. A slow hash would add no strength to a random 256-bit value and would run on every
 * request; the digest only ensures that a database copy does not contain usable tokens.
 */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** SHA-256 digest of a token, hex encoded, for storage and lookup. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** A numeric one-time code with a uniform distribution (no modulo bias). */
export function randomDigits(length: number): string {
  if (!Number.isInteger(length) || length < 4 || length > 12) throw new RangeError('code length must be 4 to 12');
  let code = '';
  for (let i = 0; i < length; i++) code += String(randomInt(10));
  return code;
}

/** Lower-case token for e-mail local parts: base32 alphabet without padding, 20 characters for 100 bits. */
export function randomMailToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  const bytes = randomBytes(20);
  let out = '';
  for (const byte of bytes) out += alphabet[byte & 31];
  return out;
}

/** Constant-time comparison of two strings of possibly different length. */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = createHash('sha256').update(a, 'utf8').digest();
  const right = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(left, right) && a.length === b.length;
}
