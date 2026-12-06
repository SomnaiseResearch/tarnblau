import { caseEvents, type Db, users } from '@forget-me/db';
import { queueOutbound, userEmail } from '@forget-me/platform';
import { and, eq, gte, isNull, lt, or, sql } from 'drizzle-orm';
import { type EngineContext, messageIdDomain } from './context.ts';

const WEEK_MS = 7 * 86_400_000;

const texts = {
  de: {
    subject: (n: number) =>
      n ? `Deine Woche bei {brand}: ${n} ${n === 1 ? 'neue Antwort' : 'neue Antworten'}` : 'Deine Woche bei {brand}',
    intro: 'Hallo,\n\nhier ist, was in den letzten sieben Tagen passiert ist:',
    lines: {
      completed: 'Löschungen und Sperren bestätigt',
      sent: 'Anträge verschickt',
      reminders: 'Erinnerungen an säumige Broker',
      team: 'Fälle bei unserem Team',
    },
    outro: 'Alle Einzelheiten findest du in deinem Dashboard:',
    footer:
      'Du bekommst diese Zusammenfassung, weil du sie in den Einstellungen aktiviert hast. Dort kannst du sie auch abschalten.',
  },
  en: {
    subject: (n: number) =>
      n ? `Your week with {brand}: ${n} new ${n === 1 ? 'answer' : 'answers'}` : 'Your week with {brand}',
    intro: 'Hello,\n\nhere is what happened in the last seven days:',
    lines: {
      completed: 'deletions and blocks confirmed',
      sent: 'requests sent',
      reminders: 'reminders to slow brokers',
      team: 'cases with our team',
    },
    outro: 'You find every detail in your dashboard:',
    footer: 'You receive this summary because you turned it on in your settings. You can turn it off there.',
  },
} as const;

/**
 * Weekly summary for people who opted in, sent only when something happened. Counts only: broker names and
 * replies stay in the dashboard.
 */
export async function sendDigests(ctx: EngineContext, limit = 200): Promise<number> {
  const { db, vault, config } = ctx;
  const now = ctx.now();
  const since = new Date(now.getTime() - WEEK_MS);
  const due = await db
    .select()
    .from(users)
    .where(and(eq(users.notifyDigest, true), or(isNull(users.digestSentAt), lt(users.digestSentAt, since))))
    .limit(limit);
  let sent = 0;
  for (const user of due) {
    const counts = await db
      .select({ type: caseEvents.type, n: sql<number>`count(*)::int` })
      .from(caseEvents)
      .where(and(eq(caseEvents.userId, user.id), gte(caseEvents.createdAt, user.digestSentAt ?? since)))
      .groupBy(caseEvents.type);
    const count = (...types: string[]) =>
      counts.filter((row) => types.includes(row.type)).reduce((sum, row) => sum + row.n, 0);
    const completed = count('case.completed');
    const answers = count(
      'case.completed',
      'case.rejected',
      'reply.acknowledged',
      'reply.identity-requested',
      'reply.review',
    );
    const values = {
      completed,
      sent: count('request.sent'),
      reminders: count('request.overdue', 'case.unresponsive'),
      team: count('request.held', 'reply.review', 'reply.form-required', 'reply.identity-insisted', 'request.bounced'),
    };
    await (db as Db).update(users).set({ digestSentAt: now }).where(eq(users.id, user.id));
    if (!Object.values(values).some((value) => value > 0)) continue;
    const t = texts[user.locale === 'de' ? 'de' : 'en'];
    const lines = (Object.keys(values) as Array<keyof typeof values>)
      .filter((key) => values[key] > 0)
      .map((key) => `  ${values[key]} ${t.lines[key]}`);
    const brand = config.FM_BRAND_NAME;
    await queueOutbound(db, vault, {
      userId: user.id,
      kind: 'notification',
      messageIdDomain: config.FM_ACCOUNT_FROM.split('@')[1] ?? messageIdDomain(config),
      content: {
        from: { name: brand, address: config.FM_ACCOUNT_FROM },
        to: [await userEmail(vault, user)],
        replyTo: null,
        subject: t.subject(answers).replace('{brand}', brand),
        text: `${t.intro}\n\n${lines.join('\n')}\n\n${t.outro}\n${config.FM_PUBLIC_ORIGIN}/${user.locale === 'de' ? 'de' : 'en'}/app\n\n${t.footer}\n\n${brand}\n`,
        inReplyTo: null,
        references: [],
        attachAuthorization: null,
      },
    });
    sent++;
  }
  return sent;
}
