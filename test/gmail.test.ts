import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { isRecord } from '../services/validation.ts';
import { required, sqlNumber, sqlText } from './helpers/sql.ts';

const runtime = mkdtempSync(join(tmpdir(), 'privacy-gmail-'));
process.env.PRIVACY_DATA = runtime;
const redirect = 'http://127.0.0.1:4387/api/gmail/callback';
Object.assign(process.env, {
  PRIVACY_GOOGLE_CLIENT_ID: 'local-test-id',
  PRIVACY_GOOGLE_CLIENT_SECRET: 'local-test-secret',
  PRIVACY_GOOGLE_REDIRECT: redirect,
});
const { db, digest, brokerById } = await import('../services/store.ts');
const { own, session, snapshot, createProfile, recordReply, scheduleCycles, withdraw, exportSpace } = await import(
  '../services/flow.ts'
);
const { startGmailConnection, finishGmailConnection, disconnectGmail, gmailSendScope } = await import(
  '../services/gmail.ts'
);
const { tick } = await import('../services/worker.ts');
const fetchOrig = globalThis.fetch;
globalThis.fetch = async () => {
  throw new Error('Tests never contact a real mail provider');
};
after(() => {
  globalThis.fetch = fetchOrig;
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

const profile = {
  name: 'Testperson für Datenschutz',
  email: 'synthetic@example.invalid',
  country: 'DE',
  mode: 'gmail',
  brokers: ['deeplead'],
  workEmail: true,
  address: 'Nicht mitgesendete Straße',
  consent: true,
  signature: { name: 'Testperson für Datenschutz', version: 2, agent: 'Vergissmich (Testbetrieb)' },
  intervalMonths: 2,
};
const create = async (input: Partial<typeof profile> = {}) => {
  const space = required(session(undefined).space);
  await createProfile(space.id, { ...profile, ...input });
  return space.id;
};
const spaceById = (id: string) => required(own(id));
const remove = (id: string) => db.prepare('DELETE FROM spaces WHERE id=?').run(id);
const validIdentity = (email = profile.email) => ({
  email,
  email_verified: true,
  hd: email.split('@').at(-1),
  sub: 'synthetic-google-user',
});

type GoogleFixture = {
  challenge?: string | null;
  invalidRefresh?: boolean;
  expiresIn?: number;
  identity?: ReturnType<typeof validIdentity>;
  send?: (raw: string) => void | Promise<void>;
};

function mockGoogle(overrides: GoogleFixture = {}) {
  const calls: string[] = [];
  globalThis.fetch = async (url, options) => {
    if (typeof url !== 'string') assert.fail('Expected a Google endpoint URL');
    assert.ok(options);
    calls.push(url);
    if (url === 'https://oauth2.googleapis.com/token') {
      const data = options.body;
      assert.ok(data instanceof URLSearchParams);
      const isAuth = data.get('grant_type') === 'authorization_code';
      assert.equal(data.get('client_secret'), 'local-test-secret');
      if (isAuth) {
        assert.equal(data.get('redirect_uri'), redirect);
        if (overrides.challenge)
          assert.equal(
            createHash('sha256').update(required(data.get('code_verifier'))).digest('base64url'),
            overrides.challenge,
          );
      }
      if (!isAuth && overrides.invalidRefresh)
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return Response.json({
        scope: 'email ' + gmailSendScope,
        access_token: 'mock-access',
        refresh_token: 'mock-refresh',
        expires_in: overrides.expiresIn ?? 3600,
      });
    }
    if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer mock-access');
      return Response.json(overrides.identity ?? validIdentity());
    }
    if (url === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') {
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer mock-access');
      const { body } = options;
      if (typeof body !== 'string') assert.fail('Expected a JSON body for Gmail delivery');
      const mail: unknown = JSON.parse(body);
      if (!isRecord(mail) || typeof mail.raw !== 'string') assert.fail('Expected Gmail MIME content');
      const raw = Buffer.from(mail.raw, 'base64url').toString('utf8');
      if (overrides.send) await overrides.send(raw);
      return Response.json({ id: 'simulated-gmail-receipt' });
    }
    if (url === 'https://oauth2.googleapis.com/revoke') {
      assert.ok(options.body instanceof URLSearchParams);
      assert.equal(options.body.get('token'), 'mock-refresh');
      return new Response('');
    }
    throw new Error('Unexpected mocked call: ' + url);
  };
  return calls;
}
const callbackFor = (url: string) => new URLSearchParams({
  state: required(new URL(url).searchParams.get('state')), code: 'synthetic-code',
});

async function connect(id: string, options: GoogleFixture = {}) {
  const { url, browser } = startGmailConnection(spaceById(id), '127.0.0.1:4387');
  const intent = new URL(url);
  assert.equal(intent.hostname, 'accounts.google.com');
  const scope = required(intent.searchParams.get('scope'));
  assert.match(scope, /gmail\.send/);
  assert.doesNotMatch(scope, /mail\.google\.com|readonly|modify/);
  const calls = mockGoogle({ ...options, challenge: intent.searchParams.get('code_challenge') });
  const result = callbackFor(url);
  await finishGmailConnection(result, browser, '127.0.0.1:4387');
  return { calls, result, browser };
}

test('Direkte Anfragen benötigen eine ausgewählte passende Route und eine Gmail-Verbindung', async () => {
  const trial = required(session(undefined).space).id;
  await assert.rejects(() => createProfile(trial, { ...profile, brokers: ['abis'] }), /Gmail-Verfahren/);
  await assert.rejects(() => createProfile(trial, { ...profile, workEmail: false }), /Gmail-Verfahren/);
  assert.equal(sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM personal_routes WHERE space=?').get(trial), 'n'), 0);
  remove(trial);
  const id = await create({ brokers: ['deeplead', 'abis'] });
  assert.equal(snapshot(id).gmailConnected, false);
  const cases = snapshot(id).cases;
  assert.equal(required(cases.find((c) => c.broker === 'deeplead')).status, 'queued');
  assert.equal(required(cases.find((c) => c.broker === 'abis')).status, 'review');
  assert.equal(sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM personal_routes WHERE space=?').get(id), 'n'), 1);
  assert.equal(required(snapshot(id).profile).address, '');
  assert.equal(await tick(), false);
  remove(id);
});
test('OAuth-Status ist einmalig und gehört zu Browser, Sitzung und bestätigter Mailadresse', async () => {
  const id = await create();
  assert.throws(() => startGmailConnection(spaceById(id), 'localhost:4387'), /lokalen Adresse/);
  const { url, browser } = startGmailConnection(spaceById(id), '127.0.0.1:4387');
  const callback = callbackFor(url);
  const calls = mockGoogle({ identity: validIdentity('other@example.invalid') });
  await assert.rejects(
    () => finishGmailConnection(callback, 'wrong-browser-token', '127.0.0.1:4387'),
    /abgelaufen/,
  );
  assert.equal(calls.length, 0);
  await assert.rejects(
    () => finishGmailConnection(callback, browser, '127.0.0.1:4387'),
    /bestätigten Adresse/,
  );
  assert.equal(snapshot(id).gmailConnected, false);
  await assert.rejects(() => finishGmailConnection(callback, browser, '127.0.0.1:4387'), /abgelaufen/);
  const next = startGmailConnection(spaceById(id), '127.0.0.1:4387');
  db.prepare('UPDATE spaces SET session_hash=? WHERE id=?').run(digest('rotated-session'), id);
  await assert.rejects(
    () =>
      finishGmailConnection(
        callbackFor(next.url),
        next.browser,
        '127.0.0.1:4387',
      ),
    /abgelaufen/,
  );
  remove(id);
});
test('Gmail versendet datensparsam und wiederholt den Schutzlauf nach erfasstem Ergebnis', async () => {
  const id = await create();
  let deliveries = 0;
  const { calls } = await connect(id, {
    send: (raw) => {
      deliveries++;
      assert.match(raw, /^From: synthetic@example\.invalid\r\nTo: privacy@deeplead\.io/);
      const text = Buffer.from(raw.split('\r\n\r\n')[1], 'base64').toString('utf8');
      assert.match(text, /Artikel 17 DSGVO/);
      assert.doesNotMatch(text, /Nicht mitgesendete|Testperson|Bevollmächtigte/);
    },
  });
  const tokenRow = db.prepare('SELECT grant_data FROM gmail_connections WHERE space=?').get(id);
  assert.doesNotMatch(sqlText(tokenRow, 'grant_data'), /mock-refresh|mock-access/);
  await Promise.all([tick(), tick()]);
  const { cases } = snapshot(id);
  assert.equal(cases[0].status, 'sent');
  assert.equal(deliveries, 1);
  assert.doesNotMatch(JSON.stringify(exportSpace(id)), /mock-refresh|mock-access/);
  recordReply(
    id,
    cases[0].id,
    { status: 'confirmed', note: 'Fiktiver schriftlicher Löschbeleg' },
    'dashboard',
  );
  assert.match(snapshot(id).events[0].detail, /Von dir erfasste Brokerantwort/);
  db.prepare("UPDATE spaces SET next_run='2020-01-01' WHERE id=?").run(id);
  scheduleCycles();
  await tick();
  assert.equal(deliveries, 2);
  assert.equal(snapshot(id).cases[0].id, cases[0].id);
  assert.deepEqual(await disconnectGmail(id), { revoked: true });
  assert.equal(snapshot(id).gmailConnected, false);
  assert.ok(calls.includes('https://oauth2.googleapis.com/revoke'));
  assert.equal(await tick(), false);
  remove(id);
});
test('Unklare Gmail-Zustellung erzeugt keinen zweiten Versand nach Worker-Ausfall', async () => {
  const id = await create();
  let attempts = 0;
  await connect(id, {
    send: () => {
      attempts++;
      throw new Error('Timeout after send');
    },
  });
  await tick();
  assert.equal(snapshot(id).cases[0].status, 'review');
  assert.equal(attempts, 1);
  const cid = snapshot(id).cases[0].id;
  // Model recovery after loss of the worker lease, before the result reached SQLite.
  db.prepare("UPDATE jobs SET stage='leased', next_at=0 WHERE case_id=?").run(cid);
  db.prepare("UPDATE cases SET status='queued' WHERE id=?").run(cid);
  await tick();
  assert.equal(attempts, 1);
  assert.equal(snapshot(id).cases[0].status, 'review');
  remove(id);
});
test('Geänderter Datenschutzkontakt und widerrufene OAuth-Freigabe sperren den Versand', async () => {
  const first = await create();
  const calls = (await connect(first)).calls;
  const broker = required(brokerById.get('deeplead')),
    original = broker.email;
  try {
    broker.email = 'different@example.invalid';
    await tick();
    assert.equal(snapshot(first).cases[0].status, 'review');
    assert.equal(calls.length, 2);
  } finally {
    broker.email = original;
  }
  remove(first);
  const second = await create();
  const other = (await connect(second, { expiresIn: 0, invalidRefresh: true })).calls;
  await tick();
  assert.equal(snapshot(second).gmailConnected, false);
  assert.equal(snapshot(second).cases[0].status, 'queued');
  assert.equal(other.at(-1), 'https://oauth2.googleapis.com/token');
  assert.equal(await tick(), false);
  withdraw(second);
  assert.throws(() => startGmailConnection(spaceById(second), '127.0.0.1:4387'), /aktiver Gmail-Auftrag/);
  remove(second);
});
