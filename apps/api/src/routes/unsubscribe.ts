import { users } from '@forget-me/db';
import { audit, digestUnsubscribeValid } from '@forget-me/platform';
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { ApiEnv } from '../context.ts';

type Language = 'de' | 'en';

const TEXT: Record<Language, { title: string; ask: string; button: string; done: string; invalid: string }> = {
  de: {
    title: 'Wöchentliche Zusammenfassung abschalten',
    ask: 'Möchtest du die wöchentliche Zusammenfassung nicht mehr bekommen? Deine Anträge laufen unverändert weiter.',
    button: 'Abschalten',
    done: 'Erledigt. Du bekommst die wöchentliche Zusammenfassung nicht mehr. In den Einstellungen kannst du sie wieder einschalten.',
    invalid: 'Dieser Link ist ungültig. Du kannst die Zusammenfassung in den Einstellungen abschalten.',
  },
  en: {
    title: 'Turn off the weekly summary',
    ask: 'Do you no longer want the weekly summary? Your requests continue as before.',
    button: 'Turn off',
    done: 'Done. You will no longer get the weekly summary. You can turn it on again in your settings.',
    invalid: 'This link is not valid. You can turn off the summary in your settings.',
  },
};

const escapeText = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function page(language: Language, body: string): string {
  const t = TEXT[language];
  return `<!DOCTYPE html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeText(t.title)}</title><style>body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#0f172a;background:#f1f4fa}main{max-width:32rem;margin:15vh auto;padding:2rem;background:#fff;border:1px solid #dde3ee;border-radius:12px}h1{font-size:1.25rem;margin:0 0 .75rem}button{font:inherit;font-weight:700;color:#fff;background:#2f5fdb;border:0;border-bottom:3px solid #1d3f9e;border-radius:8px;padding:.6rem 1.2rem;cursor:pointer}</style></head><body><main><h1>${escapeText(t.title)}</h1>${body}</main></body></html>`;
}

async function resolve(c: Context<ApiEnv>) {
  const { db, vault } = c.get('deps');
  const userId = c.req.query('u') ?? '';
  const token = c.req.query('t') ?? '';
  if (!digestUnsubscribeValid(vault, userId, token)) return null;
  const [user] = await db.select({ id: users.id, locale: users.locale }).from(users).where(eq(users.id, userId));
  return user ?? null;
}

const language = (value: string | undefined): Language => (value === 'de' ? 'de' : 'en');

/** GET shows a confirmation, so link scanners that follow every URL in a mail change nothing. */
export async function showUnsubscribe(c: Context<ApiEnv>) {
  c.header('Cache-Control', 'no-store');
  const user = await resolve(c);
  const lang = language(user?.locale ?? c.req.header('accept-language')?.slice(0, 2));
  if (!user) return c.html(page(lang, `<p>${escapeText(TEXT[lang].invalid)}</p>`), 404);
  const t = TEXT[lang];
  return c.html(
    page(
      lang,
      `<p>${escapeText(t.ask)}</p><form method="post"><button type="submit">${escapeText(t.button)}</button></form>`,
    ),
  );
}

/** POST turns the summary off: from the confirmation page, or as a one-click request from the mail client. */
export async function confirmUnsubscribe(c: Context<ApiEnv>) {
  c.header('Cache-Control', 'no-store');
  const { db } = c.get('deps');
  const user = await resolve(c);
  const lang = language(user?.locale);
  if (!user) return c.html(page(lang, `<p>${escapeText(TEXT[lang].invalid)}</p>`), 404);
  await db.update(users).set({ notifyDigest: false }).where(eq(users.id, user.id));
  await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.digest-disabled' });
  return c.html(page(lang, `<p>${escapeText(TEXT[lang].done)}</p>`));
}
