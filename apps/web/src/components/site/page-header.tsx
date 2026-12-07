import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { jsonLd } from '@/lib/seo';
import { cn } from '@/lib/utils';

export interface Crumb {
  name: string;
  href: string;
}

/** Header band for subpages: breadcrumbs (with BreadcrumbList data), eyebrow, title and lead. */
export function PageHeader({
  crumbs,
  eyebrow,
  title,
  lead,
  children,
  className,
}: {
  crumbs?: Crumb[];
  eyebrow?: string;
  title: string;
  lead?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const t = useTranslations('nav');
  return (
    <section
      className={cn('relative overflow-hidden border-b bg-gradient-to-b from-petal-50 to-background', className)}
    >
      <div className="pixel-grid-light absolute inset-0" aria-hidden="true" />
      <div className="relative mx-auto max-w-6xl px-5 pb-12 pt-10 md:pb-16 md:pt-14">
        {crumbs?.length ? (
          <>
            <nav aria-label={t('breadcrumb')} className="mb-6 text-sm text-muted-foreground">
              <ol className="flex flex-wrap items-center gap-1.5">
                {crumbs.map((crumb, index) => (
                  <li key={crumb.href} className="flex items-center gap-1.5">
                    {index > 0 ? <span aria-hidden="true">/</span> : null}
                    {index < crumbs.length - 1 ? (
                      <a href={crumb.href} className="hover:text-foreground">
                        {crumb.name}
                      </a>
                    ) : (
                      <span aria-current="page" className="text-foreground">
                        {crumb.name}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
            <script
              {...jsonLd({
                '@context': 'https://schema.org',
                '@type': 'BreadcrumbList',
                itemListElement: crumbs.map((crumb, index) => ({
                  '@type': 'ListItem',
                  position: index + 1,
                  name: crumb.name,
                  item: crumb.href,
                })),
              })}
            />
          </>
        ) : null}
        {eyebrow ? <p className="eyebrow mb-3 text-primary">{eyebrow}</p> : null}
        <h1 className="max-w-3xl text-4xl font-semibold leading-tight sm:text-5xl">{title}</h1>
        {lead ? <div className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">{lead}</div> : null}
        {children}
      </div>
    </section>
  );
}
