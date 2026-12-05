import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../services/production-check.js', import.meta.url));
const launcher = fileURLToPath(new URL('../services/container-start.js', import.meta.url));
const accountKey = 'synthetic_account_key';
const brokerKey = 'synthetic_broker_key';
const workerToken = Buffer.alloc(32, 1).toString('base64url');
const hash = (value) => createHash('sha256').update(value).digest('hex');

function runtime(t) {
  const path = mkdtempSync(join(tmpdir(), 'privacy-preflight-'));
  chmodSync(path, 0o700);
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

function central(path) {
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

function check(env, ...options) {
  const result = spawnSync(process.execPath, [script, '--json', ...options], { env, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.stderr, '');
  for (const secret of [accountKey, brokerKey, workerToken])
    assert.ok(!result.stdout.includes(secret));
  return { exit: result.status, ...JSON.parse(result.stdout) };
}

const codes = (result) => result.errors.map(({ code }) => code);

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
  const worker = (overrides = {}) => check({ ...env, ...overrides }, '--role', 'broker-worker');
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

function preflight(role, env) {
  const result = spawnSync(process.execPath, [launcher, role, '--check'], { env, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  for (const secret of [accountKey, brokerKey, workerToken])
    assert.ok(!(result.stdout + result.stderr).includes(secret));
  return result;
}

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
