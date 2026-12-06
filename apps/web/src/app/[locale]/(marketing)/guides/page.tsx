import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PixelIcon } from '@/components/pixel/pixel-icon';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { guides } from '@/lib/guides';
import { absoluteUrl, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const t = await getTranslations({ locale, namespace: 'guides' });
  return pageMetadata({
    locale,
    href: '/guides',
    title: `${t('metaTitle')} · ${site.brand}`,
    description: t('description'),
  });
}

export default async function GuidesPage({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as Locale;
  setRequestLocale(locale);
  const t = await getTranslations('guides');
  const nav = await getTranslations('brokers');
  const list = guides(locale);
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: nav('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('title'), href: absoluteUrl('/guides', locale) },
          ]}
          title={t('title')}
          lead={t('lead')}
        />
        <div className="mx-auto max-w-6xl px-5 py-12">
          {list.length ? (
            <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {list.map((guide) => (
                <li key={guide.slug}>
                  <Link
                    href={{ pathname: '/guides/[slug]', params: { slug: guide.slug } }}
                    className="group flex h-full flex-col rounded-xl border bg-card p-6 transition-all hover:-translate-y-0.5 hover:border-petal-300 hover:shadow-md"
                  >
                    <span className="grid size-9 place-items-center rounded-lg bg-petal-100 text-primary">
                      <PixelIcon name="book" size={18} />
                    </span>
                    <span className="mt-4 text-lg font-semibold leading-snug group-hover:text-primary">
                      {guide.title}
                    </span>
                    <span className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                      {guide.description}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">{t('empty')}</p>
          )}
        </div>
      </main>
    </>
  );
}
