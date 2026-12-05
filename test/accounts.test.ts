import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { availablePort, firstCookie, responseJson } from './helpers/http.ts';
import { namedCookie } from './helpers/account-http.ts';
import { recoveryCodeWire, stateWire } from './helpers/account-wire.ts';
import { required, sqlText } from './helpers/sql.ts';

const credential = { email: 'account-test@example.invalid', password: 'Test-only-Saft-blau!36' };
const password2 = 'Test-only-Blatt-blau+82';
const token = (response: Response) => namedCookie(response.headers.getSetCookie(), 'vergissmich');

test('Sensible Kontoaktionen prüfen die aktive Sitzung und den Arbeitsbereich', async (t) => {
  const data = mkdtempSync(join(tmpdir(), 'privacy-account-reset-'));
  const previousRuntime = process.env.PRIVACY_DATA;
  process.env.PRIVACY_DATA = data;
  t.after(() => {
    if (previousRuntime === undefined) delete process.env.PRIVACY_DATA;
    else process.env.PRIVACY_DATA = previousRuntime;
  });
  const { db, digest } = await import('../services/store.ts');
  t.after(() => {
    db.close();
    rmSync(data, { force: true, recursive: true });
  });
  const { activeAccount, issueAccountRecoveryCode, loginAccount, recoverAccount, registerAccount, resetAccountWorkspace, signOutAccount } =
    await import('../services/accounts.ts');
  const expired = { status: 401, code: 'auth_session_expired' };
  await t.test('Profilwechsel erhält die Sitzung und lehnt alte Arbeitsbereiche ab', async () => {
    const signup = await registerAccount(credential, {});
    assert.ok('token' in signup);
    const session = signup.token;
    const account = required(activeAccount(session));
    const replacement = resetAccountWorkspace(account);
    assert.notEqual(replacement, account.space);
    const current = required(activeAccount(session));
    assert.equal(current.space, replacement);
    assert.throws(() => resetAccountWorkspace(account), expired);
    signOutAccount(current);
    assert.throws(() => resetAccountWorkspace(current), expired);
    assert.equal(sqlText(db.prepare('SELECT space FROM accounts WHERE id=?').get(current.id), 'space'), replacement);
  });
  await t.test('Kontocode verlangt das aktuelle Passwort und eine gültige Sitzung bei Ausgabe', async () => {
    const details = { ...credential, email: 'account-recovery@example.invalid' };
    const signup = await registerAccount(details, {});
    assert.ok('token' in signup);
    const account = required(activeAccount(signup.token));
    const stored = db.prepare('SELECT token_hash FROM recovery_credentials WHERE space=?');
    await assert.rejects(() => issueAccountRecoveryCode(account, {}), { status: 400, code: 'auth_invalid_password' });
    await assert.rejects(() => issueAccountRecoveryCode(account, { password: password2 }), {
      status: 403,
      code: 'auth_wrong_password',
    });
    assert.equal(stored.get(account.space), undefined);
    const code = await issueAccountRecoveryCode(account, { password: details.password });
    assert.match(code, /^restore-[A-Za-z0-9_-]{43}$/);
    assert.equal(sqlText(stored.get(account.space), 'token_hash'), digest(code));

    const duringPasswordCheck = issueAccountRecoveryCode(account, { password: details.password });
    db.prepare('UPDATE account_sessions SET expires=0 WHERE token_hash=?').run(account.sessionHash);
    await assert.rejects(duringPasswordCheck, expired);
    assert.equal(sqlText(stored.get(account.space), 'token_hash'), digest(code));
    const recovered = await recoverAccount({ code, password: password2 });
    const restored = required(activeAccount(recovered));
    assert.equal(restored.space, account.space);
    assert.equal(stored.get(account.space), undefined);
    await issueAccountRecoveryCode(restored, { password: password2 });
    const replacement = await issueAccountRecoveryCode(restored, { password: password2 });
    await assert.rejects(() => issueAccountRecoveryCode(restored, { password: password2 }), {
      status: 429, code: 'auth_rate_limited',
    });
    assert.equal(sqlText(stored.get(account.space), 'token_hash'), digest(replacement));
    await assert.rejects(() => recoverAccount({ code, password: password2 }), {
      status: 403, code: 'auth_invalid_recovery_code',
    });
  });
  await t.test('Anmeldefehler nennen keine Kontoexistenz und Eingabefehler haben stabile Codes', async () => {
    const messages: string[] = [];
    for (const email of [credential.email, 'account-unknown@example.invalid']) {
      await assert.rejects(() => loginAccount({ email, password: password2 }, {}), (error) => {
        assert.ok(error instanceof Error && 'status' in error && 'code' in error);
        assert.equal(error.status, 401);
        assert.equal(error.code, 'auth_invalid_credentials');
        messages.push(error.message);
        return true;
      });
    }
    assert.equal(messages[0], messages[1]);
    await assert.rejects(() => loginAccount({ email: 'ungültige Adresse', password: password2 }, {}), {
      status: 400, code: 'auth_invalid_email',
    });
    await assert.rejects(() => registerAccount({ ...credential, password: 'kurz' }, {}), {
      status: 400, code: 'auth_password_too_short',
    });
  });
  await t.test('Bestätigungsfehler haben stabile Codes ohne Versand oder Kontoaktivierung', async (t) => {
    const names = ['PRIVACY_ACCOUNT_FROM', 'PRIVACY_ACCOUNT_RESEND_KEY'];
    const previous = names.map((name) => [name, process.env[name]] as const);
    t.after(() => {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    });
    const {
      beginVerification, completeVerification, requireVerificationSender, resendVerification, verificationSeconds,
    } = await import('../services/account-verification.ts');
    process.env.PRIVACY_ACCOUNT_FROM = '';
    assert.throws(requireVerificationSender, { status: 503, code: 'auth_verification_unavailable' });
    process.env.PRIVACY_ACCOUNT_FROM = 'verification-check@example.invalid';
    process.env.PRIVACY_ACCOUNT_RESEND_KEY = 'synthetic_verification_key';
    const at = Date.now();
    const { browser } = beginVerification({
      kind: 'signup', email: credential.email, verifier: 'fixture-verifier', guestHash: null,
    }, undefined, at);
    assert.throws(() => resendVerification(browser, at), { status: 429, code: 'auth_verification_resend_limited' });
    const activate = () => assert.fail('Ein ungültiger oder abgelaufener Code darf das Konto nicht aktivieren.');
    assert.throws(() => completeVerification(browser, 'falscher Code', activate, at), {
      status: 403, code: 'auth_invalid_verification_code',
    });
    assert.throws(() => completeVerification(browser, '12345678', activate, at + verificationSeconds * 1000), {
      status: 403, code: 'auth_invalid_verification_code',
    });
  });
  await t.test('Der Wiederherstellungscode für den lokalen Gastbereich funktioniert weiter', async () => {
    const { createProfile, session } = await import('../services/flow.ts');
    const { issueRecovery, recoverWorkspace } = await import('../services/recovery.ts');
    const guest = required(session(undefined).space);
    await createProfile(guest.id, {
      name: 'Fiktive Testperson',
      email: 'guest-recovery@example.invalid',
      country: 'DE',
      consent: true,
      brokers: ['apollo'],
      workEmail: true,
    }, true);
    const code = issueRecovery(guest.id);
    const restored = recoverWorkspace(required(session(undefined).space).id, code);
    assert.equal(restored.space, guest.id);
    assert.notEqual(restored.nextCode, code);
  });
});

