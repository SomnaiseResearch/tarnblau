import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Hono } from 'hono';
import { z } from 'zod';
import { completeWorkspaceDelta, mergeEventHistory, sameWorkspaceCatalog } from '../src/dashboard/event-history.ts';
import { eventSyncHeader } from '../src/shared/event-sync.ts';
import type { HttpBindings } from '../services/http/environment.ts';
import { parseJson, responseJson } from './helpers/http.ts';
import { required, sqlText } from './helpers/sql.ts';

const data = mkdtempSync(join(tmpdir(), 'privacy-sync-'));
const origin = 'https://privacy-sync.example.invalid';
process.env.PRIVACY_DATA = data;
process.env.PRIVACY_PUBLIC_ORIGIN = origin;
const { db, digest, log, seal } = await import('../services/store.ts');
const { activeAccount, resetAccountWorkspace, signOutAccount } = await import('../services/accounts.ts');
const { snapshotWithEventSync } = await import('../services/http/event-sync.ts');
const { errorResponse } = await import('../services/http/request.ts');
const { workspaceRoutes } = await import('../services/http/workspace.ts');

const app = new Hono<HttpBindings>();
app.onError((error, context) => errorResponse(error, context, false));
app.use('*', async (context, next) => {
  const url = new URL(context.req.url);
  context.set('url', url);
  context.set('path', url.pathname);
  context.set('host', url.host);
  context.set('secure', true);
  await next();
});
app.route('/api', workspaceRoutes);

const event = z.object({ id: z.number(), at: z.string(), caseId: z.string().nullable(), kind: z.string(), detail: z.string() });
const cursorWire = z.object({ version: z.literal(1), kind: z.enum(['full', 'delta']), cursor: z.string() });
const state = z.object({
  account: z.object({ email: z.string() }).nullable(),
  cases: z.array(z.object({ id: z.string(), status: z.string() })), paused: z.boolean(), events: z.array(event),
  brokers: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
  eventSync: cursorWire.optional(),
});

function session(id: string) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO account_sessions(token_hash,account,expires) VALUES (?,?,?)')
    .run(digest(token), id, Date.now() + 3600000);
  return { token, cookie: '__Host-vergissmich=' + token };
}

function fixture() {
  const id = randomUUID();
  const space = randomUUID();
  const email = id + '@example.invalid';
  const at = '2026-03-03T00:00:00.000Z';
  const caseId = randomUUID();
  db.prepare("INSERT INTO spaces(id,demo,profile,mode,created) VALUES(?,0,?,'live',?)")
    .run(space, seal({ name: 'Synthetisches Profil', email, country: 'DE' }), at);
  db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)').run(id, space, digest(email), seal(email), 'test-only');
  db.prepare('INSERT INTO account_email_verifications VALUES(?,?)').run(id, Date.now());
  db.prepare("INSERT INTO cases(id,space,broker,status,created,updated) VALUES(?,?,'apollo','queued',?,?)")
    .run(caseId, space, at, at);
  return { id, space, email, at, caseId, ...session(id) };
}

after(() => {
  db.close();
  rmSync(data, { force: true, recursive: true });
});

