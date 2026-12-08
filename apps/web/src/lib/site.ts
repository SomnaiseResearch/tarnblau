import { catalogStats } from '@tarnblau/catalog';
import pkg from '../../package.json' with { type: 'json' };

const origin = (process.env.TB_PUBLIC_ORIGIN || 'http://localhost:3000').replace(/\/$/, '');

/**
 * Site-wide settings. Brand and origins are fixed at build time (the image build passes them as build arguments);
 * operator details are read at request time. Empty values count as unset.
 */
export const site = {
  brand: process.env.TB_BRAND_NAME || 'Tarnblau',
  origin,
  /** Origin of the app's own host (TB_APP_ORIGIN), or the website's origin when the app runs next to it. */
  appOrigin: (process.env.TB_APP_ORIGIN || origin).replace(/\/$/, ''),
  github: 'https://github.com/SomnaiseResearch/tarnblau',
  organization: 'Somnaise Research',
  license: 'Apache-2.0',
  letterLanguages: 7,
  version: pkg.version,
  /** The commit this build comes from (TB_SOURCE_REVISION at build time), or null when unknown. */
  revision: /^[0-9a-f]{7,40}$/.test(process.env.TB_SOURCE_REVISION ?? '') ? process.env.TB_SOURCE_REVISION! : null,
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
 * Whether anybody may create an account (TB_PUBLIC_SIGNUP). Off in production unless enabled, because filing requests
 * for others may be a legal service under the RDG; the API enforces the same rule.
 */
export function signupOpen(): boolean {
  const value = setting('TB_PUBLIC_SIGNUP');
  return value ? value === '1' : process.env.TB_ENV !== 'production';
}

/** Operator details for the imprint, privacy notice and terms. Unset values are shown as placeholders. */
export function operator() {
  return {
    name: setting('TB_OPERATOR_NAME'),
    address: setting('TB_OPERATOR_ADDRESS'),
    email: setting('TB_OPERATOR_EMAIL'),
    phone: setting('TB_OPERATOR_PHONE'),
    representative: setting('TB_OPERATOR_REPRESENTATIVE'),
    register: setting('TB_OPERATOR_REGISTER'),
    vatId: setting('TB_OPERATOR_VAT_ID'),
    dpo: setting('TB_OPERATOR_DPO'),
    hosting: setting('TB_HOSTING_PROVIDER'),
    mailProvider: setting('TB_MAIL_PROVIDER'),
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
  'operator.name': { env: 'TB_OPERATOR_NAME', required: true },
  'operator.address': { env: 'TB_OPERATOR_ADDRESS', required: true },
  'operator.email': { env: 'TB_OPERATOR_EMAIL', required: true },
  'operator.phone': { env: 'TB_OPERATOR_PHONE', required: true },
  'operator.representative': { env: 'TB_OPERATOR_REPRESENTATIVE' },
  'operator.register': { env: 'TB_OPERATOR_REGISTER' },
  'operator.vatId': { env: 'TB_OPERATOR_VAT_ID' },
  'operator.businessId': { env: 'TB_OPERATOR_BUSINESS_ID' },
  'operator.supervisoryAuthority': { env: 'TB_OPERATOR_SUPERVISORY_AUTHORITY' },
  'operator.profession': { env: 'TB_OPERATOR_PROFESSION' },
  'operator.insurance': { env: 'TB_OPERATOR_INSURANCE' },
  'operator.dpo': { env: 'TB_OPERATOR_DPO' },
  'operator.ukRepresentative': { env: 'TB_OPERATOR_UK_REPRESENTATIVE' },
  'operator.chRepresentative': { env: 'TB_OPERATOR_CH_REPRESENTATIVE' },
  'content.responsibleName': { env: 'TB_CONTENT_RESPONSIBLE_NAME' },
  'content.responsibleAddress': { env: 'TB_CONTENT_RESPONSIBLE_ADDRESS' },
  'hosting.provider': { env: 'TB_HOSTING_PROVIDER', required: true },
  'hosting.location': { env: 'TB_HOSTING_LOCATION', required: true, countries: true },
  'mail.provider': { env: 'TB_MAIL_PROVIDER', required: true },
  'mail.location': { env: 'TB_MAIL_LOCATION', required: true, countries: true },
  'inbound.provider': { env: 'TB_INBOUND_PROVIDER', required: true },
  'inbound.location': { env: 'TB_INBOUND_LOCATION', required: true, countries: true },
  'backup.provider': { env: 'TB_BACKUP_PROVIDER' },
  'backup.location': { env: 'TB_BACKUP_LOCATION', countries: true },
  'ai.provider': { env: 'TB_AI_PROVIDER' },
  'ai.location': { env: 'TB_AI_LOCATION', countries: true },
  'payment.provider': { env: 'TB_PAYMENT_PROVIDER' },
  'providers.transferBasis': { env: 'TB_TRANSFER_BASIS' },
  'authority.name': { env: 'TB_AUTHORITY_NAME', required: true },
  'authority.address': { env: 'TB_AUTHORITY_ADDRESS', required: true },
  'authority.website': { env: 'TB_AUTHORITY_WEBSITE', required: true },
  'retention.mailProviderDays': { env: 'TB_RETENTION_MAIL_PROVIDER_DAYS', required: true },
  'retention.securityLogMonths': { env: 'TB_RETENTION_SECURITY_LOG_MONTHS' },
  'retention.serverLogDays': { env: 'TB_RETENTION_SERVER_LOG_DAYS', required: true },
  'retention.accessLogDays': { env: 'TB_RETENTION_ACCESS_LOG_DAYS', required: true },
  'retention.supportMonths': { env: 'TB_RETENTION_SUPPORT_MONTHS', required: true },
  'retention.backupDays': { env: 'TB_RETENTION_BACKUP_DAYS', required: true },
  'retention.keyBackupDays': { env: 'TB_RETENTION_KEY_BACKUP_DAYS', required: true },
  'vsbg.name': { env: 'TB_VSBG_NAME' },
  'vsbg.address': { env: 'TB_VSBG_ADDRESS' },
  'vsbg.website': { env: 'TB_VSBG_WEBSITE' },
};

/** Sections a legal text shows only when a feature is on (`<!-- if billing -->`). None of them is built yet. */
export const LEGAL_FLAGS = [
  'billing',
  'assisted.filing',
  'drop',
  'vsbg.willing',
  'vsbg.notWilling',
  'bfsg.exempt',
  'retention.mailProviderForDays',
  'retention.mailProviderWhileDomain',
  'ai.enabled',
  'ai.disabled',
  'ai.unclearOnly',
  'ai.allReplies',
  'robot.filing',
  'robot.none',
] as const;

/** The security log period the engine applies (TB_RETENTION_SECURITY_LOG_MONTHS), shown in the privacy notice. */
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
  const vsbg = setting('TB_VSBG');
  if (vsbg === 'willing') flags.add('vsbg.willing');
  if (vsbg === 'not-willing') flags.add('vsbg.notWilling');
  // The operator is a micro-enterprise in the sense of section 2 no. 17 BFSG and so exempt for services.
  if (setting('TB_BFSG_EXEMPT') === '1') flags.add('bfsg.exempt');
  // Some mail providers keep delivery records for as long as the sending domain is set up with them
  // (TB_RETENTION_MAIL_PROVIDER_DAYS=domain) rather than for a number of days.
  if (setting('TB_RETENTION_MAIL_PROVIDER_DAYS') === 'domain') {
    values['retention.mailProviderDays'] = null;
    flags.add('retention.mailProviderWhileDomain');
  } else flags.add('retention.mailProviderForDays');
  if (values['ai.provider']) {
    flags.add('ai.enabled');
    // TB_LLM_SCOPE=all: the model reads every reply, not only those the rules cannot place.
    flags.add(setting('TB_LLM_SCOPE') === 'all' ? 'ai.allReplies' : 'ai.unclearOnly');
  } else flags.add('ai.disabled');
  // TB_ROBOT_URL: this instance runs the form robot (Compose profile "robot").
  flags.add(setting('TB_ROBOT_URL') ? 'robot.filing' : 'robot.none');
  return { values, flags };
}

/**
 * Settings production cannot run without: the legal texts would otherwise go live with gaps. Legal entities also
 * need their representatives and register entry; TB_OPERATOR_LEGAL_FORM says which kind of operator this is.
 */
export function missingLegalSettings(): string[] {
  const missing = Object.values(LEGAL_SETTINGS)
    .filter((entry) => entry.required && !setting(entry.env))
    .map((entry) => entry.env);
  const form = setting('TB_OPERATOR_LEGAL_FORM');
  if (!form) missing.push('TB_OPERATOR_LEGAL_FORM');
  else if (form !== 'natural-person') {
    if (!setting('TB_OPERATOR_REPRESENTATIVE')) missing.push('TB_OPERATOR_REPRESENTATIVE');
    if (!setting('TB_OPERATOR_REGISTER')) missing.push('TB_OPERATOR_REGISTER');
  }
  const vsbg = setting('TB_VSBG');
  if (vsbg !== 'willing' && vsbg !== 'not-willing') missing.push('TB_VSBG');
  if (vsbg === 'willing') {
    if (!setting('TB_VSBG_ADDRESS')) missing.push('TB_VSBG_ADDRESS');
    if (!setting('TB_VSBG_WEBSITE')) missing.push('TB_VSBG_WEBSITE');
  }
  return [...new Set(missing)];
}
