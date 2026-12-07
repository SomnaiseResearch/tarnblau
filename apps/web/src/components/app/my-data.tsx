'use client';

import type { Country } from '@forget-me/catalog';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { useProfile } from './hooks';
import { About, type AboutValues, Details } from './onboarding';

/**
 * Edit the protection profile and the details to protect at any time. Changes apply to the next requests. Both cards
 * span the page; on wide screens their fields and identifier lists spread into columns.
 */
export function MyData() {
  const t = useTranslations('app');
  const s = useTranslations('settings');
  const o = useTranslations('onboarding');
  const { data, mutate } = useProfile();
  const [values, setValues] = useState<AboutValues | null>(null);
  useEffect(() => {
    if (data?.profile && !values) {
      setValues({
        given: data.profile.name.given,
        family: data.profile.name.family,
        alternates: data.profile.name.alternates.join(', '),
        country: data.profile.country as Country,
        california: data.profile.california,
        birthDate: data.profile.birthDate ?? '',
        intervalMonths: data.profile.intervalMonths as 2 | 3 | 6,
        includeNewBrokers: data.profile.includeNewBrokers,
      });
    }
  }, [data, values]);
  if (!data || !values) return <Skeleton className="h-96 w-full" />;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t('data')}</h1>
      <section className="rounded-xl border bg-card p-6">
        <About
          values={values}
          setValues={setValues}
          submitLabel={o('save')}
          onNext={() => {
            toast(s('saved'));
            void mutate();
          }}
        />
      </section>
      <section className="rounded-xl border bg-card p-6">
        <Details />
      </section>
    </div>
  );
}