test('Unchanged polls skip history decryption and deltas use a workspace-local indexed range', (t) => {
  const account = fixture();
  const other = fixture();
  const signedIn = required(activeAccount(account.token));
  const first = log(account.space, account.caseId, 'queued', 'Älterer Verlauf', account.at);
  const original = snapshotWithEventSync(account.space, signedIn, '1');
  const cursor = required(original.eventSync).cursor;
  assert.equal(original.eventSync?.kind, 'full');
  assert.equal(original.current.events.length, 1);
  assert.match(cursor, /^1\.[A-Za-z0-9_-]{1,510}$/);
  assert.ok(!cursor.includes(account.space) && !cursor.includes(account.email));

  const used = db.prepare.bind(db);
  const historySql: string[] = [];
  t.mock.method(db, 'prepare', (query: string) => {
    if (query.includes('kind,detail,at FROM events')) historySql.push(query);
    return used(query);
  });
  db.prepare('UPDATE spaces SET paused=1 WHERE id=?').run(account.space);
  log(other.space, other.caseId, 'queued', 'Fremder Verlauf', other.at);
  const unchanged = snapshotWithEventSync(account.space, signedIn, cursor);
  assert.equal(unchanged.current.paused, true);
  assert.deepEqual(unchanged.current.events, []);
  assert.deepEqual(unchanged.eventSync, { version: 1, kind: 'delta', cursor });
  assert.equal(historySql.length, 0, 'Unveränderte Historie öffnet keine Abfrage zur Entschlüsselung der Ereignisse.');

  const backdated = log(account.space, account.caseId, 'note', 'Rückdatierter Eintrag', '2026-03-02T00:00:00.000Z');
  const newer = log(account.space, account.caseId, 'sent', 'Gleicher Zeitpunkt, neue ID', account.at);
  const added = snapshotWithEventSync(account.space, signedIn, cursor);
  assert.equal(added.eventSync?.kind, 'delta');
  assert.deepEqual(added.current.events.map(({ id }) => id), [newer, backdated]);
  assert.deepEqual(mergeEventHistory(original.current.events, added.current.events).map(({ id }) => id), [newer, first, backdated]);
  assert.equal(historySql.length, 1);
  const plan = db.prepare('EXPLAIN QUERY PLAN ' + required(historySql[0])).all(account.space, first, newer);
  assert.ok(plan.some((row) => sqlText(row, 'detail').includes('events_space_id')));
});

test('State cursors are bound to history, sessions and accounts, with a complete legacy path', async () => {
  const account = fixture();
  const other = fixture();
  const first = log(account.space, account.caseId, 'queued', 'Nur erster Arbeitsbereich', account.at);
  const otherEvent = log(other.space, other.caseId, 'queued', 'Nur zweiter Arbeitsbereich', other.at);
  const resolve = async (cookie: string, cursor?: string) => {
    const response = await app.request(origin + '/api/state?account=required', {
      headers: { Cookie: cookie, ...(cursor ? { [eventSyncHeader]: cursor } : {}) },
    });
    assert.equal(response.status, 200);
    return responseJson(response, state);
  };
  const initial = await resolve(account.cookie, '1');
  const cursor = required(initial.eventSync).cursor;
  assert.equal(initial.eventSync?.kind, 'full');
  assert.deepEqual(initial.events.map(({ id }) => id), [first]);
  const oldClient = await resolve(account.cookie);
  assert.deepEqual(oldClient.events, initial.events);
  const catalog = required(initial.brokers);
  assert.ok(catalog.length > 200);
  assert.deepEqual(oldClient.brokers, catalog);
  assert.equal(oldClient.eventSync, undefined);

  db.prepare("UPDATE cases SET status='sent' WHERE id=?").run(account.caseId);
  const unchanged = await resolve(account.cookie, cursor);
  assert.equal(unchanged.eventSync?.kind, 'delta');
  assert.deepEqual(unchanged.events, []);
  assert.equal(unchanged.brokers, undefined);
  assert.equal(unchanged.cases[0]?.status, 'sent');
  const merged = completeWorkspaceDelta(unchanged, { ...initial, brokers: catalog });
  assert.equal(merged.brokers, catalog);
  assert.deepEqual(merged.events, initial.events);
  assert.ok(sameWorkspaceCatalog(catalog, required(oldClient.brokers)));
  const changedCatalog = [{ id: 'test-provider', name: 'Änderung im Katalog' }, ...catalog];
  assert.ok(!sameWorkspaceCatalog(catalog, changedCatalog));
  const newSession = await resolve(session(account.id).cookie, cursor);
  assert.equal(newSession.eventSync?.kind, 'full');
  assert.deepEqual(newSession.events, initial.events);
  const changedAccount = await resolve(other.cookie, cursor);
  assert.equal(changedAccount.eventSync?.kind, 'full');
  assert.equal(changedAccount.account?.email, other.email);
  assert.deepEqual(changedAccount.events.map(({ id }) => id), [otherEvent]);
  const unknownVersion = await resolve(account.cookie, cursor.replace(/^1/, '2'));
  assert.equal(unknownVersion.eventSync?.kind, 'full');
  assert.deepEqual(unknownVersion.events, initial.events);

  // A case delete cascades, then the removed ID can be reused by an explicit import.
  db.prepare('DELETE FROM cases WHERE id=?').run(account.caseId);
  db.prepare("INSERT INTO events(id,space,kind,detail,at) VALUES(?,?,'profile',?,?)")
    .run(first, account.space, seal('Ersetzt'), account.at);
  const replacement = await resolve(account.cookie, cursor);
  assert.equal(replacement.eventSync?.kind, 'full');
  assert.deepEqual(replacement.events.map(({ detail }) => detail), ['Ersetzt']);
  db.prepare('UPDATE events SET detail=? WHERE id=?').run(seal('Korrigiert'), first);
  const updated = await resolve(account.cookie, required(replacement.eventSync).cursor);
  assert.equal(updated.eventSync?.kind, 'full');
  assert.deepEqual(updated.events.map(({ detail }) => detail), ['Korrigiert']);
  const demo = await app.request(origin + '/api/state?demo=public', {
    headers: { [eventSyncHeader]: cursor },
  });
  assert.equal(demo.status, 200);
  assert.equal((await responseJson(demo, z.object({ eventSync: z.unknown().optional() }))).eventSync, undefined);
  const exported = await app.request(origin + '/api/export', { headers: { Cookie: account.cookie } });
  assert.equal(exported.status, 200);
  assert.match(await exported.text(), /Korrigiert/);

  const signedIn = required(activeAccount(account.token));
  resetAccountWorkspace(signedIn);
  const empty = await resolve(account.cookie, required(updated.eventSync).cursor);
  assert.deepEqual(empty.events, []);
  assert.equal(empty.eventSync, undefined);
  signOutAccount(required(activeAccount(account.token)));
  const denied = await app.request(origin + '/api/state?account=required', {
    headers: { Cookie: account.cookie, [eventSyncHeader]: cursor },
  });
  assert.equal(denied.status, 401);
});

