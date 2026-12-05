import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { accountApiCall, cookies, mailFetch, namedCookie } from './helpers/account-http.ts';
import type { AccountApiCall } from './helpers/account-http.ts';
import { availablePort, parseJson } from './helpers/http.ts';
import type { HttpResponse } from './helpers/http.ts';
import {
  accountExportWire, accountMailWire, accountSessionWire, brokerMailWire, caseWire, familyInviteWire, familyRoleWire,
  policyPublicationWire, profileDataWire, stateWire, verificationWire,
} from './helpers/account-wire.ts';
import type { BrokerMail } from './helpers/account-wire.ts';
import { required, sqlNumber, sqlText } from './helpers/sql.ts';
import type { AdvertisingId, MailDraft, Profile } from '../services/engine-types.ts';
import type { PilotScope } from '../services/pilot-types.ts';
import type { BrokerReplyInput } from '../services/flow-types.ts';

const data = mkdtempSync(join(tmpdir(), 'privacy-verification-'));
const sender = 'verification@example.invalid';
const publicHost = 'privacy-verification.example.invalid';
const publicOrigin = 'https://' + publicHost;
const testCredential = { email: 'fictional@example.invalid', password: 'Local test passport 9123' };
process.env.PRIVACY_DATA = data;
const { db, digest, nextMonth, now, seal, unseal } = await import('../services/store.ts');
const { identifierKeys } = await import('../services/identifiers.ts');
const { registerAccount, activeAccount } = await import('../services/accounts.ts');
const {
  beginVerification,
  completeVerification,
  discardExpiredVerifications,
  resendVerification,
  verificationState,
} = await import('../services/account-verification.ts');
const { processVerificationMail } = await import('../services/account-mail.ts');
const { publishAutomaticPolicy, scheduleAutomaticMail } = await import('../services/pilot.ts');
const { claimOfficeTask, finishOfficeTask, processOfficeAutomation } = await import('../services/office.ts');
const { providerEvent } = await import('../services/inbound.ts');
const {
  recordReply, scheduleChangedMail, scheduleCoverage, scheduleCycles, scheduleDueFollowups, scheduleProfileRetries,
} = await import('../services/flow.ts');
const { storedAuthorization } = await import('../services/authorization.ts');
const { acceptPartner } = await import('../services/partner.ts');
const { scheduleRecipientFollowups } = await import('../services/recipient-notices.ts');
const { discardExpiredMailCopies } = await import('../services/retention.ts');
const { recordMailEvidence } = await import('../services/broker-mail-evidence.ts');
const { enqueueBrokerReply } = await import('../services/broker-reply-queue.ts');
const { tick } = await import('../services/worker.ts');
const originalFetch = globalThis.fetch;

beforeEach(() => {
  db.exec(
    'DELETE FROM spaces; DELETE FROM account_verification_intents; DELETE FROM account_limits; DELETE FROM automatic_policy; DELETE FROM automatic_mail_sweep',
  );
  process.env.PRIVACY_ACCOUNT_FROM = sender;
  process.env.PRIVACY_ACCOUNT_RESEND_KEY = 'test-only-account-key';
  globalThis.fetch = async () => assert.fail('Ein echter Anbieter darf nie kontaktiert werden.');
});
after(() => {
  globalThis.fetch = originalFetch;
  db.close();
  rmSync(data, { recursive: true, force: true });
});
type AccountMail = z.infer<typeof accountMailWire> & { code: string; id: string };
function fakeSender(respond?: (messages: AccountMail[]) => Response | Promise<Response> | undefined) {
  const messages: AccountMail[] = [];
  globalThis.fetch = mailFetch(async (target, input) => {
    assert.equal(target, 'https://api.resend.com/emails');
    assert.equal(input.method, 'POST');
    assert.equal(input.redirect, 'error');
    assert.equal(input.headers.get('Authorization'), 'Bearer test-only-account-key');
    const id = required(input.headers.get('Idempotency-Key'));
    assert.match(id, /^account-verification\/[a-f0-9-]+$/);
    const delivery = parseJson(input.body, accountMailWire);
    assert.equal(delivery.from, 'Vergissmich <' + sender + '>');
    assert.deepEqual(Object.keys(delivery).sort(), ['from', 'subject', 'text', 'to']);
    const code = delivery.text.match(/(?:Bestätigungscode|verification code): (\d{8})/)?.[1];
    assert.ok(code);
    messages.push({ ...delivery, code, id });
    return respond?.(messages) ?? Response.json({ id: 'synthetic-mail-id' });
  });
  return messages;
}
function demoRequest() {
  return beginVerification({
    kind: 'signup',
    email: testCredential.email,
    verifier: 'fake-verifier-for-queue',
    guestHash: null,
  }, undefined);
}
const queued = (browser: string) =>
  db.prepare('SELECT * FROM account_verification_intents WHERE browser_hash=?').get(digest(browser));
const wrongCode = (code: string) => (code.startsWith('0') ? '1' : '0') + code.slice(1);

async function spawnApi(run: (call: AccountApiCall, origin: string) => Promise<void>, overrides: NodeJS.ProcessEnv = {}) {
  const port = await availablePort();
  const origin = 'http://127.0.0.1:' + port;
  const env = { ...process.env, PORT: String(port), PRIVACY_PUBLIC_ORIGIN: publicOrigin, ...overrides };
  const child = spawn(process.execPath, [fileURLToPath(new URL('../services/api.ts', import.meta.url))], {
    env,
    stdio: 'ignore',
  });
  const ended = once(child, 'exit');
  const call = accountApiCall(origin, publicHost, publicOrigin);
  try {
    let ready;
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        ready = (await call('/api/auth/session')).status === 200;
      } catch {}
      if (ready) break;
      await delay(50);
    }
    assert.ok(ready);
    await run(call, origin);
  } finally {
    child.kill('SIGTERM');
    await ended;
  }
}
const publicCookie = (response: HttpResponse, name: string) => namedCookie(cookies(response), name);

test(
  'Gehostete Registrierung erstellt erst nach der einmaligen E-Mail-Bestätigung ein Konto',
  { timeout: 20000 },
  async () => {
    const messages = fakeSender();
    await spawnApi(async (call, origin) => {
      assert.equal((await call('/api/auth/signup', testCredential, '', publicHost, origin)).status, 403);
      assert.equal((await call('/api/profile', {})).status, 401);
      const pending = await call('/api/auth/signup', testCredential);
      assert.equal(pending.status, 202);
      assert.match(
        cookies(pending)[0],
        /^__Host-vergissmich-verification=.*HttpOnly.*; Secure$/,
      );
      assert.equal(cookies(pending).length, 1);
      const verification = publicCookie(pending, '__Host-vergissmich-verification');
      assert.equal(parseJson(pending.body, verificationWire).verification.email, 'f•••@example.invalid');
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM accounts').get()?.n, 0);
      assert.equal((await call('/api/state?account=required', undefined, verification)).status, 401);
      assert.equal((await call('/api/auth/verify', { code: '00000000' })).status, 403);
      assert.equal(await processVerificationMail(), true);
      assert.deepEqual(messages[0].to, [testCredential.email]);
      assert.doesNotMatch(messages[0].text, /passport|wiederkehrend|Datenbroker/i);
      const { code } = messages[0];
      assert.ok(
        !JSON.stringify(db.prepare('SELECT * FROM account_verification_intents').get()).includes(code),
      );
      assert.equal((await call('/api/auth/verify', { code: wrongCode(code) }, verification)).status, 403);
      const confirmed = await call('/api/auth/verify', { code }, verification);
      assert.equal(confirmed.status, 200);
      const cookie = publicCookie(confirmed, '__Host-vergissmich');
      assert.equal(parseJson(confirmed.body, accountSessionWire).account.emailVerified, true);
      assert.equal((await call('/api/auth/verify', { code }, verification)).status, 403);
      const workspace = parseJson((await call('/api/state?account=required', undefined, cookie)).body, stateWire);
      assert.equal(workspace.setupRequired, true);
      assert.equal(required(workspace.account).email, testCredential.email);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM account_verification_intents').get()?.n, 0);
      const login = await call('/api/auth/login', testCredential);
      assert.equal(login.status, 200);
      assert.equal(messages.length, 1);
    });
  },
);

test('Die Sprache der Registrierung gilt auch für die Verifizierungsmail', async () => {
  const messages = fakeSender();
  await spawnApi(async (call) => {
    const pending = await call('/api/auth/signup?lang=en', testCredential);
    assert.equal(pending.status, 202);
    assert.equal(pending.headers['content-language'], 'en');
    assert.equal(await processVerificationMail(), true);
    assert.match(messages[0].subject, /Vergissmich verification code/);
    const cookie = publicCookie(pending, '__Host-vergissmich-verification');
    assert.equal((await call('/api/auth/verify?lang=en', { code: messages[0].code }, cookie)).status, 200);
  });
});

