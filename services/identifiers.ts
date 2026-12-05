import { privateIndex } from './store.ts';
import type { Broker, DeliveryMode, IdentifierField, IdentifierValues, Profile } from './engine-types.ts';

function invalid(message: string): never {
  throw Object.assign(new Error(message), { status: 400 });
}
export const englishIdentifierLabels: Record<IdentifierField, string> = {
  name: 'Name',
  email: 'Email address',
  workEmail: 'Professional email address',
  address: 'Postal address',
  birthDate: 'Date of birth',
  profileUrl: 'Profile URL',
  phone: 'Phone number',
  advertisingId: 'Mobile advertising ID',
};

function readField(value: unknown, limit: number, label: string) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > limit || /[\x00-\x1f\x7f]/.test(value))
    invalid('Bitte prüfe die Angabe „' + label + '“.');
  return value.trim();
}

function profileLink(value: string | undefined, broker: Pick<Broker, 'url'>) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const official = new URL(broker.url);
    const host = (address: URL) => address.hostname.replace(/^www\./, '');
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.pathname !== '/' &&
      host(url) === host(official)
    ) {
      url.hash = '';
      url.search = '';
      return url.href;
    }
  } catch {}
  return null;
}

type ProfileIdentifiers = Pick<Profile, 'workEmail' | 'address' | 'birthDate' | 'phone' | 'profileUrl'>;

export function setupIdentifiers(
  input: Partial<Record<keyof ProfileIdentifiers, unknown>>,
  brokers: Pick<Broker, 'identifiers' | 'url'>[],
  mode: DeliveryMode,
): ProfileIdentifiers {
  const fields = new Set(brokers.flatMap((broker) => broker.identifiers));
  const result: ProfileIdentifiers = {
    workEmail: input.workEmail === true,
    address: mode !== 'gmail' && fields.has('address') ? readField(input.address, 240, 'Postanschrift') : '',
  };
  if (mode === 'gmail') return result;
  if (fields.has('birthDate')) {
    const birthDate = readField(input.birthDate, 10, 'Geburtsdatum');
    if (birthDate) {
      const date = new Date(birthDate);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== birthDate ||
        date.getTime() > Date.now()
      )
        invalid('Bitte gib ein gültiges Geburtsdatum an.');
      result.birthDate = birthDate;
    }
  }
  if (fields.has('phone')) {
    const phone = readField(input.phone, 36, 'Telefonnummer').replace(/[ ()-]/g, '');
    if (phone) {
      if (!/^\+[1-9]\d{6,14}$/.test(phone))
        invalid('Bitte gib die Telefonnummer mit Ländervorwahl an, zum Beispiel +43 oder +49.');
      result.phone = phone;
    }
  }
  if (fields.has('profileUrl')) {
    const inputUrl = readField(input.profileUrl, 512, 'Link zum Profil');
    if (inputUrl) {
      const link = brokers
        .filter((broker) => broker.identifiers.includes('profileUrl'))
        .map((broker) => profileLink(inputUrl, broker))
        .find(Boolean);
      if (!link)
        invalid('Bitte gib den Link zu deinem Profil direkt auf der Seite des ausgewählten Anbieters an.');
      result.profileUrl = link;
    }
  }
  return result;
}

function distinct(first: string | null | undefined, additional: string[] = []) {
  const found = [...new Set([first, ...additional].filter((value): value is string => !!value))];
  return found.length > 1 ? found : found[0];
}
export const professionalAddress = (profile: Pick<Profile, 'workEmail' | 'email' | 'linkedWorkEmails'>) =>
  distinct(profile.workEmail ? profile.email : null, profile.linkedWorkEmails);

function entries(values: IdentifierValues): [IdentifierField, string][] {
  const pairs = Object.entries(values) as [IdentifierField, string | string[]][];
  return pairs.flatMap(([field, value]) => (Array.isArray(value) ? value : [value])
    .map((item): [IdentifierField, string] => [field, item]));
}
export const identifierLines = (values: IdentifierValues, labels: Partial<Record<IdentifierField, string>> = englishIdentifierLabels) =>
  entries(values).map(([field, value]) => (labels[field] || field) + ': ' + value);
const keyFor = (field: string, value: string) => privateIndex('delivery identifier ' + field, value);
export const identifierKeys = (values: IdentifierValues) => entries(values).map(([field, value]) => keyFor(field, value));
export const identifierTargetEntries = (values: IdentifierValues) => entries(values)
  .filter(([field]) => !['name', 'birthDate'].includes(field))
  .map(([field, value]) => ({ field, value, key: keyFor(field, value) }));
export const identifierTargets = (values: IdentifierValues) => identifierTargetEntries(values).map(({ key }) => key);

export function withinIdentifierScope(previous: unknown, current: ReadonlySet<string>, exact = false) {
  return Array.isArray(previous) && previous.every((key) => current.has(key)) &&
    (!exact || new Set(previous).size === current.size);
}

export function selectIdentifiers(values: IdentifierValues, targetKeys: Iterable<string>): IdentifierValues {
  const wanted = new Set(targetKeys);
  return Object.fromEntries(Object.entries(values).map(([field, value]) => {
    if (!Array.isArray(value)) return [field, value];
    const matches = value.filter((item) => wanted.has(keyFor(field, item)));
    if (matches.length > 1) return [field, matches];
    return [field, matches[0] ?? value[0]];
  }));
}

export function identifiersForBroker(broker: Pick<Broker, 'identifiers' | 'url' | 'advertisingIdPlatform'>, profile: Profile) {
  const fields = {
    name: profile.name,
    email: distinct(profile.email, profile.linkedEmails),
    workEmail: professionalAddress(profile),
    address: distinct(profile.address, profile.linkedAddresses),
    birthDate: profile.birthDate,
    phone: distinct(profile.phone, profile.linkedPhones),
    advertisingId: broker.identifiers.includes('advertisingId')
      ? distinct(null, profile.linkedAdvertisingIds?.map(({ value, platform }) =>
        broker.advertisingIdPlatform ? value + (platform === 'ios' ? ' (iOS)' : ' (Android)') : value))
      : null,
    profileUrl: broker.identifiers.includes('profileUrl') ? profileLink(profile.profileUrl, broker) : null,
  };
  const values: IdentifierValues = Object.fromEntries(
    broker.identifiers.filter((key) => fields[key]).map((key) => [key, fields[key]]),
  );
  return { values, missing: broker.identifiers.filter((key) => !fields[key]) };
}

