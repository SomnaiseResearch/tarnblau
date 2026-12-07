import { routing } from '../i18n/routing.ts';

type Locale = (typeof routing.locales)[number];

/** Internal routes that make up the app: the account pages and the way in. */
const APP_ROUTES = Object.keys(routing.pathnames).filter(
  (route) => route.startsWith('/app') || ['/login', '/signup', '/reset-password'].includes(route),
);

function external(route: string, locale: Locale): string {
  const entry = routing.pathnames[route as keyof typeof routing.pathnames];
  return typeof entry === 'string' ? entry : entry[locale];
}

/** The app's addresses in one locale; a route with a dynamic segment matches everything below its parent. */
function isAppPath(locale: Locale, rest: string): boolean {
  return APP_ROUTES.some((route) => {
    const path = external(route, locale);
    const dynamic = path.indexOf('/[');
    return dynamic === -1 ? rest === path : rest.startsWith(`${path.slice(0, dynamic)}/`);
  });
}

/** Where an address from before the app lost its /app prefix (/de/app/anfragen) lives now. */
function legacyPath(locale: Locale, rest: string): string {
  if (rest === '') return external('/app', locale);
  if (locale === 'en' && rest === '/onboarding') return external('/app/onboarding', locale);
  return rest;
}

/**
 * The redirect, if any, that the proxy answers a request with before locale handling. Old /app addresses move to
 * their new paths. With an app host (TB_APP_ORIGIN on another host than TB_PUBLIC_ORIGIN), the app's pages are
 * served only there and the website's only on the other hosts; the bare locale on the app host opens the overview.
 */
export function hostRedirect(
  url: { pathname: string; search: string },
  host: string | null,
  origins: { site: string; app?: string },
): string | null {
  const site = new URL(origins.site);
  const app = origins.app && new URL(origins.app).host !== site.host ? new URL(origins.app) : null;
  const match = /^\/(en|de)(\/.*)?$/.exec(url.pathname);
  if (!match) return null;
  const locale = match[1] as Locale;
  const old = /^\/app(\/.*)?$/.exec(match[2] ?? '');
  const rest = old ? legacyPath(locale, old[1] ?? '') : (match[2] ?? '');
  const onApp = app !== null && host?.toLowerCase() === app.host;
  const to = (origin: URL, path: string) => `${origin.origin}/${locale}${path}`;
  if (app && onApp && rest === '') return to(app, external('/app', locale));
  if (app && !onApp && isAppPath(locale, rest)) return to(app, rest + url.search);
  if (app && onApp && !isAppPath(locale, rest)) return to(site, rest + url.search);
  if (old) return to(app && onApp ? app : site, rest + url.search);
  return null;
}

/**
 * robots.txt rules for the app's pages in every locale. Static pages match exactly (`$`), because a plain prefix
 * such as /de/daten would also cover the broker directory under /de/datenbroker; a dynamic route matches below
 * its parent.
 */
export function appRobotsRules(): string[] {
  const rules = routing.locales.flatMap((locale) =>
    APP_ROUTES.filter((route) => route.startsWith('/app')).map((route) => {
      const path = external(route, locale);
      const dynamic = path.indexOf('/[');
      return dynamic === -1 ? `/${locale}${path}$` : `/${locale}${path.slice(0, dynamic)}/`;
    }),
  );
  return [...new Set(rules)];
}
