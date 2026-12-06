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
 * Example: FM-7K3Q-9XPA.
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
  return `FM-${out.slice(0, 4)}-${out.slice(4)}`;
}
