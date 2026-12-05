import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup } from 'node:sqlite';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { DeliveryMode, DeliveryStage } from '../services/engine-types.ts';

const script = fileURLToPath(new URL('../services/queue-status.ts', import.meta.url));
const runtime = mkdtempSync(join(tmpdir(), 'privacy-queue-status-'));
process.env.PRIVACY_DATA = runtime;
const { db } = await import('../services/store.ts');

const age = z.object({ count: z.number(), oldestKnownDelaySeconds: z.number().nullable(), undated: z.number() });
const lane = z.object({ due: age, later: z.number(), activeLeases: z.number(), expiredLeases: age });
const dispatchLane = lane.extend({ held: z.number(), accepted: z.number(), failed: z.number() });
const statusReport = z.object({
  sampledAt: z.string(),
  dispatch: z.object({ live: dispatchLane, gmail: dispatchLane, test: dispatchLane }),
  brokerDeliveryEvidence: z.object({ delivered: z.number(), failed: z.number() }),
  brokerDeliveryPausedUntil: z.string().nullable(),
  brokerReplies: lane,
  drp: lane,
  accountMail: lane,
  scheduler: z.object({ protectionCycles: age, profileRetries: age, reviewDeadlines: age }),
});

after(() => {
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

function run(path: string, ...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], { env: { PRIVACY_DATA: path }, encoding: 'utf8' });
}

function addJob(id: string, caseId: string, mode: DeliveryMode, stage: DeliveryStage, readyAt: number) {
  db.prepare('INSERT INTO jobs(id,case_id,mode,payload,stage,next_at) VALUES(?,?,?,?,?,?)')
    .run(id, caseId, mode, 'synthetic-mail-content', stage, readyAt);
}

