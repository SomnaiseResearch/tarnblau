import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { fingerprintKey } from '../services/dispatch-config.ts';
import type { DeliveryLease } from '../services/engine-types.ts';
import { isRecord } from '../services/validation.ts';
import { responseJson } from './helpers/http.ts';
import { required, sqlNumber, sqlText } from './helpers/sql.ts';

const runtime = mkdtempSync(join(tmpdir(), 'privacy-dispatch-'));
const provider = 'fixture-provider-credential';
const tokens = { north: 'A'.repeat(43), south: 'B'.repeat(43) };
Object.assign(process.env, {
  PRIVACY_DATA: runtime,
  PRIVACY_MANDATE_AGENT: 'Fiktive Datenschutz GmbH',
  PRIVACY_FROM: 'service@example.invalid',
  PRIVACY_REPLY_TO: 'reply@example.invalid',
  PRIVACY_DISPATCH_KEYS: JSON.stringify(tokens),
  PRIVACY_DISPATCH_RESEND_SHA256: fingerprintKey(provider),
});
delete process.env.RESEND_API_KEY;
delete process.env.PRIVACY_INBOUND_DOMAIN;

const { db, seal, unseal } = await import('../services/store.ts');
const { discardExpiredMailCopies } = await import('../services/retention.ts');
const { storedAuthorization } = await import('../services/authorization.ts');
const { dispatchServer } = await import('../services/dispatch-api.ts');
const { brokerDeliveryTick } = await import('../services/broker-worker.ts');
const { providerEvent } = await import('../services/inbound.ts');
const { brokerDeliveryTag } = await import('../services/resend-delivery.ts');
const {
  session,
  createProfile,
  snapshot,
  withdraw,
  recordReply,
  scheduleCycles,
  scheduleDueFollowups,
  signExistingMandate,
} = await import('../services/flow.ts');
const { makePilotInvite, previewPilotInvite } = await import('../services/pilot.ts');
const { tick } = await import('../services/worker.ts');

const server = dispatchServer().listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address !== 'string', 'Expected a loopback dispatch listener');
const origin = 'http://127.0.0.1:' + address.port;
after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

async function enroll(alias: string, broker = 'apollo') {
  const profile = {
    name: 'Fiktive Person',
    email: alias + '@example.invalid',
    country: 'DE',
    brokers: [broker],
    validUntil: '2099-01-01T00:00:00Z',
    consent: true,
    workEmail: true,
    mode: 'live',
    intervalMonths: 2,
    signature: { name: 'Fiktive Person', version: 2, agent: process.env.PRIVACY_MANDATE_AGENT },
  };
  const space = required(session(undefined).space).id;
  const invite = makePilotInvite({
    ...profile,
    ...(broker === 'hunter' ? { inlineMandateBrokers: [broker] } : {}),
  });
  if (broker === 'hunter') assert.deepEqual(previewPilotInvite(invite.token).inlineMandateBrokers, [broker]);
  const payload = { ...profile, pilotCode: invite.token };
  await assert.rejects(() => createProfile(space, { ...payload, signature: null }), /unterschreibe/);
  assert.equal(storedAuthorization(space), null);
  await createProfile(space, payload);
  return { space, caseId: snapshot(space).cases[0].id, signature: profile.signature };
}
const cleanup = (space: string) => db.prepare('DELETE FROM spaces WHERE id=?').run(space);
type Worker = keyof typeof tokens;
type GatewayPath = '/claim' | '/permit' | '/result';
const gateway = (path: GatewayPath, fields: object, worker: Worker = 'north', token = tokens[worker]) =>
  fetch(origin + path, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'X-Dispatch-Worker': worker,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ providerKey: fingerprintKey(provider), ...fields }),
  });
