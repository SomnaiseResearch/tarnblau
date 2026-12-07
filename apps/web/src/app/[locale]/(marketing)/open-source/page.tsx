import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { type ContentSection, ContentSections } from '@/components/marketing/content-page';
import { GithubIcon } from '@/components/site/github-icon';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import { Button } from '@/components/ui/button';
import type { Locale } from '@/i18n/routing';
import { absoluteUrl, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const t = await getTranslations({ locale, namespace: 'openSource' });
  return pageMetadata({
    locale,
    href: '/open-source',
    title: t('metaTitle', { brand: site.brand }),
    description: t('metaDescription', { brand: site.brand }),
  });
}

export default async function OpenSourcePage({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as Locale;
  setRequestLocale(locale);
  const t = await getTranslations('openSource');
  const nav = await getTranslations('brokers');
  const sections = (t.raw('sections') as ContentSection[]).map((section) => ({
    ...section,
    body: section.body.map((paragraph) => paragraph.replaceAll('{brand}', site.brand)),
  }));
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: nav('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('eyebrow'), href: absoluteUrl('/open-source', locale) },
          ]}
          eyebrow={t('eyebrow')}
          title={t('title')}
          lead={t('lead', { brand: site.brand })}
        >
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <a href={site.github} rel="noopener">
                <GithubIcon /> {t('github')}
              </a>
            </Button>
            <Button asChild variant="outline" size="lg">
              <a href={`${site.github}/blob/main/CONTRIBUTING.md`} rel="noopener">
                {t('contribute')}
              </a>
            </Button>
          </div>
          <p className="mt-6 text-sm text-muted-foreground">
            {t('running', { brand: site.brand, version: site.version })}{' '}
            {site.revision ? (
              <a href={`${site.github}/tree/${site.revision}`} rel="noopener" className="font-mono hover:underline">
                {site.revision.slice(0, 12)}
              </a>
            ) : null}
          </p>
        </PageHeader>
        <ContentSections sections={sections} />
      </main>
    </>
  );
}
