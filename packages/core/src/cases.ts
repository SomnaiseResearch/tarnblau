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
  formRepliesSent?: number;
  /** Set when the request went out outside our e-mail: filed by the person themselves, our team or our form robot. */
  submittedBy?: 'person' | 'team' | 'robot' | null;
  /** "person" when the broker answers the person directly rather than us. */
  repliesTo?: 'person' | null;
}

export type EngineAction =
  | { type: 'send-identity-reply' }
  | { type: 'send-form-pushback' }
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
  | 'confirmation-link'
  | 'bounced'
  | 'rejected'
  | 'unexpected-sender'
  | 'extension'
  | 'authorization-original';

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

const DAY = 86_400_000;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY);
}

/** Easter Sunday of a year in the Gregorian calendar (anonymous algorithm), as midnight UTC. */
function easterSunday(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day);
}

/** Days after Easter Sunday of Good Friday, Easter Monday, Ascension Day and Whit Monday. */
const EASTER_HOLIDAYS = new Set([-2, 1, 39, 50]);

/**
 * Weekends and the public holidays most EU and EEA countries share: New Year's Day, Good Friday, Easter Monday,
 * 1 May, Ascension Day, Whit Monday and the two Christmas days. Counting a holiday that is a working day somewhere
 * only delays a reminder by a day. A national holiday missing here is covered by the extra working day that
 * `periodEnd` waits.
 */
export function isNonWorkingDay(date: Date): boolean {
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return true;
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  if ((month === 1 && day === 1) || (month === 5 && day === 1) || (month === 12 && (day === 25 || day === 26))) {
    return true;
  }
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), day);
  return EASTER_HOLIDAYS.has(Math.round((midnight - easterSunday(date.getUTCFullYear())) / DAY));
}

/**
 * The moment a period counted from an event has ended for certain, as Regulation (EEC, Euratom) No 1182/71 counts
 * it: the day of the event does not count, the period ends with the last hour of its last day, and a period ending
 * on a weekend or public holiday runs until the end of the next working day (Art. 3(1), (2) and (4)). The holidays
 * that count are those of the state where the broker has to act (Art. 2(1)), and we only know the shared ones, so a
 * national holiday on the last day could carry the period one working day further: we wait for that day as well.
 * We then wait until noon UTC of the following day, when it is over in every time zone of Europe and the Americas,
 * so a reminder never claims a deadline that is still running.
 */
export function periodEnd(start: Date, period: { months: number } | { days: number }): Date {
  const last = 'months' in period ? addMonths(start, period.months) : addDays(start, period.days);
  let day = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate()));
  while (isNonWorkingDay(day)) day = addDays(day, 1);
  day = addDays(day, 1);
  while (isNonWorkingDay(day)) day = addDays(day, 1);
  return new Date(day.getTime() + DAY + 12 * 3_600_000);
}

/**
 * Statutory response deadline from the day the request reached the broker: one month under the GDPR and the UK
 * GDPR, 30 days under the Swiss FADP (the period Art. 25(7) FADP sets for access; our Swiss letters ask for 30 days),
 * 45 days under the CCPA, 30 days otherwise.
 */
export function responseDeadline(receivedAt: Date, jurisdiction: Jurisdiction): Date {
  if (jurisdiction === 'ccpa') return periodEnd(receivedAt, { days: 45 });
  if (jurisdiction === 'ch-fadp' || jurisdiction === 'generic') return periodEnd(receivedAt, { days: 30 });
  return periodEnd(receivedAt, { months: 1 });
}

/** Days after the reminder before a silent broker counts as unresponsive; the reminder asks for 14 days. */
export const REMINDER_GRACE_DAYS = 14;

const SUCCESS = { deleted: 'deleted', 'no-data': 'no-data', suppressed: 'suppressed' } as const;

export interface ReplyOptions {
  intervalMonths: number;
  /** True when an operator explicitly classified the message, allowing recovery from review or closed states. */
  fromOperator?: boolean;
  /** True when automated autopilot reprocessing resolves a message previously waiting in `reply.review`. */
  fromReprocess?: boolean;
  /** Explicit review reason (for example "unexpected-sender" when a reply fails domain or DMARC checks). */
  reviewReason?: ReviewReason;
  /** Latest waiting event when the case is in `action-needed`, allowing confirmation-link completion recovery. */
  waitingEvent?: string | null;
}

