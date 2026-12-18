import {
  type Broker,
  type Country,
  coversResident,
  eeaCountries,
  euCountries,
  type IdentifierKind,
  transferBasis,
} from '@tarnblau/catalog';
import { type LetterLanguage, letterLanguages } from './letters/types.ts';
import type { PostalAddress } from './normalize.ts';

/** The person a protection profile is about, decrypted in memory for planning and letter composition. */
export interface Subject {
  name: { given: string; family: string; alternates: string[] };
  birthDate: string | null;
  country: Country;
  california: boolean;
  identifiers: SubjectIdentifier[];
  /**
   * Kinds of details the person allows us to send where a broker lists them as helpful but not needed. Empty by
   * default (Art. 25(2) GDPR): each broker then receives only what it states it needs to find the person.
   */
  optionalKinds?: readonly IdentifierKind[];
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

export type SkipReason =
  | 'unsupported'
  | 'excluded'
  | 'paused'
  | 'missing-identifiers'
  | 'unverified'
  | 'not-covered'
  | 'third-country'
  | 'credit-bureau'
  | 'professional'
  | 'manual-only';

export interface PlanOptions {
  /** Brokers the person deselected. */
  excluded?: ReadonlySet<string>;
  /** Brokers an operator paused. */
  paused?: ReadonlySet<string>;
  /** Send to catalog entries that are not verified yet (development and tests only). */
  allowUnverified?: boolean;
  /**
   * The person explicitly agreed to requests to brokers outside the EEA without an adequacy decision (Art. 49(1)(a)
   * GDPR). Without it those brokers are left out of e-mail requests.
   */
  thirdCountryConsent?: boolean;
  /**
   * The person chose to include credit bureaus. They may keep data they have a legal basis for, a deletion can
   * affect credit reports, and objections there need reasons of the person's own situation, so they are opt-in.
   */
  creditBureaus?: boolean;
  /**
   * The person has a professional presence (employee, manager, owner, member of a profession) and wants requests to
   * brokers whose data is only about people at work. Off by default: those brokers hold nothing about a private person.
   */
  professionals?: boolean;
  /**
   * Whether our form robot files the request with this broker for this person, unattended. A broker that takes
   * requests only through its form or by post gets one only then: we open no case that would need the person.
   */
  formRobot?: (broker: Broker) => boolean;
  /**
   * The person runs the service for themselves: their requests go out in their own name, not through an agent. A
   * broker that refuses agents but takes requests by e-mail then gets the e-mail (`ownEmailRequest`).
   */
  selfOperated?: boolean;
}

/**
 * Whether a broker that takes requests only from the person themselves gets this person's request by e-mail: they
 * run the service for themselves, so it is their own request; the broker has a privacy address and does not always
 * want an identity document, which the service never sends.
 */
export function ownEmailRequest(broker: Broker, selfOperated: boolean | undefined): boolean {
  return (
    Boolean(selfOperated) &&
    broker.automation === 'assisted' &&
    broker.removal.agents === 'not-accepted' &&
    !!broker.removal.email &&
    broker.removal.identityCheck !== 'id-required'
  );
}

/** Brokers that are credit bureaus, among other things or only. */
export const isCreditBureau = (broker: Pick<Broker, 'categories'>) => broker.categories.includes('credit-bureau');

const gdprCountries = new Set<string>([...euCountries, ...eeaCountries]);

/** The legal basis a resident can invoke. */
export function jurisdictionFor(country: Country, california: boolean): Jurisdiction {
  if (gdprCountries.has(country)) return 'gdpr';
  if (country === 'GB') return 'uk-gdpr';
  if (country === 'CH') return 'ch-fadp';
  if (country === 'US' && california) return 'ccpa';
  return 'generic';
}

/**
 * The law a request to this broker invokes. The data protection laws of the EU and the EEA, the United Kingdom and
 * Switzerland bind a company established there for everyone's data, wherever the person lives (Art. 3(1) and
 * Recital 14 GDPR, Art. 3(1) UK GDPR, Art. 3 FADP), so such a broker receives the letter of its seat. Other brokers
 * receive the letter of the person's residence.
 */
export function jurisdictionForBroker(
  broker: Pick<Broker, 'headquarters'>,
  country: Country,
  california: boolean,
): Jurisdiction {
  const seat = broker.headquarters;
  if (seat && gdprCountries.has(seat)) return 'gdpr';
  if (seat === 'GB') return 'uk-gdpr';
  if (seat === 'CH') return 'ch-fadp';
  return jurisdictionFor(country, california);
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

/** Brokers that document nothing get the name; the e-mail address only where the person allows optional details. */
const UNDOCUMENTED_REQUIRED: readonly IdentifierKind[] = ['name'];
const UNDOCUMENTED_OPTIONAL: readonly IdentifierKind[] = ['email'];

/**
 * The kinds of details a broker receives: what it states it needs, plus what it lists as helpful where the person
 * allowed that kind. Planning and letter composition both decide with this, so they cannot disagree.
 */
export function detailKindsFor(
  broker: Broker,
  optionalKinds: readonly IdentifierKind[] = [],
): {
  required: readonly IdentifierKind[];
  sent: ReadonlySet<IdentifierKind>;
} {
  const documented = broker.removal.identifiers.length > 0;
  const required = documented ? broker.removal.identifiers : UNDOCUMENTED_REQUIRED;
  const optional = documented
    ? broker.removal.optionalIdentifiers
    : [...UNDOCUMENTED_OPTIONAL, ...broker.removal.optionalIdentifiers];
  const allowed = new Set(optionalKinds);
  return { required, sent: new Set([...required, ...optional.filter((kind) => allowed.has(kind))]) };
}

function available(subject: Subject, kind: IdentifierKind): boolean {
  if (kind === 'name') return true;
  if (kind === 'birthDate') return subject.birthDate !== null;
  return subject.identifiers.some((identifier) => identifier.kind === kind && identifier.verified);
}

/**
 * Decides, per broker, whether and how to file a request. Each broker receives the identifiers it states it needs to
 * locate the record; identifiers it lists as merely helpful go only to brokers where the person allowed that kind.
 * E-mail identifiers count only once verified, so nobody can file requests about an address they do not control.
 */
export function planRequests(
  subject: Subject,
  catalog: readonly Broker[],
  options: PlanOptions = {},
): { planned: PlannedRequest[]; skipped: Array<{ brokerId: string; reason: SkipReason }> } {
  const planned: PlannedRequest[] = [];
  const skipped: Array<{ brokerId: string; reason: SkipReason }> = [];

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
    if (isCreditBureau(broker) && !options.creditBureaus) {
      skip('credit-bureau');
      continue;
    }
    if (broker.audience === 'professionals' && !options.professionals) {
      skip('professional');
      continue;
    }
    const byEmail = broker.automation === 'email' || ownEmailRequest(broker, options.selfOperated);
    if (byEmail && broker.verification === 'unverified' && !options.allowUnverified) {
      skip('unverified');
      continue;
    }
    if (byEmail && transferBasis(broker) === 'consent' && !options.thirdCountryConsent) {
      skip('third-country');
      continue;
    }
    if (!byEmail && broker.automation === 'assisted' && !options.formRobot?.(broker)) {
      skip('manual-only');
      continue;
    }
    const { required, sent: wanted } = detailKindsFor(broker, subject.optionalKinds);
    if (!required.every((kind) => available(subject, kind))) {
      skip('missing-identifiers');
      continue;
    }
    const identifierIds = subject.identifiers
      .filter((identifier) => identifier.verified && wanted.has(identifier.kind))
      .map((identifier) => identifier.id);
    const jurisdiction = jurisdictionForBroker(broker, subject.country, subject.california);
    planned.push({
      broker,
      channel: byEmail ? 'email' : 'assisted',
      jurisdiction,
      language: languageFor(broker, jurisdiction),
      identifierIds,
      includeBirthDate: wanted.has('birthDate') && subject.birthDate !== null,
    });
  }
  return { planned, skipped };
}
