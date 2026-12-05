import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

async function availablePort() {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  return port;
}
const credential = { email: 'account-test@example.invalid', password: 'Test-only-Saft-blau!36' };
const password2 = 'Test-only-Blatt-blau+82';
const token = (response) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith('vergissmich='))
    .split(';')[0];

test('Sensible Kontoaktionen prüfen die aktive Sitzung und den Arbeitsbereich', async (t) => {
  const data = mkdtempSync(join(tmpdir(), 'privacy-account-reset-'));
  const previousRuntime = process.env.PRIVACY_DATA;
  process.env.PRIVACY_DATA = data;
  t.after(() => {
    if (previousRuntime === undefined) delete process.env.PRIVACY_DATA;
    else process.env.PRIVACY_DATA = previousRuntime;
  });
  const { db, digest } = await import('../services/store.js');
  t.after(() => {
    db.close();
    rmSync(data, { force: true, recursive: true });
  });
  const { activeAccount, issueAccountRecoveryCode, recoverAccount, registerAccount, resetAccountWorkspace, signOutAccount } =
    await import('../services/accounts.js');
  const expired = { status: 401, message: 'Deine Sitzung ist abgelaufen. Melde dich erneut an.' };
  await t.test('Profilwechsel erhält die Sitzung und lehnt alte Arbeitsbereiche ab', async () => {
    const { token: session } = await registerAccount(credential, {});
    const account = activeAccount(session);
    const replacement = resetAccountWorkspace(account);
    assert.notEqual(replacement, account.space);
    const current = activeAccount(session);
    assert.equal(current.space, replacement);
    assert.throws(() => resetAccountWorkspace(account), expired);
    signOutAccount(current);
    assert.throws(() => resetAccountWorkspace(current), expired);
    assert.equal(db.prepare('SELECT space FROM accounts WHERE id=?').get(current.id).space, replacement);
  });
  await t.test('Kontocode verlangt das aktuelle Passwort und eine gültige Sitzung bei Ausgabe', async () => {
    const details = { ...credential, email: 'account-recovery@example.invalid' };
    const { token: session } = await registerAccount(details, {});
    const account = activeAccount(session);
    const stored = db.prepare('SELECT token_hash FROM recovery_credentials WHERE space=?');
    await assert.rejects(() => issueAccountRecoveryCode(account, {}), { status: 400 });
    await assert.rejects(() => issueAccountRecoveryCode(account, { password: password2 }), {
      status: 403,
      message: 'Das Passwort stimmt nicht.',
    });
    assert.equal(stored.get(account.space), undefined);
    const code = await issueAccountRecoveryCode(account, { password: details.password });
    assert.match(code, /^restore-[A-Za-z0-9_-]{43}$/);
    assert.equal(stored.get(account.space).token_hash, digest(code));

    const duringPasswordCheck = issueAccountRecoveryCode(account, { password: details.password });
    db.prepare('UPDATE account_sessions SET expires=0 WHERE token_hash=?').run(account.sessionHash);
    await assert.rejects(duringPasswordCheck, expired);
    assert.equal(stored.get(account.space).token_hash, digest(code));
    const recovered = await recoverAccount({ code, password: password2 });
    const restored = activeAccount(recovered);
    assert.equal(restored.space, account.space);
    assert.equal(stored.get(account.space), undefined);
    await issueAccountRecoveryCode(restored, { password: password2 });
    const replacement = await issueAccountRecoveryCode(restored, { password: password2 });
    await assert.rejects(() => issueAccountRecoveryCode(restored, { password: password2 }), { status: 429 });
    assert.equal(stored.get(account.space).token_hash, digest(replacement));
  });
  await t.test('Der Wiederherstellungscode für den lokalen Gastbereich funktioniert weiter', async () => {
    const { createProfile, session } = await import('../services/flow.js');
    const { issueRecovery, recoverWorkspace } = await import('../services/recovery.js');
    const guest = session().space;
    await createProfile(guest.id, {
      name: 'Fiktive Testperson',
      email: 'guest-recovery@example.invalid',
      country: 'DE',
      consent: true,
      brokers: ['apollo'],
      workEmail: true,
    }, true);
    const code = issueRecovery(guest.id);
    const restored = recoverWorkspace(session().space.id, code);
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
    const env = { ...process.env, PORT: String(port), PRIVACY_DATA: data };
    delete env.PRIVACY_PUBLIC_ORIGIN;
    delete env.PRIVACY_ACCOUNT_VERIFY;
    const child = spawn(process.execPath, [fileURLToPath(new URL('../services/api.js', import.meta.url))], {
      env,
      stdio: 'ignore',
    });
    const ended = once(child, 'exit');
    let db;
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
      const post = (path, body = {}, cookie = '', source = origin) =>
        fetch(origin + path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: source, Cookie: cookie },
          body: JSON.stringify(body),
        });
      const state = (cookie) =>
        fetch(origin + '/api/state?account=required', { headers: { Cookie: cookie } });
      assert.equal((await state('')).status, 401);
      assert.equal((await post('/api/auth/signup', credential, '', 'https://other.invalid')).status, 403);
      assert.equal((await post('/api/auth/signup', { ...credential, password: 'kurz' })).status, 400);
      const demo = await fetch(origin + '/api/state');
      const demoCookie = demo.headers.getSetCookie()[0].split(';')[0];
      const demoCase = (await demo.json()).cases[0].id;
      const signedUp = await post('/api/auth/signup', credential, demoCookie);
      assert.equal(signedUp.status, 200);
      assert.match(signedUp.headers.getSetCookie()[0], /HttpOnly; SameSite=Strict; Path=\//);
      assert.match(signedUp.headers.getSetCookie()[1], /^workspace=;.*Max-Age=0/);
      const first = token(signedUp);
      const newState = await (await state(first)).json();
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
      const profile = await created.json();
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
      const { code } = await recoveryResponse.json();
      assert.equal(
        (
          await post(
            '/api/recover',
            { code },
            (await fetch(origin + '/api/state')).headers.getSetCookie()[0].split(';')[0],
          )
        ).status,
        403,
      );
      assert.equal((await post('/api/auth/login', { ...credential, password: 'Kein Treffer' })).status, 401);
      const loggedIn = token(await post('/api/auth/login', credential));
      assert.notEqual(loggedIn, first);
      assert.equal((await (await state(loggedIn)).json()).profile.email, credential.email);
      await post('/api/auth/logout', {}, loggedIn);
      assert.equal((await state(loggedIn)).status, 401);
      assert.equal((await state(first)).status, 200);
      const restored = await post('/api/auth/recover', { code, password: password2 });
      assert.equal(restored.status, 200);
      const fresh = token(restored);
      assert.equal((await state(first)).status, 401);
      assert.equal((await post('/api/auth/recover', { code, password: password2 })).status, 403);
      assert.equal((await post('/api/auth/login', credential)).status, 401);
      assert.equal((await (await state(fresh)).json()).profile.email, credential.email);
      db = new DatabaseSync(join(data, 'workspace.sqlite'), { readOnly: true });
      const stored = JSON.stringify(db.prepare('SELECT * FROM accounts').all());
      assert.doesNotMatch(stored, /account-test@example\.invalid|Test-only-Blatt-blau/);
      assert.ok(
        db
          .prepare('SELECT password FROM accounts')
          .all()
          .every((row) => row.password.split('.').length === 2),
      );
      assert.equal((await post('/api/reset', {}, fresh)).status, 200);
      assert.equal((await (await state(fresh)).json()).setupRequired, true);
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