test(
  'Bestätigtes Konto startet Löschung, vorsorgliche Sperre und Dienstfälle ohne persönlichen Pilotcode',
  { timeout: 20000 },
  async () => {
    const config = {
      PRIVACY_MANDATE_AGENT: 'Fiktiver Datenschutzdienst GmbH',
      PRIVACY_OFFICE_ENABLED: '1',
      PRIVACY_FROM: 'broker-mail@example.invalid',
      PRIVACY_REPLY_TO: 'broker-reply@example.invalid',
      RESEND_API_KEY: 'synthetic-broker-mail-key',
      PRIVACY_PILOT_VALID_UNTIL: '2098-01-01T00:00:00Z',
    };
    const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
    Object.assign(process.env, config);
    const policy = {
      validUntil: '2099-01-01T00:00:00Z',
      routes: [
        { broker: 'apollo', countries: ['DE'], channel: 'email', evidence: 'Synthetische Prüfung E-Mail' },
        {
          broker: 'getprospect',
          countries: ['DE'],
          channel: 'email',
          acceptsOnlineMandate: true,
          evidence: 'Synthetische Prüfung Vorsorgesperre und Online-Vollmacht',
        },
        {
          broker: 'az-direct',
          countries: ['DE'],
          channel: 'office',
          evidence: 'Synthetische Prüfung Dienstbearbeitung',
        },
      ],
    };
    try {
      assert.throws(
        () =>
          publishAutomaticPolicy({
            ...policy,
            routes: [{ ...policy.routes[1], acceptsOnlineMandate: false }],
          }),
        /ausdrücklich bestätigt/,
      );
      const publish = execFileSync(
        process.execPath,
        [fileURLToPath(new URL('../services/automatic-policy.ts', import.meta.url))],
        { input: JSON.stringify(policy), encoding: 'utf8' },
      );
      assert.equal(parseJson(publish, policyPublicationWire).approvedRoutes, 3);
      const messages = fakeSender();
      await spawnApi(async (call) => {
        const pending = await call('/api/auth/signup', testCredential);
        const verification = publicCookie(pending, '__Host-vergissmich-verification');
        const input = {
          name: 'Fiktive Pilotperson',
          email: testCredential.email,
          country: 'DE',
          workEmail: true,
          mode: 'live',
          enrollment: 'automatic',
          consent: true,
          address: 'Beispielstraße 3, 12345 Musterstadt',
          signature: { name: 'Fiktive Pilotperson', version: 2, agent: config.PRIVACY_MANDATE_AGENT },
          brokers: ['apollo', 'getprospect', 'az-direct'],
        };
        assert.equal((await call('/api/profile', input, verification)).status, 401);
        assert.equal(await processVerificationMail(), true);
        const confirmed = await call('/api/auth/verify', { code: messages[0].code }, verification);
        const cookie = publicCookie(confirmed, '__Host-vergissmich');
        const state = () =>
          call('/api/state?account=required', undefined, cookie).then((response) =>
            parseJson(response.body, stateWire),
          );
        const setup = await state();
        assert.equal(setup.setupRequired, true);
        assert.deepEqual(
          required(setup.automaticRoutes).map(({ id }) => id),
          ['apollo', 'getprospect', 'az-direct'],
        );
        assert.doesNotMatch(JSON.stringify(setup.automaticRoutes), /Synthetische Prüfung|example.invalid/);
        assert.equal(
          (await call('/api/profile', { ...input, email: 'someone-else@example.invalid' }, cookie)).status,
          403,
        );
        assert.equal(
          (await call('/api/profile', { ...input, brokers: ['apollo', 'hunter'] }, cookie)).status,
          409,
        );
        assert.equal((await call('/api/profile', { ...input, workEmail: false }, cookie)).status, 400);
        assert.equal((await state()).setupRequired, true);
        const launch = await call('/api/profile', input, cookie);
        assert.equal(launch.status, 200, launch.body);
        const profile = parseJson(launch.body, stateWire);
        assert.equal(profile.automatic, true);
        assert.equal(profile.futureCoverage, null);
        assert.equal((await call('/api/coverage', { enabled: true }, cookie)).status, 409);
        assert.deepEqual(Object.fromEntries(profile.cases.map((c) => [c.broker, c.status])), {
          apollo: 'queued',
          getprospect: 'queued',
          'az-direct': 'review',
        });
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pilot_invites').get()?.n, 0);
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM office_tasks WHERE stage='ready'").get()?.n, 1);
        assert.equal((await call('/api/profile', input, cookie)).status, 409);
        assert.equal(messages.length, 1);

        publishAutomaticPolicy({ ...policy, routes: [] });
        globalThis.fetch = async () =>
          assert.fail('Ein zurückgezogener Weg darf keinerlei API-Anfrage auslösen.');
        assert.deepEqual(await Promise.all([tick(), tick()]), [true, true]);
        assert.equal(required((await state()).cases.find((c) => c.broker === 'apollo')).status, 'review');
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE stage='scope_blocked'").get()?.n, 2);
        publishAutomaticPolicy(policy);
        assert.equal(required((await state()).cases.find((c) => c.broker === 'apollo')).status, 'review');
        scheduleAutomaticMail();
        assert.equal(required((await state()).cases.find((c) => c.broker === 'apollo')).status, 'queued');
        const recipients: string[] = [];
        globalThis.fetch = mailFetch(async (target, call) => {
          assert.equal(target, 'https://api.resend.com/emails');
          const mail = parseJson(call.body, brokerMailWire);
          assert.match(mail.text, /fictional@example\.invalid/);
          assert.doesNotMatch(mail.text, /Beispielstraße/);
          assert.equal(mail.attachments[0].filename, 'Vollmacht.pdf');
          if (mail.to === 'personal-data@getprospect.com') {
            assert.match(mail.text, /do-not-collect list even if you hold no matching profile/);
            assert.match(mail.text, /Fiktive Pilotperson/);
          }
          recipients.push(mail.to);
          return Response.json({ id: 'synthetic-auto-enrollment-receipt-' + recipients.length });
        });
        await Promise.all([tick(), tick()]);
        assert.deepEqual(recipients.sort(), ['personal-data@getprospect.com', 'privacy@apollo.io']);
        assert.equal(required((await state()).cases.find((c) => c.broker === 'apollo')).status, 'sent');
        assert.equal(required((await state()).cases.find((c) => c.broker === 'getprospect')).status, 'sent');

        const publishedAt = Date.now();
        const shorter = { ...policy, validUntil: new Date(publishedAt + 600000).toISOString() };
        const nextRun = (await state()).nextRun;
        publishAutomaticPolicy(shorter, publishedAt);
        assert.equal((await state()).pilotValidUntil, Date.parse(shorter.validUntil));
        assert.equal((await state()).nextRun, nextRun);
        assert.equal(sqlNumber(db.prepare('SELECT valid_until FROM pilot_scopes').get(), 'valid_until'), Date.parse(policy.validUntil));

        db.prepare('UPDATE spaces SET next_run=NULL WHERE id IN (SELECT space FROM automatic_scopes)').run();
        publishAutomaticPolicy(shorter, publishedAt);
        publishAutomaticPolicy(shorter, publishedAt + 1);
        assert.equal((await state()).nextRun, new Date(publishedAt).toISOString());
        db.prepare('DELETE FROM automatic_policy WHERE id=1').run();
        assert.equal((await state()).pilotValidUntil, null);
      });
    } finally {
      for (const [key, value] of Object.entries(original))
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
  },
);

test(
  'Mehrfachdaten bleiben vom Kontozugang getrennt und neue Arbeitsmails erhalten einen eigenen Löschlauf',
  { timeout: 20000 },
  async () => {
    const config = {
      PRIVACY_MANDATE_AGENT: 'Fiktiver Datenschutzdienst GmbH',
      PRIVACY_OFFICE_ENABLED: '1',
      PRIVACY_FROM: 'broker-mail@example.invalid',
      PRIVACY_REPLY_TO: 'broker-reply@example.invalid',
      RESEND_API_KEY: 'synthetic-broker-mail-key',
    };
    const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
    Object.assign(process.env, config);
    try {
      publishAutomaticPolicy({
        validUntil: '2099-01-01T00:00:00Z',
        routes: [
          { broker: 'apollo', countries: ['DE'], channel: 'email', evidence: 'Synthetische Prüfung' },
          { broker: 'az-direct', countries: ['DE'], channel: 'office', evidence: 'Synthetische Prüfung' },
        ],
      });
      const messages = fakeSender();
      await spawnApi(async (call) => {
        const pending = await call('/api/auth/signup', testCredential);
        const verification = publicCookie(pending, '__Host-vergissmich-verification');
        assert.equal(await processVerificationMail(), true);
        const confirmed = await call('/api/auth/verify', { code: messages[0].code }, verification);
        const cookie = publicCookie(confirmed, '__Host-vergissmich');
        assert.equal((await call('/api/profile-data')).status, 401);
        const familyCreated = await call('/api/family', { action: 'create' }, cookie);
        assert.equal(parseJson(familyCreated.body, familyRoleWire).role, 'manager');
        const familyInvite = await call('/api/family', { action: 'invite', email: 'family@example.invalid' }, cookie);
        assert.match(parseJson(familyInvite.body, familyInviteWire).invitation.token, /^[A-Za-z0-9_-]{43}$/);
        assert.doesNotMatch((await call('/api/family', undefined, cookie)).body, /"token":/);
        const data = (body?: unknown, extra = '') => call('/api/profile-data', body, [cookie, extra].filter(Boolean).join('; '));
        const workA = 'work-one@example.invalid', workB = 'work-two@example.invalid';
        for (const email of [workA, workB]) {
          const started = await data({ action: 'start', email, professional: true });
          assert.equal(started.status, 202, started.body);
          const token = publicCookie(started, '__Host-vergissmich-linked-email');
          assert.equal(await processVerificationMail(), true);
          assert.equal(required(messages.at(-1)).to[0], email);
          assert.match(required(messages.at(-1)).subject, /Weitere E-Mail-Adresse/);
          const { code } = required(messages.at(-1));
          const wrongSiteCookie = token.replace('linked-email', 'verification');
          assert.equal((await call('/api/auth/verify', { code }, cookie + '; ' + wrongSiteCookie)).status, 403);
          const firstSessionOnly = await call('/api/auth/login', testCredential);
          const otherSession = publicCookie(firstSessionOnly, '__Host-vergissmich');
          assert.equal((await call('/api/profile-data', { action: 'verify', code }, otherSession + '; ' + token)).status, 403);
          assert.equal((await data({ action: 'verify', code: wrongCode(code) }, token)).status, 403);
          const verified = await data({ action: 'verify', code }, token);
          assert.equal(verified.status, 200, verified.body);
          assert.ok(parseJson(verified.body, profileDataWire).items.some((item) => item.value === email && item.professional));
          assert.equal((await data({ action: 'verify', code }, token)).status, 403);
        }
        assert.equal(parseJson((await call('/api/auth/session', undefined, cookie)).body, accountSessionWire).account.email, testCredential.email);
        const locations = ['Musterweg 1, 12345 Musterstadt', 'Beispielweg 5, 98765 Beispieldorf'];
        for (const value of [...locations, locations[0]]) {
          const added = await data({ action: 'add', kind: 'address', value });
          assert.equal(added.status, 200, added.body);
        }
        assert.equal((await data({ action: 'add', kind: 'phone', value: '+49 (123) 456-7890' })).status, 200);
        const entered = parseJson((await data()).body, profileDataWire);
        assert.equal(entered.items.filter(({ kind }) => kind === 'address').length, 2);
        assert.equal(required(entered.items.find(({ kind }) => kind === 'phone')).value, '+491234567890');
        assert.ok(!JSON.stringify(db.prepare('SELECT value FROM profile_values').all()).includes(workA));

        const name = 'Fiktive Pilotperson';
        const launched = await call('/api/profile', {
          name, email: testCredential.email, country: 'DE', workEmail: false,
          mode: 'live', enrollment: 'automatic', consent: true,
          signature: { name, version: 2, agent: config.PRIVACY_MANDATE_AGENT },
          brokers: ['apollo', 'az-direct'],
        }, cookie);
        assert.equal(launched.status, 200, launched.body);
        const state = parseJson(launched.body, stateWire);
        const prepared = await call('/api/cases/' + required(state.cases.find(({ broker }) => broker === 'apollo')).id, undefined, cookie);
        const text = required(parseJson(prepared.body, caseWire).message).text;
        assert.ok(text.includes(workA) && text.includes(workB) && !text.includes(testCredential.email));
        assert.deepEqual(parseJson(prepared.body, caseWire).identifierCoverage.map(({ value, result, requestOpen }) => [value, result, requestOpen]),
          [[workA, null, true], [workB, null, true]]);
        const office = claimOfficeTask(required(state.cases.find(({ broker }) => broker === 'az-direct')).id);
        assert.ok(Array.isArray(office.identifiers.address));
        assert.deepEqual([...office.identifiers.address].sort(), [...locations].sort());

        const first = required(entered.items.find(({ value }) => value === workA));
        assert.equal((await data({ action: 'remove', id: first.id })).status, 200);
        let sends = 0;
        globalThis.fetch = mailFetch(async (target, call) => {
          const mail = parseJson(call.body, brokerMailWire);
          assert.equal(target, 'https://api.resend.com/emails');
          assert.equal(mail.to, 'privacy@apollo.io');
          assert.ok(mail.text.includes(workB) && !mail.text.includes(workA));
          assert.equal(mail.identifierKeys, undefined);
          return Response.json({ id: 'synthetic-linked-mail-' + ++sends });
        });
        assert.equal(await tick(), true);
        assert.equal(sends, 0);
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE stage='data_changed'").get()?.n, 1);
        scheduleChangedMail();
        assert.equal(await tick(), true);
        assert.equal(sends, 1);

        const caseId = required(state.cases.find(({ broker }) => broker === 'apollo')).id;
        const space = sqlText(db.prepare('SELECT space FROM accounts').get(), 'space');
        const firstDelivery = sqlText(db.prepare("SELECT id FROM jobs WHERE case_id=? AND stage='done'").get(caseId), 'id');
        const scopedProof = { status: 'suppressed', suppressionScope: 'Fiktives Kontaktverzeichnis',
          note: 'Dauerhafte Sperre vom fiktiven Broker bestätigt.' };
        recordReply(space, caseId, scopedProof, 'operator');
        const caseDetails = async () => parseJson((await call('/api/cases/' + caseId, undefined, cookie)).body, caseWire);
        assert.equal(required((await caseDetails()).suppression).scope, scopedProof.suppressionScope);
        const coverage = ({ identifierCoverage }: z.infer<typeof caseWire>) => Object.fromEntries(identifierCoverage.map(
          ({ value, result, requestOpen }) => [value, [result, requestOpen]],
        ));
        assert.deepEqual(coverage(await caseDetails()), { [workB]: ['suppressed', false] });
        const addLater = async (email: string) => {
          const confirmations = fakeSender();
          const response = await data({ action: 'start', email, professional: true });
          assert.equal(response.status, 202, response.body);
          const token = publicCookie(response, '__Host-vergissmich-linked-email');
          assert.equal(await processVerificationMail(), true);
          const linked = await data({ action: 'verify', code: confirmations[0].code }, token);
          assert.equal(linked.status, 200);
          return parseJson(linked.body, profileDataWire).items.find(({ value }) => value === email);
        };
        const draftEmail = 'temporarily-linked@example.invalid';
        const draft = required(await addLater(draftEmail));
        scheduleProfileRetries();
        const scopedDraft = await caseDetails();
        assert.equal(scopedDraft.suppression, null);
        assert.equal(scopedDraft.previousSuppressions[0].scope, scopedProof.suppressionScope);
        assert.ok(required(scopedDraft.message).text.includes(draftEmail) && !required(scopedDraft.message).text.includes(workB));
        assert.deepEqual(coverage(scopedDraft), { [workB]: ['suppressed', false], [draftEmail]: [null, true] });
        await data({ action: 'remove', id: draft.id });
        globalThis.fetch = () => assert.fail('Ein entfernter Entwurf darf keinen Versandversuch auslösen.');
        assert.equal(await tick(), true);
        scheduleChangedMail();
        assert.equal(required((await caseDetails()).suppression).scope, scopedProof.suppressionScope);
        assert.equal((await caseDetails()).previousSuppressions.length, 0);
        assert.deepEqual(coverage(await caseDetails()), { [workB]: ['suppressed', false] });

        const newWork = 'work-three@example.invalid';
        await addLater(newWork);
        scheduleProfileRetries();
        scheduleProfileRetries();
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE case_id=? AND stage='waiting'")
          .get(caseId)?.n, 1);
        globalThis.fetch = mailFetch(async (target, call) => {
          assert.equal(target, 'https://api.resend.com/emails');
          const mail = parseJson(call.body, brokerMailWire);
          assert.ok(mail.text.includes(newWork) && !mail.text.includes(workB));
          assert.equal(mail.targetedIdentifierKeys, undefined);
          return Response.json({ id: 'synthetic-new-identifier-' + ++sends });
        });
        assert.equal(await tick(), true);
        assert.equal(sends, 2);
        assert.throws(() => recordReply(space, caseId, {
          status: 'confirmed', note: 'Späte Antwort zur früheren Arbeitsmail.', deliveryId: firstDelivery,
          recipientReport: { kind: 'none' },
        }, 'operator'), /aktuellen Versand/);
        assert.deepEqual(coverage(await caseDetails()), { [workB]: ['suppressed', false], [newWork]: [null, true] });
        assert.deepEqual((await caseDetails()).recipientHistory, []);
        recordReply(space, caseId, { status: 'confirmed', note: 'Neu verknüpfte Arbeitsmail gelöscht.' }, 'operator');
        scheduleProfileRetries();
        const details = await caseDetails();
        assert.equal(details.previousSuppressions.length, 1);
        assert.equal(details.suppression, null);
        assert.deepEqual(coverage(details), { [workB]: ['suppressed', false], [newWork]: ['confirmed', false] });
        const exported = parseJson((await call('/api/export', undefined, cookie)).body, accountExportWire);
        assert.deepEqual(required(exported.cases.find(({ id }) => id === caseId)).identifierCoverage, details.identifierCoverage);
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE case_id=? AND stage='waiting'")
          .get(caseId)?.n, 0);
        scheduleCycles(sqlText(db.prepare('SELECT next_run FROM spaces WHERE id=?').get(space), 'next_run'));
        assert.deepEqual(coverage(await caseDetails()), { [workB]: ['suppressed', false], [newWork]: ['confirmed', true] });
        assert.equal(await tick(), true);
        assert.equal(sends, 3);
      });
    } finally {
      for (const [key, value] of Object.entries(original))
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
  },
);

