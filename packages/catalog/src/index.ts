import bundle from '../generated/catalog.json' with { type: 'json' };
import { type Broker, catalogSchema } from './schema.ts';
import { type Country, eeaCountries, euCountries, type Jurisdiction } from './taxonomy.ts';

export * from './schema.ts';
export * from './taxonomy.ts';

/** All brokers of the catalog, validated at load time. */
export const brokers: readonly Broker[] = Object.freeze(catalogSchema.parse(bundle.brokers));
export const brokerById: ReadonlyMap<string, Broker> = new Map(brokers.map((broker) => [broker.id, broker]));

const gdprCountries = new Set<string>([...euCountries, ...eeaCountries]);

/** Countries outside the EEA with an adequacy decision of the European Commission (Art. 45 GDPR). */
const ADEQUATE_COUNTRIES = new Set<string>(['GB', 'CH', 'CA']);

/**
 * Legal basis for sending a request with personal data to a broker: within the EEA, under an adequacy decision, or
 * only with the person's explicit consent (Art. 49(1)(a) GDPR). US brokers count as the latter, because the catalog
 * does not record which of them are on the Data Privacy Framework List; so do brokers whose country is not recorded.
 */
export type TransferBasis = 'eea' | 'adequacy' | 'consent';

export function transferBasis(broker: Pick<Broker, 'headquarters'>): TransferBasis {
  const country = broker.headquarters;
  if (country && gdprCountries.has(country)) return 'eea';
  if (country && ADEQUATE_COUNTRIES.has(country)) return 'adequacy';
  return 'consent';
}

/** Jurisdiction tags that apply to a resident of the given country. */
export function jurisdictionsFor(country: Country, options: { california?: boolean } = {}): Jurisdiction[] {
  const tags: Jurisdiction[] = [country];
  if (gdprCountries.has(country)) tags.push('EU');
  if (country === 'US' && options.california) tags.push('US-CA');
  return tags;
}

/** True when a broker's records and removal route concern residents of the country. */
export function coversResident(broker: Broker, country: Country, options: { california?: boolean } = {}): boolean {
  const tags = new Set<string>(jurisdictionsFor(country, options));
  return broker.jurisdictions.some((tag) => tags.has(tag));
}

/** Active brokers relevant for a resident, sorted by name. */
export function brokersFor(country: Country, options: { california?: boolean } = {}): Broker[] {
  return brokers
    .filter((broker) => broker.status === 'active' && coversResident(broker, country, options))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Counts for the website. "automated" counts only entries production really writes to: e-mail brokers whose
 * entry is verified or partly verified (unverified ones are skipped outside development).
 */
export function catalogStats() {
  const active = brokers.filter((broker) => broker.status === 'active');
  return {
    total: active.length,
    automated: active.filter((broker) => broker.automation === 'email' && broker.verification !== 'unverified').length,
    countries: new Set(active.flatMap((broker) => broker.jurisdictions)).size,
  };
}
