import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { z } from 'zod';
import { normalizePhone } from '../services/phone.ts';
import { spawnApi } from './helpers/account-http.ts';
import { profileDataWire } from './helpers/account-wire.ts';
import { parseJson } from './helpers/http.ts';
import { required, sqlText } from './helpers/sql.ts';

const runtime = mkdtempSync(join(tmpdir(), 'phone-profile-'));
Object.assign(process.env, { PRIVACY_DATA: runtime, PRIVACY_DEPLOYMENT: '' });
const { db, now, privateIndex, seal } = await import('../services/store.ts');
const { activeAccount, registerAccount } = await import('../services/accounts.ts');

after(() => {
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

test('Rufnummern verwenden nur ein bekanntes national gewähltes Land und behalten das internationale Altformat bei', () => {
  assert.equal(normalizePhone('030 / 23125000', 'DE'), '+493023125000');
  assert.equal(normalizePhone('06 39 98 00 01', undefined, 'FR'), '+33639980001');
  assert.equal(normalizePhone('06 39 98 00 01', 'FR', 'DE'), '+33639980001');
  assert.equal(normalizePhone('(202) 555-0101', undefined, 'US-CA'), '+12025550101');
  assert.equal(normalizePhone('+39 06 6988 0000', 'FR'), '+390669880000');
  assert.equal(normalizePhone('(+49) 30 23125000'), '+493023125000');
  assert.equal(normalizePhone('+49 (0)30 23125000'), '+493023125000');
  assert.equal(normalizePhone('0049 30 23125000', 'FR'), '+493023125000');
  assert.equal(normalizePhone('+999 123 4567'), '+9991234567');
  assert.equal(normalizePhone('+43 000 123456'), '+43000123456');
  assert.equal(normalizePhone('+43 00 123456'), '+4300123456');
  assert.throws(() => normalizePhone('06 39 98 00 01'), { status: 400, message: /Wähle das Land/ });
  assert.throws(() => normalizePhone('06 39 98 00 01', 'ZZ', 'DE'), { status: 400, message: /Wähle das Land/ });
  assert.throws(() => normalizePhone('Telefon +49 30 23125000', 'DE'), { status: 400 });
  for (const extension of [' ext. 77', ' x77', ' Durchwahl 77', ';ext=77']) {
    assert.throws(() => normalizePhone('+49 30 23125000' + extension), { status: 400, message: /ohne Durchwahl/ });
  }
});

async function verifiedMember(email: string) {
  const credentials = await registerAccount({ email, password: 'Local test passport 9123' }, {});
  assert.ok('token' in credentials);
  const account = required(activeAccount(credentials.token));
  db.prepare('INSERT INTO account_email_verifications VALUES(?,?)').run(account.id, Date.now());
  return { ...account, cookie: '__Host-vergissmich=' + credentials.token };
}

const baseState = z.object({ profile: z.object({ phone: z.string().optional() }) });
const termsState = z.object({ authorizationTerms: z.object({ test: z.object({ agent: z.string(), version: z.number() }) }) });

test('Schutzprofil und zusätzliche Angaben speichern eine Rufnummer je Ziel und lassen vorhandene HMAC-Belege bestehen', async () => {
  const member = await verifiedMember('phone-settings@example.invalid');
  const inlineMember = await verifiedMember('phone-inline@example.invalid');
  const name = 'Synthetische Testperson';
  const french = '+33639980001';
  const legacy = '+4903023125000';
  const legacyLookup = privateIndex('profile data ' + member.space + ':phone', legacy);
  const legacyValue = seal(legacy);
  db.prepare("INSERT INTO profile_values(id,space,kind,lookup,value,created_at) VALUES(?,?,'phone',?,?,?)")
    .run('legacy-phone-fixture', member.space, legacyLookup, legacyValue, now());

  await spawnApi(async (call) => {
    const add = (value: string, country?: string, cookie = member.cookie) =>
      call('/api/profile-data', { action: 'add', kind: 'phone', value, country }, cookie);
    const read = async (result: Awaited<ReturnType<typeof add>>) => {
      assert.equal(result.status, 200, result.body);
      return parseJson(result.body, profileDataWire).items.map(({ value }) => value);
    };
    assert.equal((await add('06 39 98 00 01')).status, 400);
    assert.equal((await add('+33 6 39 98 00 01 x77')).status, 400);
    assert.deepEqual(await read(await add('( +33 ) 6 39 98 00 01')), [legacy, french]);
    const duplicate = await Promise.all([add('06 39 98 00 01', 'FR'), add('+33 6 39 98 00 01', 'DE')]);
    for (const result of duplicate) assert.deepEqual(await read(result), [legacy, french]);
    assert.deepEqual(await read(await add('030 23125000', 'DE')), [legacy, french]);

    const setup = async (account: typeof member, phone: string, phoneCountry?: string) => {
      const state = await call('/api/state', undefined, account.cookie);
      const terms = parseJson(state.body, termsState).authorizationTerms.test;
      const result = await call('/api/profile', { name, email: account.email, phone, phoneCountry,
        country: 'FR', mode: 'test', consent: true, brokers: ['truecaller-eu'], signature: { name, ...terms } }, account.cookie);
      assert.equal(result.status, 200, result.body);
      return parseJson(result.body, baseState).profile;
    };
    assert.equal((await setup(member, '030 23125000', 'DE')).phone, undefined);
    assert.equal((await setup(inlineMember, '06 39 98 00 01')).phone, french);
    assert.deepEqual(await read(await add('06 39 98 00 01', undefined, inlineMember.cookie)), [french]);
    assert.deepEqual(await read(await add('06 39 98 00 01')), [legacy, french]);
    assert.deepEqual(await read(await add('06 39 98 00 02')), [legacy, french, '+33639980002']);
  });

  const legacyRow = db.prepare('SELECT value,lookup FROM profile_values WHERE id=?').get('legacy-phone-fixture');
  assert.equal(sqlText(legacyRow, 'lookup'), legacyLookup);
  assert.equal(sqlText(legacyRow, 'value'), legacyValue);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM profile_values WHERE space=? AND kind='phone'")
    .get(inlineMember.space)?.n, 0);
});
