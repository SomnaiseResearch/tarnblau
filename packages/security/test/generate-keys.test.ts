import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const cli = fileURLToPath(new URL('../src/cli/generate-keys.ts', import.meta.url));

function run(...args: string[]): Record<string, string> {
  const output = execFileSync(process.execPath, ['--no-warnings', cli, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return Object.fromEntries(
    output
      .trim()
      .split('\n')
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
}

describe('npm run keys', () => {
  it('prints a full key set including the mail server logins', () => {
    const keys = run();
    expect(Object.keys(keys)).toEqual([
      'FM_MASTER_KEYS',
      'FM_MASTER_KEY_ID',
      'FM_INDEX_KEY',
      'FM_VAULT_TOKEN',
      'FM_MAIL_IMAP_PASSWORD',
      'FM_MAIL_SUBMISSION_PASSWORD',
    ]);
  });

  it('prints only URL-safe mail logins with --mail', () => {
    const first = run('--mail');
    const second = run('--mail');
    expect(Object.keys(first)).toEqual(['FM_MAIL_IMAP_PASSWORD', 'FM_MAIL_SUBMISSION_PASSWORD']);
    for (const value of Object.values(first)) expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.FM_MAIL_IMAP_PASSWORD).not.toBe(first.FM_MAIL_SUBMISSION_PASSWORD);
    expect(first.FM_MAIL_IMAP_PASSWORD).not.toBe(second.FM_MAIL_IMAP_PASSWORD);
  });
});
