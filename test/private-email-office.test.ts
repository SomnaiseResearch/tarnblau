import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { z } from 'zod';
import { brokerMailWire } from './helpers/account-wire.ts';
import type { BrokerMail } from './helpers/account-wire.ts';
import { required, sqlText } from './helpers/sql.ts';
import type { ActiveAccount } from '../services/accounts.ts';
import type { Broker } from '../services/engine-types.ts';
import type { PilotScope } from '../services/pilot-types.ts';

const runtime = mkdtempSync(join(tmpdir(), 'privacy-private-email-office-'));
const agent = 'Synthetische EU-Vertretung';
Object.assign(process.env, {
  PRIVACY_DATA: runtime,
  PRIVACY_DEPLOYMENT: '',
  PRIVACY_MANDATE_AGENT: agent,
  PRIVACY_OFFICE_ENABLED: '1',
  PRIVACY_ACCOUNT_FROM: 'login@example.invalid',
  PRIVACY_ACCOUNT_RESEND_KEY: 'synthetic-account-key',
  PRIVACY_FROM: 'privacy@example.invalid',
  PRIVACY_REPLY_TO: 'reply@example.invalid',
  RESEND_API_KEY: 'synthetic-broker-key',
});
delete process.env.PRIVACY_DISPATCH_KEYS;
const { brokerById, db, digest, now, seal, unseal } = await import('../services/store.ts');
const { storedAuthorization } = await import('../services/authorization.ts');
const { activeAccount, registerAccount, verifyAccountEmail } = await import('../services/accounts.ts');
const { beginLinkedEmail, removeProfileData, verifyLinkedEmail } = await import('../services/profile-data.ts');
const { makePilotInvite, publishAutomaticPolicy } = await import('../services/pilot.ts');
const { claimOfficeTask, finishOfficeTask, processOfficeAutomation } = await import('../services/office.ts');
const {
  caseDetail, createProfile, recordReply, scheduleChangedMail, scheduleCoverage, scheduleCycles,
  scheduleDueFollowups, scheduleProfileRetries, snapshot,
} = await import('../services/flow.ts');
const { tick } = await import('../services/worker.ts');

const name = 'Fiktive Privatperson';
const primary = 'primary@example.invalid';
const first = 'first-alias@example.invalid';
const second = 'second-alias@example.invalid';
const pending = 'unconfirmed-alias@example.invalid';
const mail: BrokerMail[] = [];
const fetchBeforeTests = globalThis.fetch;

