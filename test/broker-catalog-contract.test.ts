import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { brokerCatalog } from '../src/shared/broker-catalog.ts';

test('Ein Geräteverfahren braucht einen einzelnen belegten Empfänger und eindeutige Anbieterdaten', () => {
  const entries = brokerCatalog.parse(JSON.parse(readFileSync(new URL('../data/brokers.json', import.meta.url), 'utf8')));
  const ogury = entries.find((entry) => entry.id === 'ogury-eu');
  assert.ok(ogury);
  for (const change of [
    { dispatch: 'mandate' },
    { identifiers: ['advertisingId', 'email'] },
    { identifiers: ['email'] },
    { route: 'form' },
    { email: null },
    { advertisingIdEmailMatch: 'https://example.invalid/privacy' },
    { advertisingIdEmailMatch: 'http://example.invalid/privacy' },
  ]) assert.equal(brokerCatalog.safeParse([{ ...ogury, ...change }]).success, false);
  assert.equal(brokerCatalog.safeParse([ogury, ogury]).success, false);
});
