import type { Metadata } from 'next';
import { getPathname } from '@/i18n/navigation';
import { type Locale, routing } from '@/i18n/routing';
import { site } from './site';

type Href = Parameters<typeof getPathname>[0]['href'];

/** Absolute URL of a localized route. */
export function absoluteUrl(href: Href, locale: Locale): string {
  return `${site.origin}${getPathname({ href, locale })}`;
}

/**
 * Title, description, canonical URL and hreflang alternates for a page. Every page links its translation and an
 * x-default pointing to English.
 */
export function pageMetadata(options: {
  locale: Locale;
  href: Href;
  title: string;
  description: string;
  noindex?: boolean;
  type?: 'website' | 'article';
}): Metadata {
  const languages = Object.fromEntries(routing.locales.map((locale) => [locale, absoluteUrl(options.href, locale)]));
  const url = absoluteUrl(options.href, options.locale);
  return {
    title: options.title,
    description: options.description,
    alternates: { canonical: url, languages: { ...languages, 'x-default': absoluteUrl(options.href, 'en') } },
    openGraph: {
      title: options.title,
      description: options.description,
      url,
      siteName: site.brand,
      locale: options.locale === 'de' ? 'de_DE' : 'en_GB',
      type: options.type ?? 'website',
    },
    twitter: { card: 'summary_large_image', title: options.title, description: options.description },
    robots: options.noindex ? { index: false, follow: false } : undefined,
  };
}

/** JSON-LD script props. */
export function jsonLd(data: Record<string, unknown>) {
  return {
    type: 'application/ld+json',
    dangerouslySetInnerHTML: { __html: JSON.stringify(data).replace(/</g, '\\u003c') },
  };
}
