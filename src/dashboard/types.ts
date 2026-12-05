import type { TemplateResult } from 'lit';
import type { Broker as CatalogBroker } from '../shared/broker-catalog.ts';
import type { DashboardEvent, EventSync } from '../shared/event-sync.ts';
export type { DashboardEvent } from '../shared/event-sync.ts';

export interface FamilyState {
  role: 'manager' | 'member' | 'applicant' | null;
  summaryShared: boolean;
  members: FamilyMember[];
  invites: FamilyInvitationCard[];
  expiresAt?: number;
}

export interface ProtectionSummary {
  active: boolean;
  open: number;
  completed: number;
}

export interface FamilyMember {
  id: string;
  email: string;
  summary: ProtectionSummary | null;
}

export type FamilyInvitationCard = { id: string; expiresAt: number } & (
  | { requested: true; requestEmail: string; requestedAt: number }
  | { requested?: false }
);

export interface FamilyInvitation {
  id: string;
  expiresAt: number;
  token: string;
}

export type ProfileDataKind = 'address' | 'advertisingId' | 'email' | 'phone';

export type ProfileItem = {
  id: string;
  value: string;
  professional?: boolean;
} & (
  | { kind: 'advertisingId'; platform: 'ios' | 'android' }
  | { kind: Exclude<ProfileDataKind, 'advertisingId'> }
);

export interface ProfileDataState {
  items?: ProfileItem[];
  primaryEmail?: string;
  emailVerificationAvailable?: boolean;
  verification?: { email: string; expiresAt: number; canResend: boolean } | null;
}

export type Broker = Pick<CatalogBroker,
  'id' | 'name' | 'category' | 'route' | 'dispatch' | 'regions' | 'identifiers' | 'notes' | 'agentPolicy' | 'removalScope'
>;
export type BrokerRoute = Broker['route'];

export interface CatalogCandidate extends Pick<Broker, 'id' | 'name' | 'category' | 'regions'> {
  curatedId?: string | null;
  reviewStatus?: string;
}

export interface BrokerCatalog { candidates: CatalogCandidate[] }

export interface DashboardCase {
  id: string;
  broker: string;
  created: string;
  updated: string;
  status: string;
  due?: string | null;
  erasureConfirmed?: number | boolean;
  replyPending?: number | boolean;
  partnerPending?: boolean;
}

export interface AuthorizationTerms {
  version: number;
  agent: string;
  paragraphs: string[];
}

type AuthorizationTermsKey = 'test' | 'live' | 'continuing' | 'recipients' | 'continuingRecipients'
  | 'directory' | 'directoryContinuing' | 'directoryRecipients' | 'directoryContinuingRecipients';

export interface AutomaticRoute {
  id: string;
  country: string;
  channel: 'email' | 'drp' | 'office';
  identifiers: string[];
  removalScope?: Broker['removalScope'];
}

export interface PilotPreview {
  country: string;
  validUntil: number;
  brokers: string[];
  drpBrokers?: string[];
  inlineMandateBrokers?: string[];
  reviewedMandateBrokers?: string[];
}

export interface DashboardState {
  account?: { email: string; emailVerified: boolean } | null;
  authorizationTerms: Partial<Record<AuthorizationTermsKey, AuthorizationTerms | null>>;
  automatic: boolean;
  automaticDeliveryUnavailable?: boolean;
  automaticRoutes?: AutomaticRoute[];
  awaitingCoverage?: boolean;
  brokers: Broker[];
  cases: DashboardCase[];
  countries: string[];
  demo: boolean;
  emailVerificationAvailable?: boolean;
  events: DashboardEvent[];
  eventSync?: EventSync;
  family?: FamilyState;
  futureCoverage: boolean | null;
  gmailConnected: boolean;
  intervalMonths: number;
  linkedProfessional?: number;
  mandate: number | null;
  mandateAgentChanged?: boolean;
  mode: 'live' | 'gmail' | 'test';
  nextRun: string | null;
  paused: boolean;
  personalRoutes: Record<string, unknown>;
  pilotAvailable: boolean;
  pilotBrokers: string[];
  pilotCanRenew: boolean;
  pilotValidUntil: number | null;
  production?: boolean;
  profile: { name: string; email: string; country: string; sample?: boolean } | null;
  profileDataAvailable?: boolean;
  readOnlyDemo?: boolean;
  recipientTracking: boolean | null;
  recoveryConfigured: boolean;
  setupRequired?: boolean;
  signatureRequired?: boolean;
  signedAt: string | null;
  states: Record<string, string>;
  workspaceUnavailable?: boolean;
}

export type DashboardStateResponse = Omit<DashboardState, 'brokers'> & { brokers?: Broker[] };

export interface Suppression {
  scope: string;
  confirmedAt: string;
  erasureConfirmed: boolean;
}

export type RecipientReport = { recordedAt: string } & (
  | { kind: 'none' }
  | { kind: 'exception'; reason: string }
  | { kind: 'recipients'; recipients: Array<{ name: string; status: 'notified' | 'named' }> }
);

export interface RecipientRound {
  current: boolean;
  requestStatus: 'voluntary' | 'sent' | 'prepared' | 'held';
  deliveredAt: string | null;
  followupStatus: 'sent' | 'prepared' | null;
  reports: RecipientReport[];
}

export interface IdentifierCoverage {
  field: string;
  value: string;
  result: string | null;
  requestOpen: boolean;
  history?: IdentifierOutcome[];
}

export interface IdentifierOutcome {
  status: string;
  at: string | null;
  eventId: number | null;
}

export interface CaseDetail {
  message: { to: string; subject: string; text: string } | null;
  broker: Broker;
  currentCase?: Pick<DashboardCase, 'status' | 'due' | 'updated' | 'replyPending'>;
  suppression: Suppression | null;
  copiesRemovedAt?: string | null;
  previousSuppressions?: Suppression[];
  recipientHistory?: RecipientRound[];
  identifierCoverage?: IdentifierCoverage[];
  evidenceEvents?: DashboardEvent[];
}

export type ApiRequest = <Result>(url: string, body?: Readonly<Record<string, unknown>>) => Promise<Result>;
export type Modal = (title: string, content: TemplateResult) => void;

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Die Anfrage ist fehlgeschlagen.';
}
