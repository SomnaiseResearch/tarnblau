import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { brokerCatalog } from '../src/shared/broker-catalog.ts';

test('Belegte Verbrauchervertretung ist an das jeweilige Formular und die passende Region gebunden', () => {
  const entries = brokerCatalog.parse(JSON.parse(readFileSync(new URL('../data/brokers.json', import.meta.url), 'utf8')));
  const verified = [
    {
      id: 'ecometrie-annuaires-fr', region: 'FR', identifiers: ['name', 'address', 'phone'],
      evidence: 'https://www.annuaire-inverse-france.com/opposition',
    },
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

test('Telefonverzeichnis-Routen unterscheiden belegten Mailabgleich und betreute Identitätsprüfung', () => {
  const entries = brokerCatalog.parse(JSON.parse(readFileSync(new URL('../data/brokers.json', import.meta.url), 'utf8')));
  const dtm = entries.find(({ id }) => id === 'dastelefonbuch');
  assert.ok(dtm);
  assert.deepEqual(dtm.regions, ['DE']);
  assert.deepEqual(dtm.identifiers, ['name', 'phone']);
  assert.equal(dtm.route, 'email');
  assert.equal(dtm.email, 'eintragsservice@dtme.de');
  assert.equal(dtm.dispatch, 'assisted');
  assert.equal(dtm.phoneEmailMatch, dtm.url);
  assert.equal(dtm.removalScope, 'directory_listing');
  assert.ok(dtm.sources.includes('https://www.dtme.de/ihr-eintrag/privat-eintrag-loeschen/'));
  assert.ok(dtm.sources.includes('https://www.dtme.de/agb/'));

  const ote = entries.find(({ id }) => id === 'ote-11888-gr');
  assert.ok(ote);
  assert.deepEqual(ote.identifiers, ['name', 'phone']);
  assert.equal(ote.email, 'customerprivacy@telekom.gr');
  assert.equal(ote.dispatch, 'assisted');
  assert.equal(ote.phoneEmailMatch, undefined);
  assert.match(ote.agentPolicy, /Ausweiskopie/);

  const callerId = entries.find(({ id }) => id === 'truecaller-eu');
  assert.ok(callerId);
  assert.deepEqual(callerId.identifiers, ['phone']);
  assert.equal(callerId.route, 'form');
  assert.equal(callerId.dispatch, 'assisted');
  assert.equal(callerId.email, null);
  assert.equal(callerId.removalScope, undefined);
  assert.ok(callerId.sources.includes('https://www.truecaller.com/privacy-policy-eu'));
});

test('Europäische Verbraucher-Werbelisten belegen private Suchadresse und getrennten Rechteweg ohne Versandfreigabe', () => {
  const entries = brokerCatalog.parse(JSON.parse(readFileSync(new URL('../data/brokers.json', import.meta.url), 'utf8')));
  const routes = [
    {
      id: 'zecible-note-bleue-fr', region: 'FR', category: 'Adresshandel', email: 'confidentialite@zecible.fr',
      identifiers: ['email'], rights: 'https://mydata.zecible.fr/faq', lookup: 'https://mydata.zecible.fr/',
    },
    {
      id: 'tagadamedia-fr', region: 'FR', category: 'Adresshandel', email: 'dpo@tagadamedia.com',
      identifiers: ['email'], rights: 'https://contest-fr.tagadamedia.com/about/rgpd',
      lookup: 'https://subscription-fr.tagadamedia.com/',
    },
    {
      id: 'ividence-newsli-fr', region: 'FR', category: 'Werbedaten', email: 'privacy@ividence.com',
      identifiers: ['email'], rights: 'https://newsli-media.fr/home/politique-de-confidentialite/', lookup: 'https://newsli-media.fr/',
    },
    {
      id: 'loudingads-es', region: 'ES', category: 'Adresshandel', email: 'info@loudingads.com',
      identifiers: ['name', 'email'], rights: 'https://loudingads.com/pp.html', lookup: 'https://loudingads.com/pp.html',
    },
  ];
  for (const { id, region, category, email, identifiers, rights, lookup } of routes) {
    const entry = entries.find((item) => item.id === id);
    assert.ok(entry, id);
    assert.deepEqual(entry.regions, [region], id);
    assert.equal(entry.category, category, id);
    assert.deepEqual(entry.identifiers, identifiers, id);
    assert.equal(entry.dispatch, 'assisted', id);
    assert.equal(entry.route, 'email', id);
    assert.equal(entry.email, email, id);
    assert.equal(entry.url, rights, id);
    assert.deepEqual(entry.privateEmailMatch, { rights, lookup }, id);
    assert.ok(entry.sources.includes(lookup), id);
    assert.ok(entry.sources.includes(rights), id);
    assert.equal(entry.suppression, undefined, id);
  }
});
