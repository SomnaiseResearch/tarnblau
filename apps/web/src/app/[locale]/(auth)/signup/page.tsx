import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SignupForm } from '@/components/auth/auth-forms';
import type { Locale } from '@/i18n/routing';
import { pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const t = await getTranslations({ locale, namespace: 'auth' });
  return pageMetadata({
    locale,
    href: '/signup',
    title: `${t('signupTitle')} · ${site.brand}`,
    description: '',
    noindex: true,
  });
}

export default async function Page({ params }: PageProps<'/[locale]'>) {
  setRequestLocale((await params).locale as Locale);
  return <SignupForm brand={site.brand} />;
}
