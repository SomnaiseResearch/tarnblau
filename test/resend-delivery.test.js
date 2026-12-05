import assert from 'node:assert/strict';
import test from 'node:test';
import { maxResendRetryAfterMs, minResendRetryAfterMs, sendBrokerMail } from '../services/resend-delivery.js';

const request = () => sendBrokerMail({}, 'synthetic-request-id', 'synthetic-api-key');

async function acceptsDelay(delay) {
  await assert.rejects(request(), error => {
    assert.equal(error.message, 'Versanddienst meldet HTTP 429.');
    assert.equal(error.permanent, false);
    assert.equal(error.retryAfterMs, delay);
    return true;
  });
}

test('Resend 429 uses integer delay seconds with a one-second floor and a one-day ceiling', async t => {
  let value;
  t.mock.method(globalThis, 'fetch', async () => new Response(null, {
    status: 429,
    headers: value === null ? {} : { 'Retry-After': value },
  }));
  for (const [header, expected] of [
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
  ]) {
    value = header;
    await acceptsDelay(expected);
  }
});

test('Resend 429 accepts the three HTTP-date formats and ignores invalid or elapsed dates', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-05T11:00:00.500Z'));
  let value;
  t.mock.method(globalThis, 'fetch', async () => new Response(null, {
    status: 429,
    headers: { 'Retry-After': value },
  }));
  for (const [header, expected] of [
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
  ]) {
    value = header;
    await acceptsDelay(expected);
  }
});

test('Retry-After appears only for 429 and provider error bodies are discarded', async t => {
  let status;
  let cancelled = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue('provider-only error text'); },
    cancel() { cancelled++; },
  }), { status, headers: { 'Retry-After': '15' } }));
  for (const [code, permanent] of [[400, true], [408, false], [409, false], [503, false]]) {
    status = code;
    await assert.rejects(request(), error => {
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
