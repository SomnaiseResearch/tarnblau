import { isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js/max';

export const phoneInputMaxLength = 80;
const internationalNumber = /^\+[1-9]\d{6,14}$/;

function invalid(message: string): never {
  throw Object.assign(new Error(message), { status: 400 });
}

function phoneCountry(value: unknown) {
  if (typeof value !== 'string') return undefined;
  const region = value.trim().toUpperCase();
  const country = region === 'US-CA' ? 'US' : region;
  return isSupportedCountry(country) ? country : undefined;
}

export function normalizePhone(value: unknown, explicitCountry?: unknown, residence?: unknown) {
  if (typeof value !== 'string' || value.length > phoneInputMaxLength || /[\x00-\x1f\x7f]/.test(value))
    invalid('Gib eine vollständige Telefonnummer ein.');
  const entered = value.trim();
  if (!entered) invalid('Gib eine vollständige Telefonnummer ein.');
  const formerFormat = entered.replace(/[ ()-]/g, '');
  const legacyInternational = internationalNumber.test(formerFormat);
  const international = entered.startsWith('+') || legacyInternational;
  const hasSelection = explicitCountry !== undefined && (typeof explicitCountry !== 'string' || !!explicitCountry.trim());
  const country = international ? undefined : phoneCountry(hasSelection ? explicitCountry : residence);
  if (!international && !country) invalid('Wähle das Land der Telefonnummer oder gib sie mit + und Ländervorwahl ein.');

  const parsed = parsePhoneNumberFromString(legacyInternational && !entered.startsWith('+') ? formerFormat : entered,
    { defaultCountry: country, extract: false });
  if (parsed?.ext || /\bdurchwahl\b/i.test(entered)) invalid('Gib die Telefonnummer ohne Durchwahl ein.');
  if (parsed && internationalNumber.test(parsed.number) &&
      (legacyInternational ? parsed.isValid() : parsed.isPossible())) return parsed.number;

  // Established international inputs remain usable even when the numbering-plan metadata rejects them.
  if (legacyInternational) return formerFormat;
  invalid('Prüfe die Telefonnummer und das gewählte Land. Internationale Nummern beginnen mit + und der Ländervorwahl.');
}

export function samePhoneTarget(stored: string, canonical: string) {
  if (stored === canonical) return true;
  if (!internationalNumber.test(stored)) return false;
  const parsed = parsePhoneNumberFromString(stored, { extract: false });
  return parsed?.isValid() === true && parsed.number === canonical;
}
