import { createHash } from 'node:crypto';
import { stripQuoted } from './classifier.ts';
import { normalizeEmail, senderMatchesDomains } from './normalize.ts';
import type { Subject } from './planning.ts';

export type RedactionSubject = Pick<Subject, 'name' | 'birthDate' | 'identifiers'>;

export type DetectedLanguage = 'de' | 'en' | 'fr' | 'es' | 'it' | 'nl' | 'pl' | 'other';

export interface RedactedReply {
  /** Quote-stripped, bounded, PII-redacted text ready for model classification. */
  text: string;
  /**
   * Anonymized structural SHA-256 hash of the redacted text with variable tokens (dates, numbers, ticket IDs)
   * collapsed. Carries zero personal data and identifies repeating broker macro templates.
   */
  templateKey: string;
  /** Verified broker-domain emails referenced in the reply, corresponding to [BROKER_EMAIL_1], [BROKER_EMAIL_2]... */
  brokerEmails: string[];
  /** Whether the unredacted reply contained at least one https:// link (needed to validate confirmation-link). */
  hasHttpsLink: boolean;
  /** Coarse language estimate used to route DE/EN vs. other EU languages. */
  language: DetectedLanguage;
  /** Count of redaction substitutions performed. */
  redactions: number;
}

export const MAX_CLASSIFIER_CHARS = 3_000;
export const MAX_PROXY_TEXT_CHARS = 3_500;

const EMAIL_PATTERN = /\b[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,6}\b/gi;
const URL_PATTERN = /\bhttps?:\/\/[^\s<>"]{3,500}/gi;
const REF_PATTERN = /\bTB[\s._-]?[2-9A-HJ-NP-Z]{4}[\s._-]?[2-9A-HJ-NP-Z]{4}\b/gi;
const IBAN_PATTERN = /\b[A-Z]{2}\d{2}(?:[\s-]?[A-Z0-9]{4}){2,7}(?:[\s-]?[A-Z0-9]{1,4})?\b/g;
const CARD_OR_LONG_ID_PATTERN = /\b(?:\d{4}[\s-]){3}\d{3,4}\b|\b\d{13,19}\b/g;
const GENERIC_PHONE_PATTERN = /(?:\+|00)\d{1,3}(?:[\s./-]\(?\d{1,5}\)?){2,5}\b/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceLiteral(input: string, needle: string, replacement: string): { text: string; count: number } {
  const trimmed = needle.trim();
  if (trimmed.length < 2) return { text: input, count: 0 };
  const escaped = escapeRegExp(trimmed).replace(/\s+/g, '[\\s\\u00a0]+');
  const startsWord = /\p{L}|\p{N}/u.test(trimmed[0]!);
  const endsWord = /\p{L}|\p{N}/u.test(trimmed[trimmed.length - 1]!);
  const pattern = new RegExp(
    `${startsWord ? '(?<![\\p{L}\\p{N}])' : ''}${escaped}${endsWord ? '(?![\\p{L}\\p{N}])' : ''}`,
    'giu',
  );
  let count = 0;
  const text = input.replace(pattern, () => {
    count += 1;
    return replacement;
  });
  return { text, count };
}

function birthDateVariants(iso: string): string[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return [iso.trim()];
  const [, year, month, day] = match;
  const d = String(Number(day));
  const m = String(Number(month));
  return [
    `${year}-${month}-${day}`,
    `${day}.${month}.${year}`,
    `${d}.${m}.${year}`,
    `${day}/${month}/${year}`,
    `${d}/${m}/${year}`,
    `${month}/${day}/${year}`,
    `${day}-${month}-${year}`,
  ];
}

function phoneVariants(raw: string): RegExp[] {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 16) return [];
  const candidates = new Set<string>([digits]);
  if (digits.length >= 9 && !digits.startsWith('0')) {
    // Also catch national formatting without country prefix (e.g. +49 151... -> 0151...).
    candidates.add(`0${digits.slice(2)}`);
    candidates.add(digits.slice(2));
  }
  if (digits.startsWith('00') && digits.length >= 10) {
    candidates.add(digits.slice(2));
    candidates.add(`0${digits.slice(4)}`);
  }
  return [...candidates]
    .filter((value) => value.length >= 6)
    .map((value) => {
      const joined = value.split('').join('[\\s./()-]{0,3}');
      return new RegExp(`(?:\\+|00)?(?<![\\d])${joined}(?![\\d])`, 'g');
    });
}

