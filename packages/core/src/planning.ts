import {
  type Broker,
  type Country,
  coversResident,
  eeaCountries,
  euCountries,
  type IdentifierKind,
} from '@forget-me/catalog';
import { type LetterLanguage, letterLanguages } from './letters/types.ts';
import type { PostalAddress } from './normalize.ts';

/** The person a protection profile is about, decrypted in memory for planning and letter composition. */
export interface Subject {
  name: { given: string; family: string; alternates: string[] };
  birthDate: string | null;
  country: Country;
  california: boolean;
  identifiers: SubjectIdentifier[];
}

export type SubjectIdentifier =
  | { id: string; kind: 'email' | 'workEmail'; value: string; verified: boolean }
  | { id: string; kind: 'phone'; value: string; verified: boolean }
  | { id: string; kind: 'address'; value: PostalAddress; verified: boolean }
  | { id: string; kind: 'profileUrl'; value: string; verified: boolean }
  | { id: string; kind: 'advertisingId'; value: { id: string; platform: 'ios' | 'android' }; verified: boolean };

export type Jurisdiction = 'gdpr' | 'uk-gdpr' | 'ch-fadp' | 'ccpa' | 'generic';

export interface PlannedRequest {
  broker: Broker;
  channel: 'email' | 'assisted';
  jurisdiction: Jurisdiction;
  language: LetterLanguage;
  /** Identifiers the request may disclose to this broker (data minimisation). */
  identifierIds: string[];
  includeBirthDate: boolean;
}

export type SkipReason = 'unsupported' | 'excluded' | 'paused' | 'missing-identifiers' | 'unverified' | 'not-covered';

export interface PlanOptions {
  /** Brokers the person deselected. */
  excluded?: ReadonlySet<string>;
  /** Brokers an operator paused. */
  paused?: ReadonlySet<string>;
  /** Send to catalog entries that are not verified yet (development and tests only). */
  allowUnverified?: boolean;
}

const gdprCountries = new Set<string>([...euCountries, ...eeaCountries]);

/** The legal basis a resident can invoke. */
export function jurisdictionFor(country: Country, california: boolean): Jurisdiction {
  if (gdprCountries.has(country)) return 'gdpr';
  if (country === 'GB') return 'uk-gdpr';
  if (country === 'CH') return 'ch-fadp';
  if (country === 'US' && california) return 'ccpa';
  return 'generic';
}

const supportedLanguages = new Set<string>(letterLanguages);

/** Countries with one main language we have letters for; multilingual countries fall back to English. */
const countryLanguage: Partial<Record<string, LetterLanguage>> = {
  DE: 'de',
  AT: 'de',
  LI: 'de',
  FR: 'fr',
  ES: 'es',
  IT: 'it',
  NL: 'nl',
  PL: 'pl',
};

/**
 * Letter language: the broker's first consumer language we have a template for; failing that, the language of
 * the single country the broker focuses on; English otherwise.
 */
export function languageFor(broker: Broker, jurisdiction: Jurisdiction): LetterLanguage {
  if (jurisdiction === 'ccpa' || jurisdiction === 'uk-gdpr' || jurisdiction === 'generic') return 'en';
  const allowed = (language: string) =>
    supportedLanguages.has(language) && (jurisdiction !== 'ch-fadp' || ['de', 'fr', 'it', 'en'].includes(language));
  for (const language of broker.removal.emailLanguages) if (allowed(language)) return language as LetterLanguage;
  const countries = broker.jurisdictions.filter((tag) => tag.length === 2 && tag !== 'EU');
  if (countries.length === 1) {
    const language = countryLanguage[countries[0]!];
    if (language && allowed(language)) return language;
  }
  return 'en';
}

const DEFAULT_IDENTIFIERS: readonly IdentifierKind[] = ['name', 'email'];

function available(subject: Subject, kind: IdentifierKind): boolean {
  if (kind === 'name') return true;
  if (kind === 'birthDate') return subject.birthDate !== null;
  return subject.identifiers.some((identifier) => identifier.kind === kind && identifier.verified);
}

/**
 * Decides, per broker, whether and how to file a request. Only identifiers the broker needs to locate the record
 * (required plus optional ones the person provided) are disclosed. E-mail identifiers count only once verified, so
 * nobody can file requests about an address they do not control.
 */
export function planRequests(
  subject: Subject,
  catalog: readonly Broker[],
  options: PlanOptions = {},
): { planned: PlannedRequest[]; skipped: Array<{ brokerId: string; reason: SkipReason }> } {
  const planned: PlannedRequest[] = [];
  const skipped: Array<{ brokerId: string; reason: SkipReason }> = [];
  const jurisdiction = jurisdictionFor(subject.country, subject.california);

  for (const broker of catalog) {
    const skip = (reason: SkipReason) => skipped.push({ brokerId: broker.id, reason });
    if (broker.status !== 'active' || !coversResident(broker, subject.country, { california: subject.california })) {
      skip('not-covered');
      continue;
    }
    if (broker.automation === 'unsupported') {
      skip('unsupported');
      continue;
    }
    if (options.excluded?.has(broker.id)) {
      skip('excluded');
      continue;
    }
    if (options.paused?.has(broker.id)) {
      skip('paused');
      continue;
    }
    if (broker.automation === 'email' && broker.verification === 'unverified' && !options.allowUnverified) {
      skip('unverified');
      continue;
    }
    const required = broker.removal.identifiers.length ? broker.removal.identifiers : DEFAULT_IDENTIFIERS;
    if (!required.every((kind) => available(subject, kind))) {
      skip('missing-identifiers');
      continue;
    }
    const wanted = new Set<IdentifierKind>([...required, ...broker.removal.optionalIdentifiers]);
    const identifierIds = subject.identifiers
      .filter((identifier) => identifier.verified && wanted.has(identifier.kind))
      .map((identifier) => identifier.id);
    planned.push({
      broker,
      channel: broker.automation === 'email' ? 'email' : 'assisted',
      jurisdiction,
      language: languageFor(broker, jurisdiction),
      identifierIds,
      includeBirthDate: wanted.has('birthDate') && subject.birthDate !== null,
    });
  }
  return { planned, skipped };
}
