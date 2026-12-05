import type { IdentifierField } from './engine-types.ts';

export type PilotChannel = 'email' | 'office' | 'drp';

interface RouteIdentity {
  id: string;
  fingerprint: string;
}

export interface PolicyRoute extends RouteIdentity {
  channel: PilotChannel;
  identifiers: IdentifierField[];
  inlineMandate?: true;
}

export interface PublishedRoute extends PolicyRoute {
  country: string;
  evidence: string;
  autoSubmit?: 'email';
  phoneEmailEvidence?: string;
  postalAddressEvidence?: string;
  advertisingIdEvidence?: string;
  futureCoverage?: true;
  acceptsServiceReply?: true;
  privateMailScope?: string;
}

export interface AutomaticPolicyDocument {
  agent: string;
  routes: PublishedRoute[];
  /** Older policy documents use the digest of the encrypted document as their revision. */
  revision?: string;
}

export interface AutomaticPolicy extends AutomaticPolicyDocument {
  revision: string;
  validUntil: number;
}

interface ManualRoute extends RouteIdentity {
  channel?: 'drp';
  inlineMandate?: true;
  documentHash?: string | null;
}

interface AutomaticRoute extends RouteIdentity {
  channel: PilotChannel;
  inlineMandate?: true;
  coveredBy?: string;
  privateMailScope?: string;
}

interface ScopeIdentity {
  name: string;
  email: string;
  country: string;
}

export interface ManualScope extends ScopeIdentity {
  automatic?: false;
  validUntil: number;
  routes: ManualRoute[];
}

export interface InvitationScope extends ManualScope {
  reviewedMandates?: Record<string, string>;
  renewSpace?: string;
}

export interface AutomaticScope extends ScopeIdentity {
  automatic: true;
  agent: string;
  routes: AutomaticRoute[];
  coverage?: { authorization: string; excluded: string[] };
}

export interface AutomaticEnrollmentChoice {
  awaitingCoverage: boolean;
  excludedBrokers?: readonly string[];
  presentedRoutes?: unknown;
}

export type PilotScope = ManualScope | AutomaticScope;

export interface PilotAuthorization {
  id: string;
  agent: string;
  coverageCountry?: string;
}

export interface PilotProof {
  broker: string;
  content: string;
}
