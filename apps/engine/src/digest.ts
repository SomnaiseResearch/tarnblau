import { caseEvents, type Db, users } from '@tarnblau/db';
import {
  type IconName,
  type MailSettings,
  pageUrl,
  type RenderedMail,
  renderNotice,
  type SiteLocale,
  siteLocale,
} from '@tarnblau/mail';
import { digestUnsubscribeUrl, mailSettings, queueNotification, userEmail } from '@tarnblau/platform';
import { and, eq, gte, isNull, lt, or, sql } from 'drizzle-orm';
import { type EngineContext, messageIdDomain } from './context.ts';

const WEEK_MS = 7 * 86_400_000;

/** What happened since the last summary. Counts only: broker names and replies stay in the dashboard. */
export interface DigestCounts {
  /** Every reply that moved a case: confirmations, refusals, receipts, identity requests, unclear replies. */
  replies: number;
  /** Cases closed as deleted or blocked from further use. Part of `replies` when a broker confirmed it. */
  deleted: number;
  /** Cases closed because the broker holds no data. */
  noData: number;
  sent: number;
  /** Deadlines that passed: a reminder went out, or the broker stayed silent after it. */
  late: number;
  /** Cases our team looks at. */
  team: number;
  /** Cases only the person can take on: the broker asked for its form or for an authorisation on paper. */
  you: number;
}

type Key = keyof DigestCounts;
type Plural = { one: string; other: string };

interface DigestTexts {
  eyebrow: string;
  headline: string;
  /** Short phrases for subject, headline and preview: "3 new replies". */
  phrase: Record<Key, Plural>;
  tile: Record<Key, { label: Plural; detail: string; icon: IconName }>;
  lead: (counts: DigestCounts) => string;
  calm: string;
  /** Replaces `calm` when a case waits for the person. */
  act: Plural;
  button: string;
  privacy: string;
  reason: string;
  action: string;
  subject: (brand: string, phrase: string | null) => string;
  and: string;
  to: string;
}

const pick = (plural: Plural, n: number) => (n === 1 ? plural.one : plural.other).replace('{n}', String(n));

