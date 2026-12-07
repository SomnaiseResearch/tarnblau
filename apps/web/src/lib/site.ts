import { catalogStats } from '@forget-me/catalog';
import pkg from '../../package.json' with { type: 'json' };

/** Site-wide settings. Brand and origin are fixed at build time; operator details are read at request time. */
export const site = {
  brand: process.env.FM_BRAND_NAME ?? 'Vergissmich',
  origin: (process.env.FM_PUBLIC_ORIGIN ?? 'http://localhost:3000').replace(/\/$/, ''),
  github: 'https://github.com/SomnaiseResearch/forget-me',
  organization: 'Somnaise Research',
  license: 'Apache-2.0',
  letterLanguages: 7,
  version: pkg.version,
  /** The commit this build comes from (FM_SOURCE_REVISION at build time), or null when unknown. */
  revision: /^[0-9a-f]{7,40}$/.test(process.env.FM_SOURCE_REVISION ?? '') ? process.env.FM_SOURCE_REVISION! : null,
} as const;

export function stats() {
  return catalogStats();
}

/** An environment variable, or null when it is unset or empty (Compose passes unset variables as ""). */
function setting(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/**
 * Whether anybody may create an account (FM_PUBLIC_SIGNUP). Off in production unless enabled, because filing requests
 * for others may be a legal service under the RDG; the API enforces the same rule.
 */
export function signupOpen(): boolean {
  const value = setting('FM_PUBLIC_SIGNUP');
  return value ? value === '1' : process.env.FM_ENV !== 'production';
}

/** Operator details for the imprint, privacy notice and terms. Unset values are shown as placeholders. */
export function operator() {
  return {
    name: setting('FM_OPERATOR_NAME'),
    address: setting('FM_OPERATOR_ADDRESS'),
    email: setting('FM_OPERATOR_EMAIL'),
    phone: setting('FM_OPERATOR_PHONE'),
    representative: setting('FM_OPERATOR_REPRESENTATIVE'),
    register: setting('FM_OPERATOR_REGISTER'),
    vatId: setting('FM_OPERATOR_VAT_ID'),
    dpo: setting('FM_OPERATOR_DPO'),
    hosting: setting('FM_HOSTING_PROVIDER'),
    mailProvider: setting('FM_MAIL_PROVIDER'),
  };
}

/** Placeholder of a legal text, the variable it comes from, and whether production needs it. */
interface LegalSetting {
  env: string;
  required?: boolean;
  /** ISO 3166 country codes, shown as country names in the language of the page. */
  countries?: boolean;
}

/**
 * Every `{{placeholder}}` the legal texts may use. Values come from the environment at request time, so one image
 * serves any deployment. `npm run legal:check` fails on placeholders that are not listed here.
 */
export const LEGAL_SETTINGS: Record<string, LegalSetting> = {
  'operator.name': { env: 'FM_OPERATOR_NAME', required: true },
  'operator.address': { env: 'FM_OPERATOR_ADDRESS', required: true },
  'operator.email': { env: 'FM_OPERATOR_EMAIL', required: true },
  'operator.phone': { env: 'FM_OPERATOR_PHONE', required: true },
  'operator.representative': { env: 'FM_OPERATOR_REPRESENTATIVE' },
  'operator.register': { env: 'FM_OPERATOR_REGISTER' },
  'operator.vatId': { env: 'FM_OPERATOR_VAT_ID' },
  'operator.businessId': { env: 'FM_OPERATOR_BUSINESS_ID' },
  'operator.supervisoryAuthority': { env: 'FM_OPERATOR_SUPERVISORY_AUTHORITY' },
  'operator.profession': { env: 'FM_OPERATOR_PROFESSION' },
  'operator.insurance': { env: 'FM_OPERATOR_INSURANCE' },
  'operator.dpo': { env: 'FM_OPERATOR_DPO' },
  'operator.ukRepresentative': { env: 'FM_OPERATOR_UK_REPRESENTATIVE' },
  'operator.chRepresentative': { env: 'FM_OPERATOR_CH_REPRESENTATIVE' },
  'content.responsibleName': { env: 'FM_CONTENT_RESPONSIBLE_NAME' },
  'content.responsibleAddress': { env: 'FM_CONTENT_RESPONSIBLE_ADDRESS' },
  'hosting.provider': { env: 'FM_HOSTING_PROVIDER', required: true },
  'hosting.location': { env: 'FM_HOSTING_LOCATION', required: true, countries: true },
  'mail.provider': { env: 'FM_MAIL_PROVIDER', required: true },
  'mail.location': { env: 'FM_MAIL_LOCATION', required: true, countries: true },
  'inbound.provider': { env: 'FM_INBOUND_PROVIDER', required: true },
  'inbound.location': { env: 'FM_INBOUND_LOCATION', required: true, countries: true },
  'backup.provider': { env: 'FM_BACKUP_PROVIDER' },
  'backup.location': { env: 'FM_BACKUP_LOCATION', countries: true },
  'payment.provider': { env: 'FM_PAYMENT_PROVIDER' },
  'providers.transferBasis': { env: 'FM_TRANSFER_BASIS' },
  'authority.name': { env: 'FM_AUTHORITY_NAME', required: true },
  'authority.address': { env: 'FM_AUTHORITY_ADDRESS', required: true },
  'authority.website': { env: 'FM_AUTHORITY_WEBSITE', required: true },
  'retention.mailProviderDays': { env: 'FM_RETENTION_MAIL_PROVIDER_DAYS', required: true },
  'retention.securityLogMonths': { env: 'FM_RETENTION_SECURITY_LOG_MONTHS' },
  'retention.serverLogDays': { env: 'FM_RETENTION_SERVER_LOG_DAYS', required: true },
  'retention.accessLogDays': { env: 'FM_RETENTION_ACCESS_LOG_DAYS', required: true },
  'retention.supportMonths': { env: 'FM_RETENTION_SUPPORT_MONTHS', required: true },
  'retention.backupDays': { env: 'FM_RETENTION_BACKUP_DAYS', required: true },
  'retention.keyBackupDays': { env: 'FM_RETENTION_KEY_BACKUP_DAYS', required: true },
  'vsbg.name': { env: 'FM_VSBG_NAME' },
  'vsbg.address': { env: 'FM_VSBG_ADDRESS' },
  'vsbg.website': { env: 'FM_VSBG_WEBSITE' },
};

/** Sections a legal text shows only when a feature is on (`<!-- if billing -->`). None of them is built yet. */
export const LEGAL_FLAGS = [
  'billing',
  'assisted.filing',
  'drop',
  'vsbg.willing',
  'vsbg.notWilling',
  'bfsg.exempt',
] as const;

/** The security log period the engine applies (FM_RETENTION_SECURITY_LOG_MONTHS), shown in the privacy notice. */
const DEFAULT_SECURITY_LOG_MONTHS = '12';

function countryList(codes: string, locale: string): string {
  const names = new Intl.DisplayNames([locale], { type: 'region' });
  return codes
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean)
    .map((code) => (/^[A-Z]{2}$/.test(code) ? (names.of(code) ?? code) : code))
    .join(', ');
}

