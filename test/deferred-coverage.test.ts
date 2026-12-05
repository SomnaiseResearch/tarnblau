import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { cookies, mailFetch, namedCookie, spawnApi, type AccountApiCall } from './helpers/account-http.ts';
import { accountMailWire, brokerMailWire, familyInviteWire, stateWire } from './helpers/account-wire.ts';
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
const { processOfficeAutomation } = await import('../services/office.ts');

beforeEach(() => {
  db.exec('DELETE FROM spaces; DELETE FROM account_limits; DELETE FROM automatic_policy;');
});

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

test('Ein später freigegebener Verbraucher-Adresshändler erhält nur die bestätigte private Hauptadresse', async () => {
  Object.assign(process.env, { PRIVACY_OFFICE_ENABLED: '1', RESEND_API_KEY: 'synthetic-provider-key',
    PRIVACY_FROM: 'requests@example.invalid', PRIVACY_REPLY_TO: 'responses@example.invalid' });
  const email = 'private-consumer@example.invalid';
  await spawnApi(async (call) => {
    const cookie = await signup(call, email);
    const order = { ...pendingOrder(email), country: 'FR' };
    const accepted = await call('/api/profile', order, cookie);
    assert.equal(accepted.status, 200, accepted.body);
    const state = parseJson(accepted.body, stateWire);
    assert.equal(state.awaitingCoverage, true);
    assert.deepEqual(state.cases, []);

    const otherAddress = '3 exemple de rue, adresse de test';
    assert.equal((await call('/api/profile-data', { action: 'add', kind: 'address', value: otherAddress }, cookie)).status, 200);
    const space = sqlText(db.prepare('SELECT space FROM accounts').get(), 'space');
    const pdf = required(storedAuthorization(space)).pdf;
    const route = { broker: 'tagadamedia-fr', countries: ['FR'], channel: 'office', autoSubmit: 'email',
      acceptsOnlineMandate: true, acceptsServiceReply: true, evidence: 'Synthetische Freigabe ausschließlich für diesen Test' };
    const validUntil = new Date(Date.now() + 180 * 86400000).toISOString();
    publishAutomaticPolicy({ validUntil, routes: [route] });
    scheduleCoverage();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases').get()?.n, 0);
    assert.equal((await call('/api/pause', { paused: true }, cookie)).status, 200);
    publishAutomaticPolicy({ validUntil, routes: [{ ...route, futureCoverage: true }] });
    scheduleCoverage();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases').get()?.n, 0);
    assert.equal((await call('/api/pause', { paused: false }, cookie)).status, 200);
    scheduleCoverage();
    processOfficeAutomation();
    let deliveries = 0;
    globalThis.fetch = mailFetch(async (url, input) => {
      assert.equal(url, 'https://api.resend.com/emails');
      const mail = parseJson(input.body, brokerMailWire);
      assert.equal(mail.to, 'dpo@tagadamedia.com');
      assert.ok(mail.text.includes(email));
      assert.ok(!mail.text.includes(otherAddress));
      assert.deepEqual(mail.attachments, [{ filename: 'Vollmacht.pdf', content: pdf }]);
      deliveries++;
      return Response.json({ id: 'synthetic-fr-receipt' });
    });
    assert.equal(await tick(), true);
    scheduleCoverage();
    processOfficeAutomation();
    await tick();
    assert.equal(deliveries, 1);
    const current = parseJson((await call('/api/state', undefined, cookie)).body, stateWire);
    assert.equal(current.awaitingCoverage, false);
    assert.deepEqual(current.cases.map(({ broker, status }) => ({ broker, status })), [{ broker: 'tagadamedia-fr', status: 'sent' }]);
  }, { PRIVACY_DEPLOYMENT: 'production' });
});

