import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { ThemeProvider } from '@/components/site/theme-provider';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { routing } from '@/i18n/routing';
import { site } from '@/lib/site';
import '../globals.css';

const dmSans = localFont({
  src: [
    { path: '../../fonts/dm-sans-latin-wght-normal.woff2', style: 'normal', weight: '100 1000' },
    { path: '../../fonts/dm-sans-latin-ext-wght-normal.woff2', style: 'normal', weight: '100 1000' },
    { path: '../../fonts/dm-sans-latin-wght-italic.woff2', style: 'italic', weight: '100 1000' },
  ],
  variable: '--font-dm-sans',
  display: 'swap',
});

const pixelify = localFont({
  src: [
    { path: '../../fonts/pixelify-sans-latin-500-normal.woff2', weight: '500' },
    { path: '../../fonts/pixelify-sans-latin-ext-500-normal.woff2', weight: '500' },
    { path: '../../fonts/pixelify-sans-latin-600-normal.woff2', weight: '600' },
  ],
  variable: '--font-pixelify',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(site.origin),
  applicationName: site.brand,
  icons: { icon: '/assets/mark.svg' },
};

export const viewport: Viewport = {
  themeColor: '#0b1a33',
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return (
    <html lang={locale} className={`${dmSans.variable} ${pixelify.variable}`}>
      <body className="min-h-dvh font-sans">
        <NextIntlClientProvider>
          <ThemeProvider>
            <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
            <Toaster position="top-center" />
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
