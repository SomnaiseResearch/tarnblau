'use client';

import { LogOutIcon, MenuIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useState } from 'react';
import { PixelIcon, type PixelIconName } from '@/components/pixel/pixel-icon';
import { LanguageSwitch } from '@/components/site/language-switch';
import { LegalLinks } from '@/components/site/legal-links';
import { Logo } from '@/components/site/logo';
import { ThemeSwitch } from '@/components/site/theme-switch';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { appSessionState } from '@/lib/session-guard';
import { cn } from '@/lib/utils';
import { clearAccountCache, formatDateTime, useSession } from './hooks';

const items: Array<{
  href: '/app' | '/app/requests' | '/app/data' | '/app/settings' | '/app/admin';
  key: string;
  icon: PixelIconName;
  admin?: boolean;
}> = [
  { href: '/app', key: 'overview', icon: 'grid' },
  { href: '/app/requests', key: 'requests', icon: 'inbox' },
  { href: '/app/data', key: 'data', icon: 'user' },
  { href: '/app/settings', key: 'settings', icon: 'lock' },
  { href: '/app/admin', key: 'admin', icon: 'eye', admin: true },
];

function Nav({ admin, onNavigate }: { admin: boolean; onNavigate?: () => void }) {
  const t = useTranslations('app');
  const nav = useTranslations('nav');
  const pathname = usePathname();
  return (
    <nav aria-label={nav('appNav')} className="flex flex-col gap-1">
      {items
        .filter((item) => !item.admin || admin)
        .map((item) => {
          const active = item.href === '/app' ? pathname === '/app' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                active
                  ? 'bg-sidebar-accent text-foreground'
                  : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground',
              )}
            >
              <PixelIcon name={item.icon} size={16} className={active ? 'text-primary' : undefined} />
              {t(item.key)}
            </Link>
          );
        })}
    </nav>
  );
}

/** Signed-in e-mail address, language and sign-out: the foot of the sidebar and of the mobile menu. */
function Account({ email, signingOut, onSignOut }: { email?: string; signingOut: boolean; onSignOut: () => void }) {
  const t = useTranslations('app');
  return (
    <div className="space-y-3">
      {email ? (
        <div className="flex items-center gap-3">
          <span
            className="grid size-8 shrink-0 place-items-center rounded-md bg-petal-100 font-pixel text-sm text-primary"
            aria-hidden="true"
          >
            {email.charAt(0).toUpperCase()}
          </span>
          <p className="min-w-0 truncate text-xs text-muted-foreground" title={email}>
            {email}
          </p>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <ThemeSwitch />
        <LanguageSwitch />
      </div>
      <Button variant="ghost" size="sm" className="w-full justify-start" disabled={signingOut} onClick={onSignOut}>
        <LogOutIcon /> {t('signOut')}
      </Button>
      <LegalLinks className="leading-relaxed" />
    </div>
  );
}

/**
 * Frame of the signed-in app. Checks the session, sends signed-out visitors to the sign-in page and people
 * without an active profile to the onboarding. From the lg breakpoint the sidebar is pinned to the viewport:
 * the page scrolls next to it, and only its navigation scrolls when a short window cannot fit every item.
 */
/**
 * Changed terms apply only once the person agrees (terms section 9(2)); until then the earlier version applies. The
 * notice stays until they agree, and never blocks the app.
 */
function TermsNotice({ version }: { version: string }) {
  const t = useTranslations('app');
  const locale = useLocale();
  const { mutate } = useSession();
  const [busy, setBusy] = useState(false);
  return (
    <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-soft p-4 text-sm">
      <p className="max-w-[80ch]">{t('termsChanged', { date: formatDateTime(`${version}T12:00:00Z`, locale) })}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href="/terms" target="_blank">
            {t('termsRead')}
          </Link>
        </Button>
        <Button
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void api('/api/account/terms', { body: { accept: true, locale } })
              .then(() => mutate())
              .finally(() => setBusy(false));
          }}
        >
          {t('termsAccept')}
        </Button>
      </div>
    </section>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations('app');
  const nav = useTranslations('nav');
  const router = useRouter();
  const pathname = usePathname();
  const { data, error, isLoading, isValidating } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const state = appSessionState({ data, error, isLoading, isValidating, signingOut });

  // Only a fresh "signed out" sends to sign-in: a cached one may be older than the sign-in that led here.
  // Clear cached session and personal data before navigating so sign-in does not bounce straight back.
  useEffect(() => {
    if (signingOut || state !== 'signed-out') return;
    void clearAccountCache().finally(() => router.replace('/login'));
  }, [router, signingOut, state]);

  useEffect(() => {
    if (state !== 'signed-in' || !data) return;
    const needsSetup = !data.profile || data.profile.status === 'draft';
    if (needsSetup && !pathname.startsWith('/app/onboarding') && !pathname.startsWith('/app/settings')) {
      router.replace('/app/onboarding');
    }
  }, [data, pathname, router, state]);

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setMenuOpen(false);
    await api('/api/auth/logout', { body: {} }).catch(() => undefined);
    await clearAccountCache();
    router.replace('/login');
  };

  const admin = state === 'signed-in' && (data?.user.role === 'operator' || data?.user.role === 'admin');

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow-md"
      >
        {nav('skip')}
      </a>
      <div className="min-h-dvh bg-background lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] 2xl:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="hidden border-r bg-sidebar lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto">
          <div className="flex h-16 shrink-0 items-center px-5">
            <Logo />
          </div>
          <div className="min-h-24 flex-1 overflow-y-auto overscroll-y-contain px-3 py-3">
            <Nav admin={admin} />
          </div>
          <div className="shrink-0 border-t p-4">
            <Account
              email={state === 'signed-in' ? data?.user.email : undefined}
              signingOut={signingOut}
              onSignOut={signOut}
            />
          </div>
        </aside>
        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/90 px-4 backdrop-blur sm:px-6 lg:hidden">
            <Logo />
            <div className="flex items-center gap-2">
              <ThemeSwitch />
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={nav('menu')}>
                    <MenuIcon />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-72 gap-0 bg-sidebar">
                  <SheetHeader className="h-14 shrink-0 justify-center px-5 py-0">
                    <SheetTitle className="sr-only">{nav('menu')}</SheetTitle>
                    <Logo />
                  </SheetHeader>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 py-3">
                    <Nav admin={admin} onNavigate={() => setMenuOpen(false)} />
                  </div>
                  <div className="shrink-0 border-t p-4">
                    <Account
                      email={state === 'signed-in' ? data?.user.email : undefined}
                      signingOut={signingOut}
                      onSignOut={signOut}
                    />
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </header>
          <main id="main" className="w-full flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10 xl:px-10 2xl:px-12">
            <div className="mx-auto w-full max-w-[110rem]">
              {state === 'signed-in' && data && data.terms.accepted !== data.terms.current ? (
                <TermsNotice version={data.terms.current} />
              ) : null}
              {state !== 'signed-in' ? (
                <div className="space-y-6" role="status" aria-busy="true" aria-label={t('loading')}>
                  <Skeleton className="h-8 w-56" />
                  <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] xl:gap-6">
                    <Skeleton className="h-64" />
                    <Skeleton className="h-64" />
                  </div>
                  <Skeleton className="h-80 w-full" />
                </div>
              ) : (
                children
              )}
            </div>
          </main>
        </div>
      </div>
    </>
  );
}
