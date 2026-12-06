'use client';

import { ArrowRightIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import useSWR from 'swr';
import { PixelIcon, type PixelIconName } from '@/components/pixel/pixel-icon';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import { api, fetcher } from '@/lib/api';
import { eventKey, formatDateTime, type Summary, useSession } from './hooks';

function Stat({ label, value, icon, tone }: { label: string; value: number; icon: PixelIconName; tone: string }) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{label}</p>
        <span className={`grid size-8 place-items-center rounded-lg ${tone}`}>
          <PixelIcon name={icon} size={16} />
        </span>
      </div>
      <p className="mt-3 text-3xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/** Bars for the last 30 days: requests sent and confirmations received. */
function History({ history }: { history: Summary['history'] }) {
  const t = useTranslations('app');
  const days = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.now() - (29 - index) * 86_400_000).toISOString().slice(0, 10);
    const sent = history.find((row) => row.day === date && row.type === 'request.sent')?.n ?? 0;
    const done = history.find((row) => row.day === date && row.type === 'case.completed')?.n ?? 0;
    return { date, sent, done };
  });
  const max = Math.max(1, ...days.map((day) => Math.max(day.sent, day.done)));
  return (
    <div className="rounded-xl border bg-card p-5">
      <p className="font-semibold">{t('history')}</p>
      <div className="mt-6 flex h-32 items-end gap-1" role="img" aria-label={t('history')}>
        {days.map((day) => (
          <div
            key={day.date}
            className="flex h-full flex-1 items-end gap-px"
            title={`${day.date}: ${day.sent} / ${day.done}`}
          >
            <span className="w-1/2 bg-petal-300" style={{ height: `${(day.sent / max) * 100}%` }} />
            <span className="w-1/2 bg-leaf-400" style={{ height: `${(day.done / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-4 flex gap-5 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className="size-2.5 bg-petal-300" /> {t('historySent')}
        </span>
        <span className="flex items-center gap-2">
          <span className="size-2.5 bg-leaf-400" /> {t('historyResolved')}
        </span>
      </div>
    </div>
  );
}

export function Overview() {
  const t = useTranslations('app');
  const events = useTranslations('events');
  const locale = useLocale();
  const { data: session } = useSession();
  const { data, mutate } = useSWR<Summary>('/api/dashboard/summary', fetcher, { refreshInterval: 30_000 });
  if (!data) return <Skeleton className="h-96 w-full" />;
  const { totals, profile } = data;
  const segments = 30;
  const filled = Math.round((data.progress / 100) * segments);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t('overview')}</h1>
      {profile?.status === 'paused' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-soft px-5 py-4 text-sm text-warning">
          {t('pausedBanner')}
          <Button size="sm" onClick={() => void api('/api/profile/resume', { body: {} }).then(() => mutate())}>
            {t('resume')}
          </Button>
        </div>
      ) : null}
      {profile?.status === 'revoked' || session?.profile?.status === 'revoked' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-5 py-4 text-sm text-destructive">
          {t('revokedBanner')}
          <Button asChild size="sm">
            <Link href="/app/onboarding">{t('setupCta')}</Link>
          </Button>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <section className="relative overflow-hidden rounded-2xl bg-ink-900 p-7 text-white">
          <div className="pixel-grid absolute inset-0 opacity-60" aria-hidden="true" />
          <div className="relative">
            <p className="eyebrow text-petal-300">{t('progressTitle')}</p>
            <p className="mt-4 text-6xl font-semibold tabular-nums">
              {data.progress}
              <span className="text-3xl text-white/60">%</span>
            </p>
            <p className="mt-1 text-white/70">
              {t('progressResolved', { resolved: totals.resolved, total: totals.brokers })}
            </p>
            <div className="mt-6 flex gap-1" aria-hidden="true">
              {Array.from({ length: segments }, (_, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed row of identical segments
                <span key={index} className={`h-3 flex-1 ${index < filled ? 'bg-petal-300' : 'bg-white/15'}`} />
              ))}
            </div>
            {profile?.nextCycleAt ? (
              <p className="mt-5 flex items-center gap-2 text-sm text-white/65">
                <PixelIcon name="calendar" size={14} />{' '}
                {t('nextRound', { date: formatDateTime(profile.nextCycleAt, locale) })}
              </p>
            ) : null}
          </div>
        </section>
        <div className="grid grid-cols-2 gap-4">
          <Stat label={t('statBrokers')} value={totals.brokers} icon="db" tone="bg-petal-100 text-primary" />
          <Stat label={t('statResolved')} value={totals.resolved} icon="shield" tone="bg-success-soft text-success" />
          <Stat label={t('statInProgress')} value={totals.inProgress} icon="clock" tone="bg-info-soft text-primary" />
          <Stat label={t('statTeam')} value={totals.handledByTeam} icon="user" tone="bg-warning-soft text-warning" />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <section className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between">
            <p className="font-semibold">{t('activity')}</p>
            <Button asChild variant="link" size="sm" className="px-0">
              <Link href="/app/requests">
                {t('viewAll')} <ArrowRightIcon />
              </Link>
            </Button>
          </div>
          {data.recent.length ? (
            <ol className="mt-4 space-y-3">
              {data.recent.slice(0, 8).map((event) => (
                <li key={event.id} className="flex items-start justify-between gap-4 text-sm">
                  <Link
                    href={{ pathname: '/app/requests/[id]', params: { id: event.caseId } }}
                    className="min-w-0 hover:text-primary"
                  >
                    <span className="font-medium">{event.brokerName}</span>
                    <span className="block text-muted-foreground">
                      {events.has(eventKey(event.type)) ? events(eventKey(event.type)) : event.type}
                    </span>
                  </Link>
                  <time className="shrink-0 text-xs text-muted-foreground" dateTime={event.createdAt}>
                    {formatDateTime(event.createdAt, locale)}
                  </time>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">{t('activityEmpty')}</p>
          )}
        </section>
        <History history={data.history} />
      </div>
    </div>
  );
}
