import { defineRouting } from 'next-intl/routing';

/**
 * Locale-prefixed URLs with translated paths, so German pages rank for German queries
 * (/de/datenbroker/...) and English pages for English ones (/en/data-brokers/...).
 */
export const routing = defineRouting({
  locales: ['en', 'de'],
  defaultLocale: 'en',
  localePrefix: 'always',
  localeCookie: false,
  pathnames: {
    '/': '/',
    '/how-it-works': { en: '/how-it-works', de: '/so-funktionierts' },
    '/security': { en: '/security', de: '/sicherheit' },
    '/open-source': '/open-source',
    '/faq': '/faq',
    '/data-brokers': { en: '/data-brokers', de: '/datenbroker' },
    '/data-brokers/[id]': { en: '/data-brokers/[id]', de: '/datenbroker/[id]' },
    '/data-brokers/countries/[country]': {
      en: '/data-brokers/countries/[country]',
      de: '/datenbroker/laender/[country]',
    },
    '/data-brokers/categories/[category]': {
      en: '/data-brokers/categories/[category]',
      de: '/datenbroker/kategorien/[category]',
    },
    '/guides': { en: '/guides', de: '/ratgeber' },
    '/guides/[slug]': { en: '/guides/[slug]', de: '/ratgeber/[slug]' },
    '/imprint': { en: '/imprint', de: '/impressum' },
    '/privacy': { en: '/privacy', de: '/datenschutz' },
    '/terms': { en: '/terms', de: '/agb' },
    '/accessibility': { en: '/accessibility', de: '/barrierefreiheit' },
    '/login': { en: '/login', de: '/anmelden' },
    '/signup': { en: '/signup', de: '/registrieren' },
    '/reset-password': { en: '/reset-password', de: '/passwort-zuruecksetzen' },
    '/app': '/app',
    '/app/onboarding': { en: '/app/onboarding', de: '/app/einrichtung' },
    '/app/requests': { en: '/app/requests', de: '/app/anfragen' },
    '/app/requests/[id]': { en: '/app/requests/[id]', de: '/app/anfragen/[id]' },
    '/app/data': { en: '/app/data', de: '/app/daten' },
    '/app/settings': { en: '/app/settings', de: '/app/einstellungen' },
    '/app/admin': '/app/admin',
  },
});

export type Locale = (typeof routing.locales)[number];
export type Pathname = keyof typeof routing.pathnames;