const grantShape = z.looseObject({ id: z.string(), lease: z.string(), sendBefore: z.number() });
const permitShape = z.looseObject({
  sendBefore: z.number(),
  payload: z.looseObject({
    to: z.string(), from: z.string(), reply_to: z.string().optional(), text: z.string(),
    attachments: z.array(z.looseObject({ filename: z.string(), content: z.string() })).optional(),
    tags: z.array(z.looseObject({ name: z.string(), value: z.string() })).optional(),
  }),
});

const claim = async (worker?: Worker) => responseJson(await gateway('/claim', {}, worker), grantShape);
const permit = async (grant: DeliveryLease, worker?: Worker) => responseJson(await gateway('/permit', grant, worker), permitShape);

test('Versand-Gateway behält exakte Pfade, Antwortheader und das 1600-Byte-Limit', async () => {
  const { port } = address;
  const rawStatus = (path: string, method: string) => new Promise<number>((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path, method }, (response) => {
      response.resume();
      response.once('end', () => resolve(required(response.statusCode)));
      response.once('error', reject);
    });
    req.once('error', reject);
    req.end();
  });
  for (const path of ['/claim?', '/claim?x=1', '/%63laim', '/claim/', '/x/../claim', '/healthz?'])
    assert.equal(await rawStatus(path, 'POST'), 404, path);
  assert.equal(await rawStatus('*', 'OPTIONS'), 404);
  for (const path of ['/claim', '/permit', '/result'])
    assert.equal(await rawStatus(path, 'GET'), 405, path);

  for (const method of ['GET', 'HEAD', 'POST']) {
    const response = await fetch(origin + '/healthz', { method });
    assert.equal(response.status, method === 'POST' ? 405 : 204);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('allow'), method === 'POST' ? 'GET, HEAD' : null);
    assert.equal(response.headers.get('content-type'), null);
    assert.equal(await response.text(), '');
  }

  const bodyWithPadding = (padding: string) => JSON.stringify({ providerKey: fingerprintKey(provider), padding });
  const needed = 1600 - Buffer.byteLength(bodyWithPadding(''));
  const padding = 'ü'.repeat(Math.floor(needed / 2)) + 'x'.repeat(needed % 2);
  assert.equal(Buffer.byteLength(bodyWithPadding(padding)), 1600);
  const postClaim = (body: string, contentType = 'application/json') => fetch(origin + '/claim', {
    method: 'POST', body,
    headers: {
      Authorization: 'Bearer ' + tokens.north, 'X-Dispatch-Worker': 'north', 'Content-Type': contentType,
    },
  });
  for (const [response, expected] of [
    [await postClaim(bodyWithPadding(padding)), 204],
    [await postClaim(bodyWithPadding(padding + 'x')), 400],
    [await postClaim('[]'), 400],
    [await postClaim('{'), 400],
    [await postClaim(bodyWithPadding(''), 'application/json; charset=utf-8'), 415],
  ] as const) {
    assert.equal(response.status, expected);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await response.text(), '');
  }
});

test('Leere Abholung braucht keine Schreibsperre, fällige Aufträge werden einmal reserviert', async () => {
  const writer = new DatabaseSync(join(runtime, 'workspace.sqlite'));
  const timeout = sqlNumber(db.prepare('PRAGMA busy_timeout').get(), 'timeout');
  try {
    db.exec('PRAGMA busy_timeout=0');
    writer.exec('BEGIN IMMEDIATE');
    assert.equal((await gateway('/claim', {})).status, 204);
  } finally {
    writer.close();
    db.exec(`PRAGMA busy_timeout=${timeout}`);
  }

  const { space, caseId } = await enroll('ready-after-idle');
  try {
    const responses = await Promise.all([gateway('/claim', {}, 'north'), gateway('/claim', {}, 'south')]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 204]);
    const { id } = await responseJson(required(responses.find(({ status }) => status === 200)), grantShape);
    assert.equal(sqlText(db.prepare('SELECT case_id FROM jobs WHERE id=?').get(id), 'case_id'), caseId);
    assert.equal(sqlNumber(db.prepare('SELECT COUNT(*) AS count FROM broker_delivery_leases WHERE job=?').get(id), 'count'), 1);
  } finally {
    cleanup(space);
  }
});

