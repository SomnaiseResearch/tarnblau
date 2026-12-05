import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { z } from 'zod';
import { brokerMailWire, type BrokerMail } from './helpers/account-wire.ts';
import { required, sqlText } from './helpers/sql.ts';
import type { ActiveAccount } from '../services/accounts.ts';

const runtime = mkdtempSync(join(tmpdir(), 'privacy-private-directory-'));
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
const { db, digest, unseal } = await import('../services/store.ts');
const { activeAccount, registerAccount, verifyAccountEmail } = await import('../services/accounts.ts');
const { addProfileData, beginLinkedEmail, removeProfileData, verifyLinkedEmail } = await import('../services/profile-data.ts');
const { hasDirectoryMandate } = await import('../services/authorization.ts');
const { makePilotInvite, publishAutomaticPolicy } = await import('../services/pilot.ts');
const { claimOfficeTask, finishOfficeTask, processOfficeAutomation } = await import('../services/office.ts');
const { acceptPartner } = await import('../services/partner.ts');
const {
  caseDetail, createProfile, exportSpace, recordReply, scheduleChangedMail, scheduleCycles,
  scheduleDueFollowups, scheduleProfileRetries, snapshot, withdraw,
} = await import('../services/flow.ts');
const { tick } = await import('../services/worker.ts');

const broker = 'dastelefonbuch';
const inbox = 'eintragsservice@dtme.de';
const name = 'Synthetisches Testprofil';
const email = 'primary@example.invalid';
const alias = 'alias@example.invalid';
const address = 'Testweg 1, 00000 Musterort';
const primary = '+4911512345678';
const removed = '+4911512345679';
const additional = '+4911512345680';
const evidence = 'https://www.telefonbuch.de/Datenschutz';
const validUntil = '2099-01-01T00:00:00Z';
const route = {
  broker, countries: ['DE'], channel: 'office', autoSubmit: 'email', phoneEmailEvidence: evidence,
  evidence: 'Synthetisch geprüfter Vertretungsweg und Dienstpostfach',
  acceptsOnlineMandate: true, acceptsServiceReply: true,
};
const mail: BrokerMail[] = [];
const fetchBeforeTests = globalThis.fetch;

