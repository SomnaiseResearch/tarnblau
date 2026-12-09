import {
  type Broker,
  brokerById,
  brokers,
  categoryLabels,
  dataCategoryLabels,
  identifierLabels,
  transferBasis,
} from '@tarnblau/catalog';
import { ArrowRightIcon, ExternalLinkIcon, MailIcon } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AutomationBadge } from '@/components/brokers/automation-badge';
import { BrokerCard } from '@/components/brokers/broker-card';
import { PixelIcon } from '@/components/pixel/pixel-icon';
import { SiteHeader } from '@/components/site/header';
import { PageHeader } from '@/components/site/page-header';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { type Locale, routing } from '@/i18n/routing';
import { formatDate, hostOf, jurisdictionLabel, relatedBrokers } from '@/lib/brokers';
import { absoluteUrl, jsonLd, pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

type Props = PageProps<'/[locale]/data-brokers/[id]'>;

export function generateStaticParams() {
  return routing.locales.flatMap((locale) =>
    brokers.filter((broker) => broker.status === 'active').map((broker) => ({ locale, id: broker.id })),
  );
}

export const dynamicParams = false;

/** An e-mail entry that is not verified yet: production does not write to it, so no page promises that it does. */
const pending = (broker: Broker) => broker.automation === 'email' && broker.verification === 'unverified';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  const broker = brokerById.get(id);
  if (!broker) return {};
  const t = await getTranslations({ locale, namespace: 'brokers' });
  const summary = broker.summary[locale];
  // Only brokers we write to by e-mail are described as handled automatically.
  const description = pending(broker)
    ? t('detailMetaDescription_unverified', { name: broker.name, summary })
    : broker.automation === 'email'
      ? t('detailMetaDescription', { name: broker.name, summary, brand: site.brand })
      : t(`detailMetaDescription_${broker.automation}`, { name: broker.name, summary });
  return pageMetadata({
    locale,
    href: { pathname: '/data-brokers/[id]', params: { id } },
    title: `${t('detailMetaTitle', { name: broker.name })} · ${site.brand}`,
    description: description.slice(0, 300),
  });
}

