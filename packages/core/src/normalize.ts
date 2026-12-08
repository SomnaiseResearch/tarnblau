import type { Broker, Country } from '@tarnblau/catalog';
import { type CountryCode, parsePhoneNumberFromString } from 'libphonenumber-js';

/** Canonical forms used for blind indexes and duplicate detection. */

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,63}$/;

/** Lower-cases and trims an e-mail address; returns null when it is not plausible. */
export function normalizeEmail(input: string): string | null {
  const value = input.normalize('NFKC').trim().toLowerCase();
  if (value.length > 254 || !EMAIL.test(value) || value.includes('..')) return null;
  return value;
}

/** The domain part of an e-mail address. */
export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1).toLowerCase();
}

/** A host name in lower-case ASCII (punycode) without trailing dots, or null if it is not a dotted host name. */
function asciiHost(value: string): string | null {
  let end = value.length;
  while (end > 0 && value[end - 1] === '.') end--;
  const trimmed = value.slice(0, end).trim();
  if (!trimmed || /[\s/:@?#]/.test(trimmed)) return null;
  try {
    const host = new URL(`http://${trimmed}`).hostname;
    return host.includes('.') ? host : null;
  } catch {
    return null;
  }
}

const STRIPPABLE_SUBDOMAINS = new Set([
  'www',
  'site',
  'portal',
  'de',
  'en',
  'fr',
  'es',
  'it',
  'nl',
  'pl',
  'eu',
  'uk',
  'us',
  'app',
  'privacy',
]);

const TWO_LABEL_PUBLIC_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.au',
  'net.au',
  'org.au',
  'com.pl',
  'net.pl',
  'org.pl',
  'com.br',
  'co.nz',
  'co.za',
  'or.at',
  'co.at',
  'com.es',
  'co.jp',
  'ne.jp',
  'com.mx',
  'com.tr',
  'com.cn',
  'com.hk',
  'com.sg',
  'co.in',
]);

/**
 * Expands a broker host name by stripping common single-label web/country prefixes (such as `www.` or `de.`) when the
 * remainder still has at least two labels and is not a two-label public suffix.
 */
export function knownHostDomains(hostname: string): string[] {
  const host = asciiHost(hostname);
  if (!host) return [];
  const labels = host.split('.');
  if (labels.length >= 3 && STRIPPABLE_SUBDOMAINS.has(labels[0]!)) {
    const parent = labels.slice(1).join('.');
    if (labels.length > 3 || !TWO_LABEL_PUBLIC_SUFFIXES.has(parent)) {
      return [host, parent];
    }
  }
  return [host];
}

/**
 * Whether a sender address belongs to one of a broker's domains: the same domain or a subdomain of it. Only known
 * domains are compared, never public suffixes, so `evil-broker.example` does not match `broker.example`.
 */
export function senderMatchesDomains(sender: string | null | undefined, domains: readonly (string | null)[]): boolean {
  const at = sender?.lastIndexOf('@') ?? -1;
  const host = sender && at > 0 ? asciiHost(sender.slice(at + 1)) : null;
  if (!host) return false;
  return domains.some((domain) => {
    const known = domain ? asciiHost(domain.startsWith('www.') ? domain.slice(4) : domain) : null;
    return !!known && (host === known || host.endsWith(`.${known}`));
  });
}

/**
 * Curated SaaS privacy-portal and enterprise ticketing domains widely used by data brokers to answer DSAR requests.
 * Only ever trusted when DMARC explicitly passes (`dmarc=pass`) and the reply matches our per-message reply token or
 * thread header, and never permitted to trigger outbound PII disclosure or redirects.
 */
export const TRUSTED_PRIVACY_PLATFORM_DOMAINS = [
  'onetrust.com',
  'trustarc.com',
  'transcend.io',
  'osano.com',
  'ketch.com',
  'dataguard.de',
  'heydata.eu',
  'usercentrics.com',
  'didomi.io',
  'zendesk.com',
  'freshdesk.com',
  'salesforce.com',
  'servicenow.com',
  'helpscout.net',
  'intercom-mail.com',
  'zohodesk.com',
  'zohodesk.eu',
] as const;

