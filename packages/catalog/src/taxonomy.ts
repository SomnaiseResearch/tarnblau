/** Shared vocabularies of the broker catalog with German and English labels for the web pages. */

export const locales = ['en', 'de'] as const;
export type Locale = (typeof locales)[number];
export type Localized = Record<Locale, string>;

export const categories = [
  'people-search',
  'b2b-contacts',
  'address-trading',
  'marketing-lists',
  'credit-bureau',
  'business-information',
  'company-directory',
  'phone-directory',
  'professional-directory',
  'data-enrichment',
  'ad-tech',
  'background-check',
] as const;
export type Category = (typeof categories)[number];

export const categoryLabels: Record<Category, Localized> = {
  'people-search': { en: 'People search', de: 'Personensuche' },
  'b2b-contacts': { en: 'B2B contact data', de: 'Geschäftskontakte' },
  'address-trading': { en: 'Address trading', de: 'Adresshandel' },
  'marketing-lists': { en: 'Marketing lists', de: 'Werbelisten' },
  'credit-bureau': { en: 'Credit bureaus', de: 'Auskunfteien' },
  'business-information': { en: 'Business information', de: 'Wirtschaftsinformationen' },
  'company-directory': { en: 'Company directories', de: 'Firmenverzeichnisse' },
  'phone-directory': { en: 'Phone directories', de: 'Telefonverzeichnisse' },
  'professional-directory': { en: 'Professional directories', de: 'Berufsverzeichnisse' },
  'data-enrichment': { en: 'Data enrichment', de: 'Datenanreicherung' },
  'ad-tech': { en: 'Advertising data', de: 'Werbedaten' },
  'background-check': { en: 'Background checks', de: 'Hintergrundprüfungen' },
};

export const categoryDescriptions: Record<Category, Localized> = {
  'people-search': {
    en: 'Sites that compile profiles of private individuals from public and commercial sources and let anyone look them up.',
    de: 'Seiten, die Profile von Privatpersonen aus öffentlichen und kommerziellen Quellen zusammenstellen und für alle durchsuchbar machen.',
  },
  'b2b-contacts': {
    en: 'Sales databases with names, job titles, work e-mail addresses and phone numbers of employees.',
    de: 'Vertriebsdatenbanken mit Namen, Positionen, geschäftlichen E-Mail-Adressen und Telefonnummern von Beschäftigten.',
  },
  'address-trading': {
    en: 'Companies that rent or sell postal addresses of consumers for advertising mail and address updates.',
    de: 'Unternehmen, die Postanschriften von Verbraucherinnen und Verbrauchern für Werbebriefe und Adressabgleiche vermieten oder verkaufen.',
  },
  'marketing-lists': {
    en: 'Lists of consumers collected through contests, newsletters and partner offers and rented out for advertising.',
    de: 'Verbraucherlisten aus Gewinnspielen, Newslettern und Partnerangeboten, die für Werbung vermietet werden.',
  },
  'credit-bureau': {
    en: 'Credit reference agencies that score the creditworthiness of people and companies.',
    de: 'Auskunfteien, die die Kreditwürdigkeit von Personen und Unternehmen bewerten.',
  },
  'business-information': {
    en: 'Providers of company profiles that often include the names and roles of directors, owners and staff.',
    de: 'Anbieter von Firmenprofilen, die oft Namen und Rollen von Geschäftsführung, Inhabern und Beschäftigten enthalten.',
  },
  'company-directory': {
    en: 'Business directories that list companies together with contact persons.',
    de: 'Branchenverzeichnisse, die Unternehmen mit Ansprechpersonen auflisten.',
  },
  'phone-directory': {
    en: 'Telephone directories and reverse lookup services for private numbers.',
    de: 'Telefonbücher und Rückwärtssuchen für private Rufnummern.',
  },
  'professional-directory': {
    en: 'Directories of professionals such as doctors, lawyers or tradespeople.',
    de: 'Verzeichnisse von Berufsgruppen wie Ärztinnen, Anwälten oder Handwerksbetrieben.',
  },
  'data-enrichment': {
    en: 'Services that add contact details and attributes to existing customer records.',
    de: 'Dienste, die vorhandene Kundendaten um Kontaktangaben und Merkmale ergänzen.',
  },
  'ad-tech': {
    en: 'Advertising technology and data marketplaces that build profiles from device identifiers and online behaviour.',
    de: 'Werbetechnik und Datenmarktplätze, die Profile aus Geräte-IDs und Onlineverhalten bilden.',
  },
  'background-check': {
    en: 'Services that sell background reports about individuals.',
    de: 'Dienste, die Hintergrundberichte über Personen verkaufen.',
  },
};

export const euCountries = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
] as const;
/** EEA states outside the EU, where the GDPR applies as well. */
export const eeaCountries = ['IS', 'LI', 'NO'] as const;
export const otherCountries = ['GB', 'CH', 'US', 'CA'] as const;
export const residenceCountries = [...euCountries, ...eeaCountries, ...otherCountries] as const;
export type Country = (typeof residenceCountries)[number];

/** Jurisdiction tags used in broker records: `EU` covers the EU and EEA, `US-CA` California only. */
/**
 * Whom a broker's data is about. "consumers": private persons, as customers, residents or device users (people search,
 * address trading, advertising profiles, consumer credit, phone books). "professionals": people only in their working
 * role, as employees, managers, owners or members of a profession (sales contact databases, company information,
 * company registers, professional directories). Such a broker holds nothing about a person as a private individual,
 * so it gets a request only when the person says they have a professional presence.
 */
export const audiences = ['consumers', 'professionals'] as const;
export type Audience = (typeof audiences)[number];

