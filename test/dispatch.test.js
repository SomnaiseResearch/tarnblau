import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fingerprintKey } from '../services/dispatch-config.js';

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

const { db, seal, unseal } = await import('../services/store.js');
const { discardExpiredMailCopies } = await import('../services/retention.js');
const { storedAuthorization } = await import('../services/authorization.js');
const { dispatchServer } = await import('../services/dispatch-api.js');
const { brokerDeliveryTick } = await import('../services/broker-worker.js');
const { providerEvent } = await import('../services/inbound.js');
const { brokerDeliveryTag } = await import('../services/resend-delivery.js');
const {
  session,
  createProfile,
  snapshot,
  withdraw,
  recordReply,
  scheduleCycles,
  scheduleDueFollowups,
  signExistingMandate,
} = await import('../services/flow.js');
const { makePilotInvite, previewPilotInvite } = await import('../services/pilot.js');
const { tick } = await import('../services/worker.js');

const server = dispatchServer().listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

async function enroll(alias, broker = 'apollo') {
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
  const space = session().space.id;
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
const cleanup = (space) => db.prepare('DELETE FROM spaces WHERE id=?').run(space);
const gateway = (path, fields, worker = 'north', token = tokens[worker]) =>
  fetch(origin + path, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'X-Dispatch-Worker': worker,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ providerKey: fingerprintKey(provider), ...fields }),
  });
const claim = async (worker) => (await gateway('/claim', {}, worker)).json();
const permit = async (grant, worker) => (await gateway('/permit', grant, worker)).json();

test('Leere Abholung braucht keine Schreibsperre, fällige Aufträge werden einmal reserviert', async () => {
  const writer = new DatabaseSync(join(runtime, 'workspace.sqlite'));
  const { timeout } = db.prepare('PRAGMA busy_timeout').get();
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
    const { id } = await responses.find(({ status }) => status === 200).json();
    assert.equal(db.prepare('SELECT case_id FROM jobs WHERE id=?').get(id).case_id, caseId);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM broker_delivery_leases WHERE job=?').get(id).count, 1);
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
    assert.equal(db.prepare('SELECT stage FROM jobs WHERE id=?').get(grant.id).stage, 'leased');

    const receipt = 'synthetic-receipt-after-expiry';
    assert.equal((await gateway('/result', { ...grant, outcome: 'accepted', receipt })).status, 200);
    assert.equal(db.prepare('SELECT receipt FROM provider_receipts WHERE job=?').get(grant.id).receipt, receipt);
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
  const spaces = [];
  const hook = (id, type, data) => {
    const raw = JSON.stringify({ type: 'email.' + type, data });
    const at = String(Math.floor(Date.now() / 1000));
    const mac = createHmac('sha256', key).update(id + '.' + at + '.' + raw).digest('base64');
    return providerEvent(raw, { 'svix-id': id, 'svix-timestamp': at, 'svix-signature': 'v1,' + mac });
  };
  const expired = db.prepare('UPDATE jobs SET next_at=0 WHERE id=?');
  const stage = db.prepare('SELECT stage FROM jobs WHERE id=?');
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
    assert.equal(stage.get(inFlight.id).stage, 'leased');
    assert.deepEqual(hook('late-delivered', 'delivered', delivered), { accepted: true });
    const acceptedAt = db.prepare('SELECT accepted_at FROM provider_receipts WHERE job=?').get(inFlight.id).accepted_at;
    assert.ok(acceptedAt > 0);
    discardExpiredMailCopies(1, acceptedAt + 86400000);
    const frozen = unseal(db.prepare('SELECT payload FROM broker_delivery_envelopes WHERE job=?').get(inFlight.id).payload);
    assert.equal(frozen.reply_to, payload.reply_to);
    assert.equal(frozen.text, undefined);
    assert.equal(frozen.attachments, undefined);
    assert.deepEqual(hook('late-delivered', 'delivered', delivered), { duplicate: true });
    assert.deepEqual(hook('late-answer', 'received', incoming), { accepted: true });
    assert.equal(stage.get(inFlight.id).stage, 'done');
    assert.equal(snapshot(withdrawn.space).cases[0].status, 'review');

    const blocked = await enroll('before-payload-release');
    spaces.push(blocked.space);
    const reserved = await claim();
    withdraw(blocked.space);
    const wrongRef = { ...delivered, email_id: 'receipt-unreleased', tags: { [brokerDeliveryTag]: reserved.id } };
    assert.deepEqual(hook('never-released', 'sent', wrongRef), { ignored: true });
    assert.deepEqual(hook('wrong-reference', 'bounced', { ...delivered, tags: wrongRef.tags }), { ignored: true });
    assert.equal(stage.get(reserved.id).stage, 'leased');

    const retry = await enroll('timeout-before-withdrawal');
    spaces.push(retry.space);
    const lostResponse = await claim();
    await permit(lostResponse);
    assert.equal((await gateway('/result', { ...lostResponse, outcome: 'retry' })).status, 200);
    withdraw(retry.space);
    assert.equal(stage.get(lostResponse.id).stage, 'waiting');
    assert.deepEqual(hook('receipt-after-timeout', 'sent', {
      ...delivered, email_id: 'receipt-after-timeout', tags: { [brokerDeliveryTag]: lostResponse.id },
    }), { accepted: true });
    assert.equal(stage.get(lostResponse.id).stage, 'done');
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
    assert.equal(payload.attachments[0].content, storedAuthorization(space).pdf);
    assert.equal(payload.attachments[0].filename, 'Vollmacht.pdf');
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
  const spaces = [];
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
    assert.equal((await claim('north')).id, queued.id);
    assert.ok(queued.next_at >= at);
  } finally {
    for (const space of spaces) cleanup(space);
  }
});

