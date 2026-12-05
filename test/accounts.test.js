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
      const recoveryResponse = await post('/api/recovery-code', {}, first);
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
