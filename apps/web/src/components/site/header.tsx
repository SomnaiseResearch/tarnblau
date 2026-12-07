import { MenuIcon } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { LanguageSwitch } from './language-switch';
import { Logo } from './logo';

const links = [
  { href: '/how-it-works', key: 'howItWorks' },
  { href: '/data-brokers', key: 'brokers' },
  { href: '/security', key: 'security' },
  { href: '/guides', key: 'guides' },
  { href: '/open-source', key: 'openSource' },
] as const;

/** Site header. On the landing page it sits on the dark hero (tone "light" text), elsewhere on white. */
export async function SiteHeader({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  const t = await getTranslations('nav');
  const light = tone === 'light';
  return (
    <header
      className={cn(
        'sticky top-0 z-40 border-b backdrop-blur-md',
        light ? 'border-white/10 bg-ink-950' : 'border-border/70 bg-background/85',
      )}
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-sm"
      >
        {t('skip')}
      </a>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5">
        <Logo tone={light ? 'light' : 'dark'} />
        <nav aria-label={t('main')} className="hidden flex-1 items-center gap-1 lg:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                light
                  ? 'text-white/75 hover:bg-white/10 hover:text-white'
                  : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
              )}
            >
              {t(link.key)}
            </Link>
          ))}
        </nav>
        <div className="ml-auto hidden items-center gap-3 lg:flex">
          <LanguageSwitch tone={tone} />
          <Link
            href="/login"
            className={cn(
              'text-sm font-medium',
              light ? 'text-white/80 hover:text-white' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t('signIn')}
          </Link>
          <Button asChild variant={light ? 'light' : 'default'} size="sm">
            <Link href="/signup">{t('getStarted')}</Link>
          </Button>
        </div>
        <Sheet>
          <SheetTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn('ml-auto lg:hidden', light && 'text-white hover:bg-white/10 hover:text-white')}
              aria-label={t('menu')}
            >
              <MenuIcon />
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-80">
            <SheetHeader>
              <SheetTitle className="sr-only">{t('menu')}</SheetTitle>
              <Logo />
            </SheetHeader>
            <nav aria-label={t('mobile')} className="flex flex-col gap-1 px-4">
              {links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="rounded-md px-3 py-2.5 text-[15px] font-medium hover:bg-secondary"
                >
                  {t(link.key)}
                </Link>
              ))}
              <Link href="/faq" className="rounded-md px-3 py-2.5 text-[15px] font-medium hover:bg-secondary">
                {t('faq')}
              </Link>
            </nav>
            <div className="mt-auto flex flex-col gap-3 p-4">
              <LanguageSwitch />
              <Button asChild variant="outline">
                <Link href="/login">{t('signIn')}</Link>
              </Button>
              <Button asChild>
                <Link href="/signup">{t('getStarted')}</Link>
              </Button>
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
