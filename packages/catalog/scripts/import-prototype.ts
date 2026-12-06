import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Broker } from '../src/schema.ts';
import { type Category, categoryDescriptions, jurisdictions } from '../src/taxonomy.ts';

/**
 * One-off bootstrap: converts the prototype catalog (data/brokers.json, German wording) into v2 files marked
 * "unverified". The research review replaces each file with a verified record.
 */
type Prototype = {
  id: string;
  name: string;
  category: string;
  regions: string[];
  route: 'email' | 'form' | 'portal';
  email: string | null;
  url: string;
  identifiers: Broker['removal']['identifiers'];
  dispatch: 'mandate' | 'signed_mandate' | 'assisted';
  notes: string;
  sources: string[];
  checkedAt: string;
  suppression?: string;
};

const categoryMap: Record<string, Category> = {
  Geschäftskontakte: 'b2b-contacts',
  Wirtschaftsinformationen: 'business-information',
  Bonitätsdaten: 'credit-bureau',
  Adresshandel: 'address-trading',
  Werbedaten: 'ad-tech',
  Unternehmensverzeichnis: 'company-directory',
  Telefonverzeichnis: 'phone-directory',
  Wirtschaftsauskunft: 'business-information',
  Personenverzeichnisse: 'people-search',
  Datenanreicherung: 'data-enrichment',
  Firmenadressen: 'company-directory',
  Personensuche: 'people-search',
  Berufsverzeichnis: 'professional-directory',
  'Personen- und Firmenverzeichnisse': 'people-search',
  Werbekontakte: 'marketing-lists',
  Adressabgleich: 'address-trading',
  'Adress- und Bonitätsauskünfte': 'credit-bureau',
  Rufnummernverzeichnis: 'phone-directory',
  'Adressdaten für Direktmarketing': 'marketing-lists',
  'Telefon- und Berufsverzeichnis': 'phone-directory',
};

const root = fileURLToPath(new URL('..', import.meta.url));
const prototype = JSON.parse(readFileSync(join(root, '../../data/brokers.json'), 'utf8')) as Prototype[];
const valid = new Set<string>(jurisdictions);
const clean = (text: string) => text.replace(/\s*[–—]\s*/g, ', ');

for (const p of prototype) {
  const category = categoryMap[p.category];
  if (!category) throw new Error(`unknown category ${p.category}`);
  const regions = p.regions.filter((r) => valid.has(r)) as Broker['jurisdictions'];
  const website = new URL(p.sources[0] ?? p.url).origin;
  const description = categoryDescriptions[category];
  const broker: Broker & { $schema: string } = {
    $schema: '../schema/broker.schema.json',
    id: p.id,
    name: p.name,
    legalName: null,
    website,
    categories: [category],
    jurisdictions: regions.length ? regions : ['EU'],
    headquarters: null,
    summary: {
      en: clean(`${p.name} appears in our catalog in this category: ${description.en}`),
      de: clean(p.notes),
    },
    dataCategories: [],
    removal: {
      email: p.email,
      emailLanguages: [],
      formUrl: p.route === 'email' ? null : p.url,
      postal: null,
      identifiers: p.identifiers,
      optionalIdentifiers: [],
      agents:
        p.dispatch === 'mandate'
          ? 'accepted'
          : p.dispatch === 'signed_mandate'
            ? 'accepted-with-signed-mandate'
            : 'unclear',
      identityCheck: 'unknown',
      suppressionList: p.suppression ? true : null,
      notes: null,
    },
    automation: p.email ? 'email' : 'assisted',
    status: 'active',
    sources: p.sources.map((url, index) => ({
      url,
      supports:
        index === 0
          ? ['exists', ...(p.email ? (['email'] as const) : []), ...(p.route !== 'email' ? (['formUrl'] as const) : [])]
          : ['exists'],
      checkedAt: p.checkedAt,
    })),
    verifiedAt: p.checkedAt,
    verification: 'unverified',
  };
  writeFileSync(join(root, 'brokers', `${p.id}.json`), `${JSON.stringify(broker, null, 2)}\n`);
}
console.log(`Imported ${prototype.length} prototype brokers as unverified.`);
