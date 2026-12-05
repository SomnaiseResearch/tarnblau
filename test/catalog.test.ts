import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { brokerCatalog } from '../src/shared/broker-catalog.ts';

const candidates = z.object({
  candidates: z.array(z.object({
    id: z.string(), curatedId: z.string().nullish(), reviewStatus: z.string(), dispatch: z.string(),
  })),
  summary: z.object({
    candidateRecords: z.number(), explicitCountryCounts: z.record(z.string(), z.number()), additionalCandidates: z.number(),
  }),
});
const personalRoutes = z.record(z.string(), z.object({ source: z.string(), identifiers: z.array(z.string()) }));
const data = (name: string): unknown => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));

test('Ein verändertes Quellarchiv lässt das zuletzt veröffentlichte Verzeichnis intakt', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-integrity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const archive = join(dir, 'source.tar.gz');
  const output = join(dir, 'published.json');
  const previous = JSON.stringify({ revision: 'previous-reviewed-version' });
  writeFileSync(archive, 'Unbekannte Quelle');
  writeFileSync(output, previous);

  const importer = fileURLToPath(new URL('../scripts/import-catalog.ts', import.meta.url));
  const result = spawnSync(process.execPath, [importer, '--archive', archive, '--output', output], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Prüfsumme/);
  assert.equal(readFileSync(output, 'utf8'), previous);
});
test('Automatische Routen haben einen belegten Empfänger und minimale bekannte Identifikatoren', () => {
  const brokers = brokerCatalog.parse(data('brokers.json'));
  assert.equal(new Set(brokers.map((b) => b.id)).size, brokers.length);
  for (const b of brokers) {
    assert.ok(b.name && b.agentPolicy && b.sources.length && b.checkedAt && b.regions.length);
    assert.ok(b.sources.every((s) => new URL(s).protocol === 'https:'));
    if (['mandate', 'signed_mandate'].includes(b.dispatch)) {
      assert.equal(b.route, 'email');
      assert.ok(b.email);
      assert.match(b.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
      assert.ok(
        b.identifiers.length &&
          b.identifiers.every((k) => ['workEmail', 'name', 'address', 'email'].includes(k)),
      );
    }
  }
});
test('Importierte Rechercheeinträge können keine Versandaufträge auslösen', () => {
  const c = candidates.parse(data('candidates.json')),
    bs = brokerCatalog.parse(data('brokers.json'));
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
  const brokers = brokerCatalog.parse(data('brokers.json'));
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
  const personal = personalRoutes.parse(data('personal-routes.json'));
  const brokers = brokerCatalog.parse(data('brokers.json'));
  for (const [id, route] of Object.entries(personal)) {
    const broker = brokers.find((entry) => entry.id === id);
    assert.ok(broker?.email, id);
    assert.match(broker.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    assert.ok(broker.sources.includes(route.source), id);
    assert.ok(route.identifiers.includes('email') || route.identifiers.includes('workEmail'), id);
    assert.ok(
      route.identifiers.every((key) => ['name', 'email', 'workEmail'].includes(key)),
      id,
    );
  }
});
