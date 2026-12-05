import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cookies, mailFetch, namedCookie, spawnApi, type AccountApiCall } from './helpers/account-http.ts';
import { accountMailWire, brokerMailWire, stateWire } from './helpers/account-wire.ts';
import { parseJson } from './helpers/http.ts';
import { required, sqlText } from './helpers/sql.ts';

const runtime = mkdtempSync(join(tmpdir(), 'deferred-coverage-'));
const agent = 'Vertretung im Funktionstest';
Object.assign(process.env, {
  PRIVACY_DATA: runtime, PRIVACY_MANDATE_AGENT: agent, PRIVACY_ACCOUNT_FROM: 'verification@example.invalid',
  PRIVACY_ACCOUNT_RESEND_KEY: 'synthetic-account-key',
});
for (const key of ['RESEND_API_KEY', 'PRIVACY_FROM', 'PRIVACY_REPLY_TO', 'PRIVACY_OFFICE_ENABLED',
  'PRIVACY_DISPATCH_KEYS', 'PRIVACY_DISPATCH_ENABLED']) delete process.env[key];
const originalFetch = globalThis.fetch;
const { db, nextMonth, now } = await import('../services/store.ts');
const { processVerificationMail } = await import('../services/account-mail.ts');
const { storedAuthorization } = await import('../services/authorization.ts');
const { publishAutomaticPolicy } = await import('../services/pilot.ts');
const { scheduleCoverage, scheduleCycles } = await import('../services/flow.ts');
const { tick } = await import('../services/worker.ts');