beforeEach(() => {
  db.exec('DELETE FROM spaces; DELETE FROM account_verification_intents; DELETE FROM account_limits; DELETE FROM automatic_policy;');
  mail.length = 0;
  globalThis.fetch = async (target, options) => {
    assert.equal(String(target), 'https://api.resend.com/emails');
    assert.equal(options?.method, 'POST');
    assert.ok(typeof options.body === 'string');
    mail.push(brokerMailWire.parse(JSON.parse(options.body)));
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
  const started = await registerAccount({ email, password: 'Local test passport 9123' }, { verifyEmail: true });
  assert.ok('browser' in started);
  return required(activeAccount(verifyAccountEmail(started.browser, verificationCode(started.browser))));
}

function linkAlias(account: ActiveAccount) {
  const started = beginLinkedEmail(account, alias, false);
  assert.ok('browser' in started);
  verifyLinkedEmail(account, started.browser, verificationCode(started.browser));
}

function initialProfile(version = 6) {
  return {
    name, email, country: 'DE', phone: primary, mode: 'live', consent: true, brokers: [broker],
    signature: { name, version, agent },
  };
}

function queued(caseId: string, kind: 'initial' | 'followup' = 'initial') {
  const row = db.prepare("SELECT id,payload FROM jobs WHERE case_id=? AND kind=? AND stage='waiting'").get(caseId, kind);
  const draft = z.object({ text: z.string(), targetedIdentifierKeys: z.array(z.string()) })
    .parse(unseal<unknown>(sqlText(row, 'payload')));
  assert.equal(draft.targetedIdentifierKeys.length, 1);
  return { id: sqlText(row, 'id'), text: draft.text };
}

async function expectDelivery(phone: string) {
  const count = mail.length;
  assert.equal(await tick(), true);
  assert.equal(mail.length, count + 1);
  const message = required(mail.at(-1));
  assert.equal(message.to, inbox);
  assert.match(message.subject, /^Widerspruch gegen die Veröffentlichung eines privaten Verzeichniseintrags /);
  assert.match(message.text, /aus Das Telefonbuch und Das Örtliche/);
  assert.match(message.text, /widerspricht der weiteren Veröffentlichung dieses Eintrags/);
  assert.deepEqual(message.text.split('\n').filter(line => /^(?:Name|Rufnummer):/.test(line)), [
    'Name: ' + name, 'Rufnummer: ' + phone,
  ]);
  for (const candidate of [primary, removed, additional])
    assert.equal(message.text.includes(candidate), candidate === phone);
  for (const value of [email, alias, address]) assert.ok(!message.text.includes(value));
  assert.doesNotMatch(message.text, /Direktwerb|Rückwärtssuche|Article 17|dauerhaft/i);
  assert.equal(message.attachments.length, 1);
  const signed = required(message.attachments[0]);
  assert.equal(signed.filename, 'Vollmacht.pdf');
  assert.equal(Buffer.from(signed.content, 'base64').subarray(0, 5).toString(), '%PDF-');
}

function recordUnlisted(account: ActiveAccount, caseId: string, deliveryId: string) {
  recordReply(account.space, caseId, {
    status: 'unlisted', deliveryId, note: 'Synthetische Bestätigung: Eintrag entfernt',
  }, 'operator');
}

function signedUnlisted(caseId: string, deliveryId: string, eventId: string) {
  const key = 'synthetic-directory-partner-hmac-secret';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({
    eventId, caseId, deliveryId, status: 'unlisted', note: 'Synthetische Bestätigung: Eintrag entfernt',
  });
  const signature = createHmac('sha256', key).update(timestamp + '.' + body).digest('hex');
  return acceptPartner(broker, body, timestamp, signature, { [broker]: key });
}

test('Produktive DTM-Freigabe verlangt die dokumentierte E-Mail-Route, digitale Vollmacht und Dienstantworten', () => {
  for (const overrides of [
    { phoneEmailEvidence: undefined }, { phoneEmailEvidence: 'https://www.telefonbuch.de/' },
    { acceptsServiceReply: false }, { acceptsOnlineMandate: false }, { countries: ['AT'] },
    { channel: 'email' }, { futureCoverage: true },
  ]) assert.throws(() => publishAutomaticPolicy({ validUntil, routes: [{ ...route, ...overrides }] }));
  assert.equal(publishAutomaticPolicy({ validUntil, routes: [route] }).routes, 1);
});

test('DTM bearbeitet jede aktuelle Rufnummer einzeln und unterscheidet Eintragsentfernung und belegte Sperre', async () => {
  publishAutomaticPolicy({ validUntil, routes: [route] });
  const account = await verifiedAccount();
  addProfileData(account, 'address', address);
  linkAlias(account);
  addProfileData(account, 'phone', removed);
  const supplemental = addProfileData(account, 'phone', additional).items;
  await assert.rejects(createProfile(account.space, { ...initialProfile(2), enrollment: 'automatic' }, false, account),
    /unterschreibe/);
  await createProfile(account.space, { ...initialProfile(), enrollment: 'automatic' }, false, account);
  assert.equal(hasDirectoryMandate(account.space, broker), true);
  const c = required(snapshot(account.space).cases[0]);
  processOfficeAutomation();
  const initial = queued(c.id);
  await expectDelivery(primary);

  db.prepare('UPDATE cases SET due=? WHERE id=?').run(new Date(Date.now() - 60000).toISOString(), c.id);
  scheduleDueFollowups();
  const followup = queued(c.id, 'followup');
  assert.ok(followup.text.includes('Ursprüngliche Versandreferenz: ' + initial.id));
  assert.equal(await tick(), true);
  const followupMail = required(mail.at(-1));
  assert.equal(mail.length, 2);
  assert.match(followupMail.subject, /privaten Verzeichniseintrag/);
  assert.deepEqual(followupMail.attachments, []);
  for (const value of [name, primary, removed, additional, email, alias, address]) assert.ok(!followupMail.text.includes(value));
  assert.deepEqual(signedUnlisted(c.id, initial.id, 'directory-confirmation'), { accepted: true });
  assert.deepEqual(signedUnlisted(c.id, initial.id, 'directory-confirmation'), { accepted: true, duplicate: true });
  const unlisted = caseDetail(account.space, c.id);
  assert.equal(snapshot(account.space).cases.find(({ id }) => id === c.id)?.status, 'unlisted');
  assert.equal(unlisted.identifierCoverage.find(({ value }) => value === primary)?.result, 'unlisted');
  assert.equal(unlisted.suppression, null);

  scheduleProfileRetries();
  processOfficeAutomation();
  const obsolete = queued(c.id);
  const obsoleteNumber = required([removed, additional].find((phone) => obsolete.text.includes(phone)));
  const remainingNumber = obsoleteNumber === removed ? additional : removed;
  assert.ok(!obsolete.text.includes(remainingNumber));
  removeProfileData(account, required(supplemental.find(({ value }) => value === obsoleteNumber)).id);
  assert.equal(await tick(), true);
  assert.equal(mail.length, 2);
  assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(obsolete.id), 'stage'), 'data_changed');
  scheduleChangedMail();
  processOfficeAutomation();
  const replacement = queued(c.id);
  assert.notEqual(replacement.id, obsolete.id);
  await expectDelivery(remainingNumber);
  assert.throws(() => signedUnlisted(c.id, initial.id, 'late-directory-confirmation'), /aktuellen Versand/);

  const suppression = { status: 'suppressed', suppressionScope: 'Private Einträge beider Telefonverzeichnisse', note: 'Synthetischer Sperrbeleg' };
  assert.throws(() => recordReply(account.space, c.id, suppression, 'operator'), /Versandreferenz/);
  assert.throws(() => recordReply(account.space, c.id, { ...suppression, deliveryId: initial.id }, 'operator'), /aktuellen Versand/);
  recordReply(account.space, c.id, { ...suppression, deliveryId: replacement.id }, 'operator');
  const coverage = caseDetail(account.space, c.id).identifierCoverage;
  assert.equal(coverage.find(({ value }) => value === primary)?.result, 'unlisted');
  assert.equal(coverage.find(({ value }) => value === remainingNumber)?.result, 'suppressed');
  assert.ok(!coverage.some(({ value }) => value === obsoleteNumber));

  scheduleProfileRetries();
  assert.equal(await tick(), false);
  scheduleCycles(required(snapshot(account.space).nextRun));
  processOfficeAutomation();
  const renewal = queued(c.id);
  await expectDelivery(primary);
  recordReply(account.space, c.id, { status: 'no_match', deliveryId: renewal.id, note: 'Keine erneute Veröffentlichung gefunden.' }, 'operator');
  const current = caseDetail(account.space, c.id);
  const primaryHistory = required(current.identifierCoverage.find(entry => entry.value === primary)).history;
  assert.deepEqual(primaryHistory.map(entry => entry.status), ['no_match', 'unlisted']);
  const otherHistory = required(current.identifierCoverage.find(entry => entry.value === remainingNumber)).history;
  assert.deepEqual(otherHistory.map(entry => entry.status), ['suppressed']);
  assert.equal(current.evidenceEvents.length, 3);
  for (const entry of [...primaryHistory, ...otherHistory]) {
    const event = required(current.evidenceEvents.find(e => e.id === entry.eventId));
    assert.equal(event.caseId, c.id);
    assert.equal(event.kind, entry.status);
    assert.equal(event.at, entry.at);
  }
  assert.deepEqual(required(exportSpace(account.space).cases.find(entry => entry.id === c.id)).identifierCoverage, current.identifierCoverage);
  assert.throws(() => caseDetail('another-workspace', c.id), /nicht gefunden/);
  removeProfileData(account, required(supplemental.find(entry => entry.value === remainingNumber)).id);
  const visible = caseDetail(account.space, c.id);
  assert.ok(!visible.identifierCoverage.some(entry => entry.value === remainingNumber));
  assert.ok(!visible.evidenceEvents.some(entry => entry.id === otherHistory[0].eventId));
});

