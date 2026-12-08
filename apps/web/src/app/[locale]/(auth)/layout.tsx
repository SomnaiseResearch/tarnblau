import { CheckIcon } from 'lucide-react';
import Image from 'next/image';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { LanguageSwitch } from '@/components/site/language-switch';
import { LegalLinks } from '@/components/site/legal-links';
import { Logo } from '@/components/site/logo';
import { ThemeSwitch } from '@/components/site/theme-switch';
import type { Locale } from '@/i18n/routing';
import { site, stats } from '@/lib/site';

/**
 * Split layout for sign-in, sign-up and password reset. From the lg breakpoint the pixel night scene fills the
 * left panel edge to edge, with the text in its sky, and the form sits in a column of fixed width on the right.
 * From xl the trust points share one line so the text stays above the hills on laptop screens; the courier only
 * flies in where the panel is wide enough to keep it clear of the headline, and from 2400px the text grows with
 * the scene. Small screens show the form alone.
 */
export default async function AuthLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const locale = (await params).locale as Locale;
  setRequestLocale(locale);
  // The logo leads to the website, also when sign-in runs on the app's own host.
  const website = `${site.origin}/${locale}`;
  const t = await getTranslations('home');
  const nav = await getTranslations('nav');
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow-md"
      >
        {nav('skip')}
      </a>
      <div className="grid min-h-dvh lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_36rem] 2xl:grid-cols-[minmax(0,1fr)_42rem]">
        <aside className="relative hidden overflow-hidden bg-ink-900 text-white lg:flex lg:flex-col">
          {/* Dims the sky behind the text and lays the dot grid over it; both fade out towards the meadow. */}
          <div
            className="absolute inset-0 bg-ink-950/50 [mask-image:linear-gradient(to_bottom,black_45%,transparent_75%)]"
            aria-hidden="true"
          />
          <div
            className="pixel-grid absolute inset-0 [mask-image:linear-gradient(to_bottom,black_25%,transparent_70%)]"
            aria-hidden="true"
          />
          <div className="relative z-10 shrink-0 p-10 xl:p-12 2xl:p-16">
            <Logo tone="light" href={website} />
            <div className="mt-10 max-w-xl xl:mt-12 xl:max-w-2xl min-[150rem]:max-w-3xl">
              <p className="text-3xl font-semibold leading-tight xl:text-4xl 2xl:text-5xl min-[150rem]:text-6xl">
                {t('title')} <span className="text-petal-300">{t('highlight')}</span>
              </p>
              <p className="mt-5 leading-relaxed text-white/75 xl:text-lg min-[150rem]:text-xl">
                {t('lead', { brand: site.brand, count: stats().total })}
              </p>
              <ul className="mt-8 space-y-2.5 text-sm text-white/75 xl:flex xl:flex-wrap xl:gap-x-6 xl:gap-y-2 xl:space-y-0 min-[150rem]:text-base">
                {[t('trust1'), t('trust2'), t('trust3')].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <CheckIcon className="mt-0.5 size-4 shrink-0 text-leaf-400" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          {/*
            The scene fills the space below the text and is cropped from the top (sky) when that space is short, so
            the hills never sit behind the text, whatever the height of the window. Its sky starts in the panel colour.
          */}
          <div className="relative min-h-32 flex-1">
            <Image
              src="/assets/pixel-postlicht.svg"
              alt=""
              width={640}
              height={560}
              preload
              className="pixelated absolute inset-0 h-full w-full object-cover object-bottom"
            />
            {/* Blends the top edge of the cropped scene into the panel. */}
            <div
              className="absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-ink-900 to-transparent"
              aria-hidden="true"
            />
            <Image
              src="/assets/pixel-kurier.svg"
              alt=""
              width={168}
              height={108}
              className="pixelated absolute right-[12%] top-[8%] hidden w-60 animate-float 3xl:block"
            />
          </div>
        </aside>
        <main id="main" className="flex min-h-dvh flex-col px-5 py-6 sm:px-10 lg:px-12 xl:px-16">
          <div className="flex items-center justify-between gap-2">
            <Logo className="lg:invisible" href={website} />
            <div className="flex items-center gap-2">
              <ThemeSwitch />
              <LanguageSwitch />
            </div>
          </div>
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12 xl:max-w-[26rem] 2xl:max-w-md">
            {children}
          </div>
          <footer>
            <LegalLinks className="text-center" />
          </footer>
        </main>
      </div>
    </>
  );
}