after(() => {
  globalThis.fetch = originalFetch;
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

async function signup(call: AccountApiCall, email: string) {
  let code: string | undefined;
  globalThis.fetch = mailFetch(async (url, input) => {
    assert.equal(url, 'https://api.resend.com/emails');
    const message = parseJson(input.body, accountMailWire);
    assert.deepEqual(message.to, [email]);
    code = message.text.match(/(?:Bestätigungscode|verification code): (\d{8})/)?.[1];
    return Response.json({ id: 'test-account-' + email });
  });
  const result = await call('/api/auth/signup', { email, password: 'Local verified test profile 9248' });
  assert.equal(result.status, 202, result.body);
  const challenge = namedCookie(cookies(result), '__Host-vergissmich-verification');
  assert.equal((await call('/api/state', undefined, challenge)).status, 401);
  assert.equal(await processVerificationMail(), true);
  const confirmed = await call('/api/auth/verify', { code: required(code) }, challenge);
  assert.equal(confirmed.status, 200, confirmed.body);
  return namedCookie(cookies(confirmed), '__Host-vergissmich');
}

const name = 'Fiktive Testperson';
function pendingOrder(email: string) {
  return {
    name, email, mode: 'live', enrollment: 'automatic', country: 'DE', brokers: [],
    awaitingCoverage: true, futureBrokers: true, consent: true, intervalMonths: 3,
    signature: { name, agent, version: 3 },
  };
}

function publish(routeIds: string[], country = 'DE') {
  publishAutomaticPolicy({ validUntil: new Date(Date.now() + 180 * 86400000).toISOString(),
    routes: routeIds.map((broker) => ({
      broker, countries: [country], channel: 'email', evidence: 'Synthetische Freigabe im isolierten Test',
      acceptsOnlineMandate: true, futureCoverage: true,
    })),
  });
}

test('Geprüftes Konto kann vor der ersten Freigabe unterschreiben, pausieren und später mit derselben Vollmacht starten', async () => {
  const email = 'scope-before-provider@example.invalid';
  const order = { ...pendingOrder(email), workEmail: true, excludedBrokers: ['hunter'] };
  let cookie = '';
  let signedPdf = '';
  await spawnApi(async (call) => {
    cookie = await signup(call, email);
    for (const invalid of [
      { awaitingCoverage: false }, { futureBrokers: false }, { brokers: ['hunter'] }, { country: 'GB' },
      { consent: false }, { signature: { ...order.signature, version: 2 } }, { signature: { ...order.signature, name: '' } },
    ]) assert.equal((await call('/api/profile', { ...order, ...invalid }, cookie)).status, 400);
    assert.equal((await call('/api/profile', { ...order, email: 'unverified@example.invalid' }, cookie)).status, 403);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM authorizations').get()?.n, 0);
    const started = await call('/api/profile', order, cookie);
    assert.equal(started.status, 200, started.body);
    const state = parseJson(started.body, stateWire);
    assert.equal(state.awaitingCoverage, true);
    assert.equal(state.futureCoverage, true);
    assert.equal(state.setupRequired, false);
    assert.equal(state.nextRun, null);
    assert.deepEqual(state.cases, []);
    const space = sqlText(db.prepare('SELECT space FROM accounts').get(), 'space');
    const signed = required(storedAuthorization(space));
    assert.deepEqual(signed.brokers, []);
    assert.equal(signed.coverageCountry, 'DE');
    signedPdf = signed.pdf;
    assert.equal((await call('/api/authorization', undefined, cookie)).headers['content-type'], 'application/pdf');
    assert.equal((await call('/api/profile', order, cookie)).status, 409);
    const interval = await call('/api/interval', { months: 2 }, cookie);
    assert.equal(interval.status, 200, interval.body);
    assert.equal(parseJson(interval.body, stateWire).nextRun, null);
    assert.equal((await call('/api/pause', { paused: true }, cookie)).status, 200);
  }, { PRIVACY_DEPLOYMENT: 'production' });

  Object.assign(process.env, { RESEND_API_KEY: 'synthetic-provider-key', PRIVACY_FROM: 'requests@example.invalid',
    PRIVACY_REPLY_TO: 'responses@example.invalid' });
  const firstRun = new Date(Date.now() + 7 * 86400000).toISOString();
  await spawnApi(async (call) => {
    const current = async () => parseJson((await call('/api/state', undefined, cookie)).body, stateWire);
    assert.equal((await current()).awaitingCoverage, true);
    publish(['getprospect', 'hunter']);
    scheduleCoverage(firstRun);
    assert.equal((await current()).cases.length, 0);
    assert.equal((await call('/api/coverage', { enabled: false }, cookie)).status, 200);
    assert.equal((await call('/api/pause', { paused: false }, cookie)).status, 200);
    scheduleCoverage(firstRun);
    scheduleCycles(firstRun);
    assert.equal((await current()).nextRun, null);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get()?.n, 0);
    assert.equal((await call('/api/coverage', { enabled: true }, cookie)).status, 200);
    publish(['getprospect'], 'AT');
    scheduleCoverage(firstRun);
    assert.equal((await current()).cases.length, 0);
    publish(['getprospect', 'hunter']);
    scheduleCoverage(firstRun);
    scheduleCoverage(firstRun);
    const active = await current();
    assert.equal(active.awaitingCoverage, false);
    assert.equal(active.nextRun, nextMonth(firstRun, 2));
    assert.deepEqual(active.cases.map(({ broker }) => broker), ['getprospect']);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get()?.n, 1);
    let deliveries = 0;
    globalThis.fetch = mailFetch(async (url, input) => {
      assert.equal(url, 'https://api.resend.com/emails');
      const mail = parseJson(input.body, brokerMailWire);
      assert.equal(mail.to, 'personal-data@getprospect.com');
      assert.deepEqual(mail.attachments, [{ filename: 'Vollmacht.pdf', content: signedPdf }]);
      assert.ok(mail.text.includes(email));
      deliveries++;
      return Response.json({ id: 'synthetic-provider-receipt' });
    });
    assert.equal(await tick(), true);
    await tick();
    assert.equal(deliveries, 1);
    assert.equal((await current()).cases[0].status, 'sent');

    const privateEmail = 'private-address-only@example.invalid';
    const privateCookie = await signup(call, privateEmail);
    const personal = pendingOrder(privateEmail);
    const selectable = await call('/api/profile', { ...personal, workEmail: true }, privateCookie);
    assert.equal(selectable.status, 409, selectable.body);
    const waiting = await call('/api/profile', personal, privateCookie);
    assert.equal(waiting.status, 200, waiting.body);
    assert.equal(parseJson(waiting.body, stateWire).awaitingCoverage, true);
    const withdrawn = await call('/api/withdraw', {}, privateCookie);
    assert.equal(withdrawn.status, 200, withdrawn.body);
    const stopped = parseJson(withdrawn.body, stateWire);
    assert.equal(stopped.awaitingCoverage, false);
    assert.equal(stopped.nextRun, null);
    publish(['hunter']);
    scheduleCoverage(now());
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases').get()?.n, 1);
  }, { PRIVACY_DEPLOYMENT: 'production' });
});
