'use client';

import { LogOutIcon, MenuIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect } from 'react';
import { PixelIcon, type PixelIconName } from '@/components/pixel/pixel-icon';
import { LanguageSwitch } from '@/components/site/language-switch';
import { LegalLinks } from '@/components/site/legal-links';
import { Logo } from '@/components/site/logo';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { ApiError, api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useSession } from './hooks';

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
  const pathname = usePathname();
  return (
    <nav aria-label="App" className="flex flex-col gap-1">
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

/**
 * Frame of the signed-in app. Checks the session, sends signed-out visitors to the sign-in page and people
 * without an active profile to the onboarding.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations('app');
  const router = useRouter();
  const pathname = usePathname();
  const { data, error, isLoading } = useSession();

  useEffect(() => {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) router.replace('/login');
  }, [error, router]);

  useEffect(() => {
    if (!data) return;
    const needsSetup = !data.profile || data.profile.status === 'draft';
    if (needsSetup && !pathname.startsWith('/app/onboarding') && !pathname.startsWith('/app/settings')) {
      router.replace('/app/onboarding');
    }
  }, [data, pathname, router]);

  const signOut = async () => {
    await api('/api/auth/logout', { body: {} }).catch(() => undefined);
    router.replace('/login');
  };

  const admin = data?.user.role === 'operator' || data?.user.role === 'admin';

  return (
    <div className="min-h-dvh bg-background lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="hidden border-r bg-sidebar lg:flex lg:flex-col lg:gap-8 lg:p-5">
        <Logo />
        <Nav admin={admin} />
        <div className="mt-auto space-y-4">
          <LanguageSwitch />
          {data ? <p className="truncate text-xs text-muted-foreground">{data.user.email}</p> : null}
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={signOut}>
            <LogOutIcon /> {t('signOut')}
          </Button>
          <LegalLinks />
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/90 px-4 backdrop-blur lg:hidden">
          <Logo />
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Menu">
                <MenuIcon />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-5">
              <SheetHeader className="p-0">
                <SheetTitle className="sr-only">Menu</SheetTitle>
                <Logo />
              </SheetHeader>
              <Nav admin={admin} />
              <div className="mt-auto space-y-3">
                <LanguageSwitch />
                <Button variant="outline" className="w-full" onClick={signOut}>
                  <LogOutIcon /> {t('signOut')}
                </Button>
                <LegalLinks />
              </div>
            </SheetContent>
          </Sheet>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8">
          {isLoading || !data ? (
            <div className="space-y-4" role="status" aria-busy="true" aria-label={t('loading')}>
              <Skeleton className="h-10 w-64" />
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
