'use client';

import { ArrowRightIcon } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import useSWR from 'swr';
import { PixelIcon, type PixelIconName } from '@/components/pixel/pixel-icon';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import { api, fetcher } from '@/lib/api';
import { eventKey, formatDateTime, type Summary, useSession } from './hooks';

function Stat({ label, value, icon, tone }: { label: string; value: number; icon: PixelIconName; tone: string }) {
  return (
    <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm text-wrap hyphens-auto break-words text-muted-foreground">{label}</p>
        <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tone}`}>
          <PixelIcon name={icon} size={16} />
        </span>
      </div>
      <p className="text-3xl font-semibold tabular-nums 2xl:text-4xl">{value}</p>
    </div>
  );
}

/**
 * Columns of both overview rows, so the cards line up. Up to 2xl the right column gets more room to keep the stat
 * labels on one or two lines.
 */
const rows =
  'grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:gap-6 2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]';

/** Bars for the last 30 days: requests sent and confirmations received, at a fixed height and a wide aspect. */
function History({ history }: { history: Summary['history'] }) {
  const t = useTranslations('app');
  const format = useFormatter();
  const days = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.now() - (29 - index) * 86_400_000).toISOString().slice(0, 10);
    const sent = history.find((row) => row.day === date && row.type === 'request.sent')?.n ?? 0;
    const done = history.find((row) => row.day === date && row.type === 'case.completed')?.n ?? 0;
    return { date, sent, done };
  });
  const max = Math.max(1, ...days.map((day) => Math.max(day.sent, day.done)));
  const sent = days.reduce((sum, day) => sum + day.sent, 0);
  const done = days.reduce((sum, day) => sum + day.done, 0);
  const label = (date: string) => format.dateTime(new Date(date), { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return (
    <section className="flex flex-col rounded-xl border bg-card p-5 xl:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="font-semibold">{t('history')}</h2>
        <div className="flex gap-5 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <span className="size-2.5 bg-petal-300" /> {t('historySent')}
            <span className="font-medium text-foreground tabular-nums">{sent}</span>
          </span>
          <span className="flex items-center gap-2">
            <span className="size-2.5 bg-leaf-400" /> {t('historyResolved')}
            <span className="font-medium text-foreground tabular-nums">{done}</span>
          </span>
        </div>
      </div>
      <div
        className="relative mt-6 h-48 xl:h-56"
        role="img"
        aria-label={`${t('history')}: ${t('historySent')} ${sent}, ${t('historyResolved')} ${done}`}
      >
        <div
          className="absolute inset-y-0 left-0 flex w-8 flex-col justify-between text-[11px] leading-none text-muted-foreground tabular-nums"
          aria-hidden="true"
        >
          <span className="-translate-y-1/2">{max}</span>
          <span className="translate-y-1/2">0</span>
        </div>
        <div className="absolute inset-y-0 right-0 left-8 border-b">
          <div className="absolute inset-0 flex flex-col justify-between" aria-hidden="true">
            {[0, 1, 2].map((line) => (
              <span key={line} className="border-t border-dashed" />
            ))}
            <span />
          </div>
          <div className="absolute inset-0 flex items-end gap-1">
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
        </div>
      </div>
      <div className="mt-2 ml-8 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
        <span>{label(days[0]!.date)}</span>
        <span>{label(days[days.length - 1]!.date)}</span>
      </div>
    </section>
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

      <div className={rows}>
        <section className="relative flex flex-col overflow-hidden rounded-2xl bg-ink-900 p-7 text-white dark:border dark:border-border xl:p-8">
          <div className="pixel-grid absolute inset-0 opacity-60" aria-hidden="true" />
          <div className="relative flex flex-1 flex-col">
            <p className="eyebrow text-petal-300">{t('progressTitle')}</p>
            <p className="mt-4 text-6xl font-semibold tabular-nums 2xl:text-7xl">
              {data.progress}
              <span className="text-3xl text-white/60 2xl:text-4xl">%</span>
            </p>
            <p className="mt-1 text-white/70">
              {t('progressResolved', { resolved: totals.resolved, total: totals.brokers })}
            </p>
            <div className="mt-6 flex gap-1 xl:mt-auto xl:pt-8" aria-hidden="true">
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
        <div className="grid grid-cols-2 gap-4 xl:gap-6">
          <Stat label={t('statBrokers')} value={totals.brokers} icon="db" tone="bg-petal-100 text-primary" />
          <Stat label={t('statResolved')} value={totals.resolved} icon="shield" tone="bg-success-soft text-success" />
          <Stat label={t('statInProgress')} value={totals.inProgress} icon="clock" tone="bg-info-soft text-primary" />
          <Stat label={t('statTeam')} value={totals.handledByTeam} icon="user" tone="bg-warning-soft text-warning" />
          {totals.needsYou ? (
            <p className="col-span-2 text-sm font-medium text-warning">
              {t('needsYouCount', { count: totals.needsYou })}{' '}
              <Link href="/app/requests" className="text-primary hover:underline">
                {t('requests')}
              </Link>
            </p>
          ) : null}
          {totals.selfService ? (
            <p className="col-span-2 text-sm text-muted-foreground">
              {t('selfServiceCount', { count: totals.selfService })}{' '}
              <Link href="/app/requests" className="font-medium text-primary hover:underline">
                {t('requests')}
              </Link>
            </p>
          ) : null}
        </div>
      </div>

      <div className={rows}>
        <History history={data.history} />
        <section className="rounded-xl border bg-card p-5 xl:p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{t('activity')}</h2>
            <Button asChild variant="link" size="sm" className="px-0">
              <Link href="/app/requests">
                {t('viewAll')} <ArrowRightIcon />
              </Link>
            </Button>
          </div>
          {data.recent.length ? (
            <ol className="mt-4 divide-y">
              {data.recent.slice(0, 8).map((event) => (
                <li
                  key={event.id}
                  className="flex items-start justify-between gap-4 py-2.5 text-sm first:pt-0 last:pb-0"
                >
                  <Link
                    href={{ pathname: '/app/requests/[id]', params: { id: event.caseId } }}
                    className="min-w-0 hover:text-primary"
                  >
                    <span className="block truncate font-medium">{event.brokerName}</span>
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
      </div>
    </div>
  );
}
