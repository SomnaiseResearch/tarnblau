/** Locales of the website and the user mails. Letters to brokers have their own languages. */
export type SiteLocale = 'de' | 'en';

/**
 * Translated paths of the pages the mails link to. They mirror apps/web/src/i18n/routing.ts; a test keeps both in
 * step, so mails never rely on a redirect.
 */
const PATHS = {
  app: { en: '/app', de: '/app' },
  settings: { en: '/app/settings', de: '/app/einstellungen' },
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

/** Absolute link to a page of the website in the given locale. */
export function siteUrl(origin: string, locale: SiteLocale, page: SitePage): string {
  let end = origin.length;
  while (end > 0 && origin[end - 1] === '/') end--;
  return `${origin.slice(0, end)}/${locale}${PATHS[page][locale]}`;
}