test(
  'Fortlaufende Vollmacht nimmt neu freigegebene Anbieter mit derselben Unterschrift auf',
  { timeout: 20000 },
  async () => {
    const config = {
      PRIVACY_MANDATE_AGENT: 'Fiktiver Datenschutzdienst GmbH',
      PRIVACY_OFFICE_ENABLED: '1',
      PRIVACY_FROM: 'broker-mail@example.invalid',
      PRIVACY_REPLY_TO: 'broker-reply@example.invalid',
      RESEND_API_KEY: 'synthetic-broker-mail-key',
    };
    const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
    Object.assign(process.env, config);
    const validUntil = '2099-01-01T00:00:00Z';
    const mailRoute = (broker: string, extras: Record<string, unknown> = {}) => ({
      broker, countries: ['DE'], channel: 'email', acceptsOnlineMandate: true,
      evidence: 'Synthetische Prüfung mit Vollmacht', ...extras,
    });
    const base = [
      mailRoute('apollo'),
      mailRoute('hunter', { futureCoverage: true }),
    ];
    const future = [
      mailRoute('getprospect', { futureCoverage: true }),
      mailRoute('quicklead', { channel: 'office', autoSubmit: 'email', futureCoverage: true }),
    ];
    const publish = (routes: readonly Record<string, unknown>[]) => publishAutomaticPolicy({ validUntil, routes });
    try {
      assert.throws(() => publish([{ ...future[0], acceptsOnlineMandate: false }]), /ausdrücklich bestätigt/);
      assert.throws(() => publish([{ ...future[1], autoSubmit: undefined }]), /fortlaufenden Vollmacht/);
      assert.throws(() => publish([
        mailRoute('vatengi', { countries: ['AT'], futureCoverage: true }),
        mailRoute('deeplead', { countries: ['US-CA'], channel: 'office', autoSubmit: 'email', futureCoverage: true }),
      ]), /fortlaufenden Vollmacht/);
      publish(base);
      const messages = fakeSender();
      await spawnApi(async (call) => {
        const pending = await call('/api/auth/signup', testCredential);
        const verification = publicCookie(pending, '__Host-vergissmich-verification');
        assert.equal(await processVerificationMail(), true);
        const confirmed = await call('/api/auth/verify', { code: messages[0].code }, verification);
        const cookie = publicCookie(confirmed, '__Host-vergissmich');
        const state = async () => parseJson((await call('/api/state?account=required', undefined, cookie)).body, stateWire);
        const linkedWork = 'continuing-scope-linked@example.invalid';
        const pendingLink = await call('/api/profile-data', { action: 'start', email: linkedWork, professional: true }, cookie);
        assert.equal(pendingLink.status, 202, pendingLink.body);
        assert.equal(await processVerificationMail(), true);
        const linkedCookie = publicCookie(pendingLink, '__Host-vergissmich-linked-email');
        const added = await call('/api/profile-data', { action: 'verify', code: required(messages.at(-1)).code }, cookie + '; ' + linkedCookie);
        assert.equal(added.status, 200, added.body);
        const name = 'Fiktive Pilotperson';
        const profile = {
          name, email: testCredential.email, country: 'DE', workEmail: true,
          mode: 'live', enrollment: 'automatic', consent: true, futureBrokers: true, trackRecipients: true,
          signature: { name, version: 5, agent: config.PRIVACY_MANDATE_AGENT },
          brokers: ['apollo'],
        };
        assert.equal(required(required((await state()).authorizationTerms).continuing).version, 3);
        assert.equal((await call('/api/profile', {
          ...profile, signature: { ...profile.signature, version: 2 },
        }, cookie)).status, 400);
        assert.equal((await call('/api/profile', { ...profile, futureBrokers: false }, cookie)).status, 400);
        const started = await call('/api/profile', profile, cookie);
        assert.equal(started.status, 200, started.body);
        const space = sqlText(db.prepare('SELECT space FROM accounts').get(), 'space');
        const originalAuthorization = required(storedAuthorization(space));
        assert.deepEqual(originalAuthorization.brokers, ['apollo']);
        assert.equal(originalAuthorization.coverageCountry, 'DE');
        assert.equal(originalAuthorization.recipientTrackingCountry, 'DE');
        assert.match(originalAuthorization.paragraphs.join(' '), /künftig freigegebene Anbieter/);
        assert.equal((await state()).futureCoverage, true);

        assert.equal((await call('/api/coverage', { enabled: false }, cookie)).status, 200);
        publish([...base, ...future, mailRoute('vatengi', { countries: ['AT'], futureCoverage: true })]);
        const caseIds = async () => (await state()).cases.map(({ broker }) => broker).sort();
        scheduleCoverage();
        assert.deepEqual(await caseIds(), ['apollo']);
        assert.equal((await call('/api/pause', { paused: true }, cookie)).status, 200);
        assert.equal((await call('/api/coverage', { enabled: true }, cookie)).status, 200);
        scheduleCoverage();
        assert.deepEqual(await caseIds(), ['apollo']);
        assert.equal((await call('/api/pause', { paused: false }, cookie)).status, 200);
        scheduleCoverage();
        scheduleCoverage();
        processOfficeAutomation();
        assert.deepEqual(await caseIds(), ['apollo', 'getprospect', 'quicklead']);
        assert.deepEqual(storedAuthorization(space), originalAuthorization);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get()?.n, 3);

        const sent: string[] = [];
        globalThis.fetch = mailFetch(async (target, call) => {
          assert.equal(target, 'https://api.resend.com/emails');
          const mail = parseJson(call.body, brokerMailWire);
          assert.equal(mail.attachments[0].content, originalAuthorization.pdf);
          assert.match(mail.text, /Article 19 GDPR/);
          assert.ok(mail.text.includes(testCredential.email));
          assert.equal(mail.text.includes(linkedWork), mail.to === 'privacy@apollo.io');
          sent.push(mail.to);
          if (mail.to === 'info@quicklead.io') {
            assert.equal(mail.subject, 'Removal request');
            assert.match(mail.text, /Email Finder database/);
          }
          return Response.json({ id: 'synthetic-coverage-' + sent.length });
        });
        publish([...base, ...future.map((route) => ({ ...route, futureCoverage: false }))]);
        for (let i = 0; i < 3; i++) await tick();
        assert.deepEqual(sent, ['privacy@apollo.io']);
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE stage='scope_blocked'").get()?.n, 2);
        publish([...base, ...future]);
        scheduleCoverage();
        scheduleAutomaticMail();
        processOfficeAutomation();
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get()?.n, 3);

        const drafts = db.prepare(`SELECT j.id,j.payload,c.id AS caseId,c.broker FROM jobs j JOIN cases c ON c.id=j.case_id
          WHERE c.broker IN ('getprospect','quicklead')`).all();
        for (const draft of drafts) {
          const payload = unseal<MailDraft>(sqlText(draft, 'payload'));
          assert.ok(payload.text.includes(testCredential.email) && !payload.text.includes(linkedWork));
          payload.text += '\nProfessional email address: ' + linkedWork;
          if (draft.broker === 'quicklead') delete payload.identifierKeys;
          else required(payload.identifierKeys).push(...identifierKeys({ workEmail: linkedWork }));
          db.prepare('UPDATE jobs SET payload=? WHERE id=?').run(seal(payload), draft.id);
          const view = parseJson((await call('/api/cases/' + draft.caseId, undefined, cookie)).body, caseWire);
          assert.equal(view.message, null);
          assert.ok(!required(view.preparation).text.includes(linkedWork));
        }
        assert.deepEqual(await Promise.all([tick(), tick()]), [true, true]);
        assert.deepEqual(sent, ['privacy@apollo.io']);
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE stage='data_changed'").get()?.n, 2);
        scheduleChangedMail();
        processOfficeAutomation();
        for (const draft of drafts) assert.equal(db.prepare('SELECT 1 FROM jobs WHERE id=?').get(draft.id), undefined);
        assert.deepEqual(await Promise.all([tick(), tick()]), [true, true]);
        assert.deepEqual(sent.sort(), ['info@quicklead.io', 'personal-data@getprospect.com', 'privacy@apollo.io']);
        assert.equal((await state()).cases.filter(({ status }) => status === 'sent').length, 3);
        for (const draft of drafts)
          recordReply(space, draft.caseId, { status: 'confirmed', note: 'Synthetische Löschung bestätigt.' }, 'operator');
        scheduleProfileRetries();
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get()?.n, 3);
      });
    } finally {
      for (const [key, value] of Object.entries(original))
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
  },
);

