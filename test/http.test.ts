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
import { z } from 'zod';
import { availablePort, caseSummary, firstCookie, responseHeader, responseJson } from './helpers/http.ts';
import { required, sqlNumber } from './helpers/sql.ts';

const caseMessage = z.object({ message: z.object({ text: z.string() }) });
const contact = z.object({ email: z.string() });
const workspace = z.object({
  cases: z.array(caseSummary),
  gmailConnected: z.boolean(),
  intervalMonths: z.number(),
});
const dataExport = z.object({
  profile: contact,
  authorization: z.object({ pdf: z.string() }),
  cases: z.array(z.unknown()),
  messages: z.array(z.unknown()),
});
const recovery = z.object({ code: z.string(), state: z.object({ profile: contact }) });

test(
  'Browser-API, Worker und Testpostfach bearbeiten ein synthetisches Profil Ende zu Ende',
  { timeout: 25000 },
  async () => {
    const port = await availablePort(),
      mailboxPort = await availablePort(),
      origin = 'http://127.0.0.1:' + port;
    const data = mkdtempSync(join(tmpdir(), 'privacy-http-'));
    const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), MAILBOX_PORT: String(mailboxPort), PRIVACY_DATA: data };
    for (const k of Object.keys(env))
      if (k.startsWith('PRIVACY_PILOT_') || k === 'RESEND_API_KEY') delete env[k];
    Object.assign(env, {
      PRIVACY_GOOGLE_CLIENT_ID: 'synthetic-ui',
      PRIVACY_GOOGLE_CLIENT_SECRET: 'synthetic-secret',
      PRIVACY_GOOGLE_REDIRECT: origin + '/api/gmail/callback',
    });
    const child = spawn(process.execPath, [fileURLToPath(new URL('../services/start.ts', import.meta.url))], {
      env,
      stdio: 'ignore',
    });
    const ended = once(child, 'exit');
    let db: DatabaseSync | undefined;
    try {
      let ready = false;
      for (let i = 0; i < 60; i++) {
        try {
          ready = (await fetch(origin + '/')).ok;
        } catch {}
        if (ready) break;
        await delay(100);
      }
      assert.ok(ready);
      const get = await fetch(origin + '/api/state');
      const cookie = firstCookie(get.headers);
      const state = await responseJson(get, z.object({ demo: z.boolean() }));
      assert.equal(state.demo, true);
      const post = (path: string, input: unknown, source = origin) =>
        fetch(origin + path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: source, Cookie: cookie },
          body: JSON.stringify(input),
        });
      const input = {
        name: 'Browser Testprofil',
        email: 'automation@example.invalid',
        workEmail: true,
        country: 'DE',
        intervalMonths: 2,
        consent: true,
        signature: { name: 'Browser Testprofil', version: 2, agent: 'Vergissmich (Testbetrieb)' },
        brokers: ['apollo', 'hunter', 'az-direct'],
      };
      assert.equal((await post('/api/profile', input, 'https://different.invalid')).status, 403);
      assert.equal((await post('/api/profile', { ...input, signature: null })).status, 400);
      const result = await post('/api/profile', input);
      assert.equal(result.status, 200);
      const profile = await responseJson(result, workspace);
      assert.equal(profile.cases.length, 3);
      assert.equal(profile.intervalMonths, 2);
      const cid = required(profile.cases.find((c) => c.broker === 'apollo'), 'Apollo case was not created.').id;
      const lookup = () => fetch(origin + '/api/state', { headers: { cookie } }).then((r) => responseJson(r, workspace));
      let delivered = false;
      for (let i = 0; i < 40; i++) {
        const st = await lookup();
        delivered = st.cases.find((c) => c.id === cid)?.status === 'testing';
        if (delivered) break;
        await delay(150);
      }
      assert.ok(delivered);
      db = new DatabaseSync(join(data, 'workspace.sqlite'), { readOnly: true });
      assert.ok(sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM mail').get(), 'n') >= 1);
      const msg = await fetch(origin + '/api/cases/' + cid, { headers: { cookie } }).then((r) => responseJson(r, caseMessage));
      assert.match(msg.message.text, /automation@example.invalid/);
      assert.equal((await post('/api/office-confirmed', { id: cid })).status, 404);
      assert.equal((await post('/api/drp-refresh', { id: cid })).status, 404);
      assert.equal(
        (await post('/api/reply', { id: cid, status: 'confirmed', note: 'Synthetischer Abschlussbeleg' }))
          .status,
        200,
      );
      assert.equal((await lookup()).cases.find((c) => c.id === cid)?.status, 'confirmed');
      const alt = await fetch(origin + '/api/state');
      const other = firstCookie(alt.headers);
      assert.equal((await fetch(origin + '/api/cases/' + cid, { headers: { cookie: other } })).status, 404);
      const exported = await fetch(origin + '/api/export', { headers: { cookie } });
      const originalArchive: unknown = await exported.json();
      const archived = dataExport.parse(originalArchive);
      assert.equal(archived.profile.email, input.email);
      assert.equal(archived.messages.length, 2);
      const document = await fetch(origin + '/api/authorization', { headers: { cookie } });
      assert.equal(document.headers.get('content-type'), 'application/pdf');
      assert.equal(Buffer.from(await document.arrayBuffer()).toString('base64'), archived.authorization.pdf);
      assert.equal((await fetch(origin + '/api/authorization', { headers: { cookie: other } })).status, 404);
      assert.equal(archived.cases.length, 3);
      assert.ok(!JSON.stringify(originalArchive).includes('session_hash'));
      const { code } = await post('/api/recovery-code', {}).then((r) => responseJson(r, z.object({ code: z.string() })));
      assert.match(code, /^restore-[A-Za-z0-9_-]{43}$/);
      const postWithCookie = (path: string, body: unknown, session: string) =>
        fetch(origin + path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: session },
          body: JSON.stringify(body),
        });
      assert.equal((await post('/api/recover', { code })).status, 409);
      const recovered = await postWithCookie('/api/recover', { code }, other);
      assert.equal(recovered.status, 200);
      const newCookie = firstCookie(recovered.headers);
      const dataAfterRecovery = await responseJson(recovered, recovery);
      assert.equal(dataAfterRecovery.state.profile.email, input.email);
      assert.notEqual(dataAfterRecovery.code, code);
      assert.equal((await fetch(origin + '/api/cases/' + cid, { headers: { cookie } })).status, 401);
      const tempResponse = await fetch(origin + '/api/state');
      const tempCookie = firstCookie(tempResponse.headers);
      assert.equal((await postWithCookie('/api/recover', { code }, tempCookie)).status, 403);
      assert.equal((await postWithCookie('/api/withdraw', {}, newCookie)).status, 200);
      assert.equal((await postWithCookie('/api/reset', {}, newCookie)).status, 200);
      assert.equal(
        (await postWithCookie('/api/recover', { code: dataAfterRecovery.code }, tempCookie)).status,
        403,
      );
      assert.equal(sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM mail').get(), 'n'), 0);
      assert.equal(sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM documents').get(), 'n'), 0);
      const sample = await fetch(origin + '/api/sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: tempCookie },
        body: '{}',
      });
      assert.equal(sample.status, 200);
      assert.equal((await responseJson(sample, z.object({ profile: z.object({ sample: z.boolean() }) }))).profile.sample, true);
      let complete = false;
      for (let i = 0; i < 40; i++) {
        const res = await fetch(origin + '/api/state', { headers: { cookie: tempCookie } });
        const state = await responseJson(res, workspace);
        const statuses = Object.fromEntries(state.cases.map((c) => [c.broker, c.status]));
        complete =
          statuses.apollo === 'confirmed' &&
          statuses.vatengi === 'no_match' &&
          statuses.achivix === 'action' &&
          statuses.hunter === 'suppressed';
        if (complete) break;
        await delay(400);
      }
      assert.equal(complete, true);
      const gmailSession = firstCookie((await fetch(origin + '/api/state')).headers);
      const gmailProfile = await postWithCookie(
        '/api/profile',
        { ...input, mode: 'gmail', brokers: ['deeplead', 'az-direct'] },
        gmailSession,
      );
      assert.equal(gmailProfile.status, 200);
      const gmailState = await responseJson(gmailProfile, workspace);
      assert.equal(gmailState.gmailConnected, false);
      assert.equal(gmailState.cases.find((c) => c.broker === 'az-direct')?.status, 'review');
      const connect = await postWithCookie('/api/gmail/start', {}, gmailSession);
      assert.equal(connect.status, 200);
      const oauth = responseHeader(connect.headers, 'set-cookie');
      assert.match(oauth, /HttpOnly; SameSite=Lax; Path=\/api\/gmail\/callback/);
      const authorization = new URL((await responseJson(connect, z.object({ url: z.string() }))).url);
      const callback = await fetch(
        origin +
          '/api/gmail/callback?state=' +
          authorization.searchParams.get('state') +
          '&error=access_denied',
        {
          headers: { cookie: firstCookie(connect.headers) },
          redirect: 'manual',
        },
      );
      assert.equal(callback.status, 303);
      assert.equal(callback.headers.get('location'), '/?gmail=not-connected#profile');
      assert.equal(
        (await fetch(origin + '/api/state', { headers: { cookie: gmailSession } }).then((r) => responseJson(r, workspace)))
          .gmailConnected,
        false,
      );
    } finally {
      db?.close();
      child.kill('SIGTERM');
      await ended;
      rmSync(data, { recursive: true, force: true });
    }
  },
);
