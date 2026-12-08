import type { ProfileDetailKind } from './classifier.ts';
import type { Letter, LetterContext, LetterKind } from './letters/types.ts';
import { formatAddress, senderMatchesDomains } from './normalize.ts';
import type { Subject, SubjectIdentifier } from './planning.ts';

export interface OutboundGuardInput {
  kind: Exclude<LetterKind, 'request'> | 'redirect';
  recipientEmail: string;
  allowedDomains: readonly string[];
  reference: string;
  letter: Pick<Letter, 'subject' | 'text'>;
  subject: Pick<Subject, 'birthDate' | 'identifiers'>;
  /** Identifiers included in this composed outbound letter. */
  includedIdentifiers: LetterContext['identifiers'];
  /** Allowed profile detail kinds for this letter (exact requested kinds for info-reply, already-sent kinds for clarification). */
  allowedDetailKinds?: ReadonlySet<ProfileDetailKind>;
  /** Already-disclosed identifier IDs (for clarification-reply zero-new-PII verification). */
  alreadyDisclosedIds?: ReadonlySet<string>;
}

export interface OutboundGuardResult {
  ok: boolean;
  reasons: string[];
}

function identifierRawValue(identifier: SubjectIdentifier): string {
  switch (identifier.kind) {
    case 'address':
      return formatAddress(identifier.value);
    case 'advertisingId':
      return identifier.value.id;
    default:
      return identifier.value;
  }
}

/**
 * Wall 3 deterministic outbound validator run right before queueing any automated follow-up or redirect.
 * Guarantees data minimisation (never discloses unrequested or unverified user details), verifies recipient domain
 * ownership and ensures the case reference is always preserved.
 */
export function validateOutboundLetter(input: OutboundGuardInput): OutboundGuardResult {
  const reasons: string[] = [];
  if (!input.allowedDomains.length || !senderMatchesDomains(input.recipientEmail, input.allowedDomains)) {
    reasons.push('recipient-domain-mismatch');
  }
  if (!input.letter.subject.includes(input.reference) || !input.letter.text.includes(input.reference)) {
    reasons.push('missing-reference');
  }
  if (!input.letter.text.trim() || !input.letter.subject.trim()) {
    reasons.push('empty-letter');
  }

  if (input.kind === 'info-reply') {
    const allowed = input.allowedDetailKinds ?? new Set<ProfileDetailKind>();
    if (!allowed.size || !input.includedIdentifiers.length) {
      reasons.push('empty-info-reply');
    }
    for (const item of input.includedIdentifiers) {
      if (item.kind === 'otherNames' || !allowed.has(item.kind as ProfileDetailKind)) {
        reasons.push(`unrequested-detail-kind:${item.kind}`);
      }
    }
    // Check that no unrequested user detail values appear anywhere in the outbound body.
    const includedValues = new Set(input.includedIdentifiers.map((i) => i.value.toLowerCase()));
    const bodyLower = input.letter.text.toLowerCase();
    for (const identifier of input.subject.identifiers) {
      if (allowed.has(identifier.kind)) continue;
      const val = identifierRawValue(identifier).trim().toLowerCase();
      if (val.length >= 6 && !includedValues.has(val) && bodyLower.includes(val)) {
        reasons.push(`leaked-unrequested:${identifier.kind}`);
      }
    }
    if (
      input.subject.birthDate &&
      !allowed.has('birthDate') &&
      !includedValues.has(input.subject.birthDate.toLowerCase()) &&
      bodyLower.includes(input.subject.birthDate.toLowerCase())
    ) {
      reasons.push('leaked-unrequested:birthDate');
    }
  }

  if (input.kind === 'clarification-reply') {
    const disclosed = input.alreadyDisclosedIds ?? new Set<string>();
    const allowed = input.allowedDetailKinds ?? new Set<ProfileDetailKind>();
    const includedValues = new Set(input.includedIdentifiers.map((i) => i.value.toLowerCase()));
    const bodyLower = input.letter.text.toLowerCase();
    for (const identifier of input.subject.identifiers) {
      if (disclosed.has(identifier.id)) continue;
      const val = identifierRawValue(identifier).trim().toLowerCase();
      if (val.length >= 6 && !includedValues.has(val) && bodyLower.includes(val)) {
        reasons.push(`leaked-undisclosed:${identifier.kind}`);
      }
    }
    if (
      input.subject.birthDate &&
      !allowed.has('birthDate') &&
      !includedValues.has(input.subject.birthDate.toLowerCase()) &&
      bodyLower.includes(input.subject.birthDate.toLowerCase())
    ) {
      reasons.push('leaked-undisclosed:birthDate');
    }
  }

  return { ok: reasons.length === 0, reasons };
}