function nameTokens(subject: RedactionSubject): string[] {
  const full = `${subject.name.given} ${subject.name.family}`.trim();
  const reversed = `${subject.name.family}, ${subject.name.given}`.trim();
  const swapped = `${subject.name.family} ${subject.name.given}`.trim();
  const tokens = new Set<string>([full, reversed, swapped, ...subject.name.alternates]);
  // Individual given/family parts of at least 3 chars catch "Sehr geehrter Herr Mustermann" or "Dear Max".
  for (const part of [
    subject.name.given,
    subject.name.family,
    ...subject.name.alternates.flatMap((alt) => alt.split(/\s+/)),
  ]) {
    const clean = part.trim();
    if (clean.length >= 3) tokens.add(clean);
  }
  return [...tokens].filter((t) => t.length >= 2).sort((a, b) => b.length - a.length);
}

/**
 * Coarse, deterministic language detector for routing DE/EN replies to Bienenelfe 1 and other EU languages to a
 * multilingual fallback model on the same endpoint.
 */
export function detectReplyLanguage(text: string): DetectedLanguage {
  const lower = text.toLowerCase();
  const scores: Record<Exclude<DetectedLanguage, 'other'>, number> = {
    de: 0,
    en: 0,
    fr: 0,
    es: 0,
    it: 0,
    nl: 0,
    pl: 0,
  };
  const markers: Record<Exclude<DetectedLanguage, 'other'>, RegExp[]> = {
    de: [
      /\b(sehr|geehrte[rn]?|guten|tag|hallo|frau|herr|ihr[esmn]?|ihre[nrs]?|ihnen|sie|daten|löschung|antrag|anfrage|vielen|dank|freundlichen|grüßen|wir|haben|wurde[n]?|worden|werden|nicht|bitte|dsgvo|und|aus|unser[emns]?|ist|sind|für|mit|über|nach|bestand|profil|vorgang)\b/g,
      /[äöüß]/g,
    ],
    en: [
      /\b(dear|hello|your|data|request|erasure|deletion|thank|please|regards|sincerely|we|have|been|not|gdpr|privacy|confirm|and|from|our|with|for|the|this|that|your|account|profile)\b/g,
    ],
    fr: [
      /\b(bonjour|madame|monsieur|vos|votre|données|suppression|demande|merci|cordialement|nous|avons|été|veuillez|rgpd|confidentialité|dans|nos|notre|pour|avec|plus|fichiers)\b/g,
      /[éèêëàâçùûôî]/g,
    ],
    es: [
      /\b(estimad[oa]|hola|sus|datos|supresión|eliminación|solicitud|gracias|atentamente|hemos|sido|por\s+favor|rgpd|privacidad|nuestra|nuestro|para|con|los|las)\b/g,
      /[ñáéíóú¿¡]/g,
    ],
    it: [
      /\b(gentile|salve|suoi|dati|cancellazione|richiesta|grazie|cordiali|saluti|abbiamo|stato|per\s+favore|riservatezza|nostro|nostra|degli|delle|con)\b/g,
      /[àèéìòù]/g,
    ],
    nl: [
      /\b(geachte|beste|uw|gegevens|verwijdering|verzoek|bedankt|vriendelijke|groet|wij|hebben|zijn|niet|alstublieft|avg|onze|voor|met|het|een)\b/g,
    ],
    pl: [
      /\b(szanown[ya]|witam|państwa|dane|danych|usunięcie|wniosek|dziękujemy|pozdrawiam|zostały|prosimy|rodo|naszej|naszego|oraz|jest|nie)\b/g,
      /[ąćęłńóśźż]/g,
    ],
  };
  for (const [lang, patterns] of Object.entries(markers) as Array<[Exclude<DetectedLanguage, 'other'>, RegExp[]]>) {
    for (const pattern of patterns) {
      const matches = lower.match(pattern);
      if (matches) scores[lang] += matches.length;
    }
  }
  let best: DetectedLanguage = 'other';
  let top = 1;
  for (const [lang, score] of Object.entries(scores) as Array<[Exclude<DetectedLanguage, 'other'>, number]>) {
    if (score > top) {
      top = score;
      best = lang;
    }
  }
  return best;
}

