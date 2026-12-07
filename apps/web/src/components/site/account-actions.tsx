'use client';

import { useTranslations } from 'next-intl';
import { useSession } from '@/components/app/hooks';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';

/**
 * Sign-in and sign-up in the site header, or the way back to the account for someone who is signed in. The session
 * lookup sets no cookie for visitors without one.
 */
export function AccountActions({ tone = 'dark', place }: { tone?: 'dark' | 'light'; place: 'bar' | 'sheet' }) {
  const t = useTranslations('nav');
  const { data } = useSession();
  const light = tone === 'light';
  if (data?.user.verified) {
    return (
      <Button
        asChild
        variant={place === 'bar' && light ? 'light' : 'default'}
        size={place === 'bar' ? 'sm' : 'default'}
      >
        <Link href="/app">{t('dashboard')}</Link>
      </Button>
    );
  }
  if (place === 'sheet') {
    return (
      <>
        <Button asChild variant="outline">
          <Link href="/login">{t('signIn')}</Link>
        </Button>
        <Button asChild>
          <Link href="/signup">{t('getStarted')}</Link>
        </Button>
      </>
    );
  }
  return (
    <>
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
    </>
  );
}
