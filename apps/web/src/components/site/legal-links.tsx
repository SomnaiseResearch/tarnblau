import { useTranslations } from 'next-intl';
import { Fragment } from 'react';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';

const pages = ['/imprint', '/privacy', '/terms', '/accessibility'] as const;

/** Imprint, privacy notice, terms and accessibility statement, for pages without the site footer. */
export function LegalLinks({ className }: { className?: string }) {
  const t = useTranslations('footer');
  const labels = {
    '/imprint': t('imprint'),
    '/privacy': t('privacy'),
    '/terms': t('terms'),
    '/accessibility': t('accessibility'),
  };
  return (
    <p className={cn('text-xs text-muted-foreground', className)}>
      {pages.map((href, index) => (
        <Fragment key={href}>
          {index > 0 ? ' · ' : null}
          <Link href={href} className="hover:text-foreground hover:underline">
            {labels[href]}
          </Link>
        </Fragment>
      ))}
    </p>
  );
}
