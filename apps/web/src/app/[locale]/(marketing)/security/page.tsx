import { XIcon } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { type ContentSection, ContentSections } from '@/components/marketing/content-page';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import type { Locale } from '@/i18n/routing';
import { absoluteUrl, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const t = await getTranslations({ locale, namespace: 'security' });
  return pageMetadata({
    locale,
    href: '/security',
    title: t('metaTitle', { brand: site.brand }),
    description: t('metaDescription', { brand: site.brand }),
  });
}

export default async function SecurityPage({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as Locale;
  setRequestLocale(locale);
  const t = await getTranslations('security');
  const nav = await getTranslations('brokers');
  const sections = t.raw('sections') as ContentSection[];
  const never = t.raw('never') as string[];
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: nav('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('eyebrow'), href: absoluteUrl('/security', locale) },
          ]}
          eyebrow={t('eyebrow')}
          title={t('title')}
          lead={t('lead')}
        />
        <ContentSections
          sections={sections}
          numbered={false}
          aside={
            <section className="rounded-2xl bg-ink-900 p-8 text-white dark:border dark:border-border">
              <h2 className="text-xl font-semibold">{t('neverTitle')}</h2>
              <ul className="mt-5 space-y-3">
                {never.map((item) => (
                  <li key={item} className="flex gap-3 text-white/80">
                    <XIcon className="mt-0.5 size-5 shrink-0 text-petal-300" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </section>
          }
        />
      </main>
    </>
  );
}
