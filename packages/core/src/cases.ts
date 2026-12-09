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
  | { type: 'send-clarification' }
  | { type: 'file-form' }
  | { type: 'send-followup' }
  | { type: 'notify'; event: 'completed' }
  | { type: 'schedule-next-round'; at: Date }
  | { type: 'schedule-deadline'; at: Date };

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

/** Days after a bounce before the request goes out again, once the broker's address may have been corrected. */
export const BOUNCE_RETRY_DAYS = 14;

export interface ReplyOptions {
  intervalMonths: number;
  /** True when an operator explicitly classified the message, allowing recovery from closed states. */
  fromOperator?: boolean;
  /**
   * The reply could not be trusted: it failed DMARC, or it came from outside the broker's domains without passing
   * DMARC on a reply address or thread only the broker knew. It is kept in the timeline but changes nothing.
   */
  untrusted?: boolean;
  /** Our form robot can file this request on the broker's form right now. */
  formRobot?: boolean;
  /** A clarification letter already went out for this request. */
  clarificationSent?: boolean;
}

/**
 * Applies a classified reply to an open request (or an operator reclassification / late resolution). Every reply leads
 * to an automatic next step: there is no state in which the case waits for the person or for our team. A reply we
 * cannot read with confidence gets one clarification letter; anything else the broker asks for that we cannot do
 * automatically keeps the case running until the deadline, the reminder and, if need be, the next round.
 */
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
  /** The case keeps waiting for the broker until the deadline, optionally with an automatic step first. */
  const keepWaiting = (
    type: string,
    actions: EngineAction[] = [],
    extra: Record<string, string | number | boolean | null> = {},
  ): Transition => {
    const due = dueOrDefault();
    return {
      case: { ...reopenCase, status: 'awaiting-reply', nextActionAt: due },
      request: { ...reopenRequest, status: 'replied', dueAt: due },
      actions: [...actions, { type: 'schedule-deadline', at: due }],
      event: event(type, extra),
    };
  };
  /** The round ends without the result the person wants; the request goes out again at their interval. */
  const nextRoundLater = (type: string, outcome: CaseOutcome): Transition => {
    const next = addMonths(now, options.intervalMonths);
    return {
      case: { status: 'completed', outcome, nextActionAt: next },
      request: { status: 'closed', outcome, closedAt: now },
      actions: [{ type: 'schedule-next-round', at: next }],
      event: event(type),
    };
  };

  if (options.untrusted && !options.fromOperator) {
    return { case: {}, request: {}, actions: [], event: event('reply.unverified') };
  }
  if (label === 'auto-reply') {
    return { case: {}, request: {}, actions: [], event: event('reply.ignored') };
  }
  if (label === 'bounce') {
    // The address did not take the letter. The catalog monitor and the bounce breaker take care of the address; the
    // request goes out again after a while, or with the next planning cycle while the broker is paused.
    const retry = addDays(now, BOUNCE_RETRY_DAYS);
    return {
      case: { ...reopenCase, status: 'awaiting-reply', nextActionAt: retry },
      request: { ...reopenRequest, status: 'failed' },
      actions: [{ type: 'schedule-next-round', at: retry }],
      event: event('request.bounced'),
    };
  }
  if (label === 'unknown' || confidence < AUTOMATIC_CONFIDENCE) {
    // We cannot tell what the broker means: ask once for a clear answer, then wait for the deadline.
    return options.clarificationSent
      ? keepWaiting('reply.noted')
      : keepWaiting('reply.unclear', [{ type: 'send-clarification' }]);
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
    // reminder comes only after that. Where the law sets no extension, we wait 90 days at most.
    const sentAt = current.request.sentAt ?? now;
    const regime = current.request.jurisdiction;
    const extended =
      regime === 'gdpr' || regime === 'uk-gdpr' ? periodEnd(sentAt, { months: 3 }) : periodEnd(sentAt, { days: 90 });
    const due = current.request.dueAt && current.request.dueAt > extended ? current.request.dueAt : extended;
    return {
      case: { ...reopenCase, status: 'awaiting-reply', nextActionAt: due },
      request: { ...reopenRequest, status: 'replied', dueAt: due },
      actions: [{ type: 'schedule-deadline', at: due }],
      event: event('reply.extension'),
    };
  }
  if (label === 'acknowledged') return keepWaiting('reply.acknowledged');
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
    // The broker still wants more than the signed confirmation, such as an identity document, which we never send. A
    // reminder would not change that, so the round ends and the request goes out again at the person's interval.
    return nextRoundLater('reply.identity-insisted', 'rejected');
  }
  // Under the GDPR, UK GDPR and Swiss FADP, data protection law sets no form requirement (Art. 12(2) GDPR). Where our
  // robot can use the broker's form, it files the request there; otherwise we answer once citing the law, and if the
  // broker insists, the deadline and the reminder take their course.
  if (label === 'use-form' || label === 'authorization-original') {
    if (label === 'use-form' && options.formRobot) return keepWaiting('reply.form-robot', [{ type: 'file-form' }]);
    const canPushBack =
      (current.request.jurisdiction === 'gdpr' ||
        current.request.jurisdiction === 'uk-gdpr' ||
        current.request.jurisdiction === 'ch-fadp') &&
      (current.request.formRepliesSent ?? 0) === 0;
    if (canPushBack) {
      return {
        ...keepWaiting('reply.form-pushback', [{ type: 'send-form-pushback' }]),
        request: { ...reopenRequest, status: 'replied', formRepliesSent: 1, dueAt: dueOrDefault() },
      };
    }
    return keepWaiting(label === 'use-form' ? 'reply.form-required' : 'reply.authorization-original');
  }
  // A confirmation link: the broker carries on once it is opened. Until our robot can open such links, the deadline
  // and the reminder take their course.
  if (label === 'confirmation-link') return keepWaiting('reply.confirmation-link');
  // Refused: the timeline shows the broker's answer, and the request goes out again at the person's interval, as every
  // request does (brokers collect data again, and a refusal may not hold for the new data).
  return nextRoundLater('case.rejected', 'rejected');
}

