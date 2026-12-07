import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { LegalPage } from '@/components/site/legal-page';
import type { Locale } from '@/i18n/routing';
import { loadDoc, text } from '@/lib/content';
import { pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

// Operator details come from the environment at request time.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const doc = loadDoc('legal', locale, 'accessibility');
  return pageMetadata({
    locale,
    href: '/accessibility',
    title: `${doc ? text(doc.meta, 'title') : 'accessibility'} · ${site.brand}`,
    description: doc ? text(doc.meta, 'description') : '',
  });
}

export default async function Page({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as Locale;
  setRequestLocale(locale);
  return <LegalPage locale={locale} name="accessibility" />;
}
