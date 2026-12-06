import { getTranslations } from 'next-intl/server';
import { site, stats } from '@/lib/site';

/** Numbers straight from the catalog bundle, so they are never out of date. */
export async function StatsStrip() {
  const t = await getTranslations('home');
  const { total, automated } = stats();
  const items = [
    [String(total), t('statBrokers')],
    [String(automated), t('statAutomated')],
    [String(site.letterLanguages), t('statLanguages')],
    ['0', t('statTrackers')],
  ];
  return (
    <section className="border-b border-border bg-background">
      <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-px px-5 md:grid-cols-4">
        {items.map(([value, label]) => (
          <div key={label} className="py-8 md:py-10">
            <dt className="sr-only">{label}</dt>
            <dd className="text-3xl font-semibold tabular-nums tracking-tight text-foreground md:text-4xl">{value}</dd>
            <dd className="mt-1 text-sm text-muted-foreground">{label}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
