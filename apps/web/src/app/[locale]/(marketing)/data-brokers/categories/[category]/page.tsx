import { type Category, categories, categoryDescriptions, categoryLabels } from '@forget-me/catalog';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { BrokerCard } from '@/components/brokers/broker-card';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import { type Locale, routing } from '@/i18n/routing';
import { activeBrokers } from '@/lib/brokers';
import { absoluteUrl, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

type Props = PageProps<'/[locale]/data-brokers/categories/[category]'>;

const used = () =>
  categories.filter((category) => activeBrokers().some((broker) => broker.categories.includes(category)));

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => used().map((category) => ({ locale, category })));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, category } = (await params) as { locale: Locale; category: Category };
  if (!categories.includes(category)) return {};
  const t = await getTranslations({ locale, namespace: 'brokers' });
  return pageMetadata({
    locale,
    href: { pathname: '/data-brokers/categories/[category]', params: { category } },
    title: `${t('categoryMetaTitle', { category: categoryLabels[category][locale] })} · ${site.brand}`,
    description: categoryDescriptions[category][locale],
  });
}

export default async function CategoryPage({ params }: Props) {
  const { locale, category } = (await params) as { locale: Locale; category: Category };
  setRequestLocale(locale);
  if (!categories.includes(category)) notFound();
  const t = await getTranslations('brokers');
  const list = activeBrokers().filter((broker) => broker.categories.includes(category));
  const label = categoryLabels[category][locale];
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: t('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('directoryTitle'), href: absoluteUrl('/data-brokers', locale) },
            {
              name: label,
              href: absoluteUrl({ pathname: '/data-brokers/categories/[category]', params: { category } }, locale),
            },
          ]}
          title={t('categoryTitle', { category: label })}
          lead={categoryDescriptions[category][locale]}
        />
        <div className="mx-auto max-w-6xl px-5 py-12">
          <p className="text-sm text-muted-foreground">{t('results', { count: list.length })}</p>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((broker) => (
              <BrokerCard key={broker.id} broker={broker} />
            ))}
          </ul>
        </div>
      </main>
    </>
  );
}
