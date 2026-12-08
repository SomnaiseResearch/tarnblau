'use client';

import useSWR, { mutate } from 'swr';
import { fetcher } from '@/lib/api';

export interface SessionInfo {
  user: {
    id: string;
    email: string;
    locale: string;
    role: 'user' | 'operator' | 'admin';
    verified: boolean;
    mfa: boolean;
  };
  profile: { status: 'draft' | 'active' | 'paused' | 'revoked'; country: string } | null;
  /** The terms version the person accepted and the current one; they differ after a change of the terms. */
  terms: { accepted: string | null; current: string };
}

export function useSession() {
  return useSWR<SessionInfo>('/api/auth/session', fetcher, { revalidateOnFocus: false, shouldRetryOnError: false });
}

/**
 * Drops all cached API responses from SWR without revalidating them. Called on sign-out, session expiry and account
 * deletion so neither stale session data (causing a redirect loop) nor personal data stays in memory.
 */
export async function clearAccountCache() {
  await mutate(() => true, undefined, { revalidate: false });
}

export interface Summary {
  profile: { status: string; nextCycleAt: string | null; intervalMonths: number; activatedAt: string | null } | null;
  totals: {
    brokers: number;
    resolved: number;
    inProgress: number;
    handledByTeam: number;
    /** Form or post brokers the person can write to themselves. */
    selfService: number;
    /** Brokers that asked for their form or an original authorisation; only the person can go on. */
    needsYou: number;
    deleted: number;
    noData: number;
    suppressed: number;
    rejected: number;
    unresponsive: number;
  };
  progress: number;
  recent: Array<{
    id: string;
    caseId: string;
    type: string;
    createdAt: string;
    brokerName: string;
    data: Record<string, unknown> | null;
  }>;
  history: Array<{ day: string; type: string; n: number }>;
}

export type SelfServiceReason = 'assisted' | 'form' | 'original' | 'identity' | 'confirmation' | 'outcome';

export interface CaseListItem {
  id: string;
  brokerId: string;
  brokerName: string;
  categories: string[];
  status: string;
  outcome: string | null;
  /**
   * The case waits for the person: the broker accepts only a form or a letter ("assisted"), or it asked for its form
   * or for an authorisation on paper. We file neither yet.
   */
  selfService: SelfServiceReason | null;
  round: number;
  nextActionAt: string | null;
  lastEventAt: string;
}

export interface Identifier {
  id: string;
  kind: 'email' | 'workEmail' | 'phone' | 'address' | 'profileUrl' | 'advertisingId';
  value:
    | string
    | { street: string; postalCode: string; city: string; country: string }
    | { id: string; platform: string };
  verified: boolean;
}

export interface ProfileResponse {
  loginEmail: string;
  usesLoginEmail: boolean;
  profile: {
    country: string;
    california: boolean;
    name: { given: string; family: string; alternates: string[] };
    birthDate: string | null;
    status: 'draft' | 'active' | 'paused' | 'revoked';
    intervalMonths: number;
    includeNewBrokers: boolean;
    optionalKinds: string[];
    thirdCountryConsentAt: string | null;
    /** When the person chose to include credit bureaus; null if not. */
    creditBureausAt: string | null;
    activatedAt: string | null;
    nextCycleAt: string | null;
  } | null;
  identifiers: Identifier[];
  authorization: { id: string; version: string; signedAt: string; documentSha256: string } | null;
  /** The current version of the authorisation text; differs from `authorization.version` after a change. */
  authorizationVersion: string;
}

export function useProfile() {
  return useSWR<ProfileResponse>('/api/profile', fetcher, { revalidateOnFocus: false });
}

export function formatDateTime(value: string | null | undefined, locale: string, withTime = false): string {
  if (!value) return '';
  return new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(new Date(value));
}

export function identifierText(identifier: Identifier): string {
  const value = identifier.value;
  if (typeof value === 'string') return value;
  if ('street' in value) return `${value.street}, ${value.postalCode} ${value.city}`;
  return `${value.id} (${value.platform})`;
}

/** Message key of a timeline event type (next-intl keys cannot contain dots). */
export function eventKey(type: string): string {
  return type.replaceAll('.', '_').replaceAll('-', '_');
}
