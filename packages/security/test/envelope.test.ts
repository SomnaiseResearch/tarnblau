import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CryptoError, decryptField, decryptJson, encryptField, encryptJson, KeyRing } from '../src/index.ts';

const key = () => randomBytes(32);

function ring(keys: Record<string, Uint8Array>, activeKeyId: string, indexKey = Buffer.alloc(32, 7)) {
  return new KeyRing({ keys, activeKeyId, indexKey });
}

describe('KeyRing', () => {
  it('wraps and unwraps a data key for its subject only', () => {
    const r = ring({ a: key() }, 'a');
    const { key: dek, wrapped } = r.createDataKey('user-1');
    expect(r.unwrap('user-1', wrapped).bytes).toEqual(dek.bytes);
    expect(() => r.unwrap('user-2', wrapped)).toThrow(CryptoError);
  });

  it('keeps old keys readable after rotation and re-wraps them with the active key', () => {
    const old = key();
    const before = ring({ old }, 'old');
    const { key: dek, wrapped } = before.createDataKey('user-1');
    const after = ring({ old, next: key() }, 'next');
    expect(after.unwrap('user-1', wrapped).bytes).toEqual(dek.bytes);
    const rewrapped = after.rewrap('user-1', wrapped);
    expect(rewrapped).not.toBeNull();
    expect(KeyRing.wrappedKeyId(rewrapped!)).toBe('next');
    expect(after.unwrap('user-1', rewrapped!).bytes).toEqual(dek.bytes);
    expect(after.rewrap('user-1', rewrapped!)).toBeNull();
  });

  it('fails closed on a removed key, a tampered wrap and bad configuration', () => {
    const r = ring({ a: key() }, 'a');
    const { wrapped } = r.createDataKey('s');
    expect(() => ring({ b: key() }, 'b').unwrap('s', wrapped)).toThrow(/not configured/);
    const tampered = Buffer.from(wrapped);
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 1;
    expect(() => r.unwrap('s', tampered)).toThrow(CryptoError);
    expect(() => ring({ a: Buffer.alloc(16) }, 'a')).toThrow(/32 bytes/);
    expect(() => ring({ a: key() }, 'missing')).toThrow(/active key/);
    expect(() => ring({ 'bad id!': key() }, 'bad id!')).toThrow(/invalid key id/);
  });

  it('derives blind indexes per purpose and independent of the key encryption keys', () => {
    const index = Buffer.alloc(32, 3);
    const r1 = ring({ a: key() }, 'a', index);
    const r2 = ring({ b: key() }, 'b', index);
    expect(r1.blindIndex('email', 'a@example.org')).toEqual(r2.blindIndex('email', 'a@example.org'));
    expect(r1.blindIndex('email', 'a@example.org')).not.toEqual(r1.blindIndex('phone', 'a@example.org'));
    expect(r1.blindIndex('email', 'a@example.org')).not.toEqual(
      ring({ a: key() }, 'a').blindIndex('email', 'a@example.org'),
    );
  });
});

describe('field encryption', () => {
  const r = ring({ a: key() }, 'a');
  const { key: dek } = r.createDataKey('user-1');

  it('round-trips strings and JSON', () => {
    const sealed = encryptField(dek, 'profiles.name:1', 'Mika Muster');
    expect(decryptField(dek, 'profiles.name:1', sealed)).toBe('Mika Muster');
    const json = encryptJson(dek, 'x:1', { a: [1, 'ä'] });
    expect(decryptJson(dek, 'x:1', json)).toEqual({ a: [1, 'ä'] });
  });

  it('binds the ciphertext to its context and subject', () => {
    const sealed = encryptField(dek, 'identifiers.value:1', 'mika@example.org');
    expect(() => decryptField(dek, 'identifiers.value:2', sealed)).toThrow(CryptoError);
    const other = r.createDataKey('user-2').key;
    expect(() => decryptField({ subject: 'user-2', bytes: dek.bytes }, 'identifiers.value:1', sealed)).toThrow(
      CryptoError,
    );
    expect(() => decryptField(other, 'identifiers.value:1', sealed)).toThrow(CryptoError);
  });

  it('uses a fresh nonce for every encryption', () => {
    const a = encryptField(dek, 'c', 'same');
    const b = encryptField(dek, 'c', 'same');
    expect(a.equals(b)).toBe(false);
  });
});