beforeEach(() => {
  db.exec('DELETE FROM spaces; DELETE FROM account_verification_intents; DELETE FROM account_limits; DELETE FROM automatic_policy;');
  mail.length = 0;
  globalThis.fetch = async (target, options) => {
    assert.equal(String(target), 'https://api.resend.com/emails');
    assert.equal(options?.method, 'POST');
    const body = options?.body;
    assert.ok(typeof body === 'string');
    mail.push(brokerMailWire.parse(JSON.parse(body)));
    return Response.json({ id: 'synthetic-receipt-' + mail.length });
  };
});
after(() => {
  globalThis.fetch = fetchBeforeTests;
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

function verificationCode(browser: string) {
  const row = db.prepare('SELECT mail FROM account_verification_intents WHERE browser_hash=?').get(digest(browser));
  return z.object({ code: z.string() }).parse(unseal<unknown>(sqlText(row, 'mail'))).code;
}

async function verifiedAccount() {
  const started = await registerAccount({ email: primary, password: 'Local test passport 9123' }, { verifyEmail: true });
  assert.ok('browser' in started);
  const account = required(activeAccount(verifyAccountEmail(started.browser, verificationCode(started.browser))));
  assert.equal(account.emailVerified, true);
  return account;
}

function linkEmail(account: ActiveAccount, email: string) {
  const started = beginLinkedEmail(account, email, false);
  assert.ok('browser' in started);
  const linked = verifyLinkedEmail(account, started.browser, verificationCode(started.browser));
  return required(linked.items.find((item) => item.value === email), 'The confirmed address was not linked.');
}

function policyRoute(broker: string, extra: Record<string, unknown> = {}) {
  return {
    broker, countries: ['FR'], channel: 'office', autoSubmit: 'email',
    evidence: 'Synthetisch geprüfter Vertretungsweg und Dienstpostfach',
    acceptsOnlineMandate: true, acceptsServiceReply: true, ...extra,
  };
}

function publish(route: ReturnType<typeof policyRoute>) {
  return publishAutomaticPolicy({ validUntil: '2099-01-01T00:00:00Z', routes: [route] });
}

async function automaticProfile(account: ActiveAccount, ids: string[], waiting = false, country = 'FR') {
  await createProfile(account.space, {
    name, email: account.email, country, mode: 'live', enrollment: 'automatic', consent: true,
    signature: { name, version: waiting ? 3 : 2, agent }, brokers: ids,
    ...(waiting ? { futureBrokers: true, awaitingCoverage: true, excludedBrokers: [] } : {}),
  }, false, account);
}

function queued(caseId: string, kind: 'initial' | 'followup' = 'initial') {
  const row = db.prepare("SELECT id,payload FROM jobs WHERE case_id=? AND kind=? AND stage='waiting'")
    .get(caseId, kind);
  const id = sqlText(row, 'id');
  const draft = z.object({
    text: z.string(), targetedIdentifierKeys: z.array(z.string()).optional(),
  }).parse(unseal<unknown>(sqlText(row, 'payload')));
  return { id, ...draft };
}

async function expectIndividualDelivery(address: string, recipient: string) {
  const count = mail.length;
  assert.equal(await tick(), true);
  assert.equal(mail.length, count + 1);
  const message = required(mail.at(-1));
  assert.equal(message.to, recipient);
  for (const candidate of [primary, first, second, pending])
    assert.equal(message.text.includes(candidate), candidate === address, 'Only the current address may leave the workspace.');
  assert.equal(message.attachments.length, 1);
}

test('Freigegebener privater E-Mail-Weg versendet seriell, prüft Antworten und hält Änderungen ein', async () => {
  const broker = 'tagadamedia-fr';
  for (const extra of [{ acceptsServiceReply: undefined }, { acceptsServiceReply: false }, { acceptsOnlineMandate: false }])
    assert.throws(() => publish(policyRoute(broker, extra)));
  assert.equal(publish(policyRoute(broker)).routes, 1);
  const account = await verifiedAccount();
  const removable = linkEmail(account, first);
  linkEmail(account, second);
  beginLinkedEmail(account, pending, false);
  await automaticProfile(account, [broker]);

  const c = required(snapshot(account.space).cases[0]);
  processOfficeAutomation();
  const initial = queued(c.id);
  assert.equal(initial.targetedIdentifierKeys?.length, 1);
  await expectIndividualDelivery(primary, 'dpo@tagadamedia.com');
  db.prepare("UPDATE cases SET due=? WHERE id=?").run(new Date(Date.now() - 60000).toISOString(), c.id);
  scheduleDueFollowups();
  const followup = queued(c.id, 'followup');
  assert.match(followup.text, new RegExp('Original transmission: ' + initial.id));
  assert.equal(await tick(), true);
  const followupMail = required(mail.at(-1));
  assert.equal(mail.length, 2);
  assert.deepEqual(followupMail.attachments, []);
  for (const address of [primary, first, second, pending]) assert.ok(!followupMail.text.includes(address));

  const suppression = { status: 'suppressed', suppressionScope: 'Fiktiver Werbedatenbestand', note: 'Synthetischer Beleg' };
  assert.throws(() => recordReply(account.space, c.id, suppression, 'operator'), /Versandreferenz/);
  recordReply(account.space, c.id, { ...suppression, deliveryId: initial.id }, 'operator');
  scheduleProfileRetries();
  processOfficeAutomation();
  const obsolete = queued(c.id);
  assert.ok(obsolete.text.includes(first));
  assert.ok(!obsolete.text.includes(second));
  removeProfileData(account, removable.id);
  assert.equal(await tick(), true);
  assert.equal(mail.length, 2);
  assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(obsolete.id), 'stage'), 'data_changed');
  scheduleChangedMail();
  processOfficeAutomation();
  const replacement = queued(c.id);
  assert.notEqual(replacement.id, obsolete.id);

  await expectIndividualDelivery(second, 'dpo@tagadamedia.com');
  const result = { status: 'confirmed', note: 'Synthetischer Abschluss' };
  assert.throws(() => recordReply(account.space, c.id, { ...result, deliveryId: initial.id }, 'operator'), /aktuellen Versand/);
  recordReply(account.space, c.id, { ...result, deliveryId: replacement.id }, 'operator');
  const coverage = caseDetail(account.space, c.id).identifierCoverage;
  assert.equal(coverage.find(({ value }) => value === primary)?.result, 'suppressed');
  assert.equal(coverage.find(({ value }) => value === second)?.result, 'confirmed');
  assert.ok(!coverage.some(({ value }) => value === first || value === pending));

  scheduleProfileRetries();
  assert.equal(await tick(), false);
  scheduleCycles(required(snapshot(account.space).nextRun));
  processOfficeAutomation();
  await expectIndividualDelivery(second, 'dpo@tagadamedia.com');
});