test('Worker erhält erst nach erneuter Prüfung Inhalt, und Widerruf zwischen Reservierung und Freigabe greift', async () => {
  const { space } = await enroll('withdrawal');
  try {
    assert.equal(await tick(), false);
    assert.equal((await gateway('/claim', {}, 'north', 'wrong')).status, 401);
    assert.equal((await gateway('/claim', { providerKey: 'wrong' })).status, 403);
    const grant = await claim();
    assert.deepEqual(Object.keys(grant).sort(), ['id', 'lease', 'sendBefore']);
    assert.equal((await gateway('/permit', grant, 'south')).status, 409);
    assert.equal(
      (await gateway('/result', { ...grant, outcome: 'accepted', receipt: 'fake-receipt' })).status,
      409,
    );
    withdraw(space);
    assert.equal((await gateway('/permit', grant)).status, 409);
    assert.equal((await gateway('/claim', {})).status, 204);
  } finally {
    cleanup(space);
  }
});

test('Eine abgelaufene Freigabe sperrt weitere Inhalte und lässt den laufenden Versandbeleg zu', async () => {
  const { space } = await enroll('expired-after-release');
  try {
    const grant = await claim();
    assert.equal((await gateway('/permit', grant)).status, 200);
    db.prepare('UPDATE pilot_scopes SET valid_until=? WHERE space=?').run(Date.now() - 1, space);
    assert.equal((await gateway('/permit', grant)).status, 409);
    assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(grant.id), 'stage'), 'leased');

    const receipt = 'synthetic-receipt-after-expiry';
    assert.equal((await gateway('/result', { ...grant, outcome: 'accepted', receipt })).status, 200);
    assert.equal(sqlText(db.prepare('SELECT receipt FROM provider_receipts WHERE job=?').get(grant.id), 'receipt'), receipt);
    assert.equal(snapshot(space).cases[0].status, 'sent');
    assert.equal((await gateway('/claim', {})).status, 204);
  } finally {
    cleanup(space);
  }
});

