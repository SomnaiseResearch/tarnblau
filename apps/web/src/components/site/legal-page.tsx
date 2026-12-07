import { getTranslations } from 'next-intl/server';
import type { Locale } from '@/i18n/routing';
import { loadDoc, renderMarkdown, text } from '@/lib/content';
import { legalSettings, missingLegalSettings, operator, site } from '@/lib/site';
import { SiteHeader } from './header';
import { PageHeader } from './page-header';

const CONDITIONAL = /<!-- if ([\w.]+) -->\n?([\s\S]*?)<!-- endif -->\n?/g;

/**
 * Legal text from content/legal with the operator's details filled in at request time, so one image can serve
 * any deployment. Missing details are shown visibly outside production; in production a missing required setting
 * makes the page fail, so incomplete legal texts never go live (the web healthcheck requests this page).
 */
export async function LegalPage({
  locale,
  name,
}: {
  locale: Locale;
  name: 'imprint' | 'privacy' | 'terms' | 'accessibility';
}) {
  if (process.env.FM_ENV === 'production') {
    const missing = missingLegalSettings();
    if (missing.length) throw new Error(`Legal settings missing in production: ${missing.join(', ')}`);
  }
  const t = await getTranslations('legal');
  const doc = loadDoc('legal', locale, name);
  const { values: settings, flags } = legalSettings(locale);
  const missing = `**[${t('notConfigured')}]**`;
  const values: Record<string, string> = { brand: site.brand, origin: site.origin };
  for (const [key, value] of Object.entries(settings)) values[key] = value ?? missing;
  const details = operator();
  const configured = !!details.name && !!details.address && !!details.email;
  // Optional sections appear when their setting has a value or their feature is on.
  const prepare = (body: string) =>
    body.replace(CONDITIONAL, (_, key: string, inner: string) => (settings[key] || flags.has(key) ? inner : ''));
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          title={doc ? text(doc.meta, 'title') : name}
          lead={doc ? text(doc.meta, 'description') : undefined}
        />
        <div className="mx-auto max-w-3xl px-5 py-12">
          {!configured ? (
            <p className="mb-8 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
              {t('draftNotice')}
            </p>
          ) : null}
          {doc ? (
            <article
              className="prose-content"
              // biome-ignore lint/security/noDangerouslySetInnerHtml: Markdown from our own repository
              dangerouslySetInnerHTML={{ __html: renderMarkdown(prepare(doc.body), values) }}
            />
          ) : null}
        </div>
      </main>
    </>
  );
}
