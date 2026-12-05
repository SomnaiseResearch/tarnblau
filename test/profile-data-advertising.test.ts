import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { promisify } from 'node:util';

const data = mkdtempSync(join(tmpdir(), 'privacy-advertising-profile-'));
process.env.PRIVACY_DATA = data;
const { db, digest, seal, unseal } = await import('../services/store.ts');
const { activeAccount, registerAccount, signOutAccount } = await import('../services/accounts.ts');
const { addProfileData, profileDataState, removeProfileData, withProfileData } = await import('../services/profile-data.ts');

const uuid = 'ac0fe9d2-c24a-44bd-bb25-2c17fc914a82';
const secondUuid = '137986a0-81d0-ad79-f951-6bd832ea336e';
const storeModule = JSON.stringify(new URL('../services/store.ts', import.meta.url).href);
const execute = promisify(execFile);

after(() => {
  db.close();
  rmSync(data, { force: true, recursive: true });
});

async function member(name: string, verify: boolean) {
  const signup = await registerAccount({ email: name + '@example.invalid', password: 'Nur für den synthetischen Test 84' }, {});
  assert.ok('token' in signup);
  const account = activeAccount(signup.token);
  assert.ok(account);
  if (!verify) return account;
  db.prepare('INSERT INTO account_email_verifications VALUES(?,?)').run(account.id, Date.now());
  const verified = activeAccount(signup.token);
  assert.ok(verified?.emailVerified);
  return verified;
}

test('Werbe-IDs bleiben an verifizierte Profile gebunden und werden verschlüsselt, normalisiert und einzeln entfernt', async () => {
  const owner = await member('advertising-owner', true);
  const outsider = await member('advertising-outsider', true);
  const unverified = await member('advertising-unverified', false);
  const base = { name: 'Synthetische Person', email: owner.email, country: 'DE' };
  db.prepare('UPDATE spaces SET profile=? WHERE id=?').run(seal(base), owner.space);
  const draft = { value: ' ' + uuid.toUpperCase() + ' ', platform: 'ios' };

  assert.throws(() => addProfileData(unverified, 'advertisingId', draft), { status: 401 });
  assert.throws(() => addProfileData({ ...outsider, space: owner.space }, 'advertisingId', draft), { status: 401 });
  assert.throws(() => addProfileData(owner, 'advertisingId', { value: uuid, platform: 'desktop' }), { status: 400 });
  assert.throws(() => addProfileData(owner, 'advertisingId', { value: '00000000-0000-0000-0000-000000000000', platform: 'ios' }),
    { status: 400 });
  assert.equal(profileDataState(owner).items.length, 0);

  const state = addProfileData(owner, 'advertisingId', draft);
  assert.equal(state.items.length, 1);
  const item = state.items[0];
  assert.deepEqual(item, { id: item.id, kind: 'advertisingId', value: uuid, platform: 'ios', professional: false });
  const stored = db.prepare('SELECT value,lookup FROM profile_values WHERE id=?').get(item.id);
  assert.ok(typeof stored?.value === 'string');
  assert.equal(JSON.stringify(stored).includes(uuid), false);
  assert.notEqual(stored.lookup, digest(uuid));
  assert.deepEqual(unseal(stored.value), { value: uuid, platform: 'ios' });
  const savedProfile = db.prepare('SELECT profile FROM spaces WHERE id=?').get(owner.space)?.profile;
  assert.ok(typeof savedProfile === 'string');
  assert.deepEqual(unseal(savedProfile), base);

  const retry = db.prepare('SELECT next_at FROM profile_retry WHERE space=?');
  const clearRetry = db.prepare('DELETE FROM profile_retry WHERE space=?');
  assert.ok(retry.get(owner.space));
  clearRetry.run(owner.space);
  assert.deepEqual(addProfileData(owner, 'advertisingId', { value: uuid, platform: 'ios' }).items, [item]);
  assert.throws(() => addProfileData(owner, 'advertisingId', { value: uuid, platform: 'android' }), { status: 409 });
  assert.equal(retry.get(owner.space), undefined);
  assert.deepEqual(profileDataState(owner).items, [item]);
  assert.deepEqual(removeProfileData(outsider, item.id).items, []);
  assert.deepEqual(profileDataState(owner).items, [item]);

  addProfileData(owner, 'advertisingId', { value: secondUuid, platform: 'android' });
  assert.deepEqual(withProfileData(owner.space, base).linkedAdvertisingIds.sort((a, b) => a.value.localeCompare(b.value)), [
    { value: secondUuid, platform: 'android' }, { value: uuid, platform: 'ios' },
  ]);
  clearRetry.run(owner.space);
  assert.equal(removeProfileData(owner, item.id).items.length, 1);
  assert.ok(retry.get(owner.space));
  assert.deepEqual(withProfileData(owner.space, base).linkedAdvertisingIds, [{ value: secondUuid, platform: 'android' }]);
  signOutAccount(owner);
  assert.throws(() => removeProfileData(owner, item.id), { status: 401 });
});

