import { randomBytes } from 'node:crypto';

/** RFC 9562 UUID version 7: time-ordered, so new rows land at the end of B-tree indexes. */
export function uuidv7(now = Date.now()): string {
  const bytes = randomBytes(16);
  const ms = BigInt(now);
  for (let i = 0; i < 6; i++) bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const REF_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Short reference printed in request letters, derived from the request id so it never needs storing.
 * Example: TB-7K3Q-9XPA.
 */
export function requestReference(requestId: string): string {
  const hex = requestId.replaceAll('-', '');
  // Use the random tail of the UUID, not the timestamp prefix.
  let value = BigInt(`0x${hex.slice(-12)}`);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out = REF_ALPHABET[Number(value % 32n)] + out;
    value /= 32n;
  }
  return `TB-${out.slice(0, 4)}-${out.slice(4)}`;
}

const REFERENCE = /\bTB[-_\s]{0,2}([2-9A-HJ-NP-Z]{4})[-_\s]{0,2}([2-9A-HJ-NP-Z]{4})\b/;
const ALL_REFERENCES = /\bTB[-_\s]{0,2}([2-9A-HJ-NP-Z]{4})[-_\s]{0,2}([2-9A-HJ-NP-Z]{4})\b/g;
const CANONICAL_REFERENCE = /^TB-([2-9A-HJ-NP-Z]{4})-([2-9A-HJ-NP-Z]{4})$/;

/** The first request reference in a text, for example the subject of a reply. */
export function findReference(text: string): string | null {
  const match = REFERENCE.exec(text.toUpperCase());
  return match ? `TB-${match[1]}-${match[2]}` : null;
}

/** Every distinct request reference in a text, in order of first appearance. */
export function findReferences(text: string): string[] {
  const seen = new Set<string>();
  for (const match of text.toUpperCase().matchAll(ALL_REFERENCES)) {
    seen.add(`TB-${match[1]}-${match[2]}`);
  }
  return [...seen];
}

/**
 * The part of a request id a reference encodes: the last 40 bits of the id as 10 hex digits, or null for anything
 * that is not a reference. Request ids end with these digits, so a reference finds its request without storing it.
 */
export function referenceTail(reference: string): string | null {
  const match = CANONICAL_REFERENCE.exec(reference.trim().toUpperCase());
  if (!match) return null;
  let value = 0n;
  for (const char of `${match[1]}${match[2]}`) value = value * 32n + BigInt(REF_ALPHABET.indexOf(char));
  return value.toString(16).padStart(10, '0');
}
