import { ArrowRightIcon } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Automation } from '@/components/marketing/automation';
import { Coverage } from '@/components/marketing/coverage';
import { DashboardPreview } from '@/components/marketing/dashboard-preview';
import { Faq } from '@/components/marketing/faq';
import { FinalCta } from '@/components/marketing/final-cta';
import { Hero } from '@/components/marketing/hero';
import { OpenSourceBand } from '@/components/marketing/open-source';
import { Section } from '@/components/marketing/section';
import { SecurityHighlights } from '@/components/marketing/security';
import { StatsStrip } from '@/components/marketing/stats';
import { Steps } from '@/components/marketing/steps';
import { SiteHeader } from '@/components/site/header';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { jsonLd, pageMetadata } from '@/lib/seo';
import { site, stats } from '@/lib/site';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return pageMetadata({
    locale,
    href: '/',
    title: t('homeTitle', { brand: site.brand }),
    description: t('homeDescription', { brand: site.brand, count: stats().total }),
  });
}

export default async function HomePage({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as Locale;
  setRequestLocale(locale);
  const t = await getTranslations('home');
  return (
    <>
      <SiteHeader tone="light" />
      <main id="main">
        <Hero />
        <StatsStrip />
        <Steps />
        <Automation />
        <Section eyebrow={t('previewEyebrow')} title={t('previewTitle')} lead={t('previewLead')}>
          <DashboardPreview />
        </Section>
        <Coverage />
        <SecurityHighlights />
        <OpenSourceBand />
        <Section eyebrow={t('faqEyebrow')} title={t('faqTitle')} tone="tint">
          <div className="max-w-3xl">
            <Faq limit={5} />
            <Button asChild variant="link" className="mt-6 px-0">
              <Link href="/faq">
                {t('faqMore')} <ArrowRightIcon />
              </Link>
            </Button>
          </div>
        </Section>
        <FinalCta />
      </main>
      <script
        {...jsonLd({
          '@context': 'https://schema.org',
          '@graph': [
            { '@type': 'Organization', name: site.organization, url: site.origin, sameAs: [site.github] },
            { '@type': 'WebSite', name: site.brand, url: site.origin, inLanguage: locale },
            {
              '@type': 'SoftwareApplication',
              name: site.brand,
              applicationCategory: 'SecurityApplication',
              operatingSystem: 'Web',
              license: 'https://www.apache.org/licenses/LICENSE-2.0',
              url: site.origin,
            },
          ],
        })}
      />
    </>
  );
}