/** Handles a passed deadline: one reminder, then the broker counts as unresponsive and the next round is scheduled. */
export function onDeadline(
  current: { case: CaseSnapshot; request: RequestSnapshot },
  now: Date,
  options: { intervalMonths: number },
): Transition | null {
  const open = ['sent', 'delivered', 'replied', 'overdue'].includes(current.request.status);
  if (!open || !current.request.dueAt || current.request.dueAt.getTime() > now.getTime()) return null;
  // Where the broker answers the person rather than us (requests filed before every step was automatic), we cannot
  // remind the broker in a thread of ours: the round ends and the request goes out again at the person's interval.
  if (current.request.followupsSent === 0 && !answersGoToPerson(current.request)) {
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
    actions: [{ type: 'schedule-next-round', at: next }],
    event: { type: 'case.unresponsive', data: {} },
  };
}

/** Whether the broker answers the person directly, so we see no reply of theirs. */
export function answersGoToPerson(request: Pick<RequestSnapshot, 'submittedBy' | 'repliesTo'>): boolean {
  return request.submittedBy === 'person' || request.repliesTo === 'person';
}

/**
 * Our form robot filed the request on the broker's form. When the page's answer itself confirms the removal
 * (`outcome`), the round is complete; otherwise the deadline runs from now and the broker answers our reply address.
 */
export function onRobotFiled(
  current: { case: CaseSnapshot; request: RequestSnapshot },
  now: Date,
  options: { repliesTo: 'us' | 'person'; outcome?: 'deleted' | 'suppressed' | null; intervalMonths: number },
): Transition {
  const filed = { submittedBy: 'robot' as const, sentAt: now, followupsSent: 0 };
  if (options.outcome) {
    const next = addMonths(now, options.intervalMonths);
    return {
      case: { status: 'completed', outcome: options.outcome, nextActionAt: next },
      request: {
        ...filed,
        status: 'closed',
        dueAt: null,
        repliesTo: options.repliesTo === 'person' ? 'person' : null,
        outcome: options.outcome,
        closedAt: now,
      },
      actions: [
        { type: 'notify', event: 'completed' },
        { type: 'schedule-next-round', at: next },
      ],
      event: { type: 'request.submitted-by-robot', data: { replies: options.repliesTo, outcome: options.outcome } },
    };
  }
  const due = responseDeadline(now, current.request.jurisdiction);
  return {
    case: { status: 'awaiting-reply', outcome: null, nextActionAt: due },
    request: {
      ...filed,
      status: 'sent',
      dueAt: due,
      repliesTo: options.repliesTo === 'person' ? 'person' : null,
      outcome: null,
      closedAt: null,
    },
    actions: [{ type: 'schedule-deadline', at: due }],
    event: { type: 'request.submitted-by-robot', data: { replies: options.repliesTo } },
  };
}
