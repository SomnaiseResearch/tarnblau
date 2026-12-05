import assert from 'node:assert/strict';
import { brokerDeliveryTick } from '../../services/broker-worker.ts';
import { dispatchClientConfig } from '../../services/dispatch-config.ts';
import { isRecord } from '../../services/validation.ts';

const config = dispatchClientConfig();
assert.ok(config, 'Expected a separate broker worker fixture');
const { origin, key } = config;
const request = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (typeof url === 'string' && url.startsWith(origin + '/')) return request(url, init);
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + key);
  const body = init?.body;
  if (typeof body !== 'string') assert.fail('Expected a JSON body for broker delivery');
  const message: unknown = JSON.parse(body);
  assert.ok(isRecord(message));
  assert.equal(message.to, 'privacy@apollo.io');
  assert.ok(Array.isArray(message.attachments));
  const attachment: unknown = message.attachments[0];
  assert.ok(isRecord(attachment));
  assert.equal(attachment.filename, 'Vollmacht.pdf');
  return Response.json({ id: 'independent-worker-receipt' });
};
assert.equal(await brokerDeliveryTick(config), true);
