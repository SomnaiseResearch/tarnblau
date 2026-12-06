import { brokers, type Category, categories, categoryDescriptions, categoryLabels } from '@forget-me/catalog';
import { ArrowRightIcon } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { PixelIcon, type PixelIconName } from '@/components/pixel/pixel-icon';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { Section } from './section';

const icons: Partial<Record<Category, PixelIconName>> = {
  'people-search': 'search',
  'b2b-contacts': 'user',
  'address-trading': 'inbox',
  'marketing-lists': 'file',
  'credit-bureau': 'shield',
  'business-information': 'book',
  'company-directory': 'grid',
  'phone-directory': 'bell',
  'ad-tech': 'eye',
  'data-enrichment': 'db',
};

export async function Coverage() {
  const t = await getTranslations('home');
  const locale = (await getLocale()) as Locale;
  const counts = new Map<Category, number>();
  for (const broker of brokers) {
    if (broker.status !== 'active') continue;
    for (const category of broker.categories) counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const shown = categories.filter((category) => (counts.get(category) ?? 0) > 0).slice(0, 8);
  return (
    <Section eyebrow={t('coverageEyebrow')} title={t('coverageTitle')} lead={t('coverageLead')}>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {shown.map((category) => (
          <li key={category}>
            <Link
              href={{ pathname: '/data-brokers/categories/[category]', params: { category } }}
              className="group flex h-full flex-col rounded-xl border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-petal-300 hover:shadow-md"
            >
              <span className="grid size-9 place-items-center rounded-lg bg-petal-100 text-primary">
                <PixelIcon name={icons[category] ?? 'db'} size={18} />
              </span>
              <span className="mt-4 font-semibold">{categoryLabels[category][locale]}</span>
              <span className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                {categoryDescriptions[category][locale]}
              </span>
              <span className="eyebrow mt-4 text-primary">
                {t('coverageCount', { count: counts.get(category) ?? 0 })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-10">
        <Button asChild variant="outline" size="lg">
          <Link href="/data-brokers">
            {t('coverageCta')} <ArrowRightIcon />
          </Link>
        </Button>
      </div>
    </Section>
  );
}
