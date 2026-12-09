'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { CaseState } from './hooks';

/**
 * A case as the person sees it: done, with what the broker confirmed (deleted, no data held, blocked for further use),
 * or in progress. Every step in between runs on its own, so there is nothing else to show.
 */
export function CaseBadge({
  state,
  outcome,
  className,
}: {
  state: CaseState;
  outcome: string | null;
  className?: string;
}) {
  const t = useTranslations();
  const done = state === 'done' && outcome;
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        done ? 'bg-success-soft text-success' : 'bg-info-soft text-primary',
        className,
      )}
    >
      {done ? t(`outcome.${outcome}`) : t('status.active')}
    </span>
  );
}
