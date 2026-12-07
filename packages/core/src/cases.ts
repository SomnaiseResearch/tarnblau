import type { Classification } from './classifier.ts';
import { AUTOMATIC_CONFIDENCE } from './classifier.ts';
import type { Jurisdiction } from './planning.ts';

/**
 * Pure state transitions of a removal case. The engine loads the current state, calls these functions and persists
 * the result together with the listed actions in one transaction.
 */

export type CaseStatus = 'queued' | 'sent' | 'awaiting-reply' | 'action-needed' | 'completed' | 'failed' | 'cancelled';
export type CaseOutcome = 'deleted' | 'no-data' | 'suppressed' | 'rejected' | 'unresponsive' | 'unsupported';
export type RequestStatus = 'draft' | 'queued' | 'sent' | 'delivered' | 'replied' | 'overdue' | 'closed' | 'failed';

export interface CaseSnapshot {
  status: CaseStatus;
  outcome: CaseOutcome | null;
  round: number;
}

export interface RequestSnapshot {
  status: RequestStatus;
  jurisdiction: Jurisdiction;
  sentAt: Date | null;
  dueAt: Date | null;
  followupsSent: number;
  identityRepliesSent: number;
}

export type EngineAction =
  | { type: 'send-identity-reply' }
  | { type: 'send-followup' }
  | { type: 'review'; reason: ReviewReason }
  | { type: 'notify'; event: 'completed' | 'action-needed' | 'unresponsive' }
  | { type: 'schedule-next-round'; at: Date }
  | { type: 'schedule-deadline'; at: Date };

export type ReviewReason =
  | 'unknown-reply'
  | 'low-confidence'
  | 'identity-insisted'
  | 'form-required'
  | 'bounced'
  | 'rejected'
  | 'unexpected-sender'
  | 'extension';

export interface Transition {
  case: Partial<CaseSnapshot> & { nextActionAt?: Date | null };
  request: Partial<RequestSnapshot> & { status?: RequestStatus; outcome?: CaseOutcome | null; closedAt?: Date | null };
  actions: EngineAction[];
  /** Timeline entry for the person's dashboard; contains no personal data. */
  event: { type: string; data: Record<string, string | number | boolean | null> };
}

/** Adds calendar months; if the day does not exist in the target month, the period ends on its last day. */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const last = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, last));
  return result;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

/**
 * Statutory response deadline from the day the request reached the broker: one month under the GDPR, the UK GDPR
 * and (by analogy to the access right) the Swiss FADP, 45 days under the CCPA, 30 days otherwise.
 */
export function responseDeadline(receivedAt: Date, jurisdiction: Jurisdiction): Date {
  if (jurisdiction === 'ccpa') return addDays(receivedAt, 45);
  if (jurisdiction === 'generic') return addDays(receivedAt, 30);
  return addMonths(receivedAt, 1);
}

/** Days after the reminder before a silent broker counts as unresponsive. */
export const REMINDER_GRACE_DAYS = 14;

const SUCCESS = { deleted: 'deleted', 'no-data': 'no-data', suppressed: 'suppressed' } as const;

