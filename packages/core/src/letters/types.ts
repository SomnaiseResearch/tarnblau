import type { IdentifierKind } from '@forget-me/catalog';

export const letterLanguages = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl'] as const;
export type LetterLanguage = (typeof letterLanguages)[number];
export type LetterKind = 'request' | 'followup' | 'identity-reply';

/** The operator who files requests on behalf of users, as named in the authorization. */
export interface Agent {
  name: string;
  address: string;
  email: string;
  website?: string;
  /** Legal form, registered office, register entry and directors for business letters, once configured. */
  legalLine?: string;
  /** Public origin of the service; every letter links its privacy notice there. */
  origin?: string;
}

export interface LetterContext {
  reference: string;
  brokerName: string;
  subjectName: string;
  /** Lines with the identifiers this broker may receive, already formatted for display. */
  identifiers: Array<{ kind: IdentifierKind | 'birthDate'; value: string }>;
  agent: Agent;
  /** Date of the original request, for follow-ups. */
  requestDate?: Date;
}

export interface Letter {
  subject: string;
  text: string;
}