const TEMPLATE_DATE_PATTERN = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\b/g;
const TEMPLATE_TICKET_PATTERN =
  /\b(?:case|ticket|ref|reference|vorgang|aktenzeichen|id)[\s:#-]{1,4}[a-z0-9-]{3,24}\b/gi;
const TEMPLATE_NUMBER_PATTERN = /\b\d{2,}\b/g;

/**
 * Produces an anonymized structural hash for caching repeating broker macros without storing any personal data or
 * reply plaintext. Two replies using the same broker template for different people produce the same hash.
 */
export function templateFingerprint(redactedText: string): string {
  const normalized = redactedText
    .toLowerCase()
    .replace(TEMPLATE_DATE_PATTERN, '[date]')
    .replace(TEMPLATE_TICKET_PATTERN, '[ticket]')
    .replace(TEMPLATE_NUMBER_PATTERN, '[num]')
    .replace(/\[broker_email_\d+\]/g, '[broker_email]')
    .replace(/[^\p{L}\p{N}[\]_ ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return createHash('sha256').update(normalized).digest('hex');
}

/**
 * Deterministically strips our quoted outbound letter and masks all known profile details plus generic PII
 * (references, raw URLs, non-broker e-mails, IBANs, long IDs and phone numbers) before text leaves the engine.
 */
export function redactForClassifier(
  reply: { subject: string; text: string },
  sentText?: string,
  subject?: RedactionSubject | null,
  brokerDomains: readonly string[] = [],
): RedactedReply {
  const strippedBody = stripQuoted(reply.text, sentText);
  const rawCombined = reply.subject.trim() ? `Subject: ${reply.subject.trim()}\n\n${strippedBody}` : strippedBody;
  const bounded = rawCombined.slice(0, MAX_CLASSIFIER_CHARS);
  const hasHttpsLink = /https:\/\/[^\s<>"]{4,500}/i.test(bounded);

  let text = bounded;
  let redactions = 0;

  // 1. Mask exact profile values (longest strings first where relevant).
  if (subject) {
    const urls = subject.identifiers
      .filter(
        (item): item is Extract<Subject['identifiers'][number], { kind: 'profileUrl' }> => item.kind === 'profileUrl',
      )
      .map((item) => item.value)
      .sort((a, b) => b.length - a.length);
    for (const url of urls) {
      const next = replaceLiteral(text, url, '[USER_URL]');
      text = next.text;
      redactions += next.count;
    }

    const adIds = subject.identifiers
      .filter(
        (item): item is Extract<Subject['identifiers'][number], { kind: 'advertisingId' }> =>
          item.kind === 'advertisingId',
      )
      .map((item) => item.value.id)
      .sort((a, b) => b.length - a.length);
    for (const adId of adIds) {
      const next = replaceLiteral(text, adId, '[USER_AD_ID]');
      text = next.text;
      redactions += next.count;
    }

    const emails = subject.identifiers
      .filter(
        (item): item is Extract<Subject['identifiers'][number], { kind: 'email' | 'workEmail' }> =>
          item.kind === 'email' || item.kind === 'workEmail',
      )
      .map((item) => item.value)
      .sort((a, b) => b.length - a.length);
    for (const email of emails) {
      const next = replaceLiteral(text, email, '[USER_EMAIL]');
      text = next.text;
      redactions += next.count;
    }

    const addresses = subject.identifiers
      .filter((item): item is Extract<Subject['identifiers'][number], { kind: 'address' }> => item.kind === 'address')
      .map((item) => item.value);
    for (const address of addresses) {
      const parts = [
        [address.street, `${address.postalCode} ${address.city}`.trim()].filter(Boolean).join(', '),
        [address.street, `${address.postalCode} ${address.city}`.trim()].filter(Boolean).join(' '),
        address.street,
        `${address.postalCode} ${address.city}`.trim(),
      ]
        .map((v) => v.trim())
        .filter((v) => v.length >= 4)
        .sort((a, b) => b.length - a.length);
      for (const part of parts) {
        const next = replaceLiteral(text, part, '[USER_ADDRESS]');
        text = next.text;
        redactions += next.count;
      }
    }

    if (subject.birthDate) {
      for (const variant of birthDateVariants(subject.birthDate)) {
        const next = replaceLiteral(text, variant, '[BIRTH_DATE]');
        text = next.text;
        redactions += next.count;
      }
    }

    const phones = subject.identifiers
      .filter((item): item is Extract<Subject['identifiers'][number], { kind: 'phone' }> => item.kind === 'phone')
      .map((item) => item.value);
    for (const phone of phones) {
      for (const pattern of phoneVariants(phone)) {
        text = text.replace(pattern, () => {
          redactions += 1;
          return '[USER_PHONE]';
        });
      }
    }

    for (const name of nameTokens(subject)) {
      const next = replaceLiteral(text, name, '[PERSON_NAME]');
      text = next.text;
      redactions += next.count;
    }
  }

  // 2. Mask generic personal / sensitive patterns that may appear even when absent from the profile.
  text = text.replace(REF_PATTERN, () => {
    redactions += 1;
    return '[REF]';
  });

  text = text.replace(URL_PATTERN, () => {
    redactions += 1;
    return '[HTTPS_LINK_PRESENT]';
  });

  const brokerEmails: string[] = [];
  const brokerIndex = new Map<string, number>();
  text = text.replace(EMAIL_PATTERN, (matched) => {
    redactions += 1;
    const normalized = normalizeEmail(matched);
    if (normalized && brokerDomains.length && senderMatchesDomains(normalized, brokerDomains)) {
      let index = brokerIndex.get(normalized);
      if (index === undefined) {
        brokerEmails.push(normalized);
        index = brokerEmails.length;
        brokerIndex.set(normalized, index);
      }
      return `[BROKER_EMAIL_${index}]`;
    }
    return '[OTHER_EMAIL]';
  });

  text = text.replace(IBAN_PATTERN, () => {
    redactions += 1;
    return '[SENSITIVE_ID]';
  });

  text = text.replace(CARD_OR_LONG_ID_PATTERN, () => {
    redactions += 1;
    return '[SENSITIVE_ID]';
  });

  text = text.replace(GENERIC_PHONE_PATTERN, () => {
    redactions += 1;
    return '[PHONE_NUMBER]';
  });

  // Collapse mailto: leftovers after email masking.
  text = text.replace(/\bmailto:\s*(\[(?:BROKER_EMAIL_\d+|USER_EMAIL|OTHER_EMAIL)\])/gi, '$1').trim();

  const language = detectReplyLanguage(text);
  const templateKey = templateFingerprint(text);
  return { text, templateKey, brokerEmails, hasHttpsLink, language, redactions };
}

/**
 * Second-wall sanity check run inside the isolated classifier-proxy before any payload leaves the host. Rejects
 * oversized payloads or any unredacted e-mail address, URL, Tarnblau reference or IBAN.
 */
export function findUnredactedPii(text: string): string[] {
  const findings: string[] = [];
  if (text.length > MAX_PROXY_TEXT_CHARS) findings.push('text-too-long');
  if (EMAIL_PATTERN.test(text)) findings.push('raw-email');
  EMAIL_PATTERN.lastIndex = 0;
  if (URL_PATTERN.test(text)) findings.push('raw-url');
  URL_PATTERN.lastIndex = 0;
  if (REF_PATTERN.test(text)) findings.push('raw-reference');
  REF_PATTERN.lastIndex = 0;
  if (IBAN_PATTERN.test(text)) findings.push('raw-iban');
  IBAN_PATTERN.lastIndex = 0;
  return findings;
}