/** Applies a classified reply to an open request (or an operator reclassification / late resolution). */
export function onReply(
  current: { case: CaseSnapshot; request: RequestSnapshot },
  classification: Classification,
  now: Date,
  options: ReplyOptions,
): Transition {
  const { label, confidence } = classification;
  const event = (type: string, extra: Record<string, string | number | boolean | null> = {}) => ({
    type,
    data: { label, confidence: Math.round(confidence * 100) / 100, ...extra },
  });
  const dueOrDefault = () =>
    current.request.dueAt ?? responseDeadline(current.request.sentAt ?? now, current.request.jurisdiction);
  const reopenRequest = options.fromOperator ? { outcome: null, closedAt: null } : {};
  const reopenCase = options.fromOperator ? { outcome: null } : {};
  const reviewResume = Boolean(options.fromReprocess) && options.waitingEvent === 'reply.review';

  if (label === 'auto-reply') {
    if (
      (options.fromOperator && (current.case.status === 'action-needed' || current.request.status === 'closed')) ||
      (reviewResume && current.case.status === 'action-needed')
    ) {
      const due = dueOrDefault();
      const requestStatus: RequestStatus =
        current.request.status === 'closed' || current.request.status === 'failed' ? 'sent' : current.request.status;
      return {
        case: { status: 'awaiting-reply', outcome: null, nextActionAt: due },
        request: { status: requestStatus, outcome: null, closedAt: null, dueAt: due },
        actions: [{ type: 'schedule-deadline', at: due }],
        event: event('reply.ignored'),
      };
    }
    return { case: {}, request: {}, actions: [], event: event('reply.ignored') };
  }
  if (label === 'bounce') {
    return {
      case: { ...reopenCase, status: 'action-needed' },
      request: { ...reopenRequest, status: 'failed' },
      actions: [{ type: 'review', reason: 'bounced' }],
      event: event('request.bounced'),
    };
  }
  if (label === 'unknown' || confidence < AUTOMATIC_CONFIDENCE) {
    const reason: ReviewReason = options.reviewReason ?? (label === 'unknown' ? 'unknown-reply' : 'low-confidence');
    return {
      case: { ...reopenCase, status: 'action-needed' },
      request: { ...reopenRequest, status: 'replied' },
      actions: [{ type: 'review', reason }],
      event: event('reply.review', { reason }),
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
      regime === 'gdpr' || regime === 'uk-gdpr'
        ? periodEnd(sentAt, { months: 3 })
        : regime === 'ccpa'
          ? periodEnd(sentAt, { days: 90 })
          : null;
    if (!extended) {
      return {
        case: { ...reopenCase, status: 'action-needed' },
        request: { ...reopenRequest, status: 'replied' },
        actions: [{ type: 'review', reason: 'extension' }],
        event: event('reply.extension'),
      };
    }
    const due = current.request.dueAt && current.request.dueAt > extended ? current.request.dueAt : extended;
    const confirmedResume = options.waitingEvent === 'reply.confirmation-link' || reviewResume;
    if (current.case.status === 'action-needed' && !options.fromOperator && !confirmedResume) {
      return {
        case: {},
        request: { status: 'replied', dueAt: due },
        actions: [],
        event: event('reply.extension'),
      };
    }
    return {
      case: { ...reopenCase, status: 'awaiting-reply', nextActionAt: due },
      request: { ...reopenRequest, status: 'replied', dueAt: due },
      actions: [{ type: 'schedule-deadline', at: due }],
      event: event('reply.extension'),
    };
  }
  if (label === 'acknowledged') {
    // A delayed receipt must not clear an existing action-needed state (such as a form demand or pending review),
    // EXCEPT when the case was waiting on a confirmation link that the user has now clicked: the broker's
    // confirmation/processing receipt restores full autopilot automatically.
    const confirmedResume = options.waitingEvent === 'reply.confirmation-link';
    if (current.case.status === 'action-needed' && !options.fromOperator && !confirmedResume && !reviewResume) {
      return { case: {}, request: {}, actions: [], event: event('reply.acknowledged') };
    }
    const due = confirmedResume
      ? (() => {
          const restarted = responseDeadline(now, current.request.jurisdiction);
          return current.request.dueAt && current.request.dueAt > restarted ? current.request.dueAt : restarted;
        })()
      : dueOrDefault();
    return {
      case: { ...reopenCase, status: 'awaiting-reply', nextActionAt: due },
      request: { ...reopenRequest, status: 'replied', dueAt: due },
      actions: [{ type: 'schedule-deadline', at: due }],
      event: event('reply.acknowledged'),
    };
  }
  if (label === 'identity-required') {
    if (current.request.identityRepliesSent === 0) {
      // A controller that asks for identity information may wait for it (Art. 12(6) GDPR; in the UK the period starts
      // only once it arrives). The period therefore runs again from our answer, and no reminder comes before it ends.
      const restarted = responseDeadline(now, current.request.jurisdiction);
      const due = current.request.dueAt && current.request.dueAt > restarted ? current.request.dueAt : restarted;
      return {
        case: { ...reopenCase, status: 'awaiting-reply', nextActionAt: due },
        request: { ...reopenRequest, status: 'replied', identityRepliesSent: 1, dueAt: due },
        actions: [{ type: 'send-identity-reply' }, { type: 'schedule-deadline', at: due }],
        event: event('reply.identity-requested'),
      };
    }
    return {
      case: { ...reopenCase, status: 'action-needed' },
      request: { ...reopenRequest, status: 'replied' },
      actions: [
        { type: 'review', reason: 'identity-insisted' },
        { type: 'notify', event: 'action-needed' },
      ],
      event: event('reply.identity-insisted'),
    };
  }
  // Under the GDPR, UK GDPR and Swiss FADP, data protection law sets no form requirement (Art. 12(2) GDPR): answer
  // once automatically citing the law and keep the statutory deadline running. If the broker insists (or under CCPA /
  // generic requests where designated methods may apply), escalate so the case stays visible without bothering the user
  // prematurely.
  if (label === 'use-form') {
    const canPushBack =
      (current.request.jurisdiction === 'gdpr' ||
        current.request.jurisdiction === 'uk-gdpr' ||
        current.request.jurisdiction === 'ch-fadp') &&
      (current.request.formRepliesSent ?? 0) === 0;
    if (canPushBack) {
      const due = dueOrDefault();
      return {
        case: { ...reopenCase, status: 'awaiting-reply', nextActionAt: due },
        request: { ...reopenRequest, status: 'replied', formRepliesSent: 1, dueAt: due },
        actions: [{ type: 'send-form-pushback' }, { type: 'schedule-deadline', at: due }],
        event: event('reply.form-pushback'),
      };
    }
    return {
      case: { ...reopenCase, status: 'action-needed' },
      request: { ...reopenRequest, status: 'replied' },
      actions: [
        { type: 'review', reason: 'form-required' },
        { type: 'notify', event: 'action-needed' },
      ],
      event: event('reply.form-required'),
    };
  }
  if (label === 'confirmation-link') {
    return {
      case: { ...reopenCase, status: 'action-needed' },
      request: { ...reopenRequest, status: 'replied' },
      actions: [
        { type: 'review', reason: 'confirmation-link' },
        { type: 'notify', event: 'action-needed' },
      ],
      event: event('reply.confirmation-link'),
    };
  }
  if (label === 'authorization-original') {
    return {
      case: { ...reopenCase, status: 'action-needed' },
      request: { ...reopenRequest, status: 'replied' },
      actions: [
        { type: 'review', reason: 'authorization-original' },
        { type: 'notify', event: 'action-needed' },
      ],
      event: event('reply.authorization-original'),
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
  // The broker answers the person, not us: they filed the request themselves (the broker's form, a letter, their own
  // answer), or our robot filled in their address. Instead of reminding the broker we ask the person how it went.
  if (answersGoToPerson(current.request)) {
    return {
      case: { status: 'action-needed', nextActionAt: null },
      request: { status: 'overdue' },
      actions: [{ type: 'notify', event: 'action-needed' }],
      event: { type: 'request.outcome-asked', data: {} },
    };
  }
  if (current.request.followupsSent === 0) {
    const grace = periodEnd(now, { days: REMINDER_GRACE_DAYS });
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

/** Why a person filed a request themselves; the case page offers it for these waiting reasons. */
export type PersonFiling = 'assisted' | 'form' | 'original' | 'identity' | 'confirmation';

/** What a person can report about a request they filed themselves. */
export const personOutcomes = ['deleted', 'no-data', 'suppressed', 'rejected', 'unresponsive', 'extended'] as const;
export type PersonOutcome = (typeof personOutcomes)[number];

/**
 * The person did what only they could do. After a confirmation link the broker carries on with us, so the deadline
 * restarts and the usual reminder applies. In every other case they filed the request themselves (the broker's form,
 * a letter, their own answer to an identity question), the broker answers them, and the deadline runs from now.
 */
export function onPersonFiled(
  current: { case: CaseSnapshot; request: RequestSnapshot },
  filing: PersonFiling,
  now: Date,
): Transition {
  const due = responseDeadline(now, current.request.jurisdiction);
  if (filing === 'confirmation') {
    return {
      case: { status: 'awaiting-reply', nextActionAt: due },
      request: { status: 'replied', dueAt: due },
      actions: [{ type: 'schedule-deadline', at: due }],
      event: { type: 'request.confirmed-by-person', data: {} },
    };
  }
  return {
    case: { status: 'awaiting-reply', outcome: null, nextActionAt: due },
    request: {
      status: 'sent',
      sentAt: now,
      dueAt: due,
      submittedBy: 'person',
      followupsSent: 0,
      outcome: null,
      closedAt: null,
    },
    actions: [{ type: 'schedule-deadline', at: due }],
    event: { type: 'request.filed-by-person', data: { reason: filing } },
  };
}

/**
 * The longest response period the law allows once a controller extends it, counted from when the request went out:
 * three months under the GDPR and the UK GDPR (Art. 12(3)), 90 days under the CCPA. Other regimes: none.
 */
export function extendedDeadline(request: Pick<RequestSnapshot, 'jurisdiction' | 'sentAt'>): Date | null {
  if (!request.sentAt) return null;
  if (request.jurisdiction === 'gdpr' || request.jurisdiction === 'uk-gdpr') {
    return periodEnd(request.sentAt, { months: 3 });
  }
  if (request.jurisdiction === 'ccpa') return periodEnd(request.sentAt, { days: 90 });
  return null;
}

/**
 * What the person reports about a request they filed themselves: the broker's answer reached them, not us. Returns
 * null when the report does not fit the request: not filed by the person, "no answer" before the deadline, or an
 * extension the law does not allow (or that is already in place).
 */
export function onPersonOutcome(
  current: { case: CaseSnapshot; request: RequestSnapshot },
  outcome: PersonOutcome,
  now: Date,
  options: { intervalMonths: number },
): Transition | null {
  if (!answersGoToPerson(current.request)) return null;
  if (current.case.status !== 'awaiting-reply' && current.case.status !== 'action-needed') return null;
  if (outcome === 'extended') {
    const extended = extendedDeadline(current.request);
    if (!extended || (current.request.dueAt && extended.getTime() <= current.request.dueAt.getTime())) return null;
    return {
      case: { status: 'awaiting-reply', nextActionAt: extended },
      request: { status: 'sent', dueAt: extended },
      actions: [{ type: 'schedule-deadline', at: extended }],
      event: { type: 'request.extended-by-person', data: {} },
    };
  }
  if (outcome === 'unresponsive') {
    if (!current.request.dueAt || current.request.dueAt.getTime() > now.getTime()) return null;
    const next = addMonths(now, options.intervalMonths);
    return {
      case: { status: 'completed', outcome: 'unresponsive', nextActionAt: next },
      request: { status: 'closed', outcome: 'unresponsive', closedAt: now },
      actions: [
        { type: 'notify', event: 'unresponsive' },
        { type: 'schedule-next-round', at: next },
      ],
      event: { type: 'case.unresponsive', data: { by: 'person' } },
    };
  }
  // A refusal is not repeated on its own; the person can start a new round from the case page.
  const next = outcome === 'rejected' ? null : addMonths(now, options.intervalMonths);
  return {
    case: { status: 'completed', outcome, nextActionAt: next },
    request: { status: 'closed', outcome, closedAt: now },
    actions: [
      { type: 'notify', event: 'completed' },
      ...(next ? [{ type: 'schedule-next-round' as const, at: next }] : []),
    ],
    event: { type: 'case.completed', data: { outcome, by: 'person' } },
  };
}

/** Whether the broker answers the person directly, so only they can tell us how the request went. */
export function answersGoToPerson(request: Pick<RequestSnapshot, 'submittedBy' | 'repliesTo'>): boolean {
  return request.submittedBy === 'person' || request.repliesTo === 'person';
}

/**
 * Our form robot filed the request on the broker's form, with the person's approval for this case. The deadline runs
 * from now; the broker answers our reply address, or the person when the form asked for their own.
 */
export function onRobotFiled(
  current: { case: CaseSnapshot; request: RequestSnapshot },
  now: Date,
  repliesTo: 'us' | 'person',
): Transition {
  const due = responseDeadline(now, current.request.jurisdiction);
  return {
    case: { status: 'awaiting-reply', outcome: null, nextActionAt: due },
    request: {
      status: 'sent',
      sentAt: now,
      dueAt: due,
      submittedBy: 'robot',
      repliesTo: repliesTo === 'person' ? 'person' : null,
      followupsSent: 0,
      outcome: null,
      closedAt: null,
    },
    actions: [{ type: 'schedule-deadline', at: due }],
    event: { type: 'request.submitted-by-robot', data: { replies: repliesTo } },
  };
}
