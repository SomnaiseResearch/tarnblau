import type { CaseRecord, DeliveryKind, DeliveryMode, DeliveryStage } from './engine-types.ts';

export type SpaceRow = {
  id: string;
  session_hash: string | null;
  demo: number;
  profile: string | null;
  mandate: number | null;
  paused: number;
  mode: DeliveryMode;
  created: string;
  interval_months: number;
  next_run: string | null;
  auto_expand: number;
};

export type CaseSqlRow = Pick<CaseRecord, keyof CaseRecord>;

export type CaseSummaryRow = Omit<CaseSqlRow, 'space'> & {
  erasureConfirmed: number;
  replyPending: number;
};

export type EventRow = {
  id: number;
  caseId: string | null;
  kind: string;
  detail: string;
  at: string;
};

export type DocumentRow = {
  pdf: string;
};

export type CaseMailRow = {
  payload: string;
  kind: DeliveryKind;
  accepted: number;
  copiesRemovedAt: string | null;
};

export type ExportMailRow = Pick<CaseMailRow, 'payload' | 'kind' | 'copiesRemovedAt'> & {
  id: string;
  case_id: string;
  stage: DeliveryStage;
};

export type ReplySource = 'dashboard' | 'operator' | 'partner' | 'verified_mail';

export interface BrokerReplyInput {
  status?: unknown;
  note?: unknown;
  dueDate?: unknown;
  suppressionScope?: unknown;
  erasureConfirmed?: unknown;
  deliveryId?: unknown;
  recipientReport?: unknown;
}