test('Betreute Office-Mail zeigt und sendet immer nur eine bestätigte Adresse', async () => {
  const broker = 'zecible-note-bleue-fr';
  const account = await verifiedAccount();
  linkEmail(account, first);
  const pilotCode = makePilotInvite({
    name, email: primary, country: 'FR', validUntil: '2099-01-01T00:00:00Z', brokers: [broker], assisted: true,
  }).token;
  await createProfile(account.space, {
    name, email: primary, country: 'FR', mode: 'live', consent: true, pilotCode, brokers: [broker],
    signature: { name, version: 2, agent },
  }, false, account);
  const c = required(snapshot(account.space).cases[0]);
  const firstClaim = claimOfficeTask(c.id);
  assert.deepEqual(firstClaim.identifiers, { email: primary });
  finishOfficeTask({ ...firstClaim, result: 'queue-email', evidence: 'Synthetisch geprüfter betreuter Weg' });
  const primaryJob = queued(c.id);
  await expectIndividualDelivery(primary, 'confidentialite@zecible.fr');
  recordReply(account.space, c.id, {
    status: 'confirmed', deliveryId: primaryJob.id, note: 'Synthetische Löschbestätigung',
  }, 'operator');
  scheduleProfileRetries();
  const secondClaim = claimOfficeTask(c.id);
  assert.deepEqual(secondClaim.identifiers, { email: first });
  finishOfficeTask({ ...secondClaim, result: 'queue-email', evidence: 'Synthetisch geprüfter betreuter Weg' });
  await expectIndividualDelivery(first, 'confidentialite@zecible.fr');
});

test('Ein später freigegebener Adresshändler erhält nur die bestätigte Hauptadresse', async () => {
  const account = await verifiedAccount();
  linkEmail(account, first);
  await automaticProfile(account, [], true);
  assert.equal(snapshot(account.space).awaitingCoverage, true);
  const broker = 'tagadamedia-fr';
  assert.equal(publish(policyRoute(broker, { futureCoverage: true })).routes, 1);
  scheduleCoverage(now());
  const c = required(snapshot(account.space).cases[0]);
  processOfficeAutomation();
  const firstJob = queued(c.id);
  await expectIndividualDelivery(primary, 'dpo@tagadamedia.com');
  recordReply(account.space, c.id, {
    status: 'confirmed', deliveryId: firstJob.id, note: 'Synthetische Löschbestätigung',
  }, 'operator');
  scheduleProfileRetries();
  processOfficeAutomation();
  assert.equal(await tick(), false);
  assert.equal(mail.length, 1);
});

