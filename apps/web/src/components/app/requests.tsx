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
  team: (item) => item.status === 'action-needed' || item.status === 'failed',
};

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
          <TabsTrigger value="team">{t('filterTeam')}</TabsTrigger>
        </TabsList>
      </Tabs>
      {!data ? (
        <Skeleton className="h-96 w-full" />
      ) : list.length ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="hidden grid-cols-[1.6fr_1fr_0.8fr_24px] gap-4 border-b bg-muted/50 px-5 py-3 text-xs font-medium text-muted-foreground md:grid">
            <span>{t('colBroker')}</span>
            <span>{t('colStatus')}</span>
            <span>{t('colUpdated')}</span>
            <span />
          </div>
          <ul className="divide-y">
            {list.map((item) => (
              <li key={item.id}>
                <Link
                  href={{ pathname: '/app/requests/[id]', params: { id: item.id } }}
                  className="grid grid-cols-[1fr_auto] items-center gap-3 px-5 py-4 transition-colors hover:bg-muted/40 md:grid-cols-[1.6fr_1fr_0.8fr_24px] md:gap-4"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{item.brokerName}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.categories
                        .map((c) => categoryLabels[c as keyof typeof categoryLabels]?.[locale] ?? c)
                        .join(' · ')}
                      {item.round > 1 ? ` · ${t('round', { round: item.round })}` : ''}
                    </span>
                  </span>
                  <CaseBadge
                    status={item.status}
                    outcome={item.outcome}
                    className="justify-self-end md:justify-self-start"
                  />
                  <span className="hidden text-sm text-muted-foreground md:block">
                    {formatDateTime(item.lastEventAt, locale)}
                  </span>
                  <ChevronRightIcon className="hidden size-4 text-muted-foreground md:block" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-muted-foreground">{t('empty')}</p>
      )}
    </div>
  );
}
