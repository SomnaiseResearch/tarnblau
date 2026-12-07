import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, hotp, randomDigits, randomMailToken, totpUri, verifyTotp } from '../src/index.ts';

const rfcSecret = Buffer.from('12345678901234567890', 'ascii');

describe('one-time passwords', () => {
  it('matches the RFC 4226 HOTP test vectors', () => {
    const expected = [
      '755224',
      '287082',
      '359152',
      '969429',
      '338314',
      '254676',
      '287922',
      '162583',
      '399871',
      '520489',
    ];
    for (const [counter, code] of expected.entries()) expect(hotp(rfcSecret, counter)).toBe(code);
  });

  it('matches the RFC 6238 SHA-1 vectors at 8 digits', () => {
    expect(hotp(rfcSecret, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(hotp(rfcSecret, Math.floor(1111111109 / 30), 8)).toBe('07081804');
    expect(hotp(rfcSecret, Math.floor(20000000000 / 30), 8)).toBe('65353130');
  });

  it('accepts one step of drift and rejects replays', () => {
    const secret = base32Encode(rfcSecret);
    expect(base32Decode(secret)).toEqual(rfcSecret);
    const now = 1_700_000_000_000;
    const counter = Math.floor(now / 30_000);
    const previous = hotp(rfcSecret, counter - 1);
    const result = verifyTotp(secret, previous, { now });
    expect(result).toEqual({ ok: true, counter: counter - 1 });
    expect(verifyTotp(secret, previous, { now, lastCounter: counter - 1 })).toEqual({ ok: false });
    expect(verifyTotp(secret, hotp(rfcSecret, counter + 2), { now })).toEqual({ ok: false });
    expect(verifyTotp(secret, 'abcdef', { now })).toEqual({ ok: false });
  });

  it('builds an otpauth URI and random codes', () => {
    expect(totpUri({ secret: 'ABC', account: 'a@b.c', issuer: 'Vergissmich' })).toBe(
      'otpauth://totp/Vergissmich%3Aa%40b.c?secret=ABC&issuer=Vergissmich&algorithm=SHA1&digits=6&period=30',
    );
    expect(randomDigits(8)).toMatch(/^\d{8}$/);
    expect(randomMailToken()).toMatch(/^[a-z2-7]{20}$/);
  });
});