const texts: Record<SiteLocale, DigestTexts> = {
  de: {
    eyebrow: 'Wöchentliche Zusammenfassung',
    headline: 'Deine Woche:',
    phrase: {
      replies: { one: '{n} neue Antwort', other: '{n} neue Antworten' },
      deleted: { one: '{n} Löschung bestätigt', other: '{n} Löschungen bestätigt' },
      noData: { one: '{n} Broker ohne Daten', other: '{n} Broker ohne Daten' },
      sent: { one: '{n} Antrag gesendet', other: '{n} Anträge gesendet' },
      late: { one: '{n} Broker hat die Frist verpasst', other: '{n} Broker haben die Frist verpasst' },
      team: { one: '{n} Fall bei unserem Team', other: '{n} Fälle bei unserem Team' },
      you: { one: '{n} Broker wartet auf dich', other: '{n} Broker warten auf dich' },
    },
    tile: {
      replies: {
        label: { one: 'Antwort', other: 'Antworten' },
        detail: 'Gelesen und für dich sortiert',
        icon: 'reply',
      },
      deleted: {
        label: { one: 'Löschung bestätigt', other: 'Löschungen bestätigt' },
        detail: 'Gelöscht oder für weitere Nutzung gesperrt',
        icon: 'check',
      },
      noData: {
        label: { one: 'Keine Daten gespeichert', other: 'Keine Daten gespeichert' },
        detail: 'Dort gibt es nichts zu löschen',
        icon: 'none',
      },
      sent: {
        label: { one: 'Antrag gesendet', other: 'Anträge gesendet' },
        detail: 'An Broker, die Daten über dich haben könnten',
        icon: 'send',
      },
      late: {
        label: { one: 'Säumiger Broker', other: 'Säumige Broker' },
        detail: 'Wir erinnern den Broker und versuchen es in der nächsten Runde erneut',
        icon: 'clock',
      },
      team: {
        label: { one: 'Bei unserem Team', other: 'Bei unserem Team' },
        detail: 'Unser Team kümmert sich darum',
        icon: 'team',
      },
      you: {
        label: { one: 'Wartet auf dich', other: 'Warten auf dich' },
        detail:
          'Der Broker schickt einen Bestätigungslink oder verlangt sein Formular, einen Identitätsnachweis oder die Vollmacht im Original',
        icon: 'form',
      },
    },
    lead: ({ replies, deleted }) => {
      if (!replies) return 'Hallo, das ist diese Woche passiert.';
      const came =
        replies === 1
          ? 'Hallo, diese Woche ist eine Antwort von einem Broker eingegangen'
          : `Hallo, diese Woche sind ${replies} Antworten von Brokern eingegangen`;
      if (!deleted) return `${came}.`;
      if (replies === 1) return `${came}. Sie bestätigt, dass deine Daten gelöscht oder gesperrt sind.`;
      if (deleted >= replies) return `${came}, und alle bestätigen, dass deine Daten gelöscht oder gesperrt sind.`;
      return `${came}. Davon ${deleted === 1 ? 'bestätigt eine' : `bestätigen ${deleted}`}, dass deine Daten gelöscht oder gesperrt sind.`;
    },
    calm: 'Du musst nichts tun.',
    act: {
      one: 'Ein Broker wartet auf dich. Was du tun kannst, steht im Dashboard.',
      other: '{n} Broker warten auf dich. Was du tun kannst, steht im Dashboard.',
    },
    button: 'Zum Dashboard',
    privacy:
      'Zum Schutz deiner Daten zeigt diese E-Mail nur Zahlen. Die Namen der Broker und ihre Antworten findest du im Dashboard.',
    reason: 'Du bekommst diese Zusammenfassung, weil sie in deinen Einstellungen eingeschaltet ist.',
    action: 'Wöchentliche Zusammenfassung abschalten',
    subject: (brand, phrase) => (phrase ? `Deine Woche bei ${brand}: ${phrase}` : `Deine Woche bei ${brand}`),
    and: 'und',
    to: 'bis',
  },
  en: {
    eyebrow: 'Weekly summary',
    headline: 'Your week:',
    phrase: {
      replies: { one: '{n} new reply', other: '{n} new replies' },
      deleted: { one: '{n} deletion confirmed', other: '{n} deletions confirmed' },
      noData: { one: '{n} broker with no data', other: '{n} brokers with no data' },
      sent: { one: '{n} request sent', other: '{n} requests sent' },
      late: { one: '{n} broker missed the deadline', other: '{n} brokers missed the deadline' },
      team: { one: '{n} case with our team', other: '{n} cases with our team' },
      you: { one: '{n} broker is waiting for you', other: '{n} brokers are waiting for you' },
    },
    tile: {
      replies: { label: { one: 'Reply', other: 'Replies' }, detail: 'Read and sorted for you', icon: 'reply' },
      deleted: {
        label: { one: 'Deletion confirmed', other: 'Deletions confirmed' },
        detail: 'Deleted or blocked from further use',
        icon: 'check',
      },
      noData: {
        label: { one: 'No data held', other: 'No data held' },
        detail: 'Nothing to delete there',
        icon: 'none',
      },
      sent: {
        label: { one: 'Request sent', other: 'Requests sent' },
        detail: 'To brokers that may hold your data',
        icon: 'send',
      },
      late: {
        label: { one: 'Broker past the deadline', other: 'Brokers past the deadline' },
        detail: 'We send a reminder, then try again next round',
        icon: 'clock',
      },
      team: {
        label: { one: 'With our team', other: 'With our team' },
        detail: 'Our team takes it from here',
        icon: 'team',
      },
      you: {
        label: { one: 'Waiting for you', other: 'Waiting for you' },
        detail:
          'The broker sent a confirmation link or asks for its form, proof of identity or the original authorisation',
        icon: 'form',
      },
    },
    lead: ({ replies, deleted }) => {
      if (!replies) return 'Hello, here’s what happened this week.';
      const came =
        replies === 1
          ? 'Hello, one reply from a broker came in this week'
          : `Hello, ${replies} replies from brokers came in this week`;
      if (!deleted) return `${came}.`;
      if (replies === 1) return `${came}, and it confirms that your data is deleted or blocked.`;
      if (deleted >= replies) return `${came}, and all of them confirm that your data is deleted or blocked.`;
      return `${came}, and ${deleted} of them ${deleted === 1 ? 'confirms' : 'confirm'} that your data is deleted or blocked.`;
    },
    calm: 'You don’t need to do anything.',
    act: {
      one: 'One broker is waiting for you. Your dashboard shows what you can do.',
      other: '{n} brokers are waiting for you. Your dashboard shows what you can do.',
    },
    button: 'Open your dashboard',
    privacy: 'For your privacy, this e-mail only shows counts. Broker names and their replies are in your dashboard.',
    reason: 'You’re getting this summary because it’s turned on in your settings.',
    action: 'Turn off the weekly summary',
    subject: (brand, phrase) => (phrase ? `Your week with ${brand}: ${phrase}` : `Your week with ${brand}`),
    and: 'and',
    to: 'to',
  },
};

const ORDER: Key[] = ['you', 'replies', 'deleted', 'noData', 'sent', 'late', 'team'];

