import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Consistent section spacing, eyebrow and heading. */
export function Section({
  id,
  eyebrow,
  title,
  lead,
  children,
  className,
  align = 'left',
  tone = 'plain',
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  lead?: string;
  children?: ReactNode;
  className?: string;
  align?: 'left' | 'center';
  tone?: 'plain' | 'tint';
}) {
  return (
    <section id={id} className={cn('py-20 md:py-28', tone === 'tint' && 'bg-petal-50/70', className)}>
      <div className="mx-auto max-w-6xl px-5">
        <div className={cn('max-w-2xl', align === 'center' && 'mx-auto text-center')}>
          {eyebrow ? <p className="eyebrow mb-3 text-primary">{eyebrow}</p> : null}
          <h2 className="text-3xl font-semibold leading-tight sm:text-4xl">{title}</h2>
          {lead ? <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{lead}</p> : null}
        </div>
        {children ? <div className="mt-12">{children}</div> : null}
      </div>
    </section>
  );
}
