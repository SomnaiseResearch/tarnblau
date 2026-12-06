import { SiteFooter } from '@/components/site/footer';

export default function MarketingLayout({ children }: LayoutProps<'/[locale]'>) {
  return (
    <>
      {children}
      <SiteFooter />
    </>
  );
}
