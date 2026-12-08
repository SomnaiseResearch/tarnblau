import { getTranslations } from 'next-intl/server';
import { PixelIcon } from '@/components/pixel/pixel-icon';
import { Badge } from '@/components/ui/badge';

/** A static rendering of the dashboard with example data, built from the same visual language as the app. */
export async function DashboardPreview() {
  const t = await getTranslations('preview');
  const segments = 24;
  const done = 15;
  const rows = [
    { name: 'Personensuche Nord', state: 'deleted' as const },
    { name: 'Adressdienst Süd', state: 'noData' as const },
    { name: 'Lead Data Europe', state: 'waiting' as const },
    { name: 'Werbelisten GmbH', state: 'team' as const },
  ];
  const tone = {
    deleted: 'bg-success-soft text-success',
    noData: 'bg-success-soft text-success',
    waiting: 'bg-info-soft text-primary',
    team: 'bg-warning-soft text-warning',
  };
  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-xl shadow-ink-900/10">
      <div className="flex items-center gap-2 border-b bg-muted/60 px-4 py-3">
        <span className="size-2.5 rounded-full bg-[#f2b8b5]" />
        <span className="size-2.5 rounded-full bg-sun-300" />
        <span className="size-2.5 rounded-full bg-[#b9dfc9]" />
        <span className="eyebrow ml-3 text-muted-foreground">{t('subtitle')}</span>
      </div>
      <div className="grid gap-6 p-6 md:grid-cols-[1.2fr_1fr]">
        <div className="rounded-xl bg-ink-900 p-6 text-white dark:border dark:border-border">
          <p className="eyebrow text-petal-300">{t('title')}</p>
          <p className="mt-3 text-5xl font-semibold tabular-nums">
            62<span className="text-2xl text-white/60">%</span>
          </p>
          <p className="text-sm text-white/65">{t('resolved')}</p>
          <div className="mt-5 flex gap-1" aria-hidden="true">
            {Array.from({ length: segments }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of identical segments
              <span key={i} className={`h-2.5 flex-1 ${i < done ? 'bg-petal-300' : 'bg-white/15'}`} />
            ))}
          </div>
          <p className="mt-4 flex items-center gap-2 text-xs text-white/60">
            <PixelIcon name="calendar" size={12} />
            {t('nextRound')}
          </p>
        </div>
        <div>
          <p className="text-sm font-semibold">{t('activity')}</p>
          <ul className="mt-3 space-y-3">
            {rows.map((row) => (
              <li key={row.name} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate font-medium">{row.name}</span>
                <Badge variant="outline" className={`border-0 ${tone[row.state]}`}>
                  {t(row.state)}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
