import { describe, expect, it } from 'vitest';
import { hashPassword, needsRehash, passwordProblem, verifyPassword } from '../src/index.ts';

describe('passwords', () => {
  it('verifies the right password and rejects others', async () => {
    const stored = await hashPassword('correct horse battery');
    expect(stored.startsWith('scrypt$1$32768,8,3$')).toBe(true);
    expect(await verifyPassword('correct horse battery', stored)).toBe(true);
    expect(await verifyPassword('correct horse batterz', stored)).toBe(false);
    expect(await verifyPassword('correct horse battery', 'plain')).toBe(false);
    expect(needsRehash(stored)).toBe(false);
    expect(needsRehash('scrypt$1$16384,8,1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).toBe(
      true,
    );
  });

  it('normalizes Unicode so equivalent input verifies', async () => {
    const stored = await hashPassword('Kaﬀee und Kuchen');
    expect(await verifyPassword('Kaffee und Kuchen', stored)).toBe(true);
  });

  it('applies length and block list rules without composition rules', () => {
    expect(passwordProblem('short')).toBe('too-short');
    expect(passwordProblem('a'.repeat(300))).toBe('too-long');
    expect(passwordProblem('Password123')).toBe('too-simple');
    expect(passwordProblem('aaaaaaaaaaaa')).toBe('too-simple');
    expect(passwordProblem('mika.muster.2026', ['mika.muster'])).toBe('too-simple');
    expect(passwordProblem('lange sichere passphrase')).toBeNull();
  });
});