/** "30 November to 7 December 2026", "1. bis 7. Dezember 2026": a range without dashes. */
export function digestPeriod(from: Date, to: Date, locale: SiteLocale): string {
  const tag = locale === 'de' ? 'de-DE' : 'en-GB';
  const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(tag, { ...options, timeZone: 'UTC' }).format(date);
  const end = format(to, { day: 'numeric', month: 'long', year: 'numeric' });
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const start =
    sameYear && from.getUTCMonth() === to.getUTCMonth()
      ? `${format(from, { day: 'numeric' })}${locale === 'de' ? '.' : ''}`
      : format(from, sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
  return `${start} ${texts[locale].to} ${end}`;
}

function list(parts: string[], and: string): string {
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} ${and} ${parts.at(-1)}`;
}

/** Renders the weekly summary. Pure, so the preview script and tests can use it without a database. */
export function digestMail(
  counts: DigestCounts,
  locale: string,
  settings: MailSettings,
  period: { from: Date; to: Date },
  unsubscribeUrl?: string,
): RenderedMail {
  const lang = siteLocale(locale);
  const t = texts[lang];
  const present = ORDER.filter((key) => counts[key] > 0);
  const top = present[0];
  const phrase = top ? pick(t.phrase[top], counts[top]) : null;
  const rest = present.slice(1).map((key) => pick(t.phrase[key], counts[key]));
  const closing = counts.you ? pick(t.act, counts.you) : t.calm;
  return renderNotice(
    {
      locale: lang,
      subject: t.subject(settings.brand, phrase),
      preheader: rest.length ? `${list(rest.slice(0, 3), t.and)}. ${closing}` : closing,
      eyebrow: t.eyebrow,
      dateline: digestPeriod(period.from, period.to, lang),
      headline: t.headline,
      highlight: phrase ? `${phrase}.` : undefined,
      blocks: [
        { type: 'paragraph', text: `${t.lead(counts)} ${closing}` },
        {
          type: 'stats',
          tiles: present.map((key) => ({
            value: counts[key],
            label: pick(t.tile[key].label, counts[key]),
            detail: t.tile[key].detail,
            icon: t.tile[key].icon,
            tone: key === 'deleted' ? 'success' : 'default',
          })),
        },
        { type: 'button', label: t.button, href: pageUrl(settings, lang, 'app') },
        { type: 'rule' },
        { type: 'paragraph', tone: 'muted', text: t.privacy },
      ],
      reason: t.reason,
      // Without a login: the signed one-click link; the settings page is the fallback for previews.
      action: { label: t.action, href: unsubscribeUrl ?? pageUrl(settings, lang, 'settings') },
    },
    settings,
  );
}

/** Turns grouped timeline rows into the digest counts. */
export function digestCounts(rows: ReadonlyArray<{ type: string; outcome: string | null; n: number }>): DigestCounts {
  const count = (types: string[], outcomes?: string[]) =>
    rows
      .filter((row) => types.includes(row.type) && (!outcomes || outcomes.includes(row.outcome ?? '')))
      .reduce((sum, row) => sum + row.n, 0);
  return {
    replies: count([
      'case.completed',
      'case.rejected',
      'reply.acknowledged',
      'reply.extension',
      'reply.identity-requested',
      'reply.form-pushback',
      'reply.info-provided',
      'reply.clarification-provided',
      'reply.confirmation-link',
      'request.redirected',
      'reply.review',
    ]),
    deleted: count(['case.completed'], ['deleted', 'suppressed']),
    noData: count(['case.completed'], ['no-data']),
    sent: count(['request.sent']),
    late: count(['request.overdue', 'case.unresponsive']),
    team: count(['request.held', 'reply.review', 'request.bounced', 'request.failed']),
    you: count([
      'reply.form-required',
      'reply.authorization-original',
      'reply.identity-insisted',
      'reply.confirmation-link',
    ]),
  };
}

/** Weekly summary for people who opted in, sent only when something happened. */
export async function sendDigests(ctx: EngineContext, limit = 200): Promise<number> {
  const { db, vault, config } = ctx;
  const now = ctx.now();
  const since = new Date(now.getTime() - WEEK_MS);
  const due = await db
    .select()
    .from(users)
    .where(and(eq(users.notifyDigest, true), or(isNull(users.digestSentAt), lt(users.digestSentAt, since))))
    .limit(limit);
  const settings = mailSettings(config);
  let sent = 0;
  for (const user of due) {
    const from = user.digestSentAt ?? since;
    const outcome = sql<string | null>`${caseEvents.data}->>'outcome'`;
    const rows = await db
      .select({ type: caseEvents.type, outcome, n: sql<number>`count(*)::int` })
      .from(caseEvents)
      .where(and(eq(caseEvents.userId, user.id), gte(caseEvents.createdAt, from)))
      .groupBy(caseEvents.type, outcome);
    const counts = digestCounts(rows);
    await (db as Db).update(users).set({ digestSentAt: now }).where(eq(users.id, user.id));
    if (!ORDER.some((key) => counts[key] > 0)) continue;
    const unsubscribeUrl = digestUnsubscribeUrl(settings.origin, vault, user.id);
    const mail = digestMail(counts, user.locale, settings, { from, to: now }, unsubscribeUrl);
    await queueNotification(db, vault, {
      userId: user.id,
      messageIdDomain: config.TB_ACCOUNT_FROM.split('@')[1] ?? messageIdDomain(config),
      content: {
        from: { name: settings.brand, address: config.TB_ACCOUNT_FROM },
        to: [await userEmail(vault, user)],
        replyTo: null,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        inReplyTo: null,
        references: [],
        attachAuthorization: null,
        unsubscribeUrl,
      },
    });
    sent++;
  }
  return sent;
}