test('Eine Drosselung hält beide Worker an und der Auftrag behält Referenz und Inhalt', async () => {
  const spaces = [];
  const network = globalThis.fetch;
  const providerCalls = [];
  let submittedResult;
  try {
    spaces.push((await enroll('throttled-other-worker')).space);
    const otherLease = await claim('south');
    spaces.push((await enroll('throttled-first-request')).space);
    const config = { origin, name: 'north', token: tokens.north, key: provider, providerKey: fingerprintKey(provider) };
    globalThis.fetch = async (target, options) => {
      if (target === 'https://api.resend.com/emails') {
        providerCalls.push({ key: options.headers['Idempotency-Key'], body: options.body });
        if (providerCalls.length === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '30' } });
        if (providerCalls.length === 2) return new Response(null, { status: 429 });
        return Response.json({ id: 'synthetic-throttled-receipt' });
      }
      if (target === origin + '/result') submittedResult = JSON.parse(options.body);
      return network(target, options);
    };

    const started = Date.now();
    assert.equal(await brokerDeliveryTick(config), true);
    const jobId = providerCalls[0].key;
    const job = () => db.prepare('SELECT stage,next_at,tries,first_attempt FROM jobs WHERE id=?').get(jobId);
    const shared = () => db.prepare('SELECT retry_at,level FROM broker_send_cooldown').get();
    const first = job();
    assert.equal(submittedResult.outcome, 'throttled');
    assert.equal(submittedResult.retryAfterMs, 30_000);
    assert.equal(first.stage, 'waiting');
    assert.equal(first.tries, 0);
    assert.ok(first.next_at >= started + 30_000);
    assert.equal(shared().retry_at, first.next_at);
    const replay = submittedResult;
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
    assert.equal(shared().level, 1);
    assert.ok(shared().retry_at >= resumed + 2000);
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
  const spaces = [];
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
    assert.equal(queued.n, 2);
  } finally {
    globalThis.fetch = network;
    process.env.PRIVACY_DISPATCH_KEYS = saved;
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
    const job = db.prepare('SELECT tries,first_attempt FROM jobs WHERE id=?').get(reminder.id);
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
    const script = `
      import assert from 'node:assert/strict';
      import { dispatchClientConfig } from '${new URL('../services/dispatch-config.js', import.meta.url)}';
      import { brokerDeliveryTick } from '${new URL('../services/broker-worker.js', import.meta.url)}';
      const request = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        if (url.startsWith(process.env.PRIVACY_DISPATCH_ORIGIN)) return request(url, init);
        assert.equal(url, 'https://api.resend.com/emails');
        assert.equal(init.headers.Authorization, 'Bearer ' + process.env.RESEND_API_KEY);
        const message = JSON.parse(init.body);
        assert.equal(message.to, 'privacy@apollo.io');
        assert.equal(message.attachments[0].filename, 'Vollmacht.pdf');
        return Response.json({ id: 'independent-worker-receipt' });
      };
      assert.equal(await brokerDeliveryTick(dispatchClientConfig()), true);
    `;
    const workerRuntime = join(runtime, 'worker-no-database');
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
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
    child.stderr.setEncoding('utf8').on('data', (data) => (errors += data));
    const [exit] = await once(child, 'close');
    assert.equal(exit, 0, errors);
    assert.equal(existsSync(workerRuntime), false);
    assert.equal(snapshot(space).cases[0].status, 'sent');
  } finally {
    cleanup(space);
  }
});