/** Placeholder values and feature flags of the legal texts, in the language of the page. */
export function legalSettings(locale: string): { values: Record<string, string | null>; flags: Set<string> } {
  const values: Record<string, string | null> = {};
  for (const [key, entry] of Object.entries(LEGAL_SETTINGS)) {
    const raw = setting(entry.env);
    values[key] = raw && entry.countries ? countryList(raw, locale) : raw;
  }
  values['retention.securityLogMonths'] ??= DEFAULT_SECURITY_LOG_MONTHS;
  const flags = new Set<string>();
  const vsbg = setting('FM_VSBG');
  if (vsbg === 'willing') flags.add('vsbg.willing');
  if (vsbg === 'not-willing') flags.add('vsbg.notWilling');
  // The operator is a micro-enterprise in the sense of section 2 no. 17 BFSG and so exempt for services.
  if (setting('FM_BFSG_EXEMPT') === '1') flags.add('bfsg.exempt');
  return { values, flags };
}

/**
 * Settings production cannot run without: the legal texts would otherwise go live with gaps. Legal entities also
 * need their representatives and register entry; FM_OPERATOR_LEGAL_FORM says which kind of operator this is.
 */
export function missingLegalSettings(): string[] {
  const missing = Object.values(LEGAL_SETTINGS)
    .filter((entry) => entry.required && !setting(entry.env))
    .map((entry) => entry.env);
  const form = setting('FM_OPERATOR_LEGAL_FORM');
  if (!form) missing.push('FM_OPERATOR_LEGAL_FORM');
  else if (form !== 'natural-person') {
    if (!setting('FM_OPERATOR_REPRESENTATIVE')) missing.push('FM_OPERATOR_REPRESENTATIVE');
    if (!setting('FM_OPERATOR_REGISTER')) missing.push('FM_OPERATOR_REGISTER');
  }
  const vsbg = setting('FM_VSBG');
  if (vsbg !== 'willing' && vsbg !== 'not-willing') missing.push('FM_VSBG');
  if (vsbg === 'willing') {
    if (!setting('FM_VSBG_ADDRESS')) missing.push('FM_VSBG_ADDRESS');
    if (!setting('FM_VSBG_WEBSITE')) missing.push('FM_VSBG_WEBSITE');
  }
  return [...new Set(missing)];
}