export default async function BrokerPage({ params }: Props) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  const broker = brokerById.get(id);
  if (broker?.status !== 'active') notFound();
  const t = await getTranslations('brokers');
  const { removal } = broker;
  const related = relatedBrokers(broker);
  const verifiedKey =
    broker.verification === 'verified' ? 'verified' : broker.verification === 'partial' ? 'partial' : 'unverified';
  const needs = removal.identifiers.length ? removal.identifiers : [];
  const issueUrl = `${site.github}/issues/new?template=broker-correction.yml&title=${encodeURIComponent(`Correction: ${broker.name}`)}`;
  const waiting = pending(broker);
  const help = waiting
    ? t('automationHelp_unverified', { brand: site.brand })
    : t(`automationHelp_${broker.automation}`, { brand: site.brand });
  // Brokers whose data is only about people at work: requests go out only to people who switch them on.
  const audienceNote = broker.audience === 'professionals' ? t('audienceProfessionals', { brand: site.brand }) : null;
  // Outside the EEA without an adequacy decision: requests go out only with the person's explicit consent.
  const consentNote =
    broker.automation === 'email' && !waiting && transferBasis(broker) === 'consent'
      ? t('transferConsent', { brand: site.brand })
      : null;

  const faq = [
    {
      q: t('faqHow', { name: broker.name }),
      a: removal.email
        ? waiting
          ? t('faqHowAnswerEmailSelf', { email: removal.email })
          : t('faqHowAnswerEmail', { email: removal.email, brand: site.brand })
        : removal.formUrl
          ? t('faqHowAnswerForm', { url: removal.formUrl, brand: site.brand })
          : help,
    },
    { q: t('faqAgents', { name: broker.name }), a: t(`agents_${removal.agents}`) },
  ];

  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageHeader
          crumbs={[
            { name: t('breadcrumbHome'), href: absoluteUrl('/', locale) },
            { name: t('directoryTitle'), href: absoluteUrl('/data-brokers', locale) },
            { name: broker.name, href: absoluteUrl({ pathname: '/data-brokers/[id]', params: { id } }, locale) },
          ]}
          eyebrow={broker.categories.map((category) => categoryLabels[category][locale]).join(' · ')}
          title={t('detailMetaTitle', { name: broker.name })}
          lead={broker.summary[locale]}
        >
          <div className="mt-6 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <AutomationBadge mode={broker.automation} pending={waiting} />
            <span>{t(verifiedKey, { date: formatDate(broker.verifiedAt, locale) })}</span>
            <a
              href={broker.website}
              rel="nofollow noopener"
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              {hostOf(broker.website)} <ExternalLinkIcon className="size-3.5" />
            </a>
          </div>
        </PageHeader>

        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 lg:grid-cols-[1fr_340px]">
          <div className="space-y-12">
            <section>
              <h2 className="text-2xl font-semibold">{t('removeTitle', { name: broker.name })}</h2>
              <ol className="mt-6 space-y-5">
                {removal.email ? (
                  <li className="rounded-xl border bg-card p-5">
                    <p className="text-sm text-muted-foreground">{t('removeEmail')}</p>
                    <a
                      href={`mailto:${removal.email}`}
                      className="mt-1 inline-flex items-center gap-2 text-lg font-semibold text-primary"
                    >
                      <MailIcon className="size-4" /> {removal.email}
                    </a>
                  </li>
                ) : null}
                {removal.formUrl ? (
                  <li className="rounded-xl border bg-card p-5">
                    <p className="text-sm text-muted-foreground">{t('removeForm')}</p>
                    <a
                      href={removal.formUrl}
                      rel="nofollow noopener"
                      className="mt-1 inline-flex items-center gap-2 break-all font-semibold text-primary"
                    >
                      {hostOf(removal.formUrl)} <ExternalLinkIcon className="size-4 shrink-0" />
                    </a>
                  </li>
                ) : null}
                {removal.postal ? (
                  <li className="rounded-xl border bg-card p-5">
                    <p className="text-sm text-muted-foreground">{t('removePostal')}</p>
                    <p className="mt-1 font-medium">{removal.postal}</p>
                  </li>
                ) : null}
              </ol>
              <div className="mt-6 space-y-3 text-[15px]">
                <p className="font-medium">{t('removeNeeds', { name: broker.name })}</p>
                {needs.length ? (
                  <ul className="flex flex-wrap gap-2">
                    {needs.map((kind) => (
                      <li key={kind} className="rounded-md bg-secondary px-2.5 py-1 text-sm text-secondary-foreground">
                        {identifierLabels[kind][locale]}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">{t('removeNeedsNone')}</p>
                )}
                <ul className="space-y-2 pt-2 text-muted-foreground">
                  <li className="flex gap-2">
                    <PixelIcon name="user" size={16} className="mt-0.5 shrink-0 text-primary" />
                    {t(`agents_${removal.agents}`)}
                  </li>
                  <li className="flex gap-2">
                    <PixelIcon name="lock" size={16} className="mt-0.5 shrink-0 text-primary" />
                    {t(`identity_${removal.identityCheck}`)}
                  </li>
                  {removal.suppressionList ? (
                    <li className="flex gap-2">
                      <PixelIcon name="shield" size={16} className="mt-0.5 shrink-0 text-primary" />
                      {t('suppression')}
                    </li>
                  ) : null}
                </ul>
                {removal.notes ? (
                  <p className="rounded-lg bg-petal-50 p-4 text-foreground/80">{removal.notes[locale]}</p>
                ) : null}
              </div>
            </section>

            <section>
              <h2 className="text-2xl font-semibold">{t('holds', { name: broker.name })}</h2>
              {broker.dataCategories.length ? (
                <ul className="mt-5 flex flex-wrap gap-2">
                  {broker.dataCategories.map((category) => (
                    <li key={category} className="rounded-md border bg-card px-3 py-1.5 text-sm">
                      {dataCategoryLabels[category][locale]}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-muted-foreground">{t('holdsUnknown')}</p>
              )}
              <p className="mt-6 text-sm font-medium">{t('covers')}</p>
              <p className="mt-1 text-[15px] text-muted-foreground">
                {broker.jurisdictions.map((tag) => jurisdictionLabel(tag, locale, t('eu'))).join(', ')}
              </p>
            </section>

            <section>
              <h2 className="text-2xl font-semibold">{t('sourcesTitle')}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{t('sourcesLead')}</p>
              <ul className="mt-5 space-y-3">
                {broker.sources.map((source) => (
                  <li key={source.url} className="rounded-lg border bg-card p-4 text-sm">
                    <a
                      href={source.url}
                      rel="nofollow noopener"
                      className="break-all font-medium text-primary hover:underline"
                    >
                      {source.url}
                    </a>
                    {source.evidence ? (
                      <blockquote className="mt-2 border-l-2 border-petal-300 pl-3 text-muted-foreground">
                        “{source.evidence}”
                      </blockquote>
                    ) : null}
                    <p className="mt-2 text-xs text-muted-foreground">{formatDate(source.checkedAt, locale)}</p>
                  </li>
                ))}
              </ul>
              <Button asChild variant="link" className="mt-3 px-0">
                <a href={issueUrl} rel="noopener">
                  {t('reportIssue')} <ArrowRightIcon />
                </a>
              </Button>
            </section>
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-2xl bg-ink-900 p-6 text-white shadow-xl shadow-ink-900/20 dark:border dark:border-border">
              <p className="eyebrow text-petal-300">{t('handleTitle', { brand: site.brand })}</p>
              <p className="mt-3 leading-relaxed text-white/80">{help}</p>
              {audienceNote ? <p className="mt-3 leading-relaxed text-white/80">{audienceNote}</p> : null}
              {consentNote ? <p className="mt-3 text-sm leading-relaxed text-white/70">{consentNote}</p> : null}
              <Button asChild variant="light" className="mt-6 w-full">
                <Link href="/signup">
                  {waiting || broker.automation === 'unsupported' || removal.agents === 'not-accepted'
                    ? t('handleCtaOther')
                    : t('handleCta', { brand: site.brand })}
                </Link>
              </Button>
            </div>
          </aside>
        </div>

        {related.length ? (
          <section className="border-t bg-petal-50/60 py-14">
            <div className="mx-auto max-w-6xl px-5">
              <h2 className="text-xl font-semibold">{t('related')}</h2>
              <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {related.map((other) => (
                  <BrokerCard key={other.id} broker={other} />
                ))}
              </ul>
            </div>
          </section>
        ) : null}
      </main>
      <script
        {...jsonLd({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faq.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
          })),
        })}
      />
    </>
  );
}