test('Späte Provider-Belege werden nach Worker-Ausfall und Widerruf dem richtigen Auftrag zugeordnet', async () => {
  const key = Buffer.alloc(32, 18);
  process.env.RESEND_WEBHOOK_SECRET = 'whsec_' + key.toString('base64');
  process.env.PRIVACY_INBOUND_DOMAIN = 'reply.example.invalid';
  const spaces: string[] = [];
  const hook = (id: string, type: 'sent' | 'delivered' | 'bounced' | 'received', data: object) => {
    const raw = JSON.stringify({ type: 'email.' + type, data });
    const at = String(Math.floor(Date.now() / 1000));
    const mac = createHmac('sha256', key).update(id + '.' + at + '.' + raw).digest('base64');
    return providerEvent(raw, { 'svix-id': id, 'svix-timestamp': at, 'svix-signature': 'v1,' + mac });
  };
  const expired = db.prepare('UPDATE jobs SET next_at=0 WHERE id=?');
  const readStage = db.prepare('SELECT stage FROM jobs WHERE id=?');
  const stage = (job: string) => sqlText(readStage.get(job), 'stage');
  try {
    const withdrawn = await enroll('withdrawn-worker');
    spaces.push(withdrawn.space);
    const inFlight = await claim();
    const { payload } = await permit(inFlight);
    assert.deepEqual(payload.tags, [{ name: brokerDeliveryTag, value: inFlight.id }]);
    withdraw(withdrawn.space);
    expired.run(inFlight.id);
    assert.equal((await gateway('/claim', {}, 'south')).status, 204);
    const incoming = { email_id: 'answer-after-crash', to: [payload.reply_to] };
    const delivered = {
      email_id: 'receipt-after-crash', from: payload.from, to: [payload.to], tags: { [brokerDeliveryTag]: inFlight.id },
    };
    assert.deepEqual(hook('foreign', 'delivered', { email_id: 'foreign-1', to: [payload.to] }), { ignored: true });
    assert.deepEqual(hook('early-answer', 'received', incoming), { ignored: true });
    assert.deepEqual(hook('wrong-target', 'delivered', { ...delivered, to: ['other@example.invalid'] }), { ignored: true });
    assert.deepEqual(hook('wrong-sender', 'delivered', { ...delivered, from: 'other@example.invalid' }), { ignored: true });
    assert.equal(stage(inFlight.id), 'leased');
    assert.deepEqual(hook('late-delivered', 'delivered', delivered), { accepted: true });
    const acceptedAt = sqlNumber(db.prepare('SELECT accepted_at FROM provider_receipts WHERE job=?').get(inFlight.id), 'accepted_at');
    assert.ok(acceptedAt > 0);
    discardExpiredMailCopies(1, acceptedAt + 86400000);
    const frozen = unseal(sqlText(db.prepare('SELECT payload FROM broker_delivery_envelopes WHERE job=?').get(inFlight.id), 'payload'));
    assert.ok(isRecord(frozen));
    assert.equal(frozen.reply_to, payload.reply_to);
    assert.equal(frozen.text, undefined);
    assert.equal(frozen.attachments, undefined);
    assert.deepEqual(hook('late-delivered', 'delivered', delivered), { duplicate: true });
    assert.deepEqual(hook('late-answer', 'received', incoming), { accepted: true });
    assert.equal(stage(inFlight.id), 'done');
    assert.equal(snapshot(withdrawn.space).cases[0].status, 'review');

    const blocked = await enroll('before-payload-release');
    spaces.push(blocked.space);
    const reserved = await claim();
    withdraw(blocked.space);
    const wrongRef = { ...delivered, email_id: 'receipt-unreleased', tags: { [brokerDeliveryTag]: reserved.id } };
    assert.deepEqual(hook('never-released', 'sent', wrongRef), { ignored: true });
    assert.deepEqual(hook('wrong-reference', 'bounced', { ...delivered, tags: wrongRef.tags }), { ignored: true });
    assert.equal(stage(reserved.id), 'leased');

    const retry = await enroll('timeout-before-withdrawal');
    spaces.push(retry.space);
    const lostResponse = await claim();
    await permit(lostResponse);
    assert.equal((await gateway('/result', { ...lostResponse, outcome: 'retry' })).status, 200);
    withdraw(retry.space);
    assert.equal(stage(lostResponse.id), 'waiting');
    assert.deepEqual(hook('receipt-after-timeout', 'sent', {
      ...delivered, email_id: 'receipt-after-timeout', tags: { [brokerDeliveryTag]: lostResponse.id },
    }), { accepted: true });
    assert.equal(stage(lostResponse.id), 'done');
    assert.equal((await gateway('/claim', {}, 'south')).status, 204);

    const legacy = await enroll('legacy-envelope');
    spaces.push(legacy.space);
    const old = await claim();
    const oldPermit = await permit(old);
    delete oldPermit.payload.tags;
    db.prepare('UPDATE broker_delivery_envelopes SET payload=? WHERE job=?').run(seal(oldPermit.payload), old.id);
    withdraw(legacy.space);
    const legacyCallback = { email_id: 'legacy-unmatched', to: [payload.to] };
    assert.throws(() => hook('legacy', 'delivered', legacyCallback), { status: 503 });
    expired.run(old.id);
    assert.deepEqual(hook('legacy', 'delivered', legacyCallback), { ignored: true });
  } finally {
    delete process.env.RESEND_WEBHOOK_SECRET;
    delete process.env.PRIVACY_INBOUND_DOMAIN;
    for (const space of spaces) cleanup(space);
  }
});

