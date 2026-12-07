import { type Broker, categoryLabels } from '@forget-me/catalog';
import { useLocale } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { AutomationBadge } from './automation-badge';

/** Compact card linking to a broker's page. Data attributes feed the client-side filter. */
export function BrokerCard({ broker }: { broker: Broker }) {
  const locale = useLocale() as Locale;
  return (
    <li
      data-broker
      data-name={broker.name.toLowerCase()}
      data-categories={broker.categories.join(' ')}
      data-jurisdictions={broker.jurisdictions.join(' ')}
      data-automation={broker.automation}
    >
      <Link
        href={{ pathname: '/data-brokers/[id]', params: { id: broker.id } }}
        className="group flex h-full flex-col rounded-xl border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-petal-300 hover:shadow-md"
      >
        <div className="flex items-start justify-between gap-3">
          <span className="font-semibold leading-snug group-hover:text-primary">{broker.name}</span>
          <AutomationBadge
            mode={broker.automation}
            pending={broker.verification === 'unverified'}
            className="shrink-0"
          />
        </div>
        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{broker.summary[locale]}</p>
        <p className="mt-auto pt-4 text-xs text-muted-foreground">
          {broker.categories.map((category) => categoryLabels[category][locale]).join(' · ')}
        </p>
      </Link>
    </li>
  );
}