test(
  'Empfängerauskunft bleibt freiwillig und Meldungen bleiben der richtigen Anfragerunde zugeordnet',
  { timeout: 20000 },
  async () => {
    const config = {
      PRIVACY_MANDATE_AGENT: 'Fiktiver Datenschutzdienst GmbH',
      PRIVACY_FROM: 'broker-mail@example.invalid',
      PRIVACY_REPLY_TO: 'broker-reply@example.invalid',
      RESEND_API_KEY: 'synthetic-broker-mail-key',
    };
    const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
    Object.assign(process.env, config);
    try {
      publishAutomaticPolicy({
        validUntil: '2099-01-01T00:00:00Z',
        routes: [{ broker: 'apollo', countries: ['DE'], channel: 'email', evidence: 'Synthetische Prüfung' }],
      });
      const messages = fakeSender();
      await spawnApi(async (call) => {
        const pending = await call('/api/auth/signup', testCredential);
        const verification = publicCookie(pending, '__Host-vergissmich-verification');
        assert.equal(await processVerificationMail(), true);
        const confirmed = await call('/api/auth/verify', { code: messages[0].code }, verification);
        const cookie = publicCookie(confirmed, '__Host-vergissmich');
        assert.equal((await call('/api/recipient-tracking', { enabled: true }, cookie)).status, 409);
        const name = 'Fiktive Pilotperson';
        const input = {
          name, email: testCredential.email, country: 'DE', workEmail: true,
          mode: 'live', enrollment: 'automatic', consent: true, trackRecipients: true,
          signature: { name, version: 4, agent: config.PRIVACY_MANDATE_AGENT }, brokers: ['apollo'],
        };
        assert.equal((await call('/api/profile', { ...input, signature: { ...input.signature, version: 2 } }, cookie)).status, 400);
        const started = await call('/api/profile', input, cookie);
        assert.equal(started.status, 200, started.body);
        assert.equal(parseJson(started.body, stateWire).recipientTracking, true);
        const caseId = parseJson(started.body, stateWire).cases[0].id;
        const space = sqlText(db.prepare('SELECT space FROM accounts').get(), 'space');
        const details = async () => parseJson((await call('/api/cases/' + caseId, undefined, cookie)).body, caseWire);
        assert.equal((await details()).recipientHistory[0].requestStatus, 'prepared');
        const sent: BrokerMail[] = [];
        globalThis.fetch = mailFetch(async (target, call) => {
          assert.equal(target, 'https://api.resend.com/emails');
          const mail = parseJson(call.body, brokerMailWire);
          assert.equal(mail.to, 'privacy@apollo.io');
          assert.equal(mail.recipientNoticeRequested, undefined);
          sent.push(mail);
          return Response.json({ id: 'synthetic-recipients-' + sent.length });
        });
        assert.equal(await tick(), true);
        assert.match(sent[0].text, /Article 19 GDPR/);
        const originalDispatch = sqlText(db.prepare("SELECT id FROM jobs WHERE case_id=? AND kind='initial'").get(caseId), 'id');
        const messageId = '<recipient-original@relay.example.invalid>';
        recordMailEvidence(originalDispatch, 'email.delivered', messageId, now());
        recordReply(space, caseId, { status: 'confirmed', note: 'Löschung beim fiktiven Broker bestätigt.' }, 'operator');
        scheduleRecipientFollowups();
        assert.equal(await tick(), false);
        const erasedAt = sqlText(db.prepare('SELECT erased_at FROM recipient_requests WHERE initial_job=?').get(originalDispatch), 'erased_at');
        const due = nextMonth(erasedAt);
        const removedAt = Date.parse(due);
        assert.equal(discardExpiredMailCopies(7, removedAt), false);
        const archived = await details();
        assert.equal(archived.copiesRemovedAt, new Date(removedAt).toISOString());
        assert.equal(archived.message, null);
        assert.equal(archived.preparation, null);
        assert.equal(archived.identifierCoverage[0].result, 'confirmed');
        const closePending = db.prepare("UPDATE broker_replies SET stage='closed' WHERE job=?");
        enqueueBrokerReply(originalDispatch, 'awaiting-review', 'a@example.invalid');
        scheduleRecipientFollowups(due);
        assert.equal((await details()).recipientHistory[0].followupStatus, null);
        closePending.run(originalDispatch);
        scheduleRecipientFollowups(due);
        scheduleRecipientFollowups(due);
        assert.equal((await details()).recipientHistory[0].followupStatus, 'prepared');
        enqueueBrokerReply(originalDispatch, 'arrived-before-release', 'a@example.invalid');
        assert.equal(await tick(), false);
        closePending.run(originalDispatch);
        assert.equal(await tick(), true);
        assert.equal(await tick(), false);
        assert.equal(sent.length, 2);
        assert.match(sent[1].text, /outstanding recipient information/);
        assert.doesNotMatch(sent[1].text, /fictional@example\.invalid/);
        assert.deepEqual(sent[1].attachments, []);
        assert.equal(required(sent[1].headers)['In-Reply-To'], messageId);
        const followup = sqlText(db.prepare("SELECT id FROM jobs WHERE case_id=? AND kind='recipient-followup'").get(caseId), 'id');
        const secret = 'article-19-test-key-and-other-synthetic-material';
        const partner = (eventId: string, recipientReport: unknown, deliveryId = originalDispatch) => {
          const raw = JSON.stringify({ eventId, status: 'recipients', caseId, deliveryId, recipientReport });
          const stamp = String(Math.floor(Date.now() / 1000));
          const sig = createHmac('sha256', secret).update(stamp + '.' + raw).digest('hex');
          return acceptPartner('apollo', raw, stamp, sig, { apollo: secret });
        };
        const report = { kind: 'recipients', recipients: [
          { name: 'Fiktive Vertriebsfirma', status: 'named' },
          { name: 'Fiktives Adressbüro', status: 'notified' },
        ] };
        assert.throws(() => partner('wrong-delivery', report, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), /belegten Versand/);
        assert.throws(() => partner('unknown-status', { kind: 'recipients', recipients: [
          { name: 'Fiktive Vertriebsfirma', status: 'deleted' },
        ] }), /Empfängers/);
        const firstReport = partner('first', report, followup);
        const duplicateReport = partner('duplicated-report', report);
        assert.ok('duplicate' in firstReport && 'duplicate' in duplicateReport);
        assert.equal(firstReport.duplicate, false);
        assert.equal(duplicateReport.duplicate, true);
        const afterReport = await details();
        assert.equal(afterReport.recipientHistory[0].requestStatus, 'sent');
        assert.equal(afterReport.recipientHistory[0].followupStatus, 'sent');
        assert.equal(afterReport.recipientHistory[0].reports.length, 1);
        const firstRecipients = afterReport.recipientHistory[0].reports[0];
        assert.ok(firstRecipients?.kind === 'recipients');
        assert.deepEqual(firstRecipients.recipients.map(({ status }) => status).sort(),
          ['named', 'notified']);
        assert.equal(db.prepare('SELECT status FROM cases WHERE id=?').get(caseId)?.status, 'confirmed');
        assert.ok(!JSON.stringify(db.prepare('SELECT report FROM case_recipient_reports').all()).includes('Vertriebsfirma'));
        scheduleCycles(sqlText(db.prepare('SELECT next_run FROM spaces WHERE id=?').get(space), 'next_run'));
        assert.equal((await details()).recipientHistory[0].reports.length, 0);
        assert.equal(partner('late', { kind: 'exception', reason: 'Fiktive Begründung zur Benachrichtigung.' }, followup).accepted, true);
        assert.equal((await details()).recipientHistory[1].reports.length, 2);
        assert.equal(db.prepare('SELECT status FROM cases WHERE id=?').get(caseId)?.status, 'queued');
        assert.equal((await call('/api/recipient-tracking', { enabled: false }, cookie)).status, 200);
        assert.equal(await tick(), true);
        assert.equal(sent.length, 2);
        scheduleChangedMail();
        assert.equal(await tick(), true);
        assert.doesNotMatch(sent[2].text, /Article 19 GDPR/);
        const final = await details();
        assert.equal(final.recipientHistory.length, 1);
        assert.equal(final.recipientHistory[0].current, false);
        const data = parseJson((await call('/api/export', undefined, cookie)).body, accountExportWire);
        assert.equal(data.cases.length, 1);
        assert.deepEqual(data.cases[0].recipientHistory, final.recipientHistory);
        const archivedExport = required(data.messages.find(({ id }) => id === originalDispatch));
        assert.equal(archivedExport.copiesRemovedAt, new Date(removedAt).toISOString());
        assert.equal(archivedExport.message.text, undefined);
      });
    } finally {
      for (const [key, value] of Object.entries(original))
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
  },
);

test(
  'Geprüfter E-Mail-Weg übernimmt offene California-Fälle mit bestehender Vollmacht',
  { timeout: 20000 },
  async () => {
    const signingKey = Buffer.alloc(32, 29);
    const config = {
      PRIVACY_MANDATE_AGENT: 'Fiktiver Datenschutzdienst GmbH',
      PRIVACY_OFFICE_ENABLED: '1',
      PRIVACY_FROM: 'broker-mail@example.invalid',
      PRIVACY_REPLY_TO: 'broker-reply@example.invalid',
      RESEND_API_KEY: 'synthetic-broker-mail-key',
      RESEND_WEBHOOK_SECRET: 'whsec_' + signingKey.toString('base64'),
    };
    const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
    Object.assign(process.env, config);
    const policy = {
      validUntil: '2099-01-01T00:00:00Z',
      routes: ['lemlist', 'findymail', 'deeplead'].map((broker) => ({
        broker, countries: ['US-CA'], channel: 'office', evidence: 'Synthetische Prüfung der Vertretung',
      })),
    };
    const automated = {
      ...policy,
      routes: policy.routes.map((route) => ({ ...route, autoSubmit: 'email', acceptsOnlineMandate: true })),
    };
    try {
      assert.throws(() => publishAutomaticPolicy({ ...policy, routes: [
        { ...automated.routes[0], acceptsOnlineMandate: false },
      ] }), /ausdrücklich bestätigt/);
      assert.throws(() => publishAutomaticPolicy({ ...policy, routes: [
        { ...automated.routes[2], countries: ['GB'] },
      ] }), /nicht geeignet/);
      assert.throws(() => publishAutomaticPolicy({ ...policy, routes: [
        { ...automated.routes[0], broker: 'leadmagic' },
      ] }), /nicht geeignet/);
      assert.throws(() => publishAutomaticPolicy({ ...policy, routes: [
        { ...automated.routes[0], broker: 'abis', countries: ['DE'] },
      ] }), /nicht geeignet/);
      publishAutomaticPolicy(policy);
      const messages = fakeSender();
      await spawnApi(async (call) => {
        const pending = await call('/api/auth/signup', testCredential);
        const verification = publicCookie(pending, '__Host-vergissmich-verification');
        assert.equal(await processVerificationMail(), true);
        const confirmed = await call('/api/auth/verify', { code: messages[0].code }, verification);
        const cookie = publicCookie(confirmed, '__Host-vergissmich');
        const name = 'Fiktive Pilotperson';
        const result = await call('/api/profile', {
          name, email: testCredential.email, country: 'US-CA', workEmail: true,
          mode: 'live', enrollment: 'automatic', consent: true,
          signature: { name, version: 2, agent: config.PRIVACY_MANDATE_AGENT },
          brokers: ['lemlist', 'findymail', 'deeplead'],
        }, cookie);
        assert.equal(result.status, 200, result.body);
        const state = async () => parseJson((await call('/api/state?account=required', undefined, cookie)).body, stateWire);
        const offices = parseJson(result.body, stateWire).cases;
        const lemlist = required(offices.find(({ broker }) => broker === 'lemlist')).id;
        const caseState = async () => required((await state()).cases.find(({ id }) => id === lemlist));
        const counts = () => db.prepare('SELECT COUNT(*) AS n FROM jobs').get()?.n;
        const submit = (broker: string, outcome: 'submitted' | 'return') => {
          const task = claimOfficeTask(required(offices.find((row) => row.broker === broker)).id);
          finishOfficeTask({ taskId: task.taskId, claimCode: task.claimCode,
            result: outcome, evidence: 'Synthetische Betreiberbearbeitung' });
        };
        assert.equal(counts(), 0);
        submit('findymail', 'submitted');
        submit('deeplead', 'return');
        publishAutomaticPolicy(automated);
        assert.equal((await call('/api/pause', { paused: true }, cookie)).status, 200);
        processOfficeAutomation();
        assert.equal(counts(), 0);
        assert.equal((await call('/api/pause', { paused: false }, cookie)).status, 200);
        processOfficeAutomation();
        processOfficeAutomation();
        assert.equal(counts(), 1);
        assert.equal((await caseState()).status, 'queued');
        const delivery = sqlText(db.prepare('SELECT id FROM jobs WHERE case_id=?').get(lemlist), 'id');

        publishAutomaticPolicy(policy);
        globalThis.fetch = () => assert.fail('Ein zurückgezogener Automatikweg darf keine Daten übermitteln.');
        assert.equal(await tick(), true);
        assert.equal(db.prepare('SELECT stage FROM jobs WHERE id=?').get(delivery)?.stage, 'scope_blocked');
        assert.equal((await caseState()).status, 'review');
        publishAutomaticPolicy(automated);
        processOfficeAutomation();
        assert.equal(counts(), 1);
        assert.equal(db.prepare('SELECT stage FROM jobs WHERE id=?').get(delivery)?.stage, 'waiting');

        const sent: BrokerMail[] = [];
        globalThis.fetch = mailFetch(async (target, call) => {
          assert.equal(target, 'https://api.resend.com/emails');
          const mail = parseJson(call.body, brokerMailWire);
          assert.equal(mail.to, 'privacy@lempire.co');
          assert.equal(mail.attachments[0].filename, 'Vollmacht.pdf');
          assert.equal(mail.attachments.length, 1);
          sent.push(mail);
          return Response.json({ id: 'synthetic-california-' + sent.length });
        });
        assert.equal(await tick(), true);
        assert.equal((await caseState()).status, 'sent');
        assert.equal(sent.length, 1);
        assert.match(sent[0].text, /People Database/);
        assert.match(sent[0].text, /1798.105/);
        assert.match(sent[0].text, /Professional email address: fictional@example.invalid/);
        assert.doesNotMatch(sent[0].text, /GDPR|Fiktive Pilotperson/);

        const deliveredAt = new Date(Date.now() - 10 * 86400000).toISOString();
        const raw = JSON.stringify({ type: 'email.delivered', created_at: deliveredAt, data: {
          email_id: 'synthetic-california-1', to: ['privacy@lempire.co'],
          message_id: '<case@relay.example.invalid>',
        } });
        const stamp = String(Math.floor(Date.now() / 1000));
        const sig = createHmac('sha256', signingKey).update('california-delivered.' + stamp + '.' + raw).digest('base64');
        const delivered = providerEvent(raw, { 'svix-id': 'california-delivered', 'svix-timestamp': stamp,
          'svix-signature': 'v1,' + sig });
        assert.ok('accepted' in delivered);
        assert.equal(delivered.accepted, true);
        const due = new Date(Date.parse(deliveredAt) + 45 * 86400000).toISOString();
        assert.equal((await caseState()).due, due);
        scheduleDueFollowups(new Date(Date.parse(due) - 1).toISOString());
        assert.equal(counts(), 1);
        scheduleDueFollowups(due);
        assert.equal(counts(), 2);
        assert.equal((await state()).signedAt, parseJson(result.body, stateWire).signedAt);
      });
    } finally {
      for (const [key, value] of Object.entries(original))
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
  },
);

test('Freigegebener Adresshandel bearbeitet Anschriften einzeln und wiederholt nur ungesperrte Werte', { timeout: 20000 }, async () => {
  const config = {
    PRIVACY_MANDATE_AGENT: 'Fiktiver Datenschutzdienst GmbH',
    PRIVACY_OFFICE_ENABLED: '1',
    PRIVACY_FROM: 'broker-mail@example.invalid',
    PRIVACY_REPLY_TO: 'broker-reply@example.invalid',
    RESEND_API_KEY: 'synthetic-broker-mail-key',
  };
  const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  Object.assign(process.env, config);
  const route = {
    broker: 'az-direct', countries: ['DE'], channel: 'office', autoSubmit: 'email',
    evidence: 'Synthetische Prüfung der Vollmacht und der Antworten an den Dienst',
    postalAddressEvidence: 'https://www.az-direct.com/site/faq',
    acceptsOnlineMandate: true, acceptsServiceReply: true,
  };
  const publish = (overrides = {}) => publishAutomaticPolicy({
    validUntil: '2099-01-01T00:00:00Z', routes: [{ ...route, ...overrides }],
  });
  try {
    assert.throws(() => publish({ postalAddressEvidence: undefined }), /nicht geeignet/);
    assert.throws(() => publish({ postalAddressEvidence: 'https://unrelated.example.invalid' }), /nicht geeignet/);
    assert.throws(() => publish({ acceptsServiceReply: false }), /Antworten an den Dienst/);
    assert.throws(() => publish({ acceptsOnlineMandate: false }), /ausdrücklich bestätigt/);
    assert.throws(() => publish({ futureCoverage: true }), /fortlaufenden Vollmacht/);
    assert.equal(publish().routes, 1);
    const messages = fakeSender();
    await spawnApi(async (call) => {
      const pending = await call('/api/auth/signup', testCredential);
      assert.equal(await processVerificationMail(), true);
      const verification = publicCookie(pending, '__Host-vergissmich-verification');
      const confirmed = await call('/api/auth/verify', { code: messages[0].code }, verification);
      const cookie = publicCookie(confirmed, '__Host-vergissmich');
      const data = (body: unknown) => call('/api/profile-data', body, cookie);
      const address = 'Musterweg 1, 12345 Musterstadt';
      const otherAddress = 'Beispielweg 5, 98765 Beispieldorf';
      const newAddress = 'Testgasse 3, 54321 Testort';
      const laterAddress = 'Probestraße 4, 10101 Probeort';
      const allAddresses = [address, otherAddress, newAddress, laterAddress];
      const name = 'Fiktive Pilotperson';
      assert.equal((await data({ action: 'add', kind: 'address', value: address })).status, 200);
      const second = await data({ action: 'add', kind: 'address', value: otherAddress });
      assert.equal(second.status, 200, second.body);
      assert.equal((await data({ action: 'add', kind: 'phone', value: '+491234567890' })).status, 200);
      const started = await call('/api/profile', {
        name, email: testCredential.email, country: 'DE', mode: 'live', enrollment: 'automatic', consent: true,
        signature: { name, version: 2, agent: config.PRIVACY_MANDATE_AGENT }, brokers: ['az-direct'],
      }, cookie);
      assert.equal(started.status, 200, started.body);
      const [{ id: caseId }] = parseJson(started.body, stateWire).cases;
      const queued = () => db.prepare("SELECT id FROM jobs WHERE case_id=? AND stage='waiting'").all(caseId);
      const onlyQueued = () => {
        const jobs = queued();
        assert.equal(jobs.length, 1);
        return sqlText(jobs[0], 'id');
      };
      processOfficeAutomation();
      const initial = onlyQueued();
      processOfficeAutomation();
      assert.equal(onlyQueued(), initial);
      assert.equal((await data({ action: 'add', kind: 'address', value: newAddress })).status, 200);
      const sent: BrokerMail[] = [];
      globalThis.fetch = mailFetch(async (target, call) => {
        assert.equal(target, 'https://api.resend.com/emails');
        sent.push(parseJson(call.body, brokerMailWire));
        return Response.json({ id: 'synthetic-postal-match-' + sent.length });
      });
      const space = sqlText(db.prepare('SELECT space FROM accounts').get(), 'space');
      const confirm = (deliveryId: string, status = 'confirmed', extra: BrokerReplyInput = {}) => recordReply(space, caseId, {
        status, deliveryId, note: 'Synthetische Brokerantwort', ...extra,
      }, 'operator');
      const deliverOnly = async (expected: string) => {
        const job = onlyQueued();
        const count = sent.length;
        assert.equal(await tick(), true);
        assert.equal(sent.length, count + 1);
        const mail = required(sent.at(-1));
        assert.equal(mail.to, 'datenschutz@az-direct.com');
        assert.deepEqual(mail.attachments.map(({ filename }) => filename), ['Vollmacht.pdf']);
        assert.ok(mail.text.includes(name));
        assert.deepEqual(allAddresses.filter((value) => mail.text.includes(value)), [expected]);
        for (const extra of [testCredential.email, '+491234567890']) assert.ok(!mail.text.includes(extra));
        return job;
      };
      assert.equal(await deliverOnly(address), initial);
      assert.throws(() => recordReply(space, caseId, {
        status: 'confirmed', note: 'Ohne Referenz',
      }, 'operator'), /Versandreferenz/);
      confirm(initial, 'suppressed', {
        status: 'suppressed', suppressionScope: 'Fiktive Werbesperrdatei', note: 'Sperrung bestätigt.',
      });
      scheduleProfileRetries();
      assert.throws(() => confirm(initial), /passt nicht zum aktuellen Versand/);
      processOfficeAutomation();
      const abandoned = onlyQueued();
      const removed = required(parseJson(second.body, profileDataWire).items.find(({ value }) => value === otherAddress));
      assert.equal((await data({ action: 'remove', id: removed.id })).status, 200);
      assert.equal(await tick(), true);
      assert.equal(sent.length, 1);
      assert.equal(db.prepare('SELECT stage FROM jobs WHERE id=?').get(abandoned)?.stage, 'data_changed');
      scheduleChangedMail();
      scheduleProfileRetries();
      processOfficeAutomation();
      confirm(await deliverOnly(newAddress));

      assert.equal((await data({ action: 'add', kind: 'address', value: laterAddress })).status, 200);
      scheduleProfileRetries();
      processOfficeAutomation();
      confirm(await deliverOnly(laterAddress));
      const detail = await call('/api/cases/' + caseId, undefined, cookie);
      assert.equal(detail.status, 200);
      assert.deepEqual(Object.fromEntries(parseJson(detail.body, caseWire).identifierCoverage.map(({ value, result }) => [value, result])),
        { [address]: 'suppressed', [newAddress]: 'confirmed', [laterAddress]: 'confirmed' });
      scheduleProfileRetries();
      scheduleCycles(nextMonth(now(), 3));
      processOfficeAutomation();
      confirm(await deliverOnly(newAddress));
      scheduleProfileRetries();
      processOfficeAutomation();
      confirm(await deliverOnly(laterAddress));
      scheduleProfileRetries();
      processOfficeAutomation();
      assert.equal(queued().length, 0);
    });
  } finally {
    for (const [key, value] of Object.entries(original))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
});

test('Wiederfreigabe arbeitet begrenzte Stapel ab und erfasst später blockierte Entwürfe', { timeout: 20000 }, async () => {
  const config = {
    PRIVACY_MANDATE_AGENT: 'Fiktiver Datenschutzdienst GmbH',
    PRIVACY_FROM: 'broker-mail@example.invalid',
    PRIVACY_REPLY_TO: 'broker-reply@example.invalid',
    RESEND_API_KEY: 'synthetic-broker-mail-key',
  };
  const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  Object.assign(process.env, config);
  const policy = {
    validUntil: '2099-01-01T00:00:00Z',
    routes: [{ broker: 'apollo', countries: ['DE'], channel: 'email', evidence: 'Synthetische Prüfung' }],
  };
  try {
    publishAutomaticPolicy(policy);
    const messages = fakeSender();
    await spawnApi(async (call) => {
      const signup = await call('/api/auth/signup', testCredential);
      assert.equal(await processVerificationMail(), true);
      const verified = await call('/api/auth/verify', { code: messages[0].code },
        publicCookie(signup, '__Host-vergissmich-verification'));
      const cookie = publicCookie(verified, '__Host-vergissmich');
      const name = 'Fiktive Pilotperson';
      const started = await call('/api/profile', {
        name, email: testCredential.email, country: 'DE', workEmail: true, mode: 'live',
        enrollment: 'automatic', consent: true, brokers: ['apollo'],
        signature: { name, version: 2, agent: config.PRIVACY_MANDATE_AGENT },
      }, cookie);
      assert.equal(started.status, 200, started.body);
      const liveSpace = db.prepare('SELECT id,profile FROM spaces WHERE mandate IS NOT NULL').get();
      const space = sqlText(liveSpace, 'id');
      const profile = unseal<Profile>(sqlText(liveSpace, 'profile'));
      const scope = unseal<PilotScope>(sqlText(db.prepare('SELECT scope FROM pilot_scopes WHERE space=?').get(space), 'scope'));
      const draft = required(db.prepare('SELECT id,case_id,payload FROM jobs').get());
      const payload = unseal<MailDraft>(sqlText(draft, 'payload'));
      const signed = required(db.prepare('SELECT signed_at,document,revision FROM authorizations WHERE space=?').get(space));
      const at = Date.now();
      const stamp = new Date(at).toISOString();
      assert.equal((await call('/api/pause', { paused: true }, cookie)).status, 200);
      db.prepare("UPDATE cases SET status='review' WHERE id=?").run(draft.case_id);
      db.prepare("UPDATE jobs SET stage='scope_blocked' WHERE id=?").run(draft.id);

      const addSpace = db.prepare("INSERT INTO spaces(id,demo,profile,mandate,mode,created) VALUES(?,0,?,1,'live',?)");
      const addAccount = db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)');
      const addVerification = db.prepare('INSERT INTO account_email_verifications VALUES(?,?)');
      const addScope = db.prepare('INSERT INTO pilot_scopes VALUES(?,?,?,?)');
      const addAutomaticScope = db.prepare('INSERT INTO automatic_scopes VALUES(?)');
      const addAuthorization = db.prepare('INSERT INTO authorizations VALUES(?,?,?,?)');
      const addCase = db.prepare("INSERT INTO cases(id,space,broker,status,created,updated) VALUES(?,?,'apollo',?,?,?)");
      const addDraft = db.prepare("INSERT INTO jobs(id,case_id,mode,payload,stage) VALUES(?,?,'live',?,?)");
      for (let n = 1; n <= 53; n++) {
        const id = 'sweep-fixture-' + n;
        const email = id + '@example.invalid';
        addSpace.run(id, seal({ ...profile, email }), stamp);
        addAccount.run(id, id, digest(email), seal(email), 'Unused test fixture');
        addVerification.run(id, at);
        addScope.run(id, digest(email), Date.parse(policy.validUntil), seal({ ...scope, email }));
        addAutomaticScope.run(id);
        addAuthorization.run(id, signed.signed_at, signed.document, signed.revision);
        addCase.run(id, id, n === 1 ? 'queued' : 'review', stamp, stamp);
        addDraft.run(id, id, seal({ ...payload, to: n === 3 ? 'other@example.invalid' : payload.to }),
          n === 1 ? 'waiting' : 'scope_blocked');
      }
      db.prepare('INSERT INTO provider_receipts(receipt,job) VALUES(?,?)').run('prior-delivery-fixture', 'sweep-fixture-2');

      const waiting = () => db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE stage='waiting'").get()?.n;
      const stage = (id: string) => sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(id), 'stage');
      publishAutomaticPolicy(policy, at);
      assert.equal(waiting(), 1);
      assert.equal(scheduleAutomaticMail(at), true);
      assert.equal(waiting(), 48);
      assert.equal(stage('sweep-fixture-53'), 'scope_blocked');
      db.prepare("UPDATE jobs SET stage='scope_blocked' WHERE id='sweep-fixture-1'").run();
      db.prepare("UPDATE cases SET status='review' WHERE id='sweep-fixture-1'").run();

      const endSweep = execFileSync(process.execPath, ['--input-type=module', '-e', `
        const { scheduleAutomaticMail } = await import(${JSON.stringify(new URL('../services/pilot.ts', import.meta.url).href)});
        process.stdout.write(JSON.stringify(scheduleAutomaticMail(${at})));
      `], { encoding: 'utf8' });
      assert.equal(parseJson(endSweep, z.boolean()), false);
      assert.equal(waiting(), 50);
      assert.equal(stage('sweep-fixture-1'), 'scope_blocked');
      assert.equal((await call('/api/pause', { paused: false }, cookie)).status, 200);
      assert.equal(scheduleAutomaticMail(at + 1), false);
      assert.equal(stage(sqlText(draft, 'id')), 'scope_blocked');

      assert.equal(scheduleAutomaticMail(at + 120001), false);
      assert.equal(waiting(), 52);
      assert.equal(stage('sweep-fixture-2'), 'scope_blocked');
      assert.equal(stage('sweep-fixture-3'), 'scope_blocked');
      const job = 'sweep-fixture-53';
      db.prepare("UPDATE jobs SET stage='scope_blocked' WHERE id=?").run(job);
      db.prepare("UPDATE cases SET status='review' WHERE id=?").run(job);
      publishAutomaticPolicy({ ...policy, routes: [] }, at + 120002);
      assert.equal(scheduleAutomaticMail(at + 120002), false);
      assert.equal(stage(job), 'scope_blocked');
      publishAutomaticPolicy(policy, at + 120003);
      assert.equal(scheduleAutomaticMail(at + 120003), false);
      assert.equal(stage(job), 'waiting');
    });
  } finally {
    for (const [key, value] of Object.entries(original))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
});

test(
  'Bestehende Konten werden beim nächsten Login verifiziert und alte Sitzungen beendet',
  { timeout: 20000 },
  async () => {
    const signup = await registerAccount(testCredential, {});
    assert.ok('token' in signup);
    const { token } = signup;
    const messages = fakeSender();
    const legacyCookie = '__Host-vergissmich=' + token;
    await spawnApi(async (call, origin) => {
      assert.equal((await call('/api/state?account=required', undefined, legacyCookie)).status, 401);
      const localHost = new URL(origin).host;
      const localPending = await call(
        '/api/auth/signup',
        { ...testCredential, email: 'alternate@example.invalid' },
        '',
        localHost,
        origin,
      );
      assert.equal(localPending.status, 202);
      assert.match(cookies(localPending)[0], /^vergissmich-verification=/);
      assert.equal(await processVerificationMail(), true);
      const pending = await call('/api/auth/login', testCredential, legacyCookie);
      assert.equal(pending.status, 202);
      assert.equal(await processVerificationMail(), true);
      const verification = publicCookie(pending, '__Host-vergissmich-verification');
      assert.equal(
        (await call('/api/auth/verify', { code: required(messages.at(-1)).code }, verification)).status,
        200,
      );
      assert.equal(activeAccount(token), null);
      assert.equal((await call('/api/state?account=required', undefined, legacyCookie)).status, 401);
      assert.equal((await call('/api/auth/login', testCredential)).status, 200);
    });
  },
);

test('Öffentliche Registrierung sperrt sich ohne separaten Versandzugang', { timeout: 10000 }, async () => {
  await spawnApi(
    async (call) => {
      const result = await call('/api/auth/signup', testCredential);
      assert.equal(result.status, 503);
      assert.equal(result.headers['set-cookie'], undefined);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM accounts').get()?.n, 0);
    },
    { PRIVACY_ACCOUNT_RESEND_KEY: '' },
  );
});

test('Zwei Worker reservieren nur eine Mail, und ein Timeout verwendet denselben Versandbeleg', async () => {
  const { browser } = demoRequest();
  const { promise: waiting, resolve: done } = Promise.withResolvers<Response>();
  const messages = fakeSender((messages) =>
    messages.length === 1 ? waiting : Response.json({ id: 'synthetic-mail-id' }),
  );
  const sent = processVerificationMail();
  assert.equal(await processVerificationMail(), false);
  done(new Response(null, { status: 503 }));
  assert.equal(await sent, true);
  assert.equal(sqlText(queued(browser), 'stage'), 'queued');
  assert.equal(await processVerificationMail(sqlNumber(queued(browser), 'next_at')), true);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].id, messages[1].id);
  assert.equal(messages[0].code, messages[1].code);
  assert.equal(required(queued(browser)).mail, null);
  assert.equal(required(verificationState(browser)).delivery, 'accepted');
});

