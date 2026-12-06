import type { AutomationMode } from '@forget-me/catalog';
import { useTranslations } from 'next-intl';
import { PixelIcon } from '@/components/pixel/pixel-icon';
import { cn } from '@/lib/utils';

const styles: Record<AutomationMode, string> = {
  email: 'bg-success-soft text-success',
  assisted: 'bg-warning-soft text-warning',
  unsupported: 'bg-muted text-muted-foreground',
};

export function AutomationBadge({ mode, className }: { mode: AutomationMode; className?: string }) {
  const t = useTranslations('brokers');
  return (
    <span
      className={cn('eyebrow inline-flex items-center gap-1.5 rounded px-2 py-1 text-[10px]', styles[mode], className)}
    >
      <PixelIcon name={mode === 'email' ? 'send' : mode === 'assisted' ? 'user' : 'book'} size={11} />
      {t(`automation_${mode}`)}
    </span>
  );
}
