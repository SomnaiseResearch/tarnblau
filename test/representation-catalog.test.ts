import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { brokerCatalog } from '../src/shared/broker-catalog.ts';

test('Belegte Verbrauchervertretung ist an das jeweilige Formular und die passende Region gebunden', () => {
  const entries = brokerCatalog.parse(JSON.parse(readFileSync(new URL('../data/brokers.json', import.meta.url), 'utf8')));
  const verified = [
    { id: 'dastelefonbuch', region: 'DE', identifiers: ['name', 'phone'], evidence: 'https://www.dtme.de/agb/' },
    {
      id: 'big-infomonitor-pl', region: 'PL', identifiers: ['name', 'address'],
      evidence: 'https://www.big.pl/download/regulaminy-i-dokumenty/regulaminy/regulamin_zarzadzania_danymi_big_infomonitor.pdf#page=15',
    },
    {
      id: 'erif-big-pl', region: 'PL', identifiers: ['name'],
      evidence: 'https://erif.pl/wp-content/uploads/ERIF_Regulamin_Zarzadzania_Danymi.pdf#page=18',
    },
    {
      id: 'bde-cirbe-es', region: 'ES', identifiers: ['name', 'address'],
      evidence: 'https://sedeelectronica.bde.es/sede/es/tramites/reclamacion-entidad-disconformidad-cirbe-p60.html',
    },
  ];
  for (const { id, region, identifiers, evidence } of verified) {
    const entry = entries.find((item) => item.id === id);
    assert.ok(entry, id);
    assert.deepEqual(entry.regions, [region], id);
    assert.deepEqual(entry.identifiers, identifiers, id);
    assert.equal(entry.dispatch, 'assisted', id);
    assert.equal(entry.route, 'form', id);
    assert.equal(entry.email, null, id);
    assert.ok(entry.sources.includes(entry.url), id);
    assert.ok(entry.sources.includes(evidence), id);
    assert.match(entry.agentPolicy, /Vollmacht/, id);
  }
});

test('Französische Verbraucher-Werbelisten behalten private Suchadresse und manuelle Verfahrensprüfung', () => {
  const entries = brokerCatalog.parse(JSON.parse(readFileSync(new URL('../data/brokers.json', import.meta.url), 'utf8')));
  const routes = [
    { id: 'zecible-note-bleue-fr', email: 'confidentialite@zecible.fr', lookup: 'https://mydata.zecible.fr/' },
    { id: 'tagadamedia-fr', email: 'dpo@tagadamedia.com', lookup: 'https://subscription-fr.tagadamedia.com/' },
  ];
  for (const { id, email, lookup } of routes) {
    const entry = entries.find((item) => item.id === id);
    assert.ok(entry, id);
    assert.deepEqual(entry.regions, ['FR'], id);
    assert.deepEqual(entry.identifiers, ['email'], id);
    assert.equal(entry.dispatch, 'assisted', id);
    assert.equal(entry.route, 'email', id);
    assert.equal(entry.email, email, id);
    assert.ok(entry.sources.includes(lookup), id);
    assert.ok(entry.sources.includes(entry.url), id);
    assert.equal(entry.suppression, undefined, id);
  }
});
