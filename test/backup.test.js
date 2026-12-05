import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createBackup, restoreBackup } from '../services/backup.js';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'privacy-backup-test-'));
  let store;
  t.after(async () => {
    store?.db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const runtime = join(dir, 'runtime');
  const previousRuntime = process.env.PRIVACY_DATA;
  process.env.PRIVACY_DATA = runtime;
  try {
    store = await import('../services/store.js?backup-test=' + encodeURIComponent(dir));
  } finally {
    if (previousRuntime === undefined) delete process.env.PRIVACY_DATA;
    else process.env.PRIVACY_DATA = previousRuntime;
  }
  const { db, seal, unseal } = store;
  const keyFile = join(dir, 'master.key');
  await writeFile(keyFile, randomBytes(32).toString('base64') + '\n', { mode: 0o600 });
  const workspaceKey = await readFile(join(runtime, 'workspace.key'));
  const profile = { email: 'backup-roundtrip@example.invalid' };
  db.exec('PRAGMA wal_autocheckpoint = 0');
  db.prepare("INSERT INTO spaces(id,demo,profile,created) VALUES('fixture',0,?,'2026-01-01')").run(seal(profile));
  const output = join(dir, 'archive.vmb');
  const destination = join(dir, 'restored');
  return { dir, runtime, db, profile, unseal, keyFile, workspaceKey, output, destination };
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
  assert.equal(f.db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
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
    assert.equal(restored.prepare('SELECT count(*) AS count FROM spaces').get().count, 1);
    assert.deepEqual(f.unseal(restored.prepare('SELECT profile FROM spaces').get().profile), f.profile);
    assert.deepEqual(Buffer.from(restored.prepare('SELECT data FROM backup_fixture').get().data), data);
  } finally {
    restored.close();
  }
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM spaces').get().count, 2);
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
  const runTwice = async operation => {
    const outcomes = await Promise.allSettled([operation(), operation()]);
    assert.deepEqual(outcomes.map(result => result.status).sort(), ['fulfilled', 'rejected']);
    assert.match(outcomes.find(result => result.status === 'rejected').reason.message, /existiert bereits|EEXIST/);
  };
  await runTwice(() => createBackup(f));
  await runTwice(() => restoreBackup({ ...f, archive: f.output }));
  assert.deepEqual((await readdir(f.destination)).sort(), ['workspace.key', 'workspace.sqlite']);
  assert.deepEqual(await readFile(join(f.destination, 'workspace.key')), f.workspaceKey);
  assert.ok((await readdir(f.dir)).every(name => !/^\.(?:backup|restore)-/.test(name)));
});

test('operator CLI reads path configuration and restores a fresh runtime', async t => {
  const f = await fixture(t);
  const script = fileURLToPath(new URL('../services/backup.js', import.meta.url));
  const run = promisify(execFile);
  const env = { ...process.env, PRIVACY_DATA: f.runtime, PRIVACY_BACKUP_KEY_FILE: f.keyFile };
  await run(process.execPath, [script, 'create', f.output], { env });
  await run(process.execPath, [script, 'restore', f.output, f.destination], { env });
  assert.deepEqual(await readFile(join(f.destination, 'workspace.key')), f.workspaceKey);
});
