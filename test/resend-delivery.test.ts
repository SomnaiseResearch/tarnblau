import assert from 'node:assert/strict';
import test from 'node:test';
import { brokerDeliveryTick } from '../services/broker-worker.ts';
import { maxResendRetryAfterMs, minResendRetryAfterMs, sendBrokerMail } from '../services/resend-delivery.ts';

const legacyEnvelope = {
  subject: 'Synthetische Anfrage', to: 'privacy@broker.example.invalid', text: 'Synthetischer Inhalt',
  headers: { 'In-Reply-To': '<test@example.invalid>' },
  attachments: [{ filename: 'proof.pdf', content: 'dGVzdA==' }],
  from: 'Fixture <worker@example.invalid>', reply_to: 'reply@example.invalid',
};
const worker = {
  origin: 'https://dispatch.example.invalid', name: 'fixture', token: 'fixture-token',
  key: 'synthetic-api-key', providerKey: 'fixture-fingerprint',
};
const reference = { id: '00000000-0000-4000-8000-000000000001', lease: '00000000-0000-4000-8000-000000000002' };
const request = () => sendBrokerMail(legacyEnvelope, 'synthetic-request-id', worker.key);

test('Der Worker weist ungültige Freigaben vor dem Versand ab', async t => {
  const sendBefore = Date.now() + 60_000;
  let grant: unknown = { ...reference, sendBefore: 'ungültig' };
  let payload: unknown;
  const paths: string[] = [];
  const fetchFixture: typeof fetch = async (target) => {
    const url = String(target);
    paths.push(url);
    if (url === worker.origin + '/claim') return Response.json(grant);
    if (url === worker.origin + '/permit') return Response.json({ sendBefore, payload });
    assert.fail('Ein Worker mit ungültiger Freigabe darf nicht senden.');
  };
  t.mock.method(globalThis, 'fetch', fetchFixture);
  await assert.rejects(brokerDeliveryTick(worker), /Versandfreigabe ist unvollständig/);
  assert.deepEqual(paths.splice(0), [worker.origin + '/claim']);
  grant = { ...reference, sendBefore };
  for (const invalidPayload of [
    { ...legacyEnvelope, to: [legacyEnvelope.to] },
    { ...legacyEnvelope, bcc: 'unbekannt@example.invalid' },
    { ...legacyEnvelope, text: null },
    { ...legacyEnvelope, attachments: [{ filename: 'proof.pdf', content: null }] },
    { ...legacyEnvelope, tags: [{ name: 'dispatch', value: null }] },
  ]) {
    payload = invalidPayload;
    await assert.rejects(brokerDeliveryTick(worker), /Versandfreigabe ist unvollständig/);
    assert.deepEqual(paths.splice(0), [worker.origin + '/claim', worker.origin + '/permit']);
  }
});

test('Der Worker kann den Originalumschlag ohne Tags wiederholen und speichert nur geprüfte Belege', async t => {
  const sendBefore = Date.now() + 60_000;
  let providerReceipt = 'ungültiger Beleg';
  const outcomes: unknown[] = [];
  const deliveries: string[] = [];
  const fetchFixture: typeof fetch = async (target, input) => {
    const url = String(target);
    if (url === worker.origin + '/claim') return Response.json({ ...reference, sendBefore });
    if (url === worker.origin + '/permit') return Response.json({ sendBefore, payload: legacyEnvelope });
    assert.ok(typeof input?.body === 'string');
    if (url === worker.origin + '/result') {
      outcomes.push(JSON.parse(input.body));
      return new Response(null, { status: 204 });
    }
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(new Headers(input.headers).get('Idempotency-Key'), reference.id);
    deliveries.push(input.body);
    return Response.json({ id: providerReceipt, ignored: 'unbekanntes Feld' });
  };
  t.mock.method(globalThis, 'fetch', fetchFixture);
  assert.equal(await brokerDeliveryTick(worker), true);
  providerReceipt = 'fixture-receipt';
  assert.equal(await brokerDeliveryTick(worker), true);
  assert.deepEqual(deliveries, Array(2).fill(JSON.stringify(legacyEnvelope)));
  assert.deepEqual(outcomes, [
    { ...reference, outcome: 'retry' },
    { ...reference, outcome: 'accepted', receipt: providerReceipt },
  ]);
});

