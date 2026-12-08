import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { type Locale, routing } from '@/i18n/routing';
import { formatDate } from '@/lib/brokers';
import { renderMarkdown } from '@/lib/content';
import { guideBySlug, guides, guideTranslations } from '@/lib/guides';
import { absoluteUrl, jsonLd, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

type Props = PageProps<'/[locale]/guides/[slug]'>;

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => guides(locale).map((guide) => ({ locale, slug: guide.slug })));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = (await params) as { locale: Locale; slug: string };
  const guide = guideBySlug(locale, slug);
  if (!guide) return {};
  const metadata = pageMetadata({
    locale,
    href: { pathname: '/guides/[slug]', params: { slug } },
    title: `${guide.title} · ${site.brand}`,
    description: guide.description,
    type: 'article',
  });
  const translations = guideTranslations(guide.key);
  metadata.alternates = {
    canonical: absoluteUrl({ pathname: '/guides/[slug]', params: { slug } }, locale),
    languages: Object.fromEntries(
      Object.entries(translations).map(([other, otherSlug]) => [
        other,
        absoluteUrl({ pathname: '/guides/[slug]', params: { slug: otherSlug! } }, other as Locale),
      ]),
    ),
  };
  return metadata;
}

export default async function GuidePage({ params }: Props) {
  const { locale, slug } = (await params) as { locale: Locale; slug: string };
  setRequestLocale(locale);
  const guide = guideBySlug(locale, slug);
  if (!guide) notFound();
  const t = await getTranslations('guides');
  const nav = await getTranslations('brokers');
  const all = guides(locale);
  const related = guide.related
    .map((key) => all.find((other) => other.key === key))
    .filter((other): other is NonNullable<typeof other> => !!other && other.slug !== guide.slug)
    .slice(0, 3);
  const url = absoluteUrl({ pathname: '/guides/[slug]', params: { slug } }, locale);
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: nav('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('title'), href: absoluteUrl('/guides', locale) },
            { name: guide.title, href: url },
          ]}
          title={guide.title}
          lead={guide.description}
        >
          {guide.updated ? (
            <p className="mt-5 text-sm text-muted-foreground">
              {t('updated', { date: formatDate(guide.updated, locale) })}
            </p>
          ) : null}
        </PageHeader>
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-12 lg:grid-cols-[1fr_300px]">
          <article
            className="prose-content max-w-3xl"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: Markdown from our own repository, rendered at build time
            dangerouslySetInnerHTML={{ __html: renderMarkdown(guide.body, { brand: site.brand }) }}
          />
          <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-2xl bg-ink-900 p-6 text-white dark:border dark:border-border">
              <p className="font-semibold">{t('ctaTitle', { brand: site.brand })}</p>
              <p className="mt-2 text-sm leading-relaxed text-white/75">{t('ctaText', { brand: site.brand })}</p>
              <Button asChild variant="light" className="mt-5 w-full">
                <Link href="/signup">{nav('handleCta', { brand: site.brand })}</Link>
              </Button>
            </div>
            {related.length ? (
              <div>
                <p className="eyebrow mb-3 text-muted-foreground">{t('related')}</p>
                <ul className="space-y-2">
                  {related.map((other) => (
                    <li key={other.slug}>
                      <Link
                        href={{ pathname: '/guides/[slug]', params: { slug: other.slug } }}
                        className="text-[15px] font-medium text-primary hover:underline"
                      >
                        {other.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </aside>
        </div>
      </main>
      <script
        {...jsonLd({
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: guide.title,
          description: guide.description,
          inLanguage: locale,
          dateModified: guide.updated || undefined,
          mainEntityOfPage: url,
          publisher: { '@type': 'Organization', name: site.organization, url: site.origin },
        })}
      />
    </>
  );
}
