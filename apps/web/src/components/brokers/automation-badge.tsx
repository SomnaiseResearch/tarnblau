import type { AutomationMode } from '@forget-me/catalog';
import { useTranslations } from 'next-intl';
import { PixelIcon } from '@/components/pixel/pixel-icon';
import { cn } from '@/lib/utils';

const styles: Record<AutomationMode, string> = {
  email: 'bg-success-soft text-success',
  assisted: 'bg-warning-soft text-warning',
  unsupported: 'bg-muted text-muted-foreground',
};

/**
 * How a broker's requests are filed. An e-mail entry that is not verified yet is shown as pending, because
 * production does not write to it until it is.
 */
export function AutomationBadge({
  mode,
  pending = false,
  className,
}: {
  mode: AutomationMode;
  pending?: boolean;
  className?: string;
}) {
  const t = useTranslations('brokers');
  const waiting = pending && mode === 'email';
  return (
    <span
      className={cn(
        'eyebrow inline-flex items-center gap-1.5 rounded px-2 py-1 text-[10px]',
        waiting ? styles.unsupported : styles[mode],
        className,
      )}
    >
      <PixelIcon
        name={waiting ? 'clock' : mode === 'email' ? 'send' : mode === 'assisted' ? 'user' : 'book'}
        size={11}
      />
      {waiting ? t('automation_unverified') : t(`automation_${mode}`)}
    </span>
  );
}