test('Freigabe der Online-Vollmacht bleibt bei Wiederholungen und neuen Schutzläufen identisch', async () => {
  const { space, caseId } = await enroll('renew', 'hunter');
  try {
    const old = await claim();
    const { payload } = await permit(old);
    const attachment = required(payload.attachments)[0];
    assert.equal(attachment.content, required(storedAuthorization(space)).pdf);
    assert.equal(attachment.filename, 'Vollmacht.pdf');
    db.prepare('UPDATE jobs SET next_at=0 WHERE id=?').run(old.id);
    const reclaimed = await claim('south');
    assert.equal(reclaimed.id, old.id);
    assert.notEqual(reclaimed.lease, old.lease);
    assert.deepEqual((await permit(reclaimed, 'south')).payload, payload);
    const result = { ...reclaimed, outcome: 'accepted', receipt: 'synthetic-receipt' };
    assert.equal((await gateway('/result', { ...result, lease: old.lease })).status, 409);
    assert.equal((await gateway('/result', result, 'south')).status, 200);
    assert.equal((await gateway('/result', result, 'south')).status, 200);
    assert.equal((await gateway('/result', { ...result, receipt: 'another-receipt' }, 'south')).status, 409);
    assert.equal(snapshot(space).cases[0].status, 'sent');

    recordReply(space, caseId, { status: 'confirmed', note: 'Synthetische Antwort' }, 'operator');
    db.prepare("UPDATE spaces SET next_run='2020-01-01' WHERE id=?").run(space);
    scheduleCycles();
    const cycle = await claim();
    assert.notEqual(cycle.id, old.id);
    assert.deepEqual((await permit(cycle)).payload.attachments, payload.attachments);
  } finally {
    cleanup(space);
  }
});

test('Fällige Wiederholungen und abgelaufene Leases kommen vor neu eingereihten Anfragen', async () => {
  const spaces: string[] = [];
  try {
    for (const alias of ['fair-retry', 'fair-expired']) {
      const { space } = await enroll(alias);
      spaces.push(space);
    }
    const retry = await claim('north');
    const expired = await claim('south');
    assert.ok((await permit(retry, 'north')).payload);
    assert.ok((await permit(expired, 'south')).payload);
    assert.equal((await gateway('/result', { ...retry, outcome: 'retry' }, 'north')).status, 200);

    const at = Date.now();
    const reschedule = db.prepare('UPDATE jobs SET next_at=? WHERE id=?');
    reschedule.run(at - 10_000, retry.id);
    reschedule.run(at - 5_000, expired.id);
    const fresh = await enroll('fair-new');
    spaces.push(fresh.space);
    const queued = db.prepare('SELECT id,next_at FROM jobs WHERE case_id=?').get(fresh.caseId);

    assert.equal((await claim('north')).id, retry.id);
    const recovered = await claim('south');
    assert.equal(recovered.id, expired.id);
    assert.notEqual(recovered.lease, expired.lease);
    assert.equal((await claim('north')).id, sqlText(queued, 'id'));
    assert.ok(sqlNumber(queued, 'next_at') >= at);
  } finally {
    for (const space of spaces) cleanup(space);
  }
});

