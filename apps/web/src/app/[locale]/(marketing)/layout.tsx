import { setRequestLocale } from 'next-intl/server';
import { SiteFooter } from '@/components/site/footer';
import type { Locale } from '@/i18n/routing';

export default async function MarketingLayout({ children, params }: LayoutProps<'/[locale]'>) {
  // Lets next-intl render every marketing page statically.
  setRequestLocale((await params).locale as Locale);
  return (
    <>
      {children}
      <SiteFooter />
    </>
  );
}