async function workspaceProcess(runtime: string, script: string) {
  return execute(process.execPath, ['--input-type=module', '--eval', script], {
    env: { ...process.env, PRIVACY_DATA: runtime },
    timeout: 15000,
  });
}

test('Parallele Starts migrieren das alte CHECK-Schema und erhalten Profilwerte, Eindeutigkeit und Fremdschlüssel', async (t) => {
  const runtime = mkdtempSync(join(tmpdir(), 'privacy-advertising-migration-'));
  let database: DatabaseSync | undefined;
  t.after(() => {
    database?.close();
    rmSync(runtime, { force: true, recursive: true });
  });
  await workspaceProcess(runtime, `
    import { db, now, seal } from ${storeModule};
    db.exec(\`
      DROP TABLE profile_values;
      CREATE TABLE profile_values (
        id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('email','address','phone')), lookup TEXT NOT NULL,
        value TEXT NOT NULL, professional INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
        UNIQUE(space,kind,lookup)
      );
      CREATE TABLE profile_fixture_link (
        value_id TEXT PRIMARY KEY REFERENCES profile_values(id) ON DELETE CASCADE
      );
      INSERT INTO spaces(id,demo,created) VALUES('legacy-space',0,'2026-01-01');
    \`);
    const insert = db.prepare('INSERT INTO profile_values VALUES(?,?,?,?,?,?,?)');
    insert.run('old-email','legacy-space','email','mail-hmac',seal('work@example.invalid'),1,now());
    insert.run('old-address','legacy-space','address','address-hmac',seal('Testanschrift'),0,now());
    insert.run('old-phone','legacy-space','phone','phone-hmac',seal('+4912345678'),0,now());
    db.exec("INSERT INTO profile_fixture_link VALUES('old-email')");
    db.close();
  `);
  database = new DatabaseSync(join(runtime, 'workspace.sqlite'));
  const oldRows = database.prepare('SELECT * FROM profile_values ORDER BY id').all();
  const bootstrap = `
    import assert from 'node:assert/strict';
    import { db } from ${storeModule};
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM profile_values WHERE space='legacy-space'").get().count, 3);
    db.close();
  `;
  await Promise.all(Array.from({ length: 3 }, () => workspaceProcess(runtime, bootstrap)));

  assert.deepEqual(database.prepare('SELECT * FROM profile_values ORDER BY id').all(), oldRows);
  assert.equal(database.prepare('SELECT value_id FROM profile_fixture_link').get()?.value_id, 'old-email');
  assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  const insert = database.prepare('INSERT INTO profile_values VALUES(?,?,?,?,?,?,?)');
  insert.run('new-ad', 'legacy-space', 'advertisingId', 'ad-hmac', 'encrypted-fixture', 0, '2026-01-01');
  assert.throws(() => insert.run('duplicate-ad', 'legacy-space', 'advertisingId', 'ad-hmac', 'another-fixture', 0, '2026-01-01'),
    /UNIQUE constraint/);
  assert.throws(() => insert.run('unknown-kind', 'legacy-space', 'test-unsupported', 'unused', 'fixture', 0, '2026-01-01'),
    /CHECK constraint/);
  database.prepare("DELETE FROM spaces WHERE id='legacy-space'").run();
  assert.deepEqual(database.prepare('SELECT id FROM profile_values').all(), []);
  assert.deepEqual(database.prepare('SELECT value_id FROM profile_fixture_link').all(), []);
});