test('Eine Drosselung hält beide Worker an und der Auftrag behält Referenz und Inhalt', async () => {
  const spaces: string[] = [];
  const network = globalThis.fetch;
  const providerCalls: { key: string; body: string }[] = [];
  const submittedResults: Record<string, unknown>[] = [];
  try {
    spaces.push((await enroll('throttled-other-worker')).space);
    const otherLease = await claim('south');
    spaces.push((await enroll('throttled-first-request')).space);
    const config = { origin, name: 'north', token: tokens.north, key: provider, providerKey: fingerprintKey(provider) };
    globalThis.fetch = async (target, options) => {
      if (target === 'https://api.resend.com/emails') {
        const key = required(new Headers(options?.headers).get('idempotency-key'));
        const body = options?.body;
        if (typeof body !== 'string') assert.fail('Expected a JSON body for broker delivery');
        providerCalls.push({ key, body });
        if (providerCalls.length === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '30' } });
        if (providerCalls.length === 2) return new Response(null, { status: 429 });
        return Response.json({ id: 'synthetic-throttled-receipt' });
      }
      if (target === origin + '/result') {
        const body = options?.body;
        if (typeof body !== 'string') assert.fail('Expected a JSON body for the dispatch result');
        const result: unknown = JSON.parse(body);
        assert.ok(isRecord(result));
        submittedResults.push(result);
      }
      return network(target, options);
    };

    const started = Date.now();
    assert.equal(await brokerDeliveryTick(config), true);
    const jobId = providerCalls[0].key;
    const job = () => required(db.prepare('SELECT stage,next_at,tries,first_attempt FROM jobs WHERE id=?').get(jobId));
    const shared = () => db.prepare('SELECT retry_at,level FROM broker_send_cooldown').get();
    const first = job();
    const replay = required(submittedResults.at(-1));
    assert.equal(replay.outcome, 'throttled');
    assert.equal(replay.retryAfterMs, 30_000);
    assert.equal(first.stage, 'waiting');
    assert.equal(first.tries, 0);
    assert.ok(sqlNumber(first, 'next_at') >= started + 30_000);
    assert.equal(sqlNumber(shared(), 'retry_at'), first.next_at);
    assert.equal((await gateway('/permit', otherLease, 'south')).status, 409);
    assert.equal((await gateway('/result', { ...otherLease, outcome: 'throttled', retryAfterMs: 2000 }, 'south')).status, 409);

    assert.equal((await gateway('/result', replay)).status, 200);
    assert.deepEqual(job(), first);
    assert.equal((await gateway('/result', { ...replay, retryAfterMs: 28_000 })).status, 409);
    assert.equal((await gateway('/result', { ...replay, retryAfterMs: 86_400_001 })).status, 400);

    spaces.push((await enroll('throttled-new-request')).space);
    assert.equal((await gateway('/claim', {}, 'south')).status, 204);
    assert.equal(await brokerDeliveryTick(config), false);
    assert.equal(providerCalls.length, 1);

    const resume = () => {
      const past = Date.now() - 10_000;
      db.prepare('UPDATE broker_send_cooldown SET retry_at=?').run(past);
      db.prepare('UPDATE jobs SET next_at=? WHERE id=?').run(past, jobId);
    };
    resume();
    const resumed = Date.now();
    assert.equal(await brokerDeliveryTick(config), true);
    const second = shared();
    assert.equal(sqlNumber(second, 'level'), 1);
    assert.ok(sqlNumber(second, 'retry_at') >= resumed + 2000);
    assert.equal(job().first_attempt, first.first_attempt);
    resume();
    assert.equal(await brokerDeliveryTick(config), true);
    assert.equal(job().stage, 'done');
    assert.equal(job().first_attempt, first.first_attempt);
    assert.equal(shared(), undefined);
    assert.deepEqual(providerCalls, [providerCalls[0], providerCalls[0], providerCalls[0]]);
  } finally {
    globalThis.fetch = network;
    db.prepare('DELETE FROM broker_send_cooldown').run();
    for (const space of spaces) cleanup(space);
  }
});

test('Direkter Broker-Versand berücksichtigt dieselbe dauerhafte Versandpause', async () => {
  const saved = process.env.PRIVACY_DISPATCH_KEYS;
  delete process.env.PRIVACY_DISPATCH_KEYS;
  process.env.RESEND_API_KEY = provider;
  const spaces: string[] = [];
  const network = globalThis.fetch;
  try {
    spaces.push((await enroll('direct-throttling')).space);
    spaces.push((await enroll('direct-waits')).space);
    let attempts = 0;
    globalThis.fetch = async (target) => {
      assert.equal(target, 'https://api.resend.com/emails');
      attempts++;
      return new Response(null, { status: 429, headers: { 'Retry-After': '30' } });
    };
    assert.equal(await tick(), true);
    assert.equal(await tick(), false);
    assert.equal(attempts, 1);
    const queued = db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE mode='live' AND stage='waiting' AND tries=0").get();
    assert.equal(sqlNumber(queued, 'n'), 2);
  } finally {
    globalThis.fetch = network;
    if (saved === undefined) delete process.env.PRIVACY_DISPATCH_KEYS;
    else process.env.PRIVACY_DISPATCH_KEYS = saved;
    delete process.env.RESEND_API_KEY;
    db.prepare('DELETE FROM broker_send_cooldown').run();
    for (const space of spaces) cleanup(space);
  }
});

