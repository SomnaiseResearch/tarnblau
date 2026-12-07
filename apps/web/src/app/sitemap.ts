import { countrySlugs } from '@forget-me/catalog';
import type { MetadataRoute } from 'next';
import { getPathname } from '@/i18n/navigation';
import { type Locale, routing } from '@/i18n/routing';
import { activeBrokers, countriesWithBrokers } from '@/lib/brokers';
import { list, loadDocs } from '@/lib/content';
import { site } from '@/lib/site';

type Href = Parameters<typeof getPathname>[0]['href'];

function entry(hrefFor: (locale: Locale) => Href, options: { priority?: number; lastModified?: string } = {}) {
  const languages = Object.fromEntries(
    routing.locales.map((locale) => [locale, `${site.origin}${getPathname({ href: hrefFor(locale), locale })}`]),
  );
  return routing.locales.map((locale) => ({
    url: languages[locale]!,
    lastModified: options.lastModified ? new Date(options.lastModified) : undefined,
    priority: options.priority,
    alternates: { languages },
  }));
}

/** Every public page in both languages, with hreflang alternates. */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = [];
  const statics = [
    '/',
    '/how-it-works',
    '/security',
    '/open-source',
    '/faq',
    '/data-brokers',
    '/guides',
    '/imprint',
    '/privacy',
    '/terms',
    '/accessibility',
  ] as const;
  for (const href of statics) pages.push(...entry(() => href, { priority: href === '/' ? 1 : 0.7 }));
  for (const broker of activeBrokers()) {
    pages.push(
      ...entry(() => ({ pathname: '/data-brokers/[id]', params: { id: broker.id } }), {
        priority: 0.6,
        lastModified: broker.verifiedAt,
      }),
    );
  }
  for (const code of countriesWithBrokers()) {
    pages.push(
      ...entry(
        (locale) => ({
          pathname: '/data-brokers/countries/[country]',
          params: { country: countrySlugs[code][locale] },
        }),
        {
          priority: 0.7,
        },
      ),
    );
  }
  const categories = new Set(activeBrokers().flatMap((broker) => broker.categories));
  for (const category of categories) {
    pages.push(
      ...entry(() => ({ pathname: '/data-brokers/categories/[category]', params: { category } }), { priority: 0.5 }),
    );
  }
  const guides = Object.fromEntries(routing.locales.map((locale) => [locale, loadDocs('guides', locale)]));
  for (const doc of guides.en ?? []) {
    const key = String(doc.meta.key ?? doc.slug);
    const slugs = Object.fromEntries(
      routing.locales.map((locale) => [locale, guides[locale]?.find((other) => String(other.meta.key) === key)?.slug]),
    );
    if (!routing.locales.every((locale) => slugs[locale])) continue;
    pages.push(
      ...entry((locale) => ({ pathname: '/guides/[slug]', params: { slug: slugs[locale]! } }), {
        priority: 0.6,
        lastModified: list(doc.meta, 'updated')[0],
      }),
    );
  }
  return pages;
}
