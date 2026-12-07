'use client';

import { categoryLabels } from '@forget-me/catalog';
import { ChevronRightIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import useSWR from 'swr';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { fetcher } from '@/lib/api';
import { type CaseListItem, formatDateTime } from './hooks';
import { CaseBadge } from './status-badge';

const filters: Record<string, (item: CaseListItem) => boolean> = {
  all: () => true,
  active: (item) => ['queued', 'sent', 'awaiting-reply'].includes(item.status),
  done: (item) => item.status === 'completed',
  you: (item) => item.status === 'action-needed' && item.selfService !== null,
  team: (item) => (item.status === 'action-needed' && !item.selfService) || item.status === 'failed',
};

/**
 * Columns of the list header and of every row: the status column stays wide enough for the longest badge. From 2xl
 * the categories leave the broker cell for a column of their own, so wide screens get one line per case.
 */
const columns =
  'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_1.5rem] xl:grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_1.5rem] 2xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_minmax(13rem,1fr)_minmax(0,0.7fr)_1.5rem]';

/** All cases of the person with status filters. */
export function Requests() {
  const t = useTranslations('app');
  const locale = useLocale() as Locale;
  const [filter, setFilter] = useState('all');
  const { data } = useSWR<{ cases: CaseListItem[] }>('/api/dashboard/cases', fetcher, { refreshInterval: 30_000 });
  const list = (data?.cases ?? []).filter(filters[filter]!);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t('requests')}</h1>
      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList>
          <TabsTrigger value="all">{t('filterAll')}</TabsTrigger>
          <TabsTrigger value="active">{t('filterActive')}</TabsTrigger>
          <TabsTrigger value="done">{t('filterDone')}</TabsTrigger>
          <TabsTrigger value="you">{t('filterYou')}</TabsTrigger>
          <TabsTrigger value="team">{t('filterTeam')}</TabsTrigger>
        </TabsList>
      </Tabs>
      {!data ? (
        <Skeleton className="h-96 w-full" />
      ) : list.length ? (
        <div className="overflow-clip rounded-xl border bg-card">
          <div
            className={`sticky top-14 z-10 hidden gap-4 border-b bg-muted px-5 py-3 text-xs font-medium text-muted-foreground md:grid lg:top-0 ${columns}`}
          >
            <span>{t('colBroker')}</span>
            <span className="hidden 2xl:block">{t('colCategories')}</span>
            <span>{t('colStatus')}</span>
            <span>{t('colUpdated')}</span>
            <span />
          </div>
          <ul className="divide-y">
            {list.map((item) => {
              const categories = `${item.categories
                .map((c) => categoryLabels[c as keyof typeof categoryLabels]?.[locale] ?? c)
                .join(' · ')}${item.round > 1 ? ` · ${t('round', { round: item.round })}` : ''}`;
              return (
                <li key={item.id}>
                  <Link
                    href={{ pathname: '/app/requests/[id]', params: { id: item.id } }}
                    className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/40 md:gap-4 ${columns}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium" title={item.brokerName}>
                        {item.brokerName}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground 2xl:hidden" title={categories}>
                        {categories}
                      </span>
                    </span>
                    <span className="hidden truncate text-sm text-muted-foreground 2xl:block" title={categories}>
                      {categories}
                    </span>
                    <CaseBadge
                      status={item.status}
                      outcome={item.outcome}
                      selfService={item.selfService}
                      className="justify-self-end md:justify-self-start"
                    />
                    <span className="hidden text-sm text-muted-foreground md:block">
                      {formatDateTime(item.lastEventAt, locale)}
                    </span>
                    <ChevronRightIcon className="hidden size-4 text-muted-foreground md:block" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="text-muted-foreground">{t('empty')}</p>
      )}
    </div>
  );
}
