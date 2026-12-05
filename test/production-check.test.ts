import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const script = fileURLToPath(new URL('../services/production-check.ts', import.meta.url));
const launcher = fileURLToPath(new URL('../services/container-start.ts', import.meta.url));
const accountKey = 'synthetic_account_key';
const brokerKey = 'synthetic_broker_key';
const workerToken = Buffer.alloc(32, 1).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const issue = z.object({ code: z.string(), message: z.string() });
const report = z.object({ role: z.string(), ok: z.boolean(), errors: z.array(issue), warnings: z.array(issue) });

function runtime(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'privacy-preflight-'));
  chmodSync(path, 0o700);
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

function central(path: string): NodeJS.ProcessEnv {
  return {
    PRIVACY_DATA: path,
    PRIVACY_PUBLIC_ORIGIN: 'https://privacy.example.invalid',
    PRIVACY_ACCOUNT_FROM: 'login@example.invalid',
    PRIVACY_ACCOUNT_RESEND_KEY: accountKey,
    PRIVACY_FROM: 'Versand <broker@example.invalid>',
    PRIVACY_REPLY_TO: 'rueckkanal@example.invalid',
    RESEND_API_KEY: brokerKey,
  };
}

function check(env: NodeJS.ProcessEnv, ...options: string[]) {
  const result = spawnSync(process.execPath, [script, '--json', ...options], { env, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.stderr, '');
  for (const secret of [accountKey, brokerKey, workerToken])
    assert.ok(!result.stdout.includes(secret));
  return { exit: result.status, ...report.parse(JSON.parse(result.stdout)) };
}

const codes = (result: ReturnType<typeof check>) => result.errors.map(({ code }) => code);

test('production check validates a new runtime without creating keys or databases', (t) => {
  const path = runtime(t);
  const result = check(central(path));
  assert.equal(result.exit, 0);
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some(({ code }) => code === 'runtime-empty'));
  assert.deepEqual(readdirSync(path), []);
});

test('production check prevents partial, symlinked and public runtime state', (t) => {
  const path = runtime(t);
  const database = join(path, 'workspace.sqlite');
  const key = join(path, 'workspace.key');
  writeFileSync(database, '', { mode: 0o600 });
  assert.deepEqual(codes(check(central(path))), ['runtime-pair']);
  symlinkSync(database, key);
  assert.deepEqual(codes(check(central(path))), ['runtime-key']);
  rmSync(key);
  writeFileSync(key, Buffer.alloc(32), { mode: 0o600 });
  assert.equal(check(central(path)).exit, 0);
  chmodSync(database, 0o644);
  assert.ok(check(central(path)).warnings.some(({ code }) => code === 'runtime-database-mode'));
  chmodSync(database, 0o660);
  assert.deepEqual(codes(check(central(path))), ['runtime-database']);
  chmodSync(database, 0o600);
  const alias = join(runtime(t), 'alias');
  symlinkSync(path, alias);
  assert.deepEqual(codes(check(central(`${alias}/`))), ['runtime-permissions']);
  chmodSync(path, 0o755);
  assert.deepEqual(codes(check(central(path))), ['runtime-permissions']);
});

test('production check catches broken service configuration without echoing environment values', (t) => {
  const path = runtime(t);
  const result = check({ ...central(path), PORT: '4388', PRIVACY_PUBLIC_ORIGIN: 'http://example.invalid',
    PRIVACY_DATA: './.runtime', PRIVACY_ACCOUNT_FROM: 'invalid', NODE_TLS_REJECT_UNAUTHORIZED: '0' });
  assert.equal(result.exit, 1);
  assert.deepEqual(new Set(codes(result)), new Set([
    'port-collision', 'public-origin', 'runtime-path', 'account-mail', 'tls-disabled',
  ]));
});

