import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Faq } from '@/components/marketing/faq';
import { FinalCta } from '@/components/marketing/final-cta';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import type { Locale } from '@/i18n/routing';
import { absoluteUrl, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const t = await getTranslations({ locale, namespace: 'faq' });
  return pageMetadata({ locale, href: '/faq', title: `${t('title')} · ${site.brand}`, description: t('description') });
}

export default async function FaqPage({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as Locale;
  setRequestLocale(locale);
  const t = await getTranslations('faq');
  const nav = await getTranslations('brokers');
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: nav('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('title'), href: absoluteUrl('/faq', locale) },
          ]}
          title={t('title')}
          lead={t('description')}
        />
        <div className="mx-auto max-w-3xl px-5 py-14">
          <Faq />
        </div>
        <FinalCta />
      </main>
    </>
  );
}
