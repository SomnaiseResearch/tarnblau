import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SignupClosed, SignupForm } from '@/components/auth/auth-forms';
import type { Locale } from '@/i18n/routing';
import { pageMetadata } from '@/lib/seo';
import { signupOpen, site } from '@/lib/site';

// Whether sign-up is open is a runtime setting (TB_PUBLIC_SIGNUP), so the page renders per request.
export const dynamic = 'force-dynamic';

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

/**
 * The form while public sign-up is open. A private instance keeps the closed notice and shows the form only behind
 * its invitation link (`?invite`); the API then accepts only the addresses on TB_SIGNUP_ALLOWLIST.
 */
export default async function Page({ params, searchParams }: PageProps<'/[locale]'>) {
  setRequestLocale((await params).locale as Locale);
  const invited = (await searchParams).invite !== undefined;
  return signupOpen() || invited ? <SignupForm brand={site.brand} /> : <SignupClosed brand={site.brand} />;
}