test('Fortlaufende Beauftragung prüft das damals angezeigte Länderangebot innerhalb der Profiltransaktion', async () => {
  Object.assign(process.env, { RESEND_API_KEY: 'synthetic-provider-key',
    PRIVACY_FROM: 'requests@example.invalid', PRIVACY_REPLY_TO: 'responses@example.invalid' });
  publish(['getprospect', 'hunter']);
  await spawnApi(async (call) => {
    const email = 'presentation-scope@example.invalid';
    const cookie = await signup(call, email);
    const before = parseJson((await call('/api/state', undefined, cookie)).body, stateWire);
    const offered = required(before.automaticRoutes).filter(({ country }) => country === 'DE')
      .map(({ id, channel, identifiers }) => ({ id, channel, identifiers }));
    const order = { ...pendingOrder(email), awaitingCoverage: false, workEmail: true, brokers: ['getprospect'] };
    assert.equal(offered.length, 2);

    publish(['getprospect']);
    const stale = await call('/api/profile', { ...order, presentedRoutes: offered }, cookie);
    assert.equal(stale.status, 409, stale.body);
    publish(['getprospect', 'hunter']);
    const one = required(offered[0]);
    const two = required(offered[1]);
    for (const presentedRoutes of [
      null, [one, one], [one, { ...two, channel: 'drp' }], [one, { ...two, identifiers: ['email'] }],
      [one, { ...two, country: 'AT' }],
    ]) {
      const refused = await call('/api/profile', { ...order, presentedRoutes }, cookie);
      assert.equal(refused.status, 409, refused.body);
    }
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM authorizations').get()?.n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pilot_scopes').get()?.n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get()?.n, 0);

    const accepted = await call('/api/profile', { ...order, excludedBrokers: ['hunter'],
      presentedRoutes: [two, one].map(({ identifiers, ...route }) => ({ ...route, identifiers: [...identifiers].reverse() })),
    }, cookie);
    assert.equal(accepted.status, 200, accepted.body);
    assert.deepEqual(parseJson(accepted.body, stateWire).cases.map(({ broker }) => broker), ['getprospect']);
  }, { PRIVACY_DEPLOYMENT: 'production' });
});

test('Laufende und wartende Aufträge melden fehlende Wege und Betreiberwechsel ohne Übertragung der Vollmacht', async () => {
  Object.assign(process.env, { RESEND_API_KEY: 'synthetic-provider-key',
    PRIVACY_FROM: 'requests@example.invalid', PRIVACY_REPLY_TO: 'responses@example.invalid' });
  let memberCookie = '';
  let waitingCookie = '';
  let managerCookie = '';
  let pdf = '';
  const memberEmail = 'active-status@example.invalid';
  const familyWire = z.object({ members: z.array(z.object({ email: z.string(), summary: z.unknown() })),
    invites: z.array(z.object({ id: z.string() })) });
  const state = async (call: AccountApiCall, cookie: string) =>
    parseJson((await call('/api/state', undefined, cookie)).body, stateWire);
  const familySummary = async (call: AccountApiCall) => {
    const family = parseJson((await call('/api/family', undefined, managerCookie)).body, familyWire);
    return family.members.find(({ email }) => email === memberEmail)?.summary;
  };
  await spawnApi(async (call) => {
    managerCookie = await signup(call, 'summary-manager@example.invalid');
    memberCookie = await signup(call, memberEmail);
    const waitingEmail = 'waiting-status@example.invalid';
    waitingCookie = await signup(call, waitingEmail);
    const pending = await call('/api/profile', { ...pendingOrder(waitingEmail), country: 'AT', presentedRoutes: [] }, waitingCookie);
    assert.equal(pending.status, 200, pending.body);

    assert.equal((await call('/api/family', { action: 'create' }, managerCookie)).status, 200);
    const invitation = parseJson((await call('/api/family', { action: 'invite' }, managerCookie)).body, familyInviteWire);
    assert.equal((await call('/api/family', { action: 'join', token: invitation.invitation.token,
      shareSummary: true }, memberCookie)).status, 200);
    const family = parseJson((await call('/api/family', undefined, managerCookie)).body, familyWire);
    assert.equal((await call('/api/family', { action: 'approve', inviteId: required(family.invites[0]).id }, managerCookie)).status, 200);
    assert.deepEqual(await familySummary(call), { active: false, open: 0, completed: 0 });

    publish(['getprospect']);
    const order = { ...pendingOrder(memberEmail), awaitingCoverage: false, workEmail: true, brokers: ['getprospect'] };
    const started = await call('/api/profile', order, memberCookie);
    assert.equal(started.status, 200, started.body);
    assert.equal((await state(call, memberCookie)).automaticDeliveryUnavailable, false);
    assert.deepEqual(await familySummary(call), { active: true, open: 1, completed: 0 });
    pdf = (await call('/api/authorization', undefined, memberCookie)).body;

    publish([]);
    assert.equal((await state(call, memberCookie)).automaticDeliveryUnavailable, true);
    assert.equal((await state(call, memberCookie)).mandateAgentChanged, false);
    assert.deepEqual(await familySummary(call), { active: false, open: 1, completed: 0 });
    publish(['hunter']);
    assert.equal((await state(call, memberCookie)).automaticDeliveryUnavailable, true);
    publish(['getprospect']);
    assert.equal((await state(call, memberCookie)).automaticDeliveryUnavailable, false);
    assert.deepEqual(await familySummary(call), { active: true, open: 1, completed: 0 });
  }, { PRIVACY_DEPLOYMENT: 'production' });

  const otherAgent = 'Andere Vertretung im Funktionstest';
  process.env.PRIVACY_MANDATE_AGENT = otherAgent;
  try {
    publishAutomaticPolicy({ validUntil: new Date(Date.now() + 180 * 86400000).toISOString(), routes: [{
      broker: 'getprospect', countries: ['DE', 'AT'], channel: 'email', evidence: 'Synthetische Folgefreigabe',
      acceptsOnlineMandate: true, futureCoverage: true,
    }] });
    await spawnApi(async (call) => {
      scheduleCoverage();
      const active = await state(call, memberCookie);
      assert.equal(active.automaticDeliveryUnavailable, true);
      assert.equal(active.mandateAgentChanged, true);
      assert.deepEqual(await familySummary(call), { active: false, open: 1, completed: 0 });
      const waiting = await state(call, waitingCookie);
      assert.equal(waiting.awaitingCoverage, true);
      assert.equal(waiting.mandateAgentChanged, true);
      assert.equal(waiting.automaticDeliveryUnavailable, false);
      assert.deepEqual(waiting.cases, []);
      assert.equal(waiting.nextRun, null);
      assert.equal((await call('/api/authorization', undefined, memberCookie)).body, pdf);
      assert.equal((await call('/api/export', undefined, memberCookie)).status, 200);
      assert.equal((await call('/api/withdraw', {}, waitingCookie)).status, 200);
      assert.equal((await state(call, waitingCookie)).mandateAgentChanged, false);
    }, { PRIVACY_DEPLOYMENT: 'production' });
  } finally {
    process.env.PRIVACY_MANDATE_AGENT = agent;
  }
});

