'use client';

import { useParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useTransition } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';
import { type Locale, routing } from '@/i18n/routing';
import { cn } from '@/lib/utils';

const labels: Record<Locale, string> = { en: 'EN', de: 'DE' };
const names: Record<Locale, string> = { en: 'English', de: 'Deutsch' };

/** Switches language while staying on the translated version of the current page. */
export function LanguageSwitch({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  const locale = useLocale() as Locale;
  const t = useTranslations('nav');
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const [pending, startTransition] = useTransition();
  return (
    <fieldset
      className={cn(
        'inline-flex items-center rounded-md border p-0.5',
        tone === 'light' ? 'border-white/20' : 'border-border',
      )}
    >
      <legend className="sr-only">{t('language')}</legend>
      {routing.locales.map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-label={names[option]}
          aria-pressed={option === locale}
          disabled={pending}
          onClick={() =>
            startTransition(() => {
              // biome-ignore lint/suspicious/noExplicitAny: params match the current route's dynamic segments.
              router.replace({ pathname, params } as any, { locale: option });
            })
          }
          className={cn(
            'eyebrow rounded px-2 py-1 transition-colors',
            option === locale
              ? tone === 'light'
                ? 'bg-white/15 text-white'
                : 'bg-secondary text-secondary-foreground'
              : tone === 'light'
                ? 'text-white/60 hover:text-white'
                : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {labels[option]}
        </button>
      ))}
    </fieldset>
  );
}
