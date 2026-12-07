import { categories, categoryLabels, countryNames, countrySlugs } from '@forget-me/catalog';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { BrokerDirectory, type DirectoryEntry } from '@/components/brokers/directory';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { activeBrokers, brokersForCountry, countriesWithBrokers } from '@/lib/brokers';
import { absoluteUrl, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const t = await getTranslations({ locale, namespace: 'brokers' });
  const count = activeBrokers().length;
  return pageMetadata({
    locale,
    href: '/data-brokers',
    title: t('directoryMetaTitle', { count }),
    description: t('directoryDescription', { count, brand: site.brand }),
  });
}

export default async function DirectoryPage({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as Locale;
  setRequestLocale(locale);
  const t = await getTranslations('brokers');
  const all = activeBrokers();
  const entries: DirectoryEntry[] = all.map((broker) => ({
    id: broker.id,
    name: broker.name,
    summary: broker.summary[locale],
    categories: broker.categories,
    jurisdictions: broker.jurisdictions,
    automation: broker.automation,
    pending: broker.verification === 'unverified',
  }));
  const countries = countriesWithBrokers();
  const usedCategories = categories.filter((category) => all.some((broker) => broker.categories.includes(category)));
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: t('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('directoryTitle'), href: absoluteUrl('/data-brokers', locale) },
          ]}
          title={t('directoryTitle')}
          lead={t('directoryLead', { brand: site.brand })}
        />
        <div className="mx-auto max-w-6xl px-5 py-12">
          <BrokerDirectory entries={entries} countries={countries} categories={usedCategories} />
          <div className="mt-20 grid gap-12 md:grid-cols-2">
            <section>
              <h2 className="text-xl font-semibold">{t('byCountry')}</h2>
              <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 text-[15px]">
                {countries.map((code) => (
                  <li key={code}>
                    <Link
                      href={{
                        pathname: '/data-brokers/countries/[country]',
                        params: { country: countrySlugs[code][locale] },
                      }}
                      className="flex justify-between gap-3 rounded px-1 py-1 hover:bg-secondary hover:text-primary"
                    >
                      <span>{countryNames[code][locale]}</span>
                      <span className="tabular-nums text-muted-foreground">{brokersForCountry(code).total}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h2 className="text-xl font-semibold">{t('byCategory')}</h2>
              <ul className="mt-5 space-y-2 text-[15px]">
                {usedCategories.map((category) => (
                  <li key={category}>
                    <Link
                      href={{ pathname: '/data-brokers/categories/[category]', params: { category } }}
                      className="flex justify-between gap-3 rounded px-1 py-1 hover:bg-secondary hover:text-primary"
                    >
                      <span>{categoryLabels[category][locale]}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {all.filter((broker) => broker.categories.includes(category)).length}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </main>
    </>
  );
}