test('Ividence verarbeitet eine bestätigte Adresse pro Nachricht und beschränkt die Anfrage auf Newsli', async () => {
  const broker = 'ividence-newsli-fr';
  assert.throws(() => publish(policyRoute(broker, { futureCoverage: true })), /fortlaufenden Vollmacht/);
  assert.equal(publish(policyRoute(broker)).routes, 1);
  const account = await verifiedAccount();
  linkEmail(account, first);
  beginLinkedEmail(account, pending, false);
  await automaticProfile(account, [broker]);
  const c = required(snapshot(account.space).cases[0]);
  processOfficeAutomation();
  const initial = queued(c.id);
  await expectIndividualDelivery(primary, 'privacy@ividence.com');
  const primaryMail = required(mail[0]);
  assert.match(primaryMail.text, /Ividence's own Newsli Media editorial newsletters/);
  assert.ok(!primaryMail.text.includes(name));

  db.prepare('UPDATE cases SET due=? WHERE id=?').run(new Date(Date.now() - 60000).toISOString(), c.id);
  scheduleDueFollowups();
  const followup = queued(c.id, 'followup');
  assert.ok(followup.text.includes('Original transmission: ' + initial.id));
  assert.equal(await tick(), true);
  const followupMail = required(mail[1]);
  assert.equal(followupMail.to, primaryMail.to);
  assert.deepEqual(followupMail.attachments, []);
  for (const value of [name, primary, first, pending]) assert.ok(!followupMail.text.includes(value));

  const result = { status: 'confirmed', note: 'Synthetische Löschbestätigung' };
  recordReply(account.space, c.id, { ...result, deliveryId: initial.id }, 'operator');
  scheduleProfileRetries();
  processOfficeAutomation();
  const next = queued(c.id);
  assert.notEqual(next.id, initial.id);
  await expectIndividualDelivery(first, 'privacy@ividence.com');
  assert.ok(!required(mail[2]).text.includes(name));
  assert.throws(() => recordReply(account.space, c.id, { ...result, deliveryId: initial.id }, 'operator'), /aktuellen Versand/);
  recordReply(account.space, c.id, { ...result, deliveryId: next.id }, 'operator');
  const coverage = caseDetail(account.space, c.id).identifierCoverage;
  assert.deepEqual(coverage.map(({ value, result }) => [value, result]), [[primary, 'confirmed'], [first, 'confirmed']]);
  assert.ok(coverage.every(({ history }) => history.length === 1));
});

test('LoudingAds erhält in Spanien Name und jeweils eine Adresse und hält geänderte Freigaben zurück', async () => {
  const broker = 'loudingads-es';
  const recipient = 'info@loudingads.com';
  const route = policyRoute(broker, { countries: ['ES'] });
  const validUntil = '2099-01-01T00:00:00Z';
  assert.throws(() => publish(policyRoute(broker)), /Land/);
  assert.throws(() => publish({ ...route, acceptsServiceReply: false }), /E-Mail-Einreichung/);
  assert.throws(() => publish({ ...route, acceptsOnlineMandate: false }), /Online-Vollmacht/);
  assert.equal(publish(route).routes, 1);
  const account = await verifiedAccount();
  linkEmail(account, first);
  await automaticProfile(account, [broker], false, 'ES');
  const signedBeforeRefresh = required(storedAuthorization(account.space));
  const c = required(snapshot(account.space).cases[0]);
  processOfficeAutomation();
  const primaryJob = queued(c.id);
  publishAutomaticPolicy({ validUntil, routes: [] });
  assert.equal(await tick(), true);
  assert.equal(mail.length, 0);
  assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(primaryJob.id), 'stage'), 'scope_blocked');
  publish(route);
  processOfficeAutomation();
  assert.equal(queued(c.id).id, primaryJob.id);

  const original = required(brokerById.get(broker));
  const changedRights = 'https://fixture.example.invalid/changed-rights-document';
  const privateEmailMatch = { ...required(original.privateEmailMatch), rights: changedRights };
  brokerById.set(broker, { ...original, privateEmailMatch, sources: [...original.sources, changedRights] });
  try {
    assert.equal(await tick(), true);
    assert.equal(mail.length, 0);
    assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(primaryJob.id), 'stage'), 'scope_blocked');
    publish(policyRoute(broker, { countries: ['ES'], autoSubmit: undefined }));
    processOfficeAutomation();
    assert.equal(await tick(), false);
    assert.equal(publish(route).routes, 1);
    processOfficeAutomation();
    assert.equal(queued(c.id).id, primaryJob.id);
    await expectIndividualDelivery(primary, recipient);
    assert.equal(await tick(), false);
    assert.deepEqual(storedAuthorization(account.space), signedBeforeRefresh);
  } finally {
    brokerById.set(broker, original);
  }
  publish(route);
  assert.ok(required(mail[0]).text.includes('Name: ' + name));
  assert.ok(required(mail[0]).text.includes('Email address: ' + primary));
  assert.match(required(mail[0]).text, /consumer advertising records for which LoudingAds S\.L\. is the controller/);
  db.prepare('UPDATE cases SET due=? WHERE id=?').run(new Date(Date.now() - 60000).toISOString(), c.id);
  scheduleDueFollowups();
  assert.ok(queued(c.id, 'followup').text.includes('Original transmission: ' + primaryJob.id));
  assert.equal(await tick(), true);
  const followup = required(mail[1]);
  assert.deepEqual(followup.attachments, []);
  for (const value of [name, primary, first]) assert.ok(!followup.text.includes(value));

  const result = { status: 'confirmed', note: 'Synthetische Löschbestätigung' };
  recordReply(account.space, c.id, { ...result, deliveryId: primaryJob.id }, 'operator');
  scheduleProfileRetries();
  processOfficeAutomation();
  const aliasJob = queued(c.id);
  for (const change of [
    { email: 'changed@example.invalid' },
    { requestScope: 'a different data processing purpose' },
    { requestSubject: 'Different request subject' },
    { regions: ['ES', 'FR'] },
    { category: 'Werbedaten' },
  ] satisfies Partial<Broker>[]) {
    brokerById.set(broker, { ...original, ...change });
    try {
      assert.equal(await tick(), true);
      assert.equal(mail.length, 2);
      assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(aliasJob.id), 'stage'), 'scope_blocked');
      publish(route);
      processOfficeAutomation();
      assert.equal(await tick(), false);
      assert.equal(snapshot(account.space).automaticDeliveryUnavailable, true);
    } finally {
      brokerById.set(broker, original);
    }
    publish(route);
    processOfficeAutomation();
    assert.equal(queued(c.id).id, aliasJob.id);
  }
  await expectIndividualDelivery(first, recipient);
  assert.ok(required(mail[2]).text.includes('Name: ' + name));
  assert.ok(required(mail[2]).text.includes('Email address: ' + first));
  recordReply(account.space, c.id, { ...result, deliveryId: aliasJob.id }, 'operator');
  const coverage = caseDetail(account.space, c.id).identifierCoverage;
  assert.deepEqual(coverage.map(({ value, result }) => [value, result]), [[primary, 'confirmed'], [first, 'confirmed']]);

  scheduleProfileRetries();
  scheduleCycles(required(snapshot(account.space).nextRun));
  processOfficeAutomation();
  const outgoing = queued(c.id);
  brokerById.set(broker, { ...original, identifiers: ['email'] });
  try {
    publish(route);
    assert.equal(await tick(), true);
    assert.equal(mail.length, 3);
    assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(outgoing.id), 'stage'), 'data_changed');
    scheduleChangedMail();
    processOfficeAutomation();
    assert.equal(await tick(), false);
  } finally {
    brokerById.set(broker, original);
  }
});

