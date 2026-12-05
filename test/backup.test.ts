import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createBackup, inspectRestore, restoreBackup } from '../services/backup.ts';

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'privacy-backup-test-'));
  let store: typeof import('../services/store.ts') | undefined;
  t.after(async () => {
    store?.db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const runtime = join(dir, 'runtime');
  const previousRuntime = process.env.PRIVACY_DATA;
  process.env.PRIVACY_DATA = runtime;
  try {
    store = await import('../services/store.ts?backup-test=' + encodeURIComponent(dir));
  } finally {
    if (previousRuntime === undefined) delete process.env.PRIVACY_DATA;
    else process.env.PRIVACY_DATA = previousRuntime;
  }
  assert.ok(store);
  const { db, seal, unseal } = store;
  const keyFile = join(dir, 'master.key');
  await writeFile(keyFile, randomBytes(32).toString('base64') + '\n', { mode: 0o600 });
  const workspaceKey = await readFile(join(runtime, 'workspace.key'));
  const profile = { email: 'backup-roundtrip@example.invalid' };
  db.exec('PRAGMA wal_autocheckpoint = 0');
  db.prepare("INSERT INTO spaces(id,demo,profile,created) VALUES('fixture',0,?,'2026-01-01')").run(seal(profile));
  const output = join(dir, 'archive.vmb');
  const destination = join(dir, 'restored');
  return { dir, runtime, db, profile, seal, unseal, keyFile, workspaceKey, output, destination };
}

test('online backup restores committed WAL data and its key from a private archive', async t => {
  const f = await fixture(t);
  const data = randomBytes(180 * 1024);
  f.db.exec('CREATE TABLE backup_fixture (data BLOB)');
  f.db.prepare('INSERT INTO backup_fixture VALUES(?)').run(data);
  assert.ok((await stat(join(f.runtime, 'workspace.sqlite-wal'))).size > data.length);

  await createBackup(f);
  const archive = await readFile(f.output);
  assert.ok(archive.length > data.length);
  assert.equal(archive.includes(f.workspaceKey), false);
  assert.equal(archive.includes(Buffer.from(f.profile.email)), false);
  assert.equal((await stat(f.output)).mode & 0o777, 0o600);
  assert.equal(f.db.prepare('PRAGMA journal_mode').get()?.journal_mode, 'wal');
  f.db.exec("INSERT INTO spaces(id,demo,created) VALUES('later',0,'2026-01-02')");

  await restoreBackup({ ...f, archive: f.output });
  assert.deepEqual((await readdir(f.destination)).sort(), ['workspace.key', 'workspace.sqlite']);
  assert.equal((await stat(f.destination)).mode & 0o777, 0o700);
  for (const name of ['workspace.key', 'workspace.sqlite']) {
    assert.equal((await stat(join(f.destination, name))).mode & 0o777, 0o600);
  }
  assert.deepEqual(await readFile(join(f.destination, 'workspace.key')), f.workspaceKey);
  const restored = new DatabaseSync(join(f.destination, 'workspace.sqlite'), { readOnly: true });
  try {
    assert.equal(restored.prepare('SELECT count(*) AS count FROM spaces').get()?.count, 1);
    const sealed = restored.prepare('SELECT profile FROM spaces').get()?.profile;
    assert.ok(typeof sealed === 'string');
    assert.deepEqual(f.unseal(sealed), f.profile);
    const restoredData = restored.prepare('SELECT data FROM backup_fixture').get()?.data;
    assert.ok(restoredData instanceof Uint8Array);
    assert.deepEqual(Buffer.from(restoredData), data);
  } finally {
    restored.close();
  }
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM spaces').get()?.count, 2);
  assert.ok((await readdir(f.runtime)).every(name => !name.startsWith('.backup-')));
});

test('wrong keys and damaged archives fail before publication', async t => {
  const f = await fixture(t);
  await createBackup(f);
  const archive = await readFile(f.output);
  const wrongKey = join(f.dir, 'wrong.key');
  const corrupted = Buffer.from(archive);
  corrupted[corrupted.length - 1] ^= 0x80;
  await writeFile(wrongKey, randomBytes(32).toString('base64'), { mode: 0o600 });
  await assert.rejects(restoreBackup({ ...f, archive: f.output, keyFile: wrongKey }), /Archiv beschädigt/);
  for (const [index, bytes] of [
    corrupted,
    archive.subarray(0, -20),
    Buffer.concat([archive, Buffer.from([0])]),
  ].entries()) {
    const invalid = join(f.dir, 'invalid-' + index);
    await writeFile(invalid, bytes, { mode: 0o600 });
    await assert.rejects(restoreBackup({ ...f, archive: invalid }), /Archiv beschädigt/);
  }
  await assert.rejects(stat(f.destination), { code: 'ENOENT' });
  assert.ok((await readdir(f.dir)).every(name => !name.startsWith('.restore-')));
});

test('existing paths and insecure backup keys are rejected without changing state', async t => {
  const f = await fixture(t);
  await createBackup(f);
  const archive = await readFile(f.output);
  await assert.rejects(createBackup(f), /existiert bereits/);
  assert.deepEqual(await readFile(f.output), archive);

  await mkdir(f.destination);
  await assert.rejects(restoreBackup({ ...f, archive: f.output }), /existiert bereits/);
  assert.deepEqual(await readdir(f.destination), []);
  await assert.rejects(
    restoreBackup({ ...f, archive: f.output, destination: join(f.runtime, 'restore') }),
    /außerhalb des Laufzeitordners/,
  );
  await assert.rejects(createBackup({ ...f, output: join(f.runtime, 'archive.vmb') }), /außerhalb des Laufzeitordners/);

  const internalKey = join(f.runtime, 'master.key');
  await writeFile(internalKey, await readFile(f.keyFile), { mode: 0o600 });
  const output = join(f.dir, 'archive2.vmb');
  await assert.rejects(createBackup({ ...f, output, keyFile: internalKey }), /außerhalb des Laufzeitordners/);
  await chmod(f.keyFile, 0o644);
  await assert.rejects(createBackup({ ...f, output }), /nur für den Besitzer/);
  const workspaceAsMaster = join(f.dir, 'workspace-as-master.key');
  await writeFile(workspaceAsMaster, f.workspaceKey.toString('base64'), { mode: 0o600 });
  await assert.rejects(createBackup({ ...f, output, keyFile: workspaceAsMaster }), /verschiedene Schlüssel/);
  await assert.rejects(stat(output), { code: 'ENOENT' });
});

test('simultaneous jobs publish only one archive and one complete restore', async t => {
  const f = await fixture(t);
  const runTwice = async (operation: () => Promise<void>) => {
    const outcomes = await Promise.allSettled([operation(), operation()]);
    assert.deepEqual(outcomes.map(result => result.status).sort(), ['fulfilled', 'rejected']);
    const failure: unknown = outcomes.find(result => result.status === 'rejected')?.reason;
    assert.ok(failure instanceof Error);
    assert.match(failure.message, /existiert bereits|EEXIST/);
  };
  await runTwice(() => createBackup(f));
  await runTwice(() => restoreBackup({ ...f, archive: f.output }));
  assert.deepEqual((await readdir(f.destination)).sort(), ['workspace.key', 'workspace.sqlite']);
  assert.deepEqual(await readFile(join(f.destination, 'workspace.key')), f.workspaceKey);
  assert.ok((await readdir(f.dir)).every(name => !/^\.(?:backup|restore)-/.test(name)));
});

test('operator CLI reads path configuration and restores a fresh runtime', async t => {
  const f = await fixture(t);
  const script = fileURLToPath(new URL('../services/backup.ts', import.meta.url));
  const run = promisify(execFile);
  const env = { ...process.env, PRIVACY_DATA: f.runtime, PRIVACY_BACKUP_KEY_FILE: f.keyFile };
  await run(process.execPath, [script, 'create', f.output], { env });
  await run(process.execPath, [script, 'restore', f.output, f.destination], { env });
  assert.deepEqual(await readFile(join(f.destination, 'workspace.key')), f.workspaceKey);
  const inspection = await run(process.execPath, [script, 'inspect', f.destination], { env });
  assert.equal(JSON.parse(inspection.stdout).status, 'quarantined');
  assert.ok(!inspection.stdout.includes(f.profile.email));
});

test('a quarantined restore retains evidence but invalidates old access and blocks all runtime entry points', async t => {
  const f = await fixture(t);
  f.db.exec(`
    CREATE TABLE family_invites (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL);
    INSERT INTO family_invites VALUES('invite','old-invitation');
    UPDATE spaces SET session_hash='guest-session',mandate=1,mode='live' WHERE id='fixture';
    INSERT INTO cases(id,space,broker,status,created,updated)
      VALUES('case','fixture','apollo','sent','2026-01-01','2026-01-01');
  `);
  f.db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)').run('owner', 'fixture', 'email-index', f.seal(f.profile.email), 'verifier');
  f.db.exec(`
    INSERT INTO account_sessions VALUES('old-session','owner',9999999999999);
    INSERT INTO recovery_credentials VALUES('fixture','old-code');
    INSERT INTO pilot_invites VALUES('old-pilot',9999999999999,'identity','old-scope');
    INSERT INTO pilot_grants VALUES('old-grant',9999999999999,'identity');
    INSERT INTO gmail_oauth VALUES('old-state','fixture','browser','old-session',9999999999999,'verifier');
    INSERT INTO gmail_connections VALUES('fixture','gmail-identity','old-token');
    INSERT INTO drp_tokens VALUES('partner','old-partner-token');
    INSERT INTO drp_pair_leases VALUES('partner','old-worker',9999999999999);
    INSERT INTO drp_requests(id,case_id,configuration,stage,remote_id,verification,next_at,lease,lease_until)
      VALUES('partner-request','case','partner','open','partner-reference','old-challenge',0,'old-drp-lease',9999999999999);
    INSERT INTO jobs(id,case_id,mode,payload,stage,lease,first_attempt)
      VALUES('job','case','live','preserved-draft','leased','old-lease',1630000000000);
    INSERT INTO provider_receipts(receipt,job) VALUES('provider-reference','job');
    INSERT INTO broker_delivery_leases VALUES('old-lease-hash','job','sender','settled-hash',1630000000000);
    INSERT INTO account_verification_intents
      (browser_hash,intent,code_hash,expires,resend_at,delivery_id,stage,mail,next_at)
      VALUES('old-browser','old-intent','old-code',9999999999999,0,'mail','queued','old-mail',0);
  `);
  await createBackup(f);
  f.db.exec("DELETE FROM spaces WHERE id='fixture'");
  await restoreBackup({ ...f, archive: f.output });
  const before = await readFile(join(f.destination, 'workspace.sqlite'));
  const report = await inspectRestore(f.destination);
  assert.equal(report.status, 'quarantined');
  assert.ok(Number.isFinite(Date.parse(report.restoredAt)));
  assert.deepEqual(report.counts, { workspaces: 1, accounts: 1, cases: 1, jobs: 1, providerReceipts: 1, partnerRequests: 1 });
  assert.ok(!JSON.stringify(report).includes(f.profile.email));

  const restored = new DatabaseSync(join(f.destination, 'workspace.sqlite'), { readOnly: true });
  try {
    for (const table of ['account_sessions', 'account_verification_intents', 'recovery_credentials', 'family_invites',
      'pilot_invites', 'pilot_grants', 'gmail_oauth', 'drp_tokens', 'drp_pair_leases'])
      assert.equal(restored.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n, 0, table);
    assert.equal(restored.prepare('SELECT session_hash FROM spaces').get()?.session_hash, null);
    assert.equal(restored.prepare('SELECT grant_data FROM gmail_connections').get()?.grant_data, null);
    assert.equal(restored.prepare('SELECT lease FROM jobs').get()?.lease, null);
    assert.equal(restored.prepare('SELECT first_attempt FROM jobs').get()?.first_attempt, 1630000000000);
    assert.equal(restored.prepare('SELECT remote_id FROM drp_requests').get()?.remote_id, 'partner-reference');
    assert.equal(restored.prepare('SELECT verification FROM drp_requests').get()?.verification, null);
    assert.equal(restored.prepare('SELECT released_at FROM broker_delivery_leases').get()?.released_at, 1630000000000);
  } finally {
    restored.close();
  }

  const run = promisify(execFile);
  const blocked = /wiederhergestellte Bestand ist zur Offline-Prüfung gesperrt/;
  for (const role of ['api', 'scheduler', 'worker', 'dispatch-api', 'account-mail', 'drp', 'broker-replies']) {
    const script = fileURLToPath(new URL('../services/' + role + '.ts', import.meta.url));
    await assert.rejects(run(process.execPath, [script], { env: { PRIVACY_DATA: f.destination }, timeout: 3000 }), blocked);
  }
  const launcher = fileURLToPath(new URL('../services/container-start.ts', import.meta.url));
  await assert.rejects(run(process.execPath, [launcher, 'scheduler', '--check'], {
    env: { PRIVACY_DATA: f.destination, PRIVACY_DEPLOYMENT: 'production' }, timeout: 3000,
  }), blocked);
  await assert.rejects(createBackup({ ...f, output: join(f.dir, 'new.vmb'), runtime: f.destination }), blocked);
  assert.deepEqual(await readFile(join(f.destination, 'workspace.sqlite')), before);
  assert.deepEqual((await readdir(f.destination)).sort(), ['workspace.key', 'workspace.sqlite']);

  const databaseOnly = join(f.dir, 'database-only');
  await mkdir(databaseOnly, { mode: 0o700 });
  await copyFile(join(f.destination, 'workspace.sqlite'), join(databaseOnly, 'workspace.sqlite'));
  const worker = fileURLToPath(new URL('../services/worker.ts', import.meta.url));
  await assert.rejects(run(process.execPath, [worker], { env: { PRIVACY_DATA: databaseOnly }, timeout: 3000 }), blocked);
  assert.deepEqual(await readdir(databaseOnly), ['workspace.sqlite']);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM spaces').get()?.n, 0);
});
