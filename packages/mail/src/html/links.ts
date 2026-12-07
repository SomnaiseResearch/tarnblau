/** Locales of the website and the user mails. Letters to brokers have their own languages. */
export type SiteLocale = 'de' | 'en';

/**
 * Translated paths of the pages the mails link to. They mirror apps/web/src/i18n/routing.ts; a test keeps both in
 * step, so mails never rely on a redirect.
 */
const PATHS = {
  app: { en: '/overview', de: '/uebersicht' },
  settings: { en: '/settings', de: '/einstellungen' },
  login: { en: '/login', de: '/anmelden' },
  reset: { en: '/reset-password', de: '/passwort-zuruecksetzen' },
  privacy: { en: '/privacy', de: '/datenschutz' },
  imprint: { en: '/imprint', de: '/impressum' },
} as const satisfies Record<string, Record<SiteLocale, string>>;

export type SitePage = keyof typeof PATHS;

export const sitePaths: Readonly<Record<SitePage, Readonly<Record<SiteLocale, string>>>> = PATHS;

export function siteLocale(locale: string | null | undefined): SiteLocale {
  return locale === 'de' ? 'de' : 'en';
}

/** Pages of the app; they live on the app's own host when it has one. */
const APP_PAGES: ReadonlySet<SitePage> = new Set(['app', 'settings', 'login', 'reset']);

/** Absolute link to a page in the given locale, on the app's host for app pages and on the website's for the rest. */
export function pageUrl(settings: { origin: string; appOrigin?: string }, locale: SiteLocale, page: SitePage): string {
  return siteUrl(APP_PAGES.has(page) ? (settings.appOrigin ?? settings.origin) : settings.origin, locale, page);
}

/** Absolute link to a page of the website in the given locale. */
export function siteUrl(origin: string, locale: SiteLocale, page: SitePage): string {
  let end = origin.length;
  while (end > 0 && origin[end - 1] === '/') end--;
  return `${origin.slice(0, end)}/${locale}${PATHS[page][locale]}`;
}