test('Neuer Code ersetzt den alten; fünf Fehlversuche und Ablauf verbrauchen den Zugang', async () => {
  const messages = fakeSender();
  const { browser } = demoRequest();
  await processVerificationMail();
  assert.throws(() => resendVerification(browser), { status: 429 });
  const resendAt = sqlNumber(queued(browser), 'resend_at');
  resendVerification(browser, resendAt);
  await processVerificationMail(resendAt);
  assert.notEqual(messages[0].code, messages[1].code);
  assert.notEqual(messages[0].id, messages[1].id);
  const neverActivate = () => assert.fail('Ein falscher Code darf kein Konto freischalten.');
  for (let attempt = 0; attempt < 5; attempt++)
    assert.throws(() => completeVerification(browser, messages[0].code, neverActivate), { status: 403 });
  assert.equal(verificationState(browser), null);
  assert.throws(() => completeVerification(browser, messages[1].code, neverActivate), { status: 403 });
  const expiring = demoRequest().browser;
  const expires = sqlNumber(queued(expiring), 'expires');
  assert.equal(await processVerificationMail(expires), false);
  assert.equal(verificationState(expiring, expires), null);
  discardExpiredVerifications(expires);
  assert.equal(queued(expiring), undefined);
});

test('Ogury bearbeitet Werbe-IDs einzeln und wiederholt nur Löschungen ohne bestätigte Sperre', { timeout: 20000 }, async () => {
  const config = {
    PRIVACY_MANDATE_AGENT: 'Fiktiver Datenschutzdienst GmbH',
    PRIVACY_OFFICE_ENABLED: '1',
    PRIVACY_FROM: 'broker-mail@example.invalid',
    PRIVACY_REPLY_TO: 'broker-reply@example.invalid',
    RESEND_API_KEY: 'synthetic-broker-mail-key',
  };
  const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  Object.assign(process.env, config);
  const route = {
    broker: 'ogury-eu', countries: ['DE'], channel: 'office', autoSubmit: 'email',
    evidence: 'Synthetische Prüfung der Vollmacht und der Antworten an den Dienst',
    advertisingIdEvidence: 'https://www.ogury.com/user-choice-portal/',
    acceptsOnlineMandate: true, acceptsServiceReply: true,
  };
  const publish = (overrides = {}) => publishAutomaticPolicy({
    validUntil: '2099-01-01T00:00:00Z', routes: [{ ...route, ...overrides }],
  });
  try {
    assert.throws(() => publish({ advertisingIdEvidence: undefined }), /nicht geeignet/);
    assert.throws(() => publish({ advertisingIdEvidence: 'https://privacy.ogury.com/' }), /nicht geeignet/);
    assert.throws(() => publish({ broker: 'adsquare-eu' }), /nicht geeignet/);
    assert.throws(() => publish({ acceptsServiceReply: false }), /Antworten an den Dienst/);
    assert.throws(() => publish({ acceptsOnlineMandate: false }), /ausdrücklich bestätigt/);
    assert.throws(() => publish({ futureCoverage: true }), /fortlaufenden Vollmacht/);
    assert.equal(publish().routes, 1);

    const messages = fakeSender();
    await spawnApi(async (call) => {
      const ios: AdvertisingId = { platform: 'ios', value: '40952d33-5929-4260-8ff1-990a77543848' };
      const android: AdvertisingId = { platform: 'android', value: 'de49a7e8-53f1-4321-8c43-2b9f1ddca094' };
      const removed: AdvertisingId = { platform: 'android', value: 'ba0270e9-d576-4f4b-8b5a-84d998b3b69f' };
      const address = 'Musterweg 1, 12345 Musterstadt';
      const name = 'Fiktive Pilotperson';
      const displayId = ({ platform, value }: AdvertisingId) => `${value} (${platform === 'ios' ? 'iOS' : 'Android'})`;
      const addId = (value: AdvertisingId) => ({ action: 'add', kind: 'advertisingId', value });
      const signup = await call('/api/auth/signup', testCredential);
      assert.equal(signup.status, 202, signup.body);
      const verification = publicCookie(signup, '__Host-vergissmich-verification');
      assert.equal((await call('/api/profile-data', addId(ios), verification)).status, 401);
      assert.equal(await processVerificationMail(), true);
      const confirmed = await call('/api/auth/verify', { code: messages[0].code }, verification);
      assert.equal(confirmed.status, 200, confirmed.body);
      const cookie = publicCookie(confirmed, '__Host-vergissmich');
      const data = (body: unknown) => call('/api/profile-data', body, cookie);
      assert.equal((await data({ action: 'add', kind: 'address', value: address })).status, 200);
      const started = await call('/api/profile', {
        name, email: testCredential.email, country: 'DE', mode: 'live', enrollment: 'automatic', consent: true,
        intervalMonths: 2, signature: { name, version: 2, agent: config.PRIVACY_MANDATE_AGENT }, brokers: ['ogury-eu'],
      }, cookie);
      assert.equal(started.status, 200, started.body);
      const { cases, intervalMonths, nextRun } = parseJson(started.body, stateWire);
      assert.equal(intervalMonths, 2);
      const [{ id: caseId, broker }] = cases;
      assert.equal(cases.length, 1);
      assert.equal(broker, 'ogury-eu');
      const space = sqlText(db.prepare('SELECT space FROM accounts').get(), 'space');
      const authorization = required(storedAuthorization(space));
      assert.deepEqual(authorization.brokers, ['ogury-eu']);
      const queue = () => db.prepare("SELECT id FROM jobs WHERE case_id=? AND stage='waiting'").all(caseId);
      const onlyQueued = () => {
        const jobs = queue();
        assert.equal(jobs.length, 1);
        return sqlText(jobs[0], 'id');
      };
      const coverage = async () => {
        const result = await call('/api/cases/' + caseId, undefined, cookie);
        assert.equal(result.status, 200, result.body);
        const rows = parseJson(result.body, caseWire).identifierCoverage;
        assert.ok(rows.every(({ field }) => field === 'advertisingId'));
        return Object.fromEntries(rows.map(({ value, result, requestOpen }) => [value, [result, requestOpen]]));
      };
      const respond = (deliveryId: unknown, status = 'confirmed', extra: BrokerReplyInput = {}) => recordReply(space, caseId, {
        deliveryId, status, note: 'Synthetische Antwort', ...extra,
      }, 'operator');
      const sent: BrokerMail[] = [];
      globalThis.fetch = mailFetch(async (target, call) => {
        assert.equal(target, 'https://api.resend.com/emails');
        sent.push(parseJson(call.body, brokerMailWire));
        return Response.json({ id: 'synthetic-maid-' + sent.length });
      });
      const deliverOnly = async (expected: AdvertisingId) => {
        const job = onlyQueued();
        const count = sent.length;
        assert.equal(await tick(), true);
        assert.equal(sent.length, count + 1);
        const mail = required(sent.at(-1));
        assert.equal(mail.to, 'dpo@ogury.co');
        assert.equal(mail.reply_to, config.PRIVACY_REPLY_TO);
        assert.deepEqual(mail.attachments, [{ filename: 'Vollmacht.pdf', content: authorization.pdf }]);
        assert.ok(mail.text.includes('Mobile advertising ID: ' + displayId(expected)));
        assert.deepEqual([ios, android, removed].filter(({ value }) => mail.text.includes(value)), [expected]);
        for (const extra of [testCredential.email, address, name]) assert.ok(!mail.text.includes(extra));
        assert.ok(mail.text.includes('Case reference: ' + caseId));
        assert.ok(mail.text.includes('Transmission reference: ' + job));
        return job;
      };

      processOfficeAutomation();
      assert.deepEqual(queue(), []);
      assert.equal(await tick(), false);
      assert.deepEqual(sent, []);

      const first = await data(addId(ios));
      assert.equal(first.status, 200, first.body);
      assert.ok(parseJson(first.body, profileDataWire).items.some(({ kind, value, platform }) =>
        kind === 'advertisingId' && value === ios.value && platform === ios.platform));
      processOfficeAutomation();
      const initial = onlyQueued();
      const second = await data(addId(android));
      assert.equal(second.status, 200, second.body);
      processOfficeAutomation();
      assert.equal(onlyQueued(), initial);
      assert.deepEqual(await coverage(), { [displayId(ios)]: [null, true], [displayId(android)]: [null, false] });
      assert.equal(await deliverOnly(ios), initial);
      assert.throws(() => respond(undefined), /Versandreferenz/);
      assert.throws(() => respond('abb226fc-35b1-42b9-b383-8f3c1b5605bd'), /passt nicht zum aktuellen Versand/);
      processOfficeAutomation();
      assert.deepEqual(queue(), []);
      assert.deepEqual(await coverage(), { [displayId(ios)]: [null, true], [displayId(android)]: [null, false] });
      respond(initial, 'suppressed', { suppressionScope: 'Fiktive Werbesperrdatei' });
      scheduleProfileRetries();
      assert.throws(() => respond(initial), /passt nicht zum aktuellen Versand/);

      processOfficeAutomation();
      const firstAndroid = await deliverOnly(android);
      assert.notEqual(firstAndroid, initial);
      assert.throws(() => respond(initial), /passt nicht zum aktuellen Versand/);
      assert.deepEqual(await coverage(), { [displayId(ios)]: ['suppressed', false], [displayId(android)]: [null, true] });
      respond(firstAndroid);
      assert.deepEqual(await coverage(), { [displayId(ios)]: ['suppressed', false], [displayId(android)]: ['confirmed', false] });

      scheduleProfileRetries();
      scheduleCycles(required(nextRun));
      processOfficeAutomation();
      assert.deepEqual(await coverage(), { [displayId(ios)]: ['suppressed', false], [displayId(android)]: ['confirmed', true] });
      const renewedAndroid = await deliverOnly(android);
      assert.notEqual(renewedAndroid, firstAndroid);
      assert.throws(() => respond(firstAndroid), /passt nicht zum aktuellen Versand/);
      respond(renewedAndroid);
      scheduleProfileRetries();
      assert.deepEqual(queue(), []);

      const third = await data(addId(removed));
      assert.equal(third.status, 200, third.body);
      const toRemove = parseJson(third.body, profileDataWire).items.find(({ value }) => value === removed.value);
      assert.ok(toRemove);
      scheduleProfileRetries();
      processOfficeAutomation();
      const abandoned = onlyQueued();
      assert.deepEqual((await coverage())[displayId(removed)], [null, true]);
      assert.equal((await data({ action: 'remove', id: toRemove.id })).status, 200);
      assert.equal(await tick(), true);
      assert.equal(sent.length, 3);
      assert.equal(db.prepare('SELECT stage FROM jobs WHERE id=?').get(abandoned)?.stage, 'data_changed');
      scheduleChangedMail();
      scheduleProfileRetries();
      processOfficeAutomation();
      assert.deepEqual(queue(), []);
      assert.equal(await tick(), false);
      assert.deepEqual(await coverage(), { [displayId(ios)]: ['suppressed', false], [displayId(android)]: ['confirmed', false] });
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM cases WHERE space=?').get(space)?.count, 1);
    });
  } finally {
    for (const [key, value] of Object.entries(original))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
});

test('Index Exchange erhält die reine Werbe-ID und Apollo erhält nur seine berufliche Suchkennung', { timeout: 20000 }, async () => {
  const config = {
    PRIVACY_MANDATE_AGENT: 'Fiktiver Datenschutzdienst GmbH',
    PRIVACY_OFFICE_ENABLED: '1',
    PRIVACY_FROM: 'broker-mail@example.invalid',
    PRIVACY_REPLY_TO: 'broker-reply@example.invalid',
    RESEND_API_KEY: 'synthetic-broker-mail-key',
  };
  const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  Object.assign(process.env, config);
  try {
    assert.equal(publishAutomaticPolicy({
      validUntil: '2099-01-01T00:00:00Z',
      routes: [
        { broker: 'apollo', countries: ['DE'], channel: 'email', evidence: 'Synthetische Prüfung' },
        {
          broker: 'index-exchange-eu', countries: ['DE'], channel: 'office', autoSubmit: 'email',
          evidence: 'Synthetische Prüfung der Vollmacht und der Antworten an den Dienst',
          advertisingIdEvidence: 'https://www.indexexchange.com/privacy/rights-exercising-rights/',
          acceptsOnlineMandate: true, acceptsServiceReply: true,
        },
      ],
    }).routes, 2);
    const messages = fakeSender();
    await spawnApi(async (call) => {
      const signup = await call('/api/auth/signup', testCredential);
      assert.equal(signup.status, 202, signup.body);
      assert.equal(await processVerificationMail(), true);
      const verification = publicCookie(signup, '__Host-vergissmich-verification');
      const confirmed = await call('/api/auth/verify', { code: messages[0].code }, verification);
      assert.equal(confirmed.status, 200, confirmed.body);
      const cookie = publicCookie(confirmed, '__Host-vergissmich');
      const uuid = '66e88366-8b5a-45b4-b77f-2ae9cb0d21a6';
      const added = await call('/api/profile-data', { action: 'add', kind: 'advertisingId',
        value: { platform: 'android', value: uuid } }, cookie);
      assert.equal(added.status, 200, added.body);
      const name = 'Fiktive Pilotperson';
      const started = await call('/api/profile', {
        name, email: testCredential.email, country: 'DE', workEmail: true, mode: 'live',
        enrollment: 'automatic', consent: true, signature: { name, version: 2, agent: config.PRIVACY_MANDATE_AGENT },
        brokers: ['apollo', 'index-exchange-eu'],
      }, cookie);
      assert.equal(started.status, 200, started.body);

      processOfficeAutomation();
      const sent = new Map<string, BrokerMail>();
      globalThis.fetch = mailFetch(async (target, call) => {
        assert.equal(target, 'https://api.resend.com/emails');
        const mail = parseJson(call.body, brokerMailWire);
        assert.ok(!sent.has(mail.to));
        sent.set(mail.to, mail);
        return Response.json({ id: 'synthetic-maid-isolation-' + sent.size });
      });
      assert.equal(await tick(), true);
      assert.equal(await tick(), true);
      assert.equal(await tick(), false);
      assert.equal(sent.size, 2);
      const index = required(sent.get('privacy@indexexchange.com'));
      assert.ok(index.text.split('\n').includes('Mobile advertising ID: ' + uuid));
      assert.doesNotMatch(index.text, /Android|iOS/);
      assert.ok(!index.text.includes(testCredential.email));
      const apollo = required(sent.get('privacy@apollo.io'));
      assert.ok(apollo.text.includes(testCredential.email));
      assert.ok(!apollo.text.includes(uuid));
      assert.doesNotMatch(apollo.text, /Mobile advertising ID|Android|iOS/);
    });
  } finally {
    for (const [key, value] of Object.entries(original))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
});