test('Status liest bestätigte WAL-Daten, gruppiert Status und zeigt ausschließlich Aggregate', () => {
  const at = Date.now();
  const prior = new Date(at - 60_000).toISOString();
  const space = db.prepare(`
    INSERT INTO spaces(id,demo,mandate,paused,mode,created,next_run) VALUES(?,0,1,?,'live',?,?)
  `);
  space.run('test-private-space', 0, prior, prior);
  space.run('test-paused-space', 1, prior, prior);
  db.prepare('INSERT INTO authorizations(space,signed_at,document) VALUES(?,?,?)')
    .run('test-private-space', prior, 'synthetic-signed-mandate');

  const newCase = db.prepare(`
    INSERT INTO cases(id,space,broker,status,created,updated,due) VALUES(?,?,?,?,?,?,?)
  `);
  newCase.run('test-private-case', 'test-private-space', 'synthetic-broker', 'queued', prior, prior, null);
  newCase.run('test-paused-case', 'test-paused-space', 'synthetic-broker', 'queued', prior, prior, null);
  newCase.run('test-review-case', 'test-private-space', 'other-broker', 'delivered', prior, prior, prior);

  addJob('test-private-job', 'test-private-case', 'live', 'waiting', at - 90_000);
  addJob('test-legacy-job', 'test-private-case', 'live', 'waiting', at - 85_000);
  db.exec("UPDATE jobs SET next_at=0 WHERE id='test-legacy-job'");
  addJob('test-delayed-job', 'test-private-case', 'live', 'waiting', at + 90_000);
  addJob('test-held-job', 'test-paused-case', 'live', 'waiting', at - 120_000);
  addJob('test-expired-lease', 'test-private-case', 'live', 'leased', at - 60_000);
  addJob('test-active-lease', 'test-private-case', 'live', 'leased', at + 60_000);
  addJob('test-accepted-job', 'test-private-case', 'live', 'done', at);
  addJob('test-failed-job', 'test-private-case', 'live', 'failed', at);
  addJob('test-local-job', 'test-private-case', 'test', 'waiting', at - 1_000);
  db.prepare('INSERT INTO broker_mail_evidence(job,delivered_at) VALUES(?,?)')
    .run('test-accepted-job', prior);
  db.prepare('INSERT INTO broker_replies(id,receipt_key,job,receipt,received_at) VALUES(?,?,?,?,?)')
    .run('test-private-reply', 'test-receipt-key', 'test-accepted-job', 'synthetic-reply-text', prior);
  db.prepare(`
    INSERT INTO drp_requests(id,case_id,configuration,stage,next_at,lease,lease_until)
    VALUES('test-private-drp','test-private-case','synthetic-destination','sending',?,?,?)
  `).run(at - 120_000, 'synthetic-private-lease', at - 60_000);
  db.prepare(`
    INSERT INTO account_verification_intents(
      browser_hash,intent,code_hash,expires,resend_at,delivery_id,stage,mail,next_at
    ) VALUES('test-browser','test-intent','test-secret-code',?,0,'test-private-delivery','queued',?,?)
  `).run(at + 120_000, 'fake-account@example.invalid', at - 60_000);
  db.prepare('INSERT INTO profile_retry(space,next_at) VALUES(?,?)')
    .run('test-private-space', at - 60_000);
  db.prepare('INSERT INTO broker_send_cooldown(id,retry_at,level) VALUES(1,?,0)').run(at + 120_000);

  db.exec('BEGIN IMMEDIATE');
  try {
    addJob('test-uncommitted-job', 'test-private-case', 'live', 'waiting', at - 999_000);
    const files = ['workspace.sqlite', 'workspace.sqlite-wal', 'workspace.key'];
    const before = files.map((name) => readFileSync(join(runtime, name)));
    const result = run(runtime);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.deepEqual(files.map((name) => readFileSync(join(runtime, name))), before);
    for (const privateValue of [
      runtime, 'test-private-', 'test-secret-code', 'example.invalid', 'synthetic-',
    ]) assert.equal(result.stdout.includes(privateValue), false);

    const status = statusReport.parse(JSON.parse(result.stdout));
    const live = status.dispatch.live;
    const sampledAt = Date.parse(status.sampledAt);
    assert.deepEqual(live.due, {
      count: 2, oldestKnownDelaySeconds: Math.floor((sampledAt - at + 90_000) / 1000), undated: 1,
    });
    assert.equal(live.later, 1);
    assert.equal(live.activeLeases, 1);
    assert.equal(live.expiredLeases.count, 1);
    assert.equal(live.held, 1);
    assert.equal(live.accepted, 1);
    assert.equal(live.failed, 1);
    assert.equal(status.dispatch.gmail.due.count, 0);
    assert.equal(status.dispatch.test.due.count, 1);
    assert.deepEqual(status.brokerDeliveryEvidence, { delivered: 1, failed: 0 });
    assert.equal(status.brokerDeliveryPausedUntil, new Date(at + 120_000).toISOString());
    assert.equal(status.brokerReplies.due.count, 1);
    assert.equal(status.brokerReplies.due.undated, 0);
    assert.equal(status.drp.expiredLeases.count, 1);
    assert.equal(status.accountMail.due.count, 1);
    assert.equal(status.scheduler.protectionCycles.count, 1);
    assert.equal(status.scheduler.profileRetries.count, 1);
    assert.equal(status.scheduler.reviewDeadlines.count, 1);
  } finally {
    db.exec('ROLLBACK');
  }
});

test('Status liest eine abgeschlossene Kopie ohne neue Dateien oder geänderte Bytes', async () => {
  const copy = join(runtime, 'offline-copy');
  mkdirSync(copy);
  const database = join(copy, 'workspace.sqlite');
  await backup(db, database);
  const before = readFileSync(database);

  const direct = run(copy);
  assert.equal(direct.status, 1);
  assert.equal(direct.stderr.includes(copy), false);
  assert.deepEqual(readdirSync(copy), ['workspace.sqlite']);

  const result = run(copy, '--snapshot');
  assert.equal(result.status, 0, result.stderr);
  const count = db.prepare("SELECT COUNT(*) AS count FROM jobs WHERE mode='live' AND stage='done'").get()?.count;
  assert.ok(typeof count === 'number');
  assert.equal(statusReport.parse(JSON.parse(result.stdout)).dispatch.live.accepted, count);
  assert.deepEqual(readFileSync(database), before);
  assert.deepEqual(readdirSync(copy), ['workspace.sqlite']);

  const live = run(runtime, '--snapshot');
  assert.equal(live.status, 1);
  assert.equal(live.stdout, '');
});

test('Fehlender Bestand und ungültiger Aufruf bleiben ohne Seiteneffekte und private Details', () => {
  const absent = join(runtime, 'synthetic-private-directory');
  for (const flags of [[], ['--snapshot']]) {
    const result = run(absent, ...flags);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.includes(absent), false);
    assert.equal(existsSync(absent), false);
  }
  const invalid = run(absent, '--synthetic-secret-option');
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stderr.includes('synthetic-secret-option'), false);
  const help = run(absent, '--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--snapshot/);
  assert.equal(existsSync(absent), false);
});
