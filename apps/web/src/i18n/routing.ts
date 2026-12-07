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
    // The app's pages carry no /app prefix in their addresses: with TB_APP_ORIGIN they live on the app's own host
    // (app.example.org/de/anfragen), and without it next to the website. src/lib/hosts.ts redirects the old /app ones.
    '/app': { en: '/overview', de: '/uebersicht' },
    '/app/onboarding': { en: '/setup', de: '/einrichtung' },
    '/app/requests': { en: '/requests', de: '/anfragen' },
    '/app/requests/[id]': { en: '/requests/[id]', de: '/anfragen/[id]' },
    '/app/data': { en: '/data', de: '/daten' },
    '/app/settings': { en: '/settings', de: '/einstellungen' },
    '/app/admin': '/admin',
  },
});

export type Locale = (typeof routing.locales)[number];
export type Pathname = keyof typeof routing.pathnames;