test('production check requires dedicated account, send and inbound credentials', (t) => {
  const path = runtime(t);
  const env = central(path);
  assert.deepEqual(codes(check({ ...env, RESEND_API_KEY: accountKey })), ['mail-separation']);
  assert.deepEqual(codes(check({ ...env, PRIVACY_INBOUND_DOMAIN: 'receive.example.invalid' })), ['webhook-key']);
  const incoming = { ...env, PRIVACY_INBOUND_DOMAIN: 'receive.example.invalid',
    RESEND_WEBHOOK_SECRET: 'whsec_' + Buffer.alloc(32, 3).toString('base64') };
  assert.ok(check(incoming).warnings.some(({ code }) => code === 'inbound-manual'));
  assert.deepEqual(codes(check({ ...incoming, PRIVACY_RESEND_INBOUND_KEY: brokerKey })),
    ['mail-separation', 'inbound-rules']);
});

test('production check validates central gateway with only the broker provider key fingerprint', (t) => {
  const env = central(runtime(t));
  delete env.RESEND_API_KEY;
  env.PRIVACY_DISPATCH_KEYS = JSON.stringify({ 'send-1': workerToken });
  env.PRIVACY_DISPATCH_RESEND_SHA256 = hash(brokerKey);
  assert.equal(check(env).exit, 0);
  assert.deepEqual(codes(check({ ...env, RESEND_API_KEY: brokerKey })), ['dispatch-provider-key', 'mail-separation']);
  assert.deepEqual(codes(check({ ...env, PRIVACY_DISPATCH_RESEND_SHA256: hash(accountKey) })), ['mail-separation']);
  assert.deepEqual(codes(check({ ...env, PRIVACY_DISPATCH_KEYS: JSON.stringify({
    'send-1': workerToken, 'send-2': workerToken,
  }) })), ['dispatch-gateway']);
});

test('production check restricts a remote worker to its own secrets and HTTPS', () => {
  const env = {
    PRIVACY_DISPATCH_ORIGIN: 'https://private-gateway.example.invalid',
    PRIVACY_DISPATCH_WORKER_ID: 'send-1',
    PRIVACY_DISPATCH_WORKER_TOKEN: workerToken,
    RESEND_API_KEY: brokerKey,
  };
  const worker = (overrides: NodeJS.ProcessEnv = {}) => check({ ...env, ...overrides }, '--role', 'broker-worker');
  assert.equal(worker().exit, 0);
  assert.deepEqual(codes(worker({ PRIVACY_DATA: '/not-mounted', PRIVACY_ACCOUNT_RESEND_KEY: accountKey })),
    ['worker-trust-boundary', 'worker-trust-boundary']);
  assert.deepEqual(codes(worker({ PRIVACY_DISPATCH_ORIGIN: 'http://127.0.0.1:4389' })), ['dispatch-worker']);
});