/** Applies a classified reply to an open request. */
export function onReply(
  current: { case: CaseSnapshot; request: RequestSnapshot },
  classification: Classification,
  now: Date,
  options: { intervalMonths: number },
): Transition {
  const { label, confidence } = classification;
  const event = (type: string, extra: Record<string, string | number | boolean | null> = {}) => ({
    type,
    data: { label, confidence: Math.round(confidence * 100) / 100, ...extra },
  });

  if (label === 'auto-reply') {
    return { case: {}, request: {}, actions: [], event: event('reply.ignored') };
  }
  if (label === 'bounce') {
    return {
      case: { status: 'action-needed' },
      request: { status: 'failed' },
      actions: [{ type: 'review', reason: 'bounced' }],
      event: event('request.bounced'),
    };
  }
  if (label === 'unknown' || confidence < AUTOMATIC_CONFIDENCE) {
    return {
      case: { status: 'action-needed' },
      request: { status: 'replied' },
      actions: [{ type: 'review', reason: label === 'unknown' ? 'unknown-reply' : 'low-confidence' }],
      event: event('reply.review'),
    };
  }
  if (label === 'deleted' || label === 'no-data' || label === 'suppressed') {
    const outcome = SUCCESS[label];
    const next = addMonths(now, options.intervalMonths);
    return {
      case: { status: 'completed', outcome, nextActionAt: next },
      request: { status: 'closed', outcome, closedAt: now },
      actions: [
        { type: 'notify', event: 'completed' },
        { type: 'schedule-next-round', at: next },
      ],
      event: event('case.completed', { outcome }),
    };
  }
  if (label === 'extension') {
    // The deadline moves to the end of the extension the law allows, counted from when the request went out; the
    // reminder comes only after that. Other regimes need an operator to judge the announcement.
    const sentAt = current.request.sentAt ?? now;
    const regime = current.request.jurisdiction;
    const extended =
      regime === 'gdpr' || regime === 'uk-gdpr' ? addMonths(sentAt, 3) : regime === 'ccpa' ? addDays(sentAt, 90) : null;
    if (!extended) {
      return {
        case: { status: 'action-needed' },
        request: { status: 'replied' },
        actions: [{ type: 'review', reason: 'extension' }],
        event: event('reply.extension'),
      };
    }
    const due = current.request.dueAt && current.request.dueAt > extended ? current.request.dueAt : extended;
    return {
      case: { status: 'awaiting-reply', nextActionAt: due },
      request: { status: 'replied', dueAt: due },
      actions: [{ type: 'schedule-deadline', at: due }],
      event: event('reply.extension'),
    };
  }
  if (label === 'acknowledged') {
    const due = current.request.dueAt ?? responseDeadline(current.request.sentAt ?? now, current.request.jurisdiction);
    return {
      case: { status: 'awaiting-reply', nextActionAt: due },
      request: { status: 'replied' },
      actions: [{ type: 'schedule-deadline', at: due }],
      event: event('reply.acknowledged'),
    };
  }
  if (label === 'identity-required') {
    if (current.request.identityRepliesSent === 0) {
      return {
        case: { status: 'awaiting-reply' },
        request: { status: 'replied', identityRepliesSent: 1 },
        actions: [{ type: 'send-identity-reply' }],
        event: event('reply.identity-requested'),
      };
    }
    return {
      case: { status: 'action-needed' },
      request: { status: 'replied' },
      actions: [
        { type: 'review', reason: 'identity-insisted' },
        { type: 'notify', event: 'action-needed' },
      ],
      event: event('reply.identity-insisted'),
    };
  }
  if (label === 'use-form') {
    return {
      case: { status: 'action-needed' },
      request: { status: 'replied' },
      actions: [{ type: 'review', reason: 'form-required' }],
      event: event('reply.form-required'),
    };
  }
  // Refused: shown to the person as it is and not repeated on our own; the person can start it again from the
  // case page (a refusal may rest on a legal ground that a repeat would not change).
  return {
    case: { status: 'completed', outcome: 'rejected', nextActionAt: null },
    request: { status: 'closed', outcome: 'rejected', closedAt: now },
    actions: [
      { type: 'review', reason: 'rejected' },
      { type: 'notify', event: 'completed' },
    ],
    event: event('case.rejected'),
  };
}

/** Handles a passed deadline: one reminder, then the broker counts as unresponsive. */
export function onDeadline(
  current: { case: CaseSnapshot; request: RequestSnapshot },
  now: Date,
  options: { intervalMonths: number },
): Transition | null {
  const open = ['sent', 'delivered', 'replied', 'overdue'].includes(current.request.status);
  if (!open || !current.request.dueAt || current.request.dueAt.getTime() > now.getTime()) return null;
  // While an operator looks at the case (an unclear reply, an identity question), no reminder goes out.
  if (current.case.status === 'action-needed') return null;
  if (current.request.followupsSent === 0) {
    const grace = addDays(now, REMINDER_GRACE_DAYS);
    return {
      case: { status: 'awaiting-reply', nextActionAt: grace },
      request: { status: 'overdue', followupsSent: 1, dueAt: grace },
      actions: [{ type: 'send-followup' }, { type: 'schedule-deadline', at: grace }],
      event: { type: 'request.overdue', data: { reminder: true } },
    };
  }
  const next = addMonths(now, options.intervalMonths);
  return {
    case: { status: 'completed', outcome: 'unresponsive', nextActionAt: next },
    request: { status: 'closed', outcome: 'unresponsive', closedAt: now },
    actions: [
      { type: 'notify', event: 'unresponsive' },
      { type: 'schedule-next-round', at: next },
    ],
    event: { type: 'case.unresponsive', data: {} },
  };
}