export const audienceLabels: Record<Audience, Localized> = {
  consumers: { en: 'Private persons', de: 'Privatpersonen' },
  professionals: { en: 'People at work', de: 'Berufliche Angaben' },
};

export const jurisdictions = ['EU', ...euCountries, ...eeaCountries, ...otherCountries, 'US-CA'] as const;
export type Jurisdiction = (typeof jurisdictions)[number];

export const countryNames: Record<Country, Localized> = {
  AT: { en: 'Austria', de: 'Österreich' },
  BE: { en: 'Belgium', de: 'Belgien' },
  BG: { en: 'Bulgaria', de: 'Bulgarien' },
  HR: { en: 'Croatia', de: 'Kroatien' },
  CY: { en: 'Cyprus', de: 'Zypern' },
  CZ: { en: 'Czechia', de: 'Tschechien' },
  DK: { en: 'Denmark', de: 'Dänemark' },
  EE: { en: 'Estonia', de: 'Estland' },
  FI: { en: 'Finland', de: 'Finnland' },
  FR: { en: 'France', de: 'Frankreich' },
  DE: { en: 'Germany', de: 'Deutschland' },
  GR: { en: 'Greece', de: 'Griechenland' },
  HU: { en: 'Hungary', de: 'Ungarn' },
  IE: { en: 'Ireland', de: 'Irland' },
  IT: { en: 'Italy', de: 'Italien' },
  LV: { en: 'Latvia', de: 'Lettland' },
  LT: { en: 'Lithuania', de: 'Litauen' },
  LU: { en: 'Luxembourg', de: 'Luxemburg' },
  MT: { en: 'Malta', de: 'Malta' },
  NL: { en: 'Netherlands', de: 'Niederlande' },
  PL: { en: 'Poland', de: 'Polen' },
  PT: { en: 'Portugal', de: 'Portugal' },
  RO: { en: 'Romania', de: 'Rumänien' },
  SK: { en: 'Slovakia', de: 'Slowakei' },
  SI: { en: 'Slovenia', de: 'Slowenien' },
  ES: { en: 'Spain', de: 'Spanien' },
  SE: { en: 'Sweden', de: 'Schweden' },
  IS: { en: 'Iceland', de: 'Island' },
  LI: { en: 'Liechtenstein', de: 'Liechtenstein' },
  NO: { en: 'Norway', de: 'Norwegen' },
  GB: { en: 'United Kingdom', de: 'Vereinigtes Königreich' },
  CH: { en: 'Switzerland', de: 'Schweiz' },
  US: { en: 'United States', de: 'Vereinigte Staaten' },
  CA: { en: 'Canada', de: 'Kanada' },
};

/** URL slugs for country pages. */
export const countrySlugs: Record<Country, Localized> = Object.fromEntries(
  residenceCountries.map((code) => [code, { en: slugify(countryNames[code].en), de: slugify(countryNames[code].de) }]),
) as Record<Country, Localized>;

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export const identifierKinds = [
  'name',
  'email',
  'workEmail',
  'phone',
  'address',
  'birthDate',
  'profileUrl',
  'advertisingId',
] as const;
export type IdentifierKind = (typeof identifierKinds)[number];

export const identifierLabels: Record<IdentifierKind, Localized> = {
  name: { en: 'Full name', de: 'Vollständiger Name' },
  email: { en: 'Private e-mail address', de: 'Private E-Mail-Adresse' },
  workEmail: { en: 'Work e-mail address', de: 'Geschäftliche E-Mail-Adresse' },
  phone: { en: 'Phone number', de: 'Telefonnummer' },
  address: { en: 'Postal address', de: 'Postanschrift' },
  birthDate: { en: 'Date of birth', de: 'Geburtsdatum' },
  profileUrl: { en: 'Link to your listing', de: 'Link zu deinem Eintrag' },
  advertisingId: { en: 'Mobile advertising ID', de: 'Mobile Werbe-ID' },
};

export const dataCategories = [
  'name',
  'email',
  'workEmail',
  'phone',
  'address',
  'birthDate',
  'jobTitle',
  'employer',
  'socialProfiles',
  'photos',
  'relatives',
  'creditData',
  'purchaseData',
  'interests',
  'deviceIds',
  'location',
  'companyRoles',
] as const;
export type DataCategory = (typeof dataCategories)[number];

export const dataCategoryLabels: Record<DataCategory, Localized> = {
  name: { en: 'Name', de: 'Name' },
  email: { en: 'E-mail address', de: 'E-Mail-Adresse' },
  workEmail: { en: 'Work e-mail', de: 'Geschäftliche E-Mail' },
  phone: { en: 'Phone number', de: 'Telefonnummer' },
  address: { en: 'Postal address', de: 'Anschrift' },
  birthDate: { en: 'Date of birth', de: 'Geburtsdatum' },
  jobTitle: { en: 'Job title', de: 'Position' },
  employer: { en: 'Employer', de: 'Arbeitgeber' },
  socialProfiles: { en: 'Social profiles', de: 'Social-Media-Profile' },
  photos: { en: 'Photos', de: 'Fotos' },
  relatives: { en: 'Relatives', de: 'Angehörige' },
  creditData: { en: 'Credit data', de: 'Bonitätsdaten' },
  purchaseData: { en: 'Purchase data', de: 'Kaufdaten' },
  interests: { en: 'Interests', de: 'Interessen' },
  deviceIds: { en: 'Device identifiers', de: 'Geräte-IDs' },
  location: { en: 'Location', de: 'Standort' },
  companyRoles: { en: 'Company roles', de: 'Funktionen in Unternehmen' },
};
