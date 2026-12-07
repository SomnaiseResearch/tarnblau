import { getTranslations } from 'next-intl/server';
import type { Locale } from '@/i18n/routing';
import { loadDoc, renderMarkdown, text } from '@/lib/content';
import { operator, site } from '@/lib/site';
import { SiteHeader } from './header';
import { PageHeader } from './page-header';

/**
 * Legal text from content/legal with the operator's details filled in at request time, so one image can serve
 * any deployment. Missing details are shown visibly instead of silently.
 */
export async function LegalPage({
  locale,
  name,
}: {
  locale: Locale;
  name: 'imprint' | 'privacy' | 'terms' | 'accessibility';
}) {
  const t = await getTranslations('legal');
  const doc = loadDoc('legal', locale, name);
  const details = operator();
  const missing = `**[${t('notConfigured')}]**`;
  const values: Record<string, string> = {
    'operator.phone': details.phone ?? missing,
    'operator.name': details.name ?? missing,
    'operator.address': details.address ?? missing,
    'operator.email': details.email ?? missing,
    'operator.representative': details.representative ?? missing,
    'operator.register': details.register ?? missing,
    'operator.vatId': details.vatId ?? missing,
    'operator.dpo': details.dpo ?? missing,
    'hosting.provider': details.hosting ?? missing,
    'mail.provider': details.mailProvider ?? missing,
    brand: site.brand,
    origin: site.origin,
  };
  const configured = !!details.name && !!details.address && !!details.email;
  const optional: Record<string, string | null> = {
    'operator.representative': details.representative,
    'operator.register': details.register,
    'operator.vatId': details.vatId,
    'operator.dpo': details.dpo,
    'operator.phone': details.phone,
  };
  const production = process.env.FM_ENV === 'production';
  const prepare = (body: string) =>
    body
      // Optional sections disappear when the operator has not set the value.
      .replace(/<!-- if ([\w.]+) -->\n?([\s\S]*?)<!-- endif -->\n?/g, (_, key: string, inner: string) =>
        optional[key] ? inner : '',
      )
      // Notes for the operator: hidden in production, highlighted elsewhere so they get addressed.
      .replace(/^\[Operator: ([^\]]*)\]$/gm, (_, note: string) => (production ? '' : `> **Operator:** ${note}`))
      .replace(/ ?\[Operator: ([^\]]*)\]/g, (_, note: string) => (production ? '' : ` **[Operator: ${note}]**`));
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
