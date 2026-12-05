import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const workspace = mkdtempSync(join(tmpdir(), 'privacy-resend-events-'));
const signingKey = Buffer.alloc(32, 29);
process.env.PRIVACY_DATA = workspace;
process.env.RESEND_WEBHOOK_SECRET = 'whsec_' + signingKey.toString('base64');

const { db, now, seal } = await import('../services/store.ts');
const { providerEvent } = await import('../services/inbound.ts');
const { brokerDeliveryTag } = await import('../services/resend-delivery.ts');
after(() => {
  db.close();
  rmSync(workspace, { recursive: true, force: true });
});

function providerFixture(token: string, type: string, data: unknown, createdAt = now()) {
  const raw = JSON.stringify({ type, created_at: createdAt, data });
  const signedAt = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', signingKey).update(token + '.' + signedAt + '.' + raw).digest('base64');
  return providerEvent(raw, {
    'svix-id': token, 'svix-timestamp': signedAt, 'svix-signature': 'v1,' + signature,
  });
}

function prepareSentMail() {
  const space = randomUUID();
  const caseId = randomUUID();
  const job = randomUUID();
  const recipient = 'contact@example.invalid';
  const sender = 'Vergissmich <delivery@example.invalid>';
  db.prepare('INSERT INTO spaces(id,demo,created) VALUES(?,0,?)').run(space, now());
  db.prepare("INSERT INTO cases(id,space,broker,status,created,updated) VALUES(?,?,'apollo','queued',?,?)")
    .run(caseId, space, now(), now());
  db.prepare("INSERT INTO jobs(id,case_id,mode,payload,stage,tries) VALUES(?,?,'live',?,'waiting',1)")
    .run(job, caseId, seal({ to: recipient }));
  db.prepare('INSERT INTO broker_delivery_envelopes(job,payload,provider_key) VALUES(?,?,?)').run(job, seal({
    to: recipient,
    from: sender,
    tags: [{ name: brokerDeliveryTag, value: job }],
  }), 'fixture-provider');
  return { job, caseId, recipient, sender };
}

test('Unvollständige Empfänger- und Tag-Felder ändern keine Versandbelege', () => {
  const { job, recipient, sender } = prepareSentMail();
  const receipt = 'fixture-invalid-fields';
  const payload = { email_id: receipt, from: sender, to: [recipient], tags: { [brokerDeliveryTag]: job } };
  assert.throws(() => providerFixture('invalid-recipient', 'email.delivered', {
    ...payload, to: [recipient, null],
  }), { status: 400 });
  assert.throws(() => providerFixture('invalid-tags', 'email.delivered', {
    ...payload, tags: [job],
  }), { status: 400 });
  assert.equal(db.prepare('SELECT stage FROM jobs WHERE id=?').get(job)?.stage, 'waiting');
  assert.equal(db.prepare('SELECT job FROM provider_receipts WHERE receipt=?').get(receipt), undefined);
  assert.equal(db.prepare('SELECT job FROM broker_mail_evidence WHERE job=?').get(job), undefined);
});

test('Verspätete Anbieterunterdrückung bleibt ohne Message-ID belegbar und wiederholsicher', () => {
  const { job, caseId, recipient, sender } = prepareSentMail();
  const receipt = 'fixture-provider-suppression';
  const createdAt = '2026-10-12T12:00:00.000Z';
  const payload = { email_id: receipt, from: sender, to: [recipient], tags: { [brokerDeliveryTag]: job } };
  assert.deepEqual(providerFixture('fixture-suppressed', 'email.suppressed', payload, createdAt), { accepted: true });
  assert.deepEqual(providerFixture('fixture-suppressed', 'email.suppressed', payload, createdAt), { duplicate: true });
  assert.equal(db.prepare('SELECT job FROM provider_receipts WHERE receipt=?').get(receipt)?.job, job);
  const evidence = db.prepare('SELECT message_id,failed_at FROM broker_mail_evidence WHERE job=?').get(job);
  assert.equal(evidence?.message_id, null);
  assert.equal(evidence?.failed_at, createdAt);
  assert.equal(db.prepare('SELECT status FROM cases WHERE id=?').get(caseId)?.status, 'review');
});