test('A second API process accepts the cursor and a restored branch cannot reuse its event anchor', () => {
  const account = fixture();
  const signedIn = required(activeAccount(account.token));
  const id = log(account.space, account.caseId, 'queued', 'Erster Datenbankzweig', account.at);
  const initial = snapshotWithEventSync(account.space, signedIn, '1');
  const cursor = required(initial.eventSync).cursor;
  const accountsModule = JSON.stringify(new URL('../services/accounts.ts', import.meta.url).href);
  const syncModule = JSON.stringify(new URL('../services/http/event-sync.ts', import.meta.url).href);
  const storeModule = JSON.stringify(new URL('../services/store.ts', import.meta.url).href);
  const program = `
    const { brokers } = await import(${storeModule});
    const { activeAccount } = await import(${accountsModule});
    if (process.env.SYNC_TEST_CHANGED_CATALOG) {
      brokers[0] = { ...brokers[0], notes: 'Geänderter Katalog im zweiten API-Prozess' };
    }
    const { snapshotWithEventSync } = await import(${syncModule});
    const owner = activeAccount(process.env.SYNC_TEST_SESSION);
    const response = snapshotWithEventSync(owner.space, owner, process.env.SYNC_TEST_CURSOR);
    console.log(JSON.stringify(response.eventSync));
  `;
  function fromProcess(changedCatalog = false) {
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', program], {
      encoding: 'utf8', env: {
        ...process.env, SYNC_TEST_SESSION: account.token, SYNC_TEST_CURSOR: cursor,
        SYNC_TEST_CHANGED_CATALOG: changedCatalog ? '1' : '',
      },
    });
    return parseJson(output, cursorWire);
  }
  assert.deepEqual(fromProcess(), { version: 1, kind: 'delta', cursor });
  assert.equal(fromProcess(true).kind, 'full');

  db.prepare('DELETE FROM events WHERE id=?').run(id);
  db.prepare("INSERT INTO events(id,space,case_id,kind,detail,at) VALUES (?,?,?,'queued',?,?)")
    .run(id, account.space, account.caseId, seal('Wiederverwendete Event-ID'), account.at);
  // Simulate an earlier database copy where both branches have the same default revision.
  db.prepare('DELETE FROM event_history_revisions WHERE space=?').run(account.space);
  const restored = snapshotWithEventSync(account.space, signedIn, cursor);
  assert.equal(restored.eventSync?.kind, 'full');
  assert.deepEqual(restored.current.events.map(({ detail }) => detail), ['Wiederverwendete Event-ID']);
});