test(
  'Registrierung, Sitzungen, Schutzauftrag und Wiederherstellung bleiben je Konto isoliert',
  { timeout: 25000 },
  async () => {
    const port = await availablePort();
    const origin = 'http://127.0.0.1:' + port;
    const data = mkdtempSync(join(tmpdir(), 'privacy-accounts-'));
    const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), PRIVACY_DATA: data };
    delete env.PRIVACY_PUBLIC_ORIGIN;
    delete env.PRIVACY_ACCOUNT_VERIFY;
    const child = spawn(process.execPath, [fileURLToPath(new URL('../services/api.ts', import.meta.url))], {
      env,
      stdio: 'ignore',
    });
    const ended = once(child, 'exit');
    let db: DatabaseSync | undefined;
    try {
      let ready;
      for (let attempt = 0; attempt < 50; attempt++) {
        try {
          ready = await fetch(origin);
        } catch {}
        if (ready?.ok) break;
        await delay(50);
      }
      assert.ok(ready?.ok);
      assert.match(await ready.text(), /Konto erstellen/);
      assert.equal(
        (await fetch(origin + '/app', { redirect: 'manual' })).headers.get('location'),
        '/anmelden',
      );
      assert.equal((await fetch(origin + '/analyse-inhalt.html')).status, 404);
      const post = (path: string, body: unknown = {}, cookie = '', source = origin) =>
        fetch(origin + path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: source, Cookie: cookie },
          body: JSON.stringify(body),
        });
      const state = (cookie: string) =>
        fetch(origin + '/api/state?account=required', { headers: { Cookie: cookie } });
      assert.equal((await state('')).status, 401);
      assert.equal((await post('/api/auth/signup', credential, '', 'https://other.invalid')).status, 403);
      assert.equal((await post('/api/auth/signup', { ...credential, password: 'kurz' })).status, 400);
      const demo = await fetch(origin + '/api/state');
      const demoCookie = firstCookie(demo.headers);
      const demoCase = required((await responseJson(demo, stateWire)).cases[0]).id;
      const signedUp = await post('/api/auth/signup', credential, demoCookie);
      assert.equal(signedUp.status, 200);
      assert.match(signedUp.headers.getSetCookie()[0], /HttpOnly; SameSite=Strict; Path=\//);
      assert.match(signedUp.headers.getSetCookie()[1], /^workspace=;.*Max-Age=0/);
      const first = token(signedUp);
      const newState = await responseJson(await state(first), stateWire);
      assert.deepEqual(newState.account, { email: credential.email });
      assert.equal(newState.demo, false);
      assert.equal(newState.setupRequired, true);
      assert.deepEqual(newState.cases, []);
      assert.equal(
        (await fetch(origin + '/api/cases/' + demoCase, { headers: { Cookie: demoCookie } })).status,
        401,
      );
      assert.equal((await fetch(origin + '/app', { headers: { Cookie: first } })).status, 200);
      const created = await post(
        '/api/profile?account=required',
        {
          name: 'Fiktives SaaS-Profil',
          email: credential.email,
          country: 'DE',
          brokers: ['apollo', 'az-direct'],
          intervalMonths: 2,
          consent: true,
          signature: { name: 'Fiktives SaaS-Profil', version: 2, agent: 'Vergissmich (Testbetrieb)' },
          mode: 'test',
        },
        first,
      );
      assert.equal(created.status, 200);
      const profile = await responseJson(created, stateWire);
      assert.equal(profile.setupRequired, false);
      assert.equal(profile.cases.length, 2);
      assert.equal(profile.intervalMonths, 2);
      const outsider = token(
        await post('/api/auth/signup', { ...credential, email: 'other-account@example.invalid' }),
      );
      assert.equal(
        (await fetch(origin + '/api/cases/' + profile.cases[0].id, { headers: { Cookie: outsider } })).status,
        404,
      );
      assert.equal((await post('/api/recovery-code', {}, first)).status, 400);
      const recoveryResponse = await post('/api/recovery-code', { password: credential.password }, first);
      assert.equal(recoveryResponse.status, 200);
      const { code } = await responseJson(recoveryResponse, recoveryCodeWire);
      assert.equal(
        (
          await post(
            '/api/recover',
            { code },
            firstCookie((await fetch(origin + '/api/state')).headers),
          )
        ).status,
        403,
      );
      assert.equal((await post('/api/auth/login', { ...credential, password: 'Kein Treffer' })).status, 401);
      const loggedIn = token(await post('/api/auth/login', credential));
      assert.notEqual(loggedIn, first);
      assert.equal(required((await responseJson(await state(loggedIn), stateWire)).profile).email, credential.email);
      await post('/api/auth/logout', {}, loggedIn);
      assert.equal((await state(loggedIn)).status, 401);
      assert.equal((await state(first)).status, 200);
      const restored = await post('/api/auth/recover', { code, password: password2 });
      assert.equal(restored.status, 200);
      const fresh = token(restored);
      assert.equal((await state(first)).status, 401);
      assert.equal((await post('/api/auth/recover', { code, password: password2 })).status, 403);
      assert.equal((await post('/api/auth/login', credential)).status, 401);
      assert.equal(required((await responseJson(await state(fresh), stateWire)).profile).email, credential.email);
      db = new DatabaseSync(join(data, 'workspace.sqlite'), { readOnly: true });
      const stored = JSON.stringify(db.prepare('SELECT * FROM accounts').all());
      assert.doesNotMatch(stored, /account-test@example\.invalid|Test-only-Blatt-blau/);
      assert.ok(
        db
          .prepare('SELECT password FROM accounts')
          .all()
          .every((row) => sqlText(row, 'password').split('.').length === 2),
      );
      assert.equal((await post('/api/reset', {}, fresh)).status, 200);
      assert.equal((await responseJson(await state(fresh), stateWire)).setupRequired, true);
      assert.equal((await post('/api/auth/delete', { password: credential.password }, fresh)).status, 401);
      assert.equal((await post('/api/auth/delete', { password: password2 }, fresh)).status, 200);
      assert.equal((await state(fresh)).status, 401);
      assert.equal((await post('/api/auth/login', { ...credential, password: password2 })).status, 401);
      assert.equal((await state(outsider)).status, 200);
    } finally {
      db?.close();
      child.kill('SIGTERM');
      await ended;
      rmSync(data, { recursive: true, force: true });
    }
  },
);
