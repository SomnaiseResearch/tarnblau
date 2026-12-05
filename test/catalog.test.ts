import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const data = (name) => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url)));
test('Automatische Routen haben einen belegten Empfänger und minimale bekannte Identifikatoren', () => {
  const brokers = data('brokers.json');
  assert.equal(new Set(brokers.map((b) => b.id)).size, brokers.length);
  for (const b of brokers) {
    assert.ok(b.name && b.agentPolicy && b.sources.length && b.checkedAt && b.regions.length);
    assert.ok(b.sources.every((s) => new URL(s).protocol === 'https:'));
    if (['mandate', 'signed_mandate'].includes(b.dispatch)) {
      assert.equal(b.route, 'email');
      assert.match(b.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
      assert.ok(
        b.identifiers.length &&
          b.identifiers.every((k) => ['workEmail', 'name', 'address', 'email'].includes(k)),
      );
    }
  }
});
test('Importierte Rechercheeinträge können keine Versandaufträge auslösen', () => {
  const c = data('candidates.json'),
    bs = data('brokers.json');
  assert.equal(c.candidates.length, c.summary.candidateRecords);
  assert.equal(Object.keys(c.summary.explicitCountryCounts).length, 27);
  assert.equal(
    c.summary.additionalCandidates,
    c.candidates.filter((x) => !x.curatedId && x.reviewStatus !== 'excluded').length,
  );
  assert.ok(c.candidates.every((x) => x.dispatch === 'disabled' && !bs.some((b) => b.id === x.id)));
  assert.ok(c.candidates.filter((x) => x.curatedId).every((x) => bs.some((b) => b.id === x.curatedId)));
});

test('Jeder EU-Mitgliedstaat hat einen landesspezifischen Anbieter mit belegtem Kontaktweg', () => {
  const brokers = data('brokers.json');
  const eu = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' ');
  assert.equal(eu.length, 27);
  for (const country of eu) {
    const local = brokers.filter((entry) => entry.regions.includes(country));
    assert.ok(local.length > 0, country);
    for (const entry of local)
      assert.ok(entry.sources.some((source) => new URL(source).protocol === 'https:'));
  }
});

test('Persönliche E-Mail-Wege haben eine Anbieterquelle und ausschließlich überprüfbare Kennungen', () => {
  const personal = data('personal-routes.json'),
    catalog = data('brokers.json');
  for (const [id, route] of Object.entries(personal)) {
    const broker = catalog.find((entry) => entry.id === id);
    assert.ok(broker, id);
    assert.match(broker.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    assert.ok(broker.sources.includes(route.source), id);
    assert.ok(route.identifiers.includes('email') || route.identifiers.includes('workEmail'), id);
    assert.ok(
      route.identifiers.every((key) => ['name', 'email', 'workEmail'].includes(key)),
      id,
    );
  }
});