test('Eine neue Frist hält auch eine bereits reservierte Nachfrage zurück', async () => {
  const { space, caseId } = await enroll('extended');
  try {
    const initial = await claim();
    const { payload: original } = await permit(initial);
    assert.equal(
      (await gateway('/result', { ...initial, outcome: 'accepted', receipt: 'initial-extension-receipt' }))
        .status,
      200,
    );
    discardExpiredMailCopies(1, Date.now() + 86400000);
    recordReply(space, caseId, { status: 'received', note: 'Synthetischer Eingang' }, 'operator');
    db.prepare("UPDATE cases SET due='2020-01-01' WHERE id=?").run(caseId);
    scheduleDueFollowups();
    const reminder = await claim();

    recordReply(
      space,
      caseId,
      { status: 'extended', note: 'Synthetische Fristverlängerung', dueDate: '2098-01-19' },
      'operator',
    );
    assert.equal((await gateway('/permit', reminder)).status, 409);
    assert.equal((await gateway('/result', { ...reminder, outcome: 'not-started' })).status, 200);
    const job = required(db.prepare('SELECT tries,first_attempt FROM jobs WHERE id=?').get(reminder.id));
    assert.equal(job.tries, 0);
    assert.equal(job.first_attempt, null);
    db.prepare('UPDATE jobs SET next_at=0 WHERE id=?').run(reminder.id);
    assert.equal((await gateway('/claim', {})).status, 204);
    db.prepare("UPDATE cases SET due='2020-01-01' WHERE id=?").run(caseId);
    scheduleDueFollowups();
    const resumed = await claim();
    assert.equal(resumed.id, reminder.id);
    const { payload } = await permit(resumed);
    assert.equal(payload.to, original.to);
    assert.deepEqual(payload.attachments, original.attachments);
    assert.match(payload.text, /our existing request/);
  } finally {
    cleanup(space);
  }
});

test('Aus einem separaten Prozess erfolgt der Versand ohne Datenbankzugriff', async () => {
  const { space, signature } = await enroll('process');
  try {
    db.prepare('DELETE FROM authorizations WHERE space=?').run(space);
    assert.equal(snapshot(space).signatureRequired, true);
    assert.equal((await gateway('/claim', {})).status, 204);
    await signExistingMandate(space, signature);
    assert.equal(snapshot(space).signatureRequired, false);
    const script = fileURLToPath(new URL('./helpers/dispatch-worker.ts', import.meta.url));
    const workerRuntime = join(runtime, 'worker-no-database');
    const child = spawn(process.execPath, [script], {
      env: {
        ...process.env,
        PRIVACY_DISPATCH_ORIGIN: origin,
        PRIVACY_DISPATCH_WORKER_ID: 'north',
        PRIVACY_DISPATCH_WORKER_TOKEN: tokens.north,
        PRIVACY_DATA: workerRuntime,
        RESEND_API_KEY: provider,
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let errors = '';
    child.stderr.setEncoding('utf8').on('data', (data) => {
      errors += data;
    });
    const [exit] = await once(child, 'close');
    assert.equal(exit, 0, errors);
    assert.equal(existsSync(workerRuntime), false);
    assert.equal(snapshot(space).cases[0].status, 'sent');
  } finally {
    cleanup(space);
  }
});
