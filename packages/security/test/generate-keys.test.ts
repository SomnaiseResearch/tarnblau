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
  it('prints a full key set including the mail server login', () => {
    const keys = run();
    expect(Object.keys(keys)).toEqual([
      'TB_MASTER_KEYS',
      'TB_MASTER_KEY_ID',
      'TB_INDEX_KEY',
      'TB_VAULT_TOKEN',
      'TB_MAIL_IMAP_PASSWORD',
    ]);
  });

  it('prints only a URL-safe mail login with --mail', () => {
    const first = run('--mail');
    const second = run('--mail');
    expect(Object.keys(first)).toEqual(['TB_MAIL_IMAP_PASSWORD']);
    expect(first.TB_MAIL_IMAP_PASSWORD).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.TB_MAIL_IMAP_PASSWORD).not.toBe(second.TB_MAIL_IMAP_PASSWORD);
  });
});