test('Altbestände behalten ihr Ergebnis und erhalten beim nächsten Beleg einen prüfbaren Verlauf', async () => {
  publishAutomaticPolicy({ validUntil, routes: [route] });
  const account = await verifiedAccount();
  await createProfile(account.space, { ...initialProfile(), enrollment: 'automatic' }, false, account);
  const c = required(snapshot(account.space).cases[0]);
  processOfficeAutomation();
  const first = queued(c.id);
  await expectDelivery(primary);
  recordUnlisted(account, c.id, first.id);
  // An upgraded workspace has the result from the prior schema, with no established event association.
  db.prepare('DELETE FROM case_identifier_history WHERE case_id=?').run(c.id);
  const legacy = { status: 'unlisted', at: null, eventId: null };
  assert.deepEqual(caseDetail(account.space, c.id).identifierCoverage[0].history, [legacy]);
  recordReply(account.space, c.id, { deliveryId: first.id, status: 'suppressed',
    suppressionScope: 'Private Telefonverzeichnisse', erasureConfirmed: true, note: 'Beide Ergebnisse ausdrücklich bestätigt.' }, 'operator');
  const detail = caseDetail(account.space, c.id);
  assert.deepEqual(detail.identifierCoverage[0].history.map(e => e.status), ['suppressed', 'confirmed', 'unlisted']);
  assert.deepEqual(detail.identifierCoverage[0].history.at(-1), legacy);
  assert.deepEqual(detail.evidenceEvents.map(e => e.kind), ['suppressed', 'confirmed']);
  assert.ok(detail.evidenceEvents.every(e => e.detail.includes('Beide Ergebnisse')));
  recordReply(account.space, c.id, { deliveryId: first.id, status: 'confirmed', note: 'Erneuter Beleg desselben Ergebnisses.' }, 'operator');
  assert.equal(caseDetail(account.space, c.id).identifierCoverage[0].history.length, 3);
});

