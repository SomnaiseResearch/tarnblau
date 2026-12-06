import {
  type Broker,
  brokers,
  type Country,
  countryNames,
  countrySlugs,
  eeaCountries,
  euCountries,
  residenceCountries,
} from '@forget-me/catalog';
import type { Locale } from '@/i18n/routing';

const gdpr = new Set<string>([...euCountries, ...eeaCountries]);

/** Active brokers, sorted by name. */
export function activeBrokers(): Broker[] {
  return brokers.filter((broker) => broker.status === 'active').sort((a, b) => a.name.localeCompare(b.name));
}

export function isGdprCountry(country: Country): boolean {
  return gdpr.has(country);
}

/** Brokers that concern residents of a country: those focused on it, and those active across the EU. */
export function brokersForCountry(country: Country) {
  const all = activeBrokers();
  const specific = all.filter((broker) => broker.jurisdictions.includes(country));
  const euWide = isGdprCountry(country)
    ? all.filter((broker) => !broker.jurisdictions.includes(country) && broker.jurisdictions.includes('EU'))
    : [];
  return { specific, euWide, total: specific.length + euWide.length };
}

export function countryFromSlug(slug: string, locale: Locale): Country | null {
  return residenceCountries.find((code) => countrySlugs[code][locale] === slug) ?? null;
}

/** Countries that have at least one broker page to show. */
export function countriesWithBrokers(): Country[] {
  return residenceCountries.filter((code) => brokersForCountry(code).total > 0);
}

export function relatedBrokers(broker: Broker, limit = 6): Broker[] {
  const tags = new Set(broker.jurisdictions);
  return activeBrokers()
    .filter((other) => other.id !== broker.id)
    .map((other) => ({
      other,
      score:
        other.categories.filter((c) => broker.categories.includes(c)).length * 2 +
        other.jurisdictions.filter((j) => tags.has(j)).length,
    }))
    .filter((entry) => entry.score > 1)
    .sort((a, b) => b.score - a.score || a.other.name.localeCompare(b.other.name))
    .slice(0, limit)
    .map((entry) => entry.other);
}

export function jurisdictionLabel(tag: string, locale: Locale, euLabel: string): string {
  if (tag === 'EU') return euLabel;
  if (tag === 'US-CA') return locale === 'de' ? 'Kalifornien' : 'California';
  return countryNames[tag as Country]?.[locale] ?? tag;
}

export function formatDate(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${iso}T12:00:00Z`));
}

export function hostOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}
