import Image from 'next/image';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { LanguageSwitch } from '@/components/site/language-switch';
import { LegalLinks } from '@/components/site/legal-links';
import { Logo } from '@/components/site/logo';
import type { Locale } from '@/i18n/routing';
import { site, stats } from '@/lib/site';

/** Split layout for sign-in and sign-up: the form on the right, the pixel night scene on the left. */
export default async function AuthLayout({ children, params }: LayoutProps<'/[locale]'>) {
  setRequestLocale((await params).locale as Locale);
  const t = await getTranslations('home');
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden overflow-hidden bg-ink-950 text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pixel-grid absolute inset-0" aria-hidden="true" />
        <Logo tone="light" className="relative" />
        <div className="relative">
          <Image
            src="/assets/pixel-postlicht.svg"
            alt=""
            width={640}
            height={560}
            className="pixelated w-full max-w-md rounded-2xl border border-white/10"
            priority
          />
          <p className="mt-8 max-w-md text-2xl font-semibold leading-snug">
            {t('title')} <span className="text-petal-300">{t('highlight')}</span>
          </p>
          <p className="mt-3 max-w-md text-white/65">{t('lead', { brand: site.brand, count: stats().total })}</p>
        </div>
        <p className="relative text-xs text-white/50">
          {t('trust1')} · {t('trust2')} · {t('trust3')}
        </p>
      </aside>
      <main id="main" className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex items-center justify-between">
          <Logo className="lg:invisible" />
          <LanguageSwitch />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</div>
        <LegalLinks className="text-center" />
      </main>
    </div>
  );
}