test('Die Zustimmung zur Veröffentlichungssperre bindet die angezeigte Route und die ausgewählte Vollmacht', async () => {
  Object.assign(process.env, { PRIVACY_OFFICE_ENABLED: '1', RESEND_API_KEY: 'synthetic-provider-key',
    PRIVACY_FROM: 'requests@example.invalid', PRIVACY_REPLY_TO: 'responses@example.invalid' });
  const broker = 'dastelefonbuch';
  const email = 'directory-consent@example.invalid';
  publishAutomaticPolicy({ validUntil: '2099-01-01', routes: [{
    broker, countries: ['DE'], channel: 'office', autoSubmit: 'email',
    evidence: 'Synthetisch geprüfte Vertretung im Funktionstest', acceptsOnlineMandate: true, acceptsServiceReply: true,
    phoneEmailEvidence: 'https://www.telefonbuch.de/Datenschutz',
  }] });
  await spawnApi(async (call) => {
    const cookie = await signup(call, email);
    const state = parseJson((await call('/api/state', undefined, cookie)).body, z.object({
      automaticRoutes: z.array(z.object({ id: z.string(), channel: z.string(), identifiers: z.array(z.string()),
        removalScope: z.literal('directory_listing') })),
    }));
    const route = required(state.automaticRoutes.find(r => r.id === broker));
    const order = { ...pendingOrder(email), phone: '+493012345678', awaitingCoverage: false, futureBrokers: false,
      brokers: [broker], signature: { name, agent, version: 6 } };
    const previous = { id: route.id, channel: route.channel, identifiers: route.identifiers };
    const stale = await call('/api/profile', { ...order, presentedRoutes: [previous] }, cookie);
    assert.equal(stale.status, 409, stale.body);
    const oldTerms = await call('/api/profile', { ...order, presentedRoutes: [route], signature: { name, agent, version: 2 } }, cookie);
    assert.equal(oldTerms.status, 400, oldTerms.body);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM authorizations').get()?.n, 0);
    const active = await call('/api/profile', { ...order, presentedRoutes: [route] }, cookie);
    assert.equal(active.status, 200, active.body);
    const record = required(storedAuthorization(sqlText(db.prepare('SELECT space FROM accounts').get(), 'space')));
    assert.deepEqual(record.directoryBrokers, [broker]);
  }, { PRIVACY_DEPLOYMENT: 'production' });
});