test('Entzug der Betreiberfreigabe hält eine bereits geplante DTM-Nachricht bis zur Wiederfreigabe zurück', async () => {
  publishAutomaticPolicy({ validUntil, routes: [route] });
  const account = await verifiedAccount();
  addProfileData(account, 'phone', additional);
  await createProfile(account.space, { ...initialProfile(), enrollment: 'automatic' }, false, account);
  const c = required(snapshot(account.space).cases[0]);
  processOfficeAutomation();
  const initial = queued(c.id);
  publishAutomaticPolicy({ validUntil, routes: [] });
  assert.equal(await tick(), true);
  assert.equal(mail.length, 0);
  assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(initial.id), 'stage'), 'scope_blocked');
  publishAutomaticPolicy({ validUntil, routes: [route] });
  processOfficeAutomation();
  assert.equal(queued(c.id).id, initial.id);
  await expectDelivery(primary);
});

test('Betreute DTM-Einreichung zeigt und übermittelt nur die jeweils betroffene Rufnummer', async () => {
  const account = await verifiedAccount();
  addProfileData(account, 'phone', additional);
  const pilotCode = makePilotInvite({ name, email, country: 'DE', validUntil, brokers: [broker], assisted: true }).token;
  await createProfile(account.space, { ...initialProfile(), pilotCode }, false, account);
  const c = required(snapshot(account.space).cases[0]);
  const firstClaim = claimOfficeTask(c.id);
  assert.deepEqual(firstClaim.identifiers, { name, phone: primary });
  finishOfficeTask({ ...firstClaim, result: 'queue-email', evidence: 'Synthetisch geprüfter betreuter Weg' });
  const initial = queued(c.id);
  await expectDelivery(primary);
  recordUnlisted(account, c.id, initial.id);
  scheduleProfileRetries();
  const secondClaim = claimOfficeTask(c.id);
  assert.deepEqual(secondClaim.identifiers, { name, phone: additional });
});

function submittedDirectoryTask(task: ReturnType<typeof claimOfficeTask>, evidence: string) {
  const result = finishOfficeTask({ ...task, result: 'submitted', evidence });
  assert.equal(result.stage, 'submitted');
  assert.ok('deliveryId' in result);
  assert.equal(result.deliveryId, task.taskId);
  return required(result.deliveryId);
}

