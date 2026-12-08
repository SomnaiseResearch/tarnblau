'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { ComponentProps } from 'react';
import { useSession } from '@/components/app/hooks';
import { Button } from '@/components/ui/button';
import { getPathname, Link } from '@/i18n/navigation';
import { isSignedInSession } from '@/lib/session-guard';
import { cn } from '@/lib/utils';

type AppHref = '/app' | '/login' | '/signup';

/** A link into the app: absolute when the app has its own host, a translated link on this host otherwise. */
function AppLink({ href, appOrigin, ...props }: { href: AppHref; appOrigin?: string } & ComponentProps<'a'>) {
  const locale = useLocale();
  if (appOrigin) return <a href={`${appOrigin}${getPathname({ locale, href })}`} {...props} />;
  return <Link href={href} {...props} />;
}

/**
 * Sign-in and sign-up in the site header, or the way back to the account for someone who is signed in. The session
 * lookup sets no cookie for visitors without one. With an own host for the app (`appOrigin`) the links lead there,
 * and its sign-in page sends someone who is already signed in straight on to the account.
 */
export function AccountActions({
  tone = 'dark',
  place,
  appOrigin,
}: {
  tone?: 'dark' | 'light';
  place: 'bar' | 'sheet';
  appOrigin?: string;
}) {
  const t = useTranslations('nav');
  const { data, error } = useSession();
  const light = tone === 'light';
  if (isSignedInSession({ data, error })) {
    return (
      <Button
        asChild
        variant={place === 'bar' && light ? 'light' : 'default'}
        size={place === 'bar' ? 'sm' : 'default'}
      >
        <AppLink href="/app" appOrigin={appOrigin}>
          {t('dashboard')}
        </AppLink>
      </Button>
    );
  }
  if (place === 'sheet') {
    return (
      <>
        <Button asChild variant="outline">
          <AppLink href="/login" appOrigin={appOrigin}>
            {t('signIn')}
          </AppLink>
        </Button>
        <Button asChild>
          <AppLink href="/signup" appOrigin={appOrigin}>
            {t('getStarted')}
          </AppLink>
        </Button>
      </>
    );
  }
  return (
    <>
      <AppLink
        href="/login"
        appOrigin={appOrigin}
        className={cn(
          'text-sm font-medium',
          light ? 'text-white/80 hover:text-white' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        {t('signIn')}
      </AppLink>
      <Button asChild variant={light ? 'light' : 'default'} size="sm">
        <AppLink href="/signup" appOrigin={appOrigin}>
          {t('getStarted')}
        </AppLink>
      </Button>
    </>
  );
}