test('invalid arguments cannot expose arbitrary values in diagnostics', () => {
  const result = spawnSync(process.execPath, [script, '--role', accountKey], { env: {}, encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /central\|broker-worker/);
  assert.ok(!result.stderr.includes(accountKey));
});

function preflight(role: string, env: NodeJS.ProcessEnv) {
  const result = spawnSync(process.execPath, [launcher, role, '--check'], { env, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  for (const secret of [accountKey, brokerKey, workerToken])
    assert.ok(!(result.stdout + result.stderr).includes(secret));
  return result;
}

test('mail copy retention is optional and accepts the boundary values for central and scheduler', (t) => {
  const path = runtime(t);
  const env = { PRIVACY_DEPLOYMENT: 'production', PRIVACY_DATA: path };
  assert.equal(preflight('scheduler', env).status, 0);
  for (const days of ['1', '3650']) {
    assert.equal(check({ ...central(path), PRIVACY_MAIL_COPY_RETENTION_DAYS: days }).exit, 0);
    assert.equal(preflight('scheduler', { ...env, PRIVACY_MAIL_COPY_RETENTION_DAYS: days }).status, 0);
  }
  assert.deepEqual(readdirSync(path), []);
});

test('mail copy retention rejects malformed values before checking the workspace or starting the scheduler', (t) => {
  const directory = runtime(t);
  const absent = join(directory, 'missing-workspace');
  for (const days of ['', '0', '-1', '+1', '01', '3651', '1e2', '1.0', ' 1', '1\n']) {
    const result = check({ ...central(absent), PRIVACY_MAIL_COPY_RETENTION_DAYS: days });
    assert.equal(result.exit, 1, JSON.stringify(days));
    assert.deepEqual(codes(result), ['mail-copy-retention-days']);
  }

  const privateValue = 'fixture-invalid-value';
  const result = spawnSync(process.execPath, [launcher, 'scheduler'], {
    env: { PRIVACY_DEPLOYMENT: 'production', PRIVACY_DATA: absent, PRIVACY_MAIL_COPY_RETENTION_DAYS: privateValue },
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /PRIVACY_MAIL_COPY_RETENTION_DAYS.*1 und 3650/);
  assert.doesNotMatch(result.stderr, /fixture-invalid-value|Laufzeitverzeichnis|Kalenderdienst bereit/);
  assert.deepEqual(readdirSync(directory), []);
});

test('mail copy retention is rejected in API and broker worker configuration', (t) => {
  const path = runtime(t);
  const env = { PRIVACY_DEPLOYMENT: 'production', PRIVACY_DATA: path, PRIVACY_MAIL_COPY_RETENTION_DAYS: '30' };
  for (const role of ['api', 'broker-worker']) {
    const result = preflight(role, env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /ausschließlich.*Kalenderdienst/);
  }
  const worker = check(env, '--role', 'broker-worker');
  assert.equal(worker.exit, 1);
  assert.deepEqual(codes(worker), ['mail-copy-retention-role']);
  assert.deepEqual(readdirSync(path), []);
});

test('container API queues account mail without holding the provider secret', (t) => {
  const path = runtime(t);
  const env = {
    PRIVACY_DEPLOYMENT: 'production', PRIVACY_DATA: path,
    PRIVACY_PUBLIC_ORIGIN: 'https://privacy.example.invalid',
    PRIVACY_ACCOUNT_FROM: 'login@example.invalid', PRIVACY_ACCOUNT_MAIL_WORKER: '1',
    PRIVACY_CONTAINER_BIND: '0.0.0.0',
  };
  assert.equal(preflight('api', env).status, 0);
  const withKey = preflight('api', { ...env, PRIVACY_ACCOUNT_RESEND_KEY: accountKey });
  assert.equal(withKey.status, 1);
  assert.match(withKey.stderr, /ausschließlich.*account-mail/);
  const noQueue = preflight('api', { ...env, PRIVACY_ACCOUNT_MAIL_WORKER: '' });
  assert.equal(noQueue.status, 1);
  assert.match(noQueue.stderr, /Warteschlange/);
  assert.deepEqual(readdirSync(path), []);
});

test('container startup accepts file secrets privately and rejects ambiguous or linked files', (t) => {
  const path = runtime(t);
  const secretDir = runtime(t);
  const file = join(secretDir, 'account-mail.secret');
  const alias = join(secretDir, 'account-mail-link.secret');
  writeFileSync(file, accountKey + '\n', { mode: 0o400 });
  symlinkSync(file, alias);
  const env = { PRIVACY_DEPLOYMENT: 'production', PRIVACY_DATA: path, PRIVACY_ACCOUNT_FROM: 'login@example.invalid' };
  assert.equal(preflight('account-mail', { ...env, PRIVACY_ACCOUNT_RESEND_KEY_FILE: file }).status, 0);
  const duplicate = preflight('account-mail', {
    ...env, PRIVACY_ACCOUNT_RESEND_KEY: accountKey, PRIVACY_ACCOUNT_RESEND_KEY_FILE: file,
  });
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /mehrdeutige Konfiguration/);
  const symlink = preflight('account-mail', { ...env, PRIVACY_ACCOUNT_RESEND_KEY_FILE: alias });
  assert.equal(symlink.status, 1);
  assert.match(symlink.stderr, /Secret-Datei/);
  assert.deepEqual(readdirSync(path), []);
});
