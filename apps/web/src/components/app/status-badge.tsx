'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

const tone: Record<string, string> = {
  queued: 'bg-muted text-muted-foreground',
  sent: 'bg-info-soft text-primary',
  'awaiting-reply': 'bg-info-soft text-primary',
  'action-needed': 'bg-warning-soft text-warning',
  completed: 'bg-success-soft text-success',
  failed: 'bg-destructive/10 text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
};

const outcomeTone: Record<string, string> = {
  deleted: 'bg-success-soft text-success',
  'no-data': 'bg-success-soft text-success',
  suppressed: 'bg-success-soft text-success',
  rejected: 'bg-destructive/10 text-destructive',
  unresponsive: 'bg-warning-soft text-warning',
  unsupported: 'bg-muted text-muted-foreground',
};

/** A case's status, or its outcome once completed. Form and post brokers say so instead of "with our team". */
export function CaseBadge({
  status,
  outcome,
  selfService = false,
  className,
}: {
  status: string;
  outcome: string | null;
  selfService?: boolean;
  className?: string;
}) {
  const t = useTranslations();
  const done = status === 'completed' && outcome;
  const label = done ? t(`outcome.${outcome}`) : selfService ? t('status.selfService') : t(`status.${status}`);
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        done ? outcomeTone[outcome!] : selfService ? tone.queued : tone[status],
        className,
      )}
    >
      {label}
    </span>
  );
}
