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

test('Adsquare führt gerätebezogene Rechteanfragen als betreutes Datenschutzformular', () => {
  const entries = brokerCatalog.parse(JSON.parse(readFileSync(new URL('../data/brokers.json', import.meta.url), 'utf8')));
  const adsquare = entries.find((entry) => entry.id === 'adsquare-eu');
  assert.ok(adsquare);
  assert.equal(adsquare.dispatch, 'assisted');
  assert.deepEqual(adsquare.identifiers, ['advertisingId']);
  assert.equal(adsquare.route, 'form');
  assert.equal(adsquare.url, 'https://adsquare.com/privacy');
  assert.ok(adsquare.sources.includes(adsquare.url));
  assert.equal(adsquare.email, null);
  assert.equal(adsquare.advertisingIdEmailMatch, undefined);
});
