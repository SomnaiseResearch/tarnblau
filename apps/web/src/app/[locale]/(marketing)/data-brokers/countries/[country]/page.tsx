import { countryNames, countrySlugs } from '@forget-me/catalog';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { BrokerCard } from '@/components/brokers/broker-card';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { type Locale, routing } from '@/i18n/routing';
import { brokersForCountry, countriesWithBrokers, countryFromSlug, isGdprCountry } from '@/lib/brokers';
import { absoluteUrl, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

type Props = PageProps<'/[locale]/data-brokers/countries/[country]'>;

export function generateStaticParams() {
  return routing.locales.flatMap((locale) =>
    countriesWithBrokers().map((code) => ({ locale, country: countrySlugs[code][locale] })),
  );
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, country: slug } = (await params) as { locale: Locale; country: string };
  const code = countryFromSlug(slug, locale);
  if (!code) return {};
  const t = await getTranslations({ locale, namespace: 'brokers' });
  const name = countryNames[code][locale];
  const metadata = pageMetadata({
    locale,
    href: { pathname: '/data-brokers/countries/[country]', params: { country: slug } },
    title: `${t('countryMetaTitle', { country: name })} · ${site.brand}`,
    description: t('countryMetaDescription', {
      country: name,
      count: brokersForCountry(code).total,
      brand: site.brand,
    }),
  });
  // Slugs differ per language, so the alternates need the translated slug of each locale.
  metadata.alternates = {
    canonical: absoluteUrl({ pathname: '/data-brokers/countries/[country]', params: { country: slug } }, locale),
    languages: Object.fromEntries(
      [...routing.locales.map((other) => [other, other]), ['x-default', 'en']].map(([key, other]) => [
        key,
        absoluteUrl(
          { pathname: '/data-brokers/countries/[country]', params: { country: countrySlugs[code][other as Locale] } },
          other as Locale,
        ),
      ]),
    ),
  };
  return metadata;
}

function lawKey(code: string): 'gdpr' | 'uk' | 'ch' | 'us' | 'ca' {
  if (code === 'GB') return 'uk';
  if (code === 'CH') return 'ch';
  if (code === 'US') return 'us';
  if (code === 'CA') return 'ca';
  return 'gdpr';
}

export default async function CountryPage({ params }: Props) {
  const { locale, country: slug } = (await params) as { locale: Locale; country: string };
  setRequestLocale(locale);
  const code = countryFromSlug(slug, locale);
  if (!code) notFound();
  const t = await getTranslations('brokers');
  const name = countryNames[code][locale];
  const { specific, euWide, total } = brokersForCountry(code);
  const automated = [...specific, ...euWide].filter((broker) => broker.automation === 'email').length;
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: t('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('directoryTitle'), href: absoluteUrl('/data-brokers', locale) },
            {
              name,
              href: absoluteUrl({ pathname: '/data-brokers/countries/[country]', params: { country: slug } }, locale),
            },
          ]}
          title={t('countryTitle', { country: name })}
          lead={
            <>
              <p>{t('countryLead', { count: total, country: name, automated, brand: site.brand })}</p>
              <p className="mt-3 text-base">{t(`countryLaw_${lawKey(code)}`, { country: name })}</p>
            </>
          }
        >
          <Button asChild size="lg" className="mt-8">
            <Link href="/signup">{t('handleCta', { brand: site.brand })}</Link>
          </Button>
        </PageHeader>
        <div className="mx-auto max-w-6xl space-y-14 px-5 py-12">
          {specific.length ? (
            <section>
              <h2 className="text-xl font-semibold">{t('countrySpecific', { country: name })}</h2>
              <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {specific.map((broker) => (
                  <BrokerCard key={broker.id} broker={broker} />
                ))}
              </ul>
            </section>
          ) : null}
          {isGdprCountry(code) && euWide.length ? (
            <section>
              <h2 className="text-xl font-semibold">{t('countryEu')}</h2>
              <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {euWide.map((broker) => (
                  <BrokerCard key={broker.id} broker={broker} />
                ))}
              </ul>
            </section>
          ) : null}
          {!total ? <p className="text-muted-foreground">{t('none')}</p> : null}
        </div>
      </main>
    </>
  );
}
