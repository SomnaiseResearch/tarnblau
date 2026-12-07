'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { SelfServiceReason } from './hooks';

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

/**
 * A case's status, or its outcome once completed. Cases that wait for the person say so instead of "with our team":
 * form and post brokers, and brokers that asked for their form or an original authorisation.
 */
export function CaseBadge({
  status,
  outcome,
  selfService = null,
  className,
}: {
  status: string;
  outcome: string | null;
  selfService?: SelfServiceReason | null;
  className?: string;
}) {
  const t = useTranslations();
  const done = status === 'completed' && outcome;
  const label = done
    ? t(`outcome.${outcome}`)
    : selfService === 'assisted'
      ? t('status.selfService')
      : selfService
        ? t('status.needsYou')
        : t(`status.${status}`);
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        done ? outcomeTone[outcome!] : selfService === 'assisted' ? tone.queued : tone[status],
        className,
      )}
    >
      {label}
    </span>
  );
}
