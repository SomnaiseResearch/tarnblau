import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { type ContentSection, ContentSections } from '@/components/marketing/content-page';
import { FinalCta } from '@/components/marketing/final-cta';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import type { Locale } from '@/i18n/routing';
import { absoluteUrl, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const t = await getTranslations({ locale, namespace: 'howItWorks' });
  return pageMetadata({
    locale,
    href: '/how-it-works',
    title: t('metaTitle', { brand: site.brand }),
    description: t('metaDescription'),
  });
}

export default async function HowItWorksPage({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as Locale;
  setRequestLocale(locale);
  const t = await getTranslations('howItWorks');
  const nav = await getTranslations('brokers');
  const sections = t.raw('sections') as ContentSection[];
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: nav('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('eyebrow'), href: absoluteUrl('/how-it-works', locale) },
          ]}
          eyebrow={t('eyebrow')}
          title={t('title', { brand: site.brand })}
          lead={t('lead')}
        />
        <ContentSections sections={sections} />
        <FinalCta />
      </main>
    </>
  );
}