async function acceptsDelay(delay: number) {
  await assert.rejects(request(), error => {
    assert.ok(error instanceof Error && 'permanent' in error && 'retryAfterMs' in error);
    assert.equal(error.message, 'Versanddienst meldet HTTP 429.');
    assert.equal(error.permanent, false);
    assert.equal(error.retryAfterMs, delay);
    return true;
  });
}

test('Resend 429 uses integer delay seconds with a one-second floor and a one-day ceiling', async t => {
  let value: string | null = null;
  t.mock.method(globalThis, 'fetch', async () => new Response(null, {
    status: 429,
    headers: value === null ? {} : { 'Retry-After': value },
  }));
  const examples = [
    [null, minResendRetryAfterMs],
    ['0', minResendRetryAfterMs],
    ['12', 12_000],
    ['00003', 3_000],
    ['3600', 3_600_000],
    ['86401', maxResendRetryAfterMs],
    ['9'.repeat(400), maxResendRetryAfterMs],
    ['-3', minResendRetryAfterMs],
    ['1.5', minResendRetryAfterMs],
    ['1e4', minResendRetryAfterMs],
    ['\u00a012', minResendRetryAfterMs],
    ['3, 5', minResendRetryAfterMs],
  ] as const;
  for (const [header, expected] of examples) {
    value = header;
    await acceptsDelay(expected);
  }
});

test('Resend 429 accepts the three HTTP-date formats and ignores invalid or elapsed dates', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-05T11:00:00.500Z'));
  let value = '';
  t.mock.method(globalThis, 'fetch', async () => new Response(null, {
    status: 429,
    headers: { 'Retry-After': value },
  }));
  const examples = [
    ['Sat, 05 Dec 2026 11:00:06 GMT', 5_500],
    ['Saturday, 05-Dec-26 11:00:06 GMT', 5_500],
    ['Sat Dec  5 11:00:06 2026', 5_500],
    ['Sat, 05 Dec 2026 11:00:01 GMT', minResendRetryAfterMs],
    ['Sat, 05 Dec 2026 11:00:00 GMT', minResendRetryAfterMs],
    ['Mon, 07 Dec 2026 11:00:00 GMT', maxResendRetryAfterMs],
    ['Thursday, 05-Dec-75 11:00:00 GMT', maxResendRetryAfterMs],
    ['Sat, 31 Apr 2027 11:00:00 GMT', minResendRetryAfterMs],
    ['Fri, 05 Dec 2026 11:00:06 GMT', minResendRetryAfterMs],
    ['Saturda, 05-Dec-26 11:00:06 GMT', minResendRetryAfterMs],
    ['2027-01-01T11:00:00Z', minResendRetryAfterMs],
  ] as const;
  for (const [header, expected] of examples) {
    value = header;
    await acceptsDelay(expected);
  }
});

test('Retry-After appears only for 429 and provider error bodies are discarded', async t => {
  let status = 400;
  let cancelled = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(Buffer.from('provider-only error text')); },
    cancel() { cancelled++; },
  }), { status, headers: { 'Retry-After': '15' } }));
  for (const [code, permanent] of [[400, true], [408, false], [409, false], [503, false]] as const) {
    status = code;
    await assert.rejects(request(), error => {
      assert.ok(error instanceof Error && 'permanent' in error);
      assert.equal(error.message, 'Versanddienst meldet HTTP ' + code + '.');
      assert.equal(error.permanent, permanent);
      assert.equal(Object.hasOwn(error, 'retryAfterMs'), false);
      return true;
    });
  }
  status = 429;
  await acceptsDelay(15_000);
  assert.equal(cancelled, 5);
});
