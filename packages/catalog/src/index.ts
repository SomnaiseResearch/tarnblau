import bundle from '../generated/catalog.json' with { type: 'json' };
import { type Broker, catalogSchema } from './schema.ts';
import { type Country, eeaCountries, euCountries, type Jurisdiction } from './taxonomy.ts';

export * from './schema.ts';
export * from './taxonomy.ts';

/** All brokers of the catalog, validated at load time. */
export const brokers: readonly Broker[] = Object.freeze(catalogSchema.parse(bundle.brokers));
export const brokerById: ReadonlyMap<string, Broker> = new Map(brokers.map((broker) => [broker.id, broker]));

const gdprCountries = new Set<string>([...euCountries, ...eeaCountries]);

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
