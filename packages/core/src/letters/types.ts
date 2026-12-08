import type { IdentifierKind } from '@tarnblau/catalog';

export const letterLanguages = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl'] as const;
export type LetterLanguage = (typeof letterLanguages)[number];
export type LetterKind =
  | 'request'
  | 'followup'
  | 'identity-reply'
  | 'form-pushback'
  | 'info-reply'
  | 'clarification-reply';

/**
 * The operator of the service that transmits a person's requests in their name and receives the replies for them,
 * as named in the confirmation the person signs.
 */
export interface Agent {
  name: string;
  /** Name of the service as the person knows it, for example "Tarnblau"; the operator's name when not set. */
  brand?: string;
  address: string;
  email: string;
  website?: string;
  /** Legal form, registered office, register entry and directors for business letters, once configured. */
  legalLine?: string;
  /** Register entry (court and number) and the persons representing the operator, as in the imprint. */
  register?: string;
  representative?: string;
  /** Public origin of the service; every letter links its privacy notice there. */
  origin?: string;
}

export interface LetterContext {
  reference: string;
  brokerName: string;
  subjectName: string;
  /** Lines with the identifiers this broker may receive, already formatted for display. */
  identifiers: Array<{ kind: IdentifierKind | 'birthDate' | 'otherNames'; value: string }>;
  agent: Agent;
  /** Date of the original request, for follow-ups. */
  requestDate?: Date;
  /** The person lives in the EU or the EEA: UK and Swiss letters add that the GDPR may bind the broker as well. */
  gdprAlso?: boolean;
  /** When the request of the previous round went out; later rounds refer to it. */
  previousRequestDate?: Date;
}

/**
 * The letter split into its parts, for the HTML rendering. Joining the parts with the plain-text separators gives
 * exactly `Letter.text` (see `letterText`), so both renderings carry the same words.
 */
export type LetterBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: Array<{ marker: string; text: string }> }
  | { kind: 'details'; rows: Array<{ label: string; value: string }> }
  | { kind: 'signature'; closing: string; lines: string[]; contact: string[] };

export interface LetterDocument {
  language: LetterLanguage;
  subject: string;
  /** The subject without the trailing " · {ref}". */
  title: string;
  reference: string;
  blocks: LetterBlock[];
}

export interface Letter {
  subject: string;
  text: string;
  document: LetterDocument;
}