test('Manuelle DTM-Einreichung verwendet einen Betreiberbeleg und löst getrennte Runden und Nachfragen aus', async () => {
  const account = await verifiedAccount();
  addProfileData(account, 'phone', additional);
  const pilotCode = makePilotInvite({ name, email, country: 'DE', validUntil, brokers: [broker], assisted: true }).token;
  await createProfile(account.space, { ...initialProfile(), pilotCode }, false, account);
  const c = required(snapshot(account.space).cases[0]);
  const firstClaim = claimOfficeTask(c.id);
  assert.deepEqual(firstClaim.identifiers, { name, phone: primary });
  const evidence = 'Synthetische Formularbestätigung DTM-Test-0001';
  const firstRef = submittedDirectoryTask(firstClaim, evidence);
  const proof = db.prepare('SELECT target,evidence FROM office_directory_submissions WHERE task=?').get(firstRef);
  assert.ok(!sqlText(proof, 'target').includes(primary));
  assert.ok(!sqlText(proof, 'evidence').includes(evidence));
  assert.deepEqual(caseDetail(account.space, c.id).identifierCoverage.filter(({ requestOpen }) => requestOpen).map(({ value }) => value), [primary]);
  assert.throws(() => finishOfficeTask({ ...firstClaim, result: 'submitted', evidence }), /Bearbeitungsauftrag/);
  assert.throws(() => signedUnlisted(c.id, firstRef, 'not-a-mail-receipt'), /aktuellen Versand/);
  for (const source of ['verified_mail', 'partner'] as const) {
    assert.throws(() => recordReply(account.space, c.id, {
      status: 'unlisted', deliveryId: firstRef, note: 'Synthetische Rückmeldung',
    }, source), /aktuellen Versand/);
  }
  assert.throws(() => recordReply(account.space, c.id, {
    status: 'unlisted', note: 'Synthetische Bestätigung ohne Referenz',
  }, 'operator'), /Versandreferenz/);

  db.prepare('UPDATE cases SET due=? WHERE id=?').run(new Date(Date.now() - 60000).toISOString(), c.id);
  scheduleDueFollowups();
  const followup = claimOfficeTask(c.id);
  assert.equal(followup.kind, 'followup');
  assert.deepEqual(followup.identifiers, {});
  assert.deepEqual(followup.previousSubmission, { deliveryId: firstRef, evidence });
  assert.throws(() => finishOfficeTask({ ...followup, result: 'queue-email', evidence }), /ursprünglichen Nachricht/);
  finishOfficeTask({ ...followup, result: 'submitted', evidence: 'Synthetische betreute Nachfrage über den ursprünglichen Weg' });
  recordUnlisted(account, c.id, firstRef);
  assert.equal(caseDetail(account.space, c.id).identifierCoverage.find(({ value }) => value === primary)?.result, 'unlisted');

  scheduleProfileRetries();
  const secondClaim = claimOfficeTask(c.id);
  assert.deepEqual(secondClaim.identifiers, { name, phone: additional });
  assert.throws(() => recordUnlisted(account, c.id, firstRef), /aktuellen Versand/);
  const secondRef = submittedDirectoryTask(secondClaim, 'Synthetische Formularbestätigung DTM-Test-0002');
  assert.notEqual(firstRef, secondRef);
  assert.throws(() => recordUnlisted(account, c.id, firstRef), /aktuellen Versand/);
  recordReply(account.space, c.id, {
    status: 'suppressed', deliveryId: secondRef, note: 'Synthetische Bestätigung der Sperre',
    suppressionScope: 'Neuveröffentlichung in beiden Telefonverzeichnissen',
  }, 'operator');
  const outcomes = caseDetail(account.space, c.id).identifierCoverage.map(({ value, result }) => [value, result]);
  assert.deepEqual(outcomes, [[primary, 'unlisted'], [additional, 'suppressed']]);
  scheduleProfileRetries();
  scheduleCycles(required(snapshot(account.space).nextRun));
  assert.deepEqual(claimOfficeTask(c.id).identifiers, { name, phone: primary });
  assert.equal(await tick(), false);
  assert.equal(mail.length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM provider_receipts').get()?.n, 0);
});

test('Manuelle DTM-Einreichung bleibt nach Profiländerung und Auftragwiderruf an der ursprünglich übernommenen Nummer', async () => {
  const account = await verifiedAccount();
  addProfileData(account, 'phone', additional);
  const pilotCode = makePilotInvite({ name, email, country: 'DE', validUntil, brokers: [broker], assisted: true }).token;
  await createProfile(account.space, { ...initialProfile(), pilotCode }, false, account);
  const c = required(snapshot(account.space).cases[0]);
  const firstClaim = claimOfficeTask(c.id);
  assert.deepEqual(firstClaim.identifiers, { name, phone: primary });
  removeProfileData(account, 'legacy-phone');
  const evidence = 'Synthetische Bestätigung für die bereits eingereichte Nummer';
  assert.throws(() => finishOfficeTask({ ...firstClaim, result: 'queue-email', evidence }), /freigegebener E-Mail-Weg/);
  withdraw(account.space);
  const deliveryId = submittedDirectoryTask(firstClaim, evidence);
  recordUnlisted(account, c.id, deliveryId);
  const left = required(caseDetail(account.space, c.id).identifierCoverage[0]);
  assert.deepEqual({ value: left.value, status: left.result, open: left.requestOpen }, { value: additional, status: null, open: false });
  scheduleProfileRetries();
  assert.throws(() => claimOfficeTask(c.id), /aktiver Auftrag/);
  assert.equal(await tick(), false);
  assert.equal(mail.length, 0);
});