test('Fortlaufend aufgenommene Privatmail-Routen behalten nach neuer Quellenfreigabe nur den Hauptabgleich', async () => {
  const broker = 'loudingads-es';
  const route = policyRoute(broker, { countries: ['ES'], futureCoverage: true });
  const account = await verifiedAccount();
  linkEmail(account, first);
  await automaticProfile(account, [], true, 'ES');
  const originalAuthorization = required(storedAuthorization(account.space));
  publish(route);
  scheduleCoverage(now());
  const c = required(snapshot(account.space).cases[0]);
  processOfficeAutomation();
  const job = queued(c.id);
  const original = required(brokerById.get(broker));
  const lookup = 'https://fixture.example.invalid/updated-lookup-source';
  const privateEmailMatch = { ...required(original.privateEmailMatch), lookup };
  brokerById.set(broker, { ...original, privateEmailMatch, sources: [...original.sources, lookup] });
  try {
    assert.equal(await tick(), true);
    assert.equal(mail.length, 0);
    publish(policyRoute(broker, { countries: ['ES'], futureCoverage: false }));
    processOfficeAutomation();
    assert.equal(await tick(), false);
    publish(route);
    processOfficeAutomation();
    assert.equal(queued(c.id).id, job.id);
    await expectIndividualDelivery(primary, 'info@loudingads.com');
    assert.ok(required(mail[0]).text.includes('Name: ' + name));
    assert.deepEqual(storedAuthorization(account.space), originalAuthorization);
    recordReply(account.space, c.id, {
      status: 'confirmed', note: 'Synthetische Löschbestätigung', deliveryId: job.id,
    }, 'operator');
    scheduleProfileRetries();
    processOfficeAutomation();
    assert.equal(await tick(), false);
    assert.equal(mail.length, 1);
  } finally {
    brokerById.set(broker, original);
  }
});