export function isTrustedPrivacyPlatform(sender: string | null | undefined): boolean {
  return senderMatchesDomains(sender, TRUSTED_PRIVACY_PLATFORM_DOMAINS);
}

/** Parses a phone number into E.164 using the residence country as default region. */
export function normalizePhone(input: string, country: Country): string | null {
  const region = country.length === 2 ? (country as CountryCode) : undefined;
  const phone = parsePhoneNumberFromString(input.trim(), region);
  return phone?.isValid() ? phone.number : null;
}

export interface PostalAddress {
  street: string;
  postalCode: string;
  city: string;
  country: Country;
}

/** One-line canonical form of an address for indexing (not for display). */
export function addressKey(address: PostalAddress): string {
  const clean = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  return [address.street, address.postalCode, address.city, address.country].map(clean).join('|');
}

/** Display form of an address for letters. */
export function formatAddress(address: PostalAddress): string {
  return `${address.street.trim()}, ${address.postalCode.trim()} ${address.city.trim()}, ${address.country}`;
}

/** Accepts only http(s) URLs without credentials. */
export function normalizeProfileUrl(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

const AD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mobile advertising IDs (IDFA, GAID) are UUIDs; the all-zero ID means tracking is disabled. */
export function normalizeAdvertisingId(input: string): string | null {
  const value = input.trim().toLowerCase();
  if (!AD_ID.test(value) || /^[0-]+$/.test(value)) return null;
  return value;
}

/** Collapses whitespace in a person's name and limits its length. */
export function normalizeName(input: string): string | null {
  const value = input.normalize('NFKC').replace(/\s+/g, ' ').trim();
  return value.length >= 1 && value.length <= 120 ? value : null;
}

/**
 * Domains a genuine reply from a broker may arrive from: its website (including a safely stripped parent domain for
 * common web/country prefixes), its privacy mailbox, the catalog's `replyDomains`, domains an operator confirmed for
 * it (`trusted`), and every domain a letter of this request went to.
 */
export function brokerDomains(
  broker: Broker | undefined,
  sent: ReadonlyArray<{ recipientDomain: string | null }>,
  trusted: readonly string[] = [],
): string[] {
  const domains = new Set<string>();
  for (const row of sent) {
    if (row.recipientDomain) domains.add(row.recipientDomain.toLowerCase());
  }
  if (broker) {
    for (const host of knownHostDomains(new URL(broker.website).hostname)) domains.add(host);
    if (broker.removal.email) domains.add(emailDomain(broker.removal.email));
    for (const extra of [...(broker.removal.replyDomains ?? []), ...trusted]) {
      for (const host of knownHostDomains(extra)) domains.add(host);
    }
  }
  return [...domains];
}

/** Mailbox providers anyone can sign up with: never a broker's own reply domain. */
const SHARED_MAIL_DOMAINS = new Set([
  'aol.com',
  'aol.de',
  'fastmail.com',
  'freenet.de',
  'gmail.com',
  'gmx.at',
  'gmx.ch',
  'gmx.com',
  'gmx.de',
  'gmx.net',
  'googlemail.com',
  'hey.com',
  'hotmail.com',
  'hotmail.de',
  'icloud.com',
  'live.com',
  'live.de',
  'mac.com',
  'mail.com',
  'mail.ru',
  'mailbox.org',
  'me.com',
  'msn.com',
  'outlook.com',
  'outlook.de',
  'pm.me',
  'posteo.de',
  'posteo.net',
  'proton.me',
  'protonmail.com',
  't-online.de',
  'tuta.io',
  'tutanota.com',
  'tutanota.de',
  'web.de',
  'yahoo.com',
  'yahoo.de',
  'yandex.com',
  'yandex.ru',
  'ymail.com',
  'zoho.com',
]);

export function isSharedMailDomain(domain: string): boolean {
  return SHARED_MAIL_DOMAINS.has(domain.trim().toLowerCase());
}
