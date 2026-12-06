import { createHmac, randomBytes } from 'node:crypto';
import { constantTimeEqual } from './tokens.ts';

/** Time-based one-time passwords (RFC 6238, HMAC-SHA1, 30 second steps, 6 digits) for two-factor sign-in. */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

/** RFC 4648 base32 without padding. */
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Decodes RFC 4648 base32, ignoring case, spaces and padding. */
export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error('invalid base32');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new 160-bit TOTP secret in base32. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** otpauth URI for authenticator apps. */
export function totpUri(options: { secret: string; account: string; issuer: string }): string {
  const label = encodeURIComponent(`${options.issuer}:${options.account}`);
  const params = new URLSearchParams({
    secret: options.secret,
    issuer: options.issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** HOTP value for a counter (RFC 4226). */
export function hotp(secret: Uint8Array, counter: number, digits = 6): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(message).digest();
  const offset = digest[digest.length - 1]! & 15;
  const binary = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return binary.toString().padStart(digits, '0');
}

/** The TOTP time step for a moment in milliseconds. */
export function totpCounter(now = Date.now()): number {
  return Math.floor(now / 1000 / STEP_SECONDS);
}

/**
 * Verifies a TOTP code with one step of clock drift either way. Pass the last accepted counter to reject replays;
 * on success the matched counter is returned and must be stored.
 */
export function verifyTotp(
  secret: string,
  code: string,
  options: { now?: number; lastCounter?: number | null } = {},
): { ok: true; counter: number } | { ok: false } {
  const normalized = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(normalized)) return { ok: false };
  const key = base32Decode(secret);
  const current = totpCounter(options.now);
  for (const counter of [current - 1, current, current + 1]) {
    if (options.lastCounter != null && counter <= options.lastCounter) continue;
    if (constantTimeEqual(hotp(key, counter), normalized)) return { ok: true, counter };
  }
  return { ok: false };
}
