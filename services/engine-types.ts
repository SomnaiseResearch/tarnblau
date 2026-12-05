import type { IdentifierField } from '../src/shared/broker-catalog.ts';
export type { Broker, IdentifierField } from '../src/shared/broker-catalog.ts';

export type IdentifierValues = Partial<Record<IdentifierField, string | string[]>>;

export interface AdvertisingId {
  value: string;
  platform: 'ios' | 'android';
}

export interface Profile {
  name: string;
  email: string;
  country: string;
  sample?: boolean;
  workEmail?: boolean;
  address?: string;
  birthDate?: string;
  phone?: string;
  profileUrl?: string;
  linkedEmails?: string[];
  linkedWorkEmails?: string[];
  linkedAddresses?: string[];
  linkedPhones?: string[];
  linkedAdvertisingIds?: AdvertisingId[];
}

export type DeliveryMode = 'live' | 'gmail' | 'test';
export type DeliveryKind = 'initial' | 'followup' | 'recipient-followup';
export type DeliveryStage = 'waiting' | 'leased' | 'done' | 'failed' | 'data_changed' | 'scope_blocked';

export interface CaseRecord {
  id: string;
  space: string;
  broker: string;
  status: string;
  created: string;
  updated: string;
  due: string | null;
}

export interface DeliveryJob {
  id: string;
  case_id: string;
  broker: string;
  space: string;
  mode: DeliveryMode;
  kind: DeliveryKind;
  payload: string;
  status: string;
  stage: DeliveryStage;
  lease: string | null;
  tries: number;
  next_at: number;
  first_attempt: number | null;
}

export interface DeliveryFailure {
  permanent?: boolean;
  dataChanged?: boolean;
  scopeBlocked?: boolean;
  waitForConnection?: boolean;
  retryAfterMs?: number;
}

export interface MailDocument {
  filename: string;
  content: string;
}

export interface MailDraft {
  to: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
  attachments?: MailDocument[];
  identifierKeys?: string[];
  targetedIdentifierKeys?: string[];
  recipientNoticeRequested?: boolean;
}

export interface BrokerEnvelope extends Omit<MailDraft, 'identifierKeys' | 'targetedIdentifierKeys' | 'recipientNoticeRequested'> {
  from: string;
  reply_to?: string;
  tags: { name: string; value: string }[];
}

export interface DeliveryLease {
  id: string;
  lease: string;
}

export interface DeliveryGrant extends DeliveryLease {
  sendBefore: number;
}

export interface DeliveryPermit {
  payload: BrokerEnvelope;
  sendBefore: number;
}

export type DeliveryResult =
  | { outcome: 'accepted'; receipt: string }
  | { outcome: 'throttled'; retryAfterMs: number }
  | { outcome: 'retry' | 'failed' | 'not-started' };