test('Alte Privatmail-Aufträge ohne gespeicherten Umfang bleiben nach Quellenwechsel angehalten', async () => {
  const broker = 'ividence-newsli-fr';
  const route = policyRoute(broker);
  const account = await verifiedAccount();
  publish(route);
  await automaticProfile(account, [broker]);
  const readScope = db.prepare('SELECT scope FROM pilot_scopes WHERE space=?');
  const scope = unseal<PilotScope>(sqlText(readScope.get(account.space), 'scope'));
  assert.ok(scope.automatic);
  const pinned = required(scope.routes.find(({ id }) => id === broker));
  assert.ok(pinned.privateMailScope);
  delete pinned.privateMailScope;
  db.prepare('UPDATE pilot_scopes SET scope=? WHERE space=?').run(seal(scope), account.space);
  const c = required(snapshot(account.space).cases[0]);
  processOfficeAutomation();
  const job = queued(c.id);
  const original = required(brokerById.get(broker));
  const rights = 'https://fixture.example.invalid/new-legacy-rights-source';
  const privateEmailMatch = { ...required(original.privateEmailMatch), rights };
  brokerById.set(broker, { ...original, privateEmailMatch, sources: [...original.sources, rights] });
  try {
    publish(route);
    assert.equal(await tick(), true);
    processOfficeAutomation();
    assert.equal(await tick(), false);
    assert.equal(mail.length, 0);
    assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(job.id), 'stage'), 'scope_blocked');
  } finally {
    brokerById.set(broker, original);
  }
  publish(route);
  processOfficeAutomation();
  await expectIndividualDelivery(primary, 'privacy@ividence.com');
});

test('Die katalogisierte Quellenstruktur erhält die Freigabe bisheriger Privatmail-Wege', async () => {
  const broker = 'tagadamedia-fr';
  const account = await verifiedAccount();
  const current = required(brokerById.get(broker));
  const { privateEmailMatch, ...previous } = current;
  assert.ok(privateEmailMatch);
  brokerById.set(broker, previous);
  try {
    publish(policyRoute(broker));
    await automaticProfile(account, [broker]);
  } finally {
    brokerById.set(broker, current);
  }
  processOfficeAutomation();
  await expectIndividualDelivery(primary, 'dpo@tagadamedia.com');
});
