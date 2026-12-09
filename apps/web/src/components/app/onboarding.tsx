'use client';

import { type Country, countryNames, residenceCountries } from '@tarnblau/catalog';
import { CheckIcon, Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useState } from 'react';
import useSWR from 'swr';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, fetcher, useErrorMessage } from '@/lib/api';
import { pendingIdentifiers } from '@/lib/pending-identifiers';
import { cn } from '@/lib/utils';
import { type Identifier, identifierText, useProfile, useSession } from './hooks';
import { type DrawnSignature, SignaturePad } from './signature-pad';

type Step = 0 | 1 | 2 | 3 | 4;

function Steps({ step }: { step: Step }) {
  const t = useTranslations('onboarding');
  const labels = [t('step1'), t('step2'), t('step3'), t('step4')];
  return (
    <ol className="mb-10 grid grid-cols-4 gap-2 2xl:sticky 2xl:top-10 2xl:mb-0 2xl:grid-cols-1 2xl:gap-1 2xl:self-start">
      {labels.map((label, index) => (
        <li key={label} className="space-y-2 2xl:flex 2xl:items-center 2xl:gap-4 2xl:space-y-0">
          <span
            className={cn('block h-1.5 2xl:h-10 2xl:w-1.5 2xl:shrink-0', index <= step ? 'bg-primary' : 'bg-border')}
          />
          <span
            className={cn(
              'eyebrow block text-[10px] 2xl:text-xs',
              index === step ? 'text-primary' : 'text-muted-foreground',
            )}
          >
            {String(index + 1).padStart(2, '0')} {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Field({
  label,
  hint,
  children,
  id,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  id: string;
  className?: string;
}) {
  return (
    <div className={cn('space-y-2', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function useAction() {
  const message = useErrorMessage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

export interface AboutValues {
  given: string;
  family: string;
  alternates: string;
  country: Country | '';
  california: boolean;
  birthDate: string;
  intervalMonths: 2 | 3 | 6;
  includeNewBrokers: boolean;
}

export function profileBody(values: AboutValues) {
  return {
    country: values.country,
    california: values.california,
    name: {
      given: values.given,
      family: values.family,
      alternates: values.alternates
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean),
    },
    birthDate: values.birthDate || null,
    intervalMonths: values.intervalMonths,
    includeNewBrokers: values.includeNewBrokers,
  };
}

export function About({
  values,
  setValues,
  onNext,
  submitLabel,
}: {
  values: AboutValues;
  setValues: (v: AboutValues) => void;
  onNext: () => void;
  submitLabel?: string;
}) {
  const t = useTranslations('onboarding');
  const locale = useLocale() as Locale;
  const { busy, error, run } = useAction();
  const sorted = [...residenceCountries].sort((a, b) => countryNames[a][locale].localeCompare(countryNames[b][locale]));
  return (
    <form
      className="@container space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api('/api/profile', { method: 'PUT', body: profileBody(values) });
          onNext();
        });
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2 @min-[50rem]:grid-cols-3">
        <Field id="given" label={t('givenName')}>
          <Input
            id="given"
            required
            autoComplete="given-name"
            value={values.given}
            onChange={(e) => setValues({ ...values, given: e.target.value })}
          />
        </Field>
        <Field id="family" label={t('familyName')}>
          <Input
            id="family"
            required
            autoComplete="family-name"
            value={values.family}
            onChange={(e) => setValues({ ...values, family: e.target.value })}
          />
        </Field>
        <Field id="country" label={t('country')}>
          <Select
            value={values.country}
            onValueChange={(country) => setValues({ ...values, country: country as Country })}
          >
            <SelectTrigger id="country" className="w-full">
              <SelectValue placeholder="..." />
            </SelectTrigger>
            <SelectContent>
              {sorted.map((code) => (
                <SelectItem key={code} value={code}>
                  {countryNames[code][locale]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="alternates" label={t('alternates')} hint={t('alternatesHint')} className="sm:col-span-2">
          <Input
            id="alternates"
            value={values.alternates}
            onChange={(e) => setValues({ ...values, alternates: e.target.value })}
          />
        </Field>
        <Field id="birth" label={t('birthDate')} hint={t('birthDateHint')}>
          <Input
            id="birth"
            type="date"
            value={values.birthDate}
            onChange={(e) => setValues({ ...values, birthDate: e.target.value })}
          />
        </Field>
      </div>
      {values.country === 'US' ? (
        <div className="flex items-center gap-3">
          <Checkbox
            id="ca"
            checked={values.california}
            onCheckedChange={(checked) => setValues({ ...values, california: checked === true })}
          />
          <Label htmlFor="ca">{t('california')}</Label>
        </div>
      ) : null}
      <ErrorLine error={error} />
      <div className="flex justify-end">
        <Button type="submit" size="lg" disabled={busy || !values.country}>
          {busy ? <Loader2Icon className="animate-spin" /> : null}
          {submitLabel ?? t('next')}
        </Button>
      </div>
    </form>
  );
}

function IdentifierRow({ identifier, onChange }: { identifier: Identifier; onChange: () => void }) {
  const t = useTranslations('onboarding');
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();
  const needsCode = (identifier.kind === 'email' || identifier.kind === 'workEmail') && !identifier.verified;
  return (
    <li className="rounded-lg border bg-card p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-sm font-medium" title={identifierText(identifier)}>
          {identifierText(identifier)}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          {identifier.kind === 'email' || identifier.kind === 'workEmail' ? (
            <span className={cn('text-xs', identifier.verified ? 'text-success' : 'text-warning')}>
              {identifier.verified ? t('verified') : t('unverified')}
            </span>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('remove')}
            onClick={() =>
              void run(async () => {
                await api(`/api/profile/identifiers/${identifier.id}`, { method: 'DELETE' });
                onChange();
              })
            }
          >
            <Trash2Icon />
          </Button>
        </div>
      </div>
      {needsCode ? (
        <div className="mt-3 flex gap-2">
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t('verifyCode')}
            inputMode="numeric"
            className="h-8"
            aria-label={t('verifyCode')}
          />
          <Button
            type="button"
            size="sm"
            disabled={busy || code.length < 8}
            onClick={() =>
              void run(async () => {
                await api(`/api/profile/identifiers/${identifier.id}/verify`, { body: { code } });
                onChange();
              })
            }
          >
            {t('verify')}
          </Button>
        </div>
      ) : null}
      <ErrorLine error={error} />
    </li>
  );
}

export function Details({ onBack, onNext }: { onBack?: () => void; onNext?: () => void }) {
  const t = useTranslations('onboarding');
  const { data, mutate } = useProfile();
  const [email, setEmail] = useState('');
  const [work, setWork] = useState(false);
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState({ street: '', postalCode: '', city: '' });
  const { busy, error, run, setError } = useAction();
  const country = data?.profile?.country ?? 'DE';
  const list = data?.identifiers ?? [];
  const add = (body: unknown, reset: () => void) =>
    void run(async () => {
      await api('/api/profile/identifiers', { body });
      reset();
      await mutate();
    });
  // "Next" also saves what was typed but not added, so a filled-in address is not silently dropped.
  const next = () =>
    void run(async () => {
      const { entries, incompleteAddress } = pendingIdentifiers({ email, work, phone, address }, country);
      if (incompleteAddress) {
        setError(t('addressIncomplete'));
        return;
      }
      const reset = {
        email: () => setEmail(''),
        workEmail: () => setEmail(''),
        phone: () => setPhone(''),
        address: () => setAddress({ street: '', postalCode: '', city: '' }),
      };
      for (const entry of entries) {
        await api('/api/profile/identifiers', { body: entry });
        reset[entry.kind]();
      }
      if (entries.length > 0) await mutate();
      onNext?.();
    });
  const group = (kinds: Identifier['kind'][]) => list.filter((item) => kinds.includes(item.kind));
  return (
    <div className="@container space-y-8">
      <p className="text-muted-foreground">{t('detailsLead')}</p>
      {/* One column in the wizard; side by side once there is room. Each section sizes its own add form. */}
      <div className="grid gap-8 @min-[50rem]:grid-cols-2 @min-[50rem]:gap-x-10 @6xl:grid-cols-3">
        <section className="@container space-y-3">
          <h2 className="font-semibold">{t('emails')}</h2>
          <p className="text-xs text-muted-foreground">{t('emailsHint')}</p>
          {data?.loginEmail ? (
            <label className="flex items-start gap-3 rounded-lg border bg-card px-3 py-2.5 text-sm">
              <Switch
                className="mt-0.5"
                checked={data.usesLoginEmail}
                disabled={busy}
                onCheckedChange={(use) =>
                  void run(async () => {
                    await api('/api/profile/login-email', { method: 'PUT', body: { use } });
                    await mutate();
                  })
                }
              />
              <span className="min-w-0">
                <span className="block font-medium">{t('useLoginEmail')}</span>
                <span className="block truncate text-xs text-muted-foreground" title={data.loginEmail}>
                  {data.loginEmail}
                </span>
              </span>
            </label>
          ) : null}
          <ul className="space-y-2">
            {group(['email', 'workEmail']).map((item) => (
              <IdentifierRow key={item.id} identifier={item} onChange={() => void mutate()} />
            ))}
          </ul>
          <form
            className="flex flex-col gap-2 @xl:flex-row @xl:items-center"
            onSubmit={(event) => {
              event.preventDefault();
              add({ kind: work ? 'workEmail' : 'email', value: email }, () => setEmail(''));
            }}
          >
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.org"
              aria-label={t('addEmail')}
            />
            <label className="flex shrink-0 items-center gap-2 text-sm">
              <Checkbox checked={work} onCheckedChange={(checked) => setWork(checked === true)} /> {t('workEmail')}
            </label>
            <Button type="submit" variant="outline" disabled={busy || !email}>
              <PlusIcon /> {t('addEmail')}
            </Button>
          </form>
        </section>
        <section className="@container space-y-3 @min-[50rem]:col-start-2 @min-[50rem]:row-span-2 @6xl:row-span-1">
          <h2 className="font-semibold">{t('addresses')}</h2>
          <p className="text-xs text-muted-foreground">{t('addressesHint')}</p>
          <ul className="space-y-2">
            {group(['address']).map((item) => (
              <IdentifierRow key={item.id} identifier={item} onChange={() => void mutate()} />
            ))}
          </ul>
          <form
            className="grid gap-2 @xl:grid-cols-[2fr_1fr_1.4fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              add({ kind: 'address', value: { ...address, country } }, () =>
                setAddress({ street: '', postalCode: '', city: '' }),
              );
            }}
          >
            <Input
              value={address.street}
              onChange={(e) => setAddress({ ...address, street: e.target.value })}
              placeholder={t('street')}
              aria-label={t('street')}
              autoComplete="street-address"
            />
            <Input
              value={address.postalCode}
              onChange={(e) => setAddress({ ...address, postalCode: e.target.value })}
              placeholder={t('postalCode')}
              aria-label={t('postalCode')}
              autoComplete="postal-code"
            />
            <Input
              value={address.city}
              onChange={(e) => setAddress({ ...address, city: e.target.value })}
              placeholder={t('city')}
              aria-label={t('city')}
              autoComplete="address-level2"
            />
            <Button type="submit" variant="outline" disabled={busy || !address.street || !address.city}>
              <PlusIcon /> {t('addAddress')}
            </Button>
          </form>
        </section>
        <section className="@container space-y-3">
          <h2 className="font-semibold">{t('phones')}</h2>
          <p className="text-xs text-muted-foreground">{t('phonesHint')}</p>
          <ul className="space-y-2">
            {group(['phone']).map((item) => (
              <IdentifierRow key={item.id} identifier={item} onChange={() => void mutate()} />
            ))}
          </ul>
          <form
            className="flex flex-col gap-2 @xl:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              add({ kind: 'phone', value: phone }, () => setPhone(''));
            }}
          >
            <Input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t('phonePlaceholder')}
              aria-label={t('addPhone')}
              autoComplete="tel"
            />
            <Button type="submit" variant="outline" disabled={busy || !phone}>
              <PlusIcon /> {t('addPhone')}
            </Button>
          </form>
        </section>
      </div>
      <OptionalDetails />
      <ErrorLine error={error} />
      {onBack && onNext ? (
        <div className="flex justify-between">
          <Button variant="ghost" onClick={onBack}>
            {t('back')}
          </Button>
          <Button size="lg" disabled={busy} onClick={next}>
            {t('next')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

interface CoverageBroker {
  id: string;
  name: string;
  route: 'email' | 'assisted' | null;
  skipped: string | null;
  needs: string[];
  helps: string[];
  /** ISO code of the broker's country, 'other' or null when not recorded. */
  country: string | null;
  transfer: 'eea' | 'adequacy' | 'consent';
  creditBureau: boolean;
  /** Whom the broker's data is about: private persons, or people only in their working role. */
  audience: 'consumers' | 'professionals';
}

function countryLabel(code: string | null, locale: string, unknown: string): string {
  if (!code || code === 'other') return unknown;
  return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
}

/**
 * Brokers outside the EEA without an adequacy decision: requests go to them only with the person's explicit consent
 * (Art. 49(1)(a) GDPR), given here after the countries and risks are named. The box starts unticked.
 */
export function ThirdCountryConsent({ brand, bare = false }: { brand: string; bare?: boolean }) {
  const t = useTranslations('onboarding');
  const locale = useLocale();
  const { data: profile, mutate } = useProfile();
  const { data: coverage, mutate: refreshCoverage } = useSWR<{ brokers: CoverageBroker[] }>(
    profile?.profile ? '/api/profile/coverage' : null,
    fetcher,
  );
  const { busy, error, run } = useAction();
  if (!profile?.profile || !coverage) return null;
  const affected = coverage.brokers.filter(
    (broker) => broker.transfer === 'consent' && (broker.skipped === 'third-country' || broker.route === 'email'),
  );
  if (!affected.length) return null;
  const unknown = t('countryUnknown');
  const countries = [...new Set(affected.map((broker) => countryLabel(broker.country, locale, unknown)))].sort();
  const consent = !!profile.profile.thirdCountryConsentAt;
  return (
    <section className={bare ? 'space-y-3 border-t pt-5' : 'space-y-3 rounded-xl border bg-card p-4 sm:p-5'}>
      {bare ? (
        <h3 className="text-sm font-semibold">{t('thirdCountryTitle', { count: affected.length })}</h3>
      ) : (
        <h2 className="font-semibold">{t('thirdCountryTitle', { count: affected.length })}</h2>
      )}
      <p className="max-w-[75ch] text-sm leading-relaxed text-muted-foreground">
        {t('thirdCountryRisk', { countries: countries.join(', ') })}
      </p>
      <label className="flex max-w-[75ch] items-start gap-3 text-sm">
        <Checkbox
          className="mt-0.5"
          checked={consent}
          disabled={busy}
          onCheckedChange={(checked) =>
            void run(async () => {
              await api('/api/profile/third-country-consent', { method: 'PUT', body: { consent: checked === true } });
              await Promise.all([mutate(), refreshCoverage()]);
            })
          }
        />
        <span>{t('thirdCountryConsent', { brand, count: affected.length })}</span>
      </label>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">{t('thirdCountryList')}</summary>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
          {affected.map((broker) => (
            <li key={broker.id} className="flex justify-between gap-3 border-b py-1">
              <span className="truncate">{broker.name}</span>
              <span className="shrink-0 text-muted-foreground">{countryLabel(broker.country, locale, unknown)}</span>
            </li>
          ))}
        </ul>
      </details>
      <ErrorLine error={error} />
    </section>
  );
}

/**
 * Credit bureaus are written to only if the person switches them on: they may keep data they have a legal basis for,
 * and a deletion can affect credit reports. Switching it off later ends their open cases.
 */
export function CreditBureaus({ bare = false }: { bare?: boolean }) {
  const t = useTranslations('onboarding');
  const { data: profile, mutate } = useProfile();
  const { data: coverage, mutate: refreshCoverage } = useSWR<{ brokers: CoverageBroker[] }>(
    profile?.profile ? '/api/profile/coverage' : null,
    fetcher,
  );
  const { busy, error, run } = useAction();
  if (!profile?.profile || !coverage) return null;
  const bureaus = coverage.brokers.filter(
    (broker) => broker.creditBureau && (broker.route !== null || broker.skipped === 'credit-bureau'),
  );
  if (!bureaus.length) return null;
  const included = !!profile.profile.creditBureausAt;
  return (
    <section className={bare ? 'space-y-3 border-t pt-5' : 'space-y-3 rounded-xl border bg-card p-4 sm:p-5'}>
      {bare ? (
        <h3 className="text-sm font-semibold">{t('creditBureausTitle', { count: bureaus.length })}</h3>
      ) : (
        <h2 className="font-semibold">{t('creditBureausTitle', { count: bureaus.length })}</h2>
      )}
      <p className="max-w-[75ch] text-sm leading-relaxed text-muted-foreground">{t('creditBureausText')}</p>
      <label className="flex max-w-[75ch] items-start gap-3 text-sm">
        <Checkbox
          className="mt-0.5"
          checked={included}
          disabled={busy}
          onCheckedChange={(checked) =>
            void run(async () => {
              await api('/api/profile/credit-bureaus', { method: 'PUT', body: { include: checked === true } });
              await Promise.all([mutate(), refreshCoverage()]);
            })
          }
        />
        <span>{t('creditBureausSwitch')}</span>
      </label>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">{t('creditBureausList')}</summary>
        <p className="mt-2 text-muted-foreground">{bureaus.map((broker) => broker.name).join(', ')}</p>
      </details>
      <ErrorLine error={error} />
    </section>
  );
}

/**
 * Brokers whose data is only about people at work: sales contact databases, company information and professional
 * directories. Off by default, since they hold nothing about a private person; on for people with a professional
 * presence.
 */
export function ProfessionalListings({ bare = false }: { bare?: boolean }) {
  const t = useTranslations('onboarding');
  const { data: profile, mutate } = useProfile();
  const { data: coverage, mutate: refreshCoverage } = useSWR<{ brokers: CoverageBroker[] }>(
    profile?.profile ? '/api/profile/coverage' : null,
    fetcher,
  );
  const { busy, error, run } = useAction();
  if (!profile?.profile || !coverage) return null;
  const listings = coverage.brokers.filter(
    (broker) => broker.audience === 'professionals' && (broker.route !== null || broker.skipped === 'professional'),
  );
  if (!listings.length) return null;
  const included = !!profile.profile.professionalListingsAt;
  return (
    <section className={bare ? 'space-y-3 border-t pt-5' : 'space-y-3 rounded-xl border bg-card p-4 sm:p-5'}>
      {bare ? (
        <h3 className="text-sm font-semibold">{t('professionalTitle', { count: listings.length })}</h3>
      ) : (
        <h2 className="font-semibold">{t('professionalTitle', { count: listings.length })}</h2>
      )}
      <p className="max-w-[75ch] text-sm leading-relaxed text-muted-foreground">{t('professionalText')}</p>
      <label className="flex max-w-[75ch] items-start gap-3 text-sm">
        <Checkbox
          className="mt-0.5"
          checked={included}
          disabled={busy}
          onCheckedChange={(checked) =>
            void run(async () => {
              await api('/api/profile/professional-listings', { method: 'PUT', body: { include: checked === true } });
              await Promise.all([mutate(), refreshCoverage()]);
            })
          }
        />
        <span>{t('professionalSwitch')}</span>
      </label>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">{t('professionalList')}</summary>
        <p className="mt-2 text-muted-foreground">{listings.map((broker) => broker.name).join(', ')}</p>
      </details>
      <ErrorLine error={error} />
    </section>
  );
}

/** Details the person can enter, in the order the switches show them. The name is always in a request. */
const OPTIONAL_KINDS = ['email', 'workEmail', 'phone', 'address', 'birthDate', 'profileUrl', 'advertisingId'] as const;

/**
 * Per kind of detail the person entered: send it also to brokers that only say it helps to find them. Off by
 * default (Art. 25(2) GDPR); each broker otherwise receives only the details it states it needs.
 */
function OptionalDetails() {
  const t = useTranslations('onboarding');
  const { data: profile, mutate } = useProfile();
  const { data: coverage, mutate: refreshCoverage } = useSWR<{ brokers: CoverageBroker[] }>(
    profile?.profile ? '/api/profile/coverage' : null,
    fetcher,
  );
  const { busy, error, run } = useAction();
  if (!profile?.profile || !coverage) return null;
  const allowed = new Set(profile.profile.optionalKinds);
  const entered = new Set<string>(profile.identifiers.filter((item) => item.verified).map((item) => item.kind));
  if (profile.profile.birthDate) entered.add('birthDate');
  const reachable = coverage.brokers.filter((broker) => broker.route || broker.skipped === 'excluded');
  const rows = OPTIONAL_KINDS.filter((kind) => entered.has(kind))
    .map((kind) => ({
      kind,
      count: reachable.filter((broker) => broker.helps.includes(kind) && !broker.needs.includes(kind)).length,
    }))
    .filter((row) => row.count > 0);
  if (!rows.length) return null;
  const toggle = (kind: string, on: boolean) =>
    void run(async () => {
      const next = new Set(allowed);
      if (on) next.add(kind);
      else next.delete(kind);
      await api('/api/profile/optional-kinds', { method: 'PUT', body: { kinds: [...next] } });
      await Promise.all([mutate(), refreshCoverage()]);
    });
  return (
    <section className="space-y-3 rounded-xl border bg-muted/30 p-4 sm:p-5">
      <h2 className="font-semibold">{t('optionalTitle')}</h2>
      <p className="max-w-[70ch] text-sm text-muted-foreground">{t('optionalLead')}</p>
      <ul className="grid gap-2 lg:grid-cols-2">
        {rows.map((row) => (
          <li key={row.kind}>
            <label className="flex items-start gap-3 rounded-lg border bg-card px-3 py-2.5 text-sm">
              <Switch
                className="mt-0.5"
                checked={allowed.has(row.kind)}
                disabled={busy}
                onCheckedChange={(on) => toggle(row.kind, on)}
              />
              <span>
                <span className="block">{t('optionalShare', { identifier: t(`detail.${row.kind}`) })}</span>
                <span className="block text-xs text-muted-foreground">{t('optionalCount', { count: row.count })}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <ErrorLine error={error} />
    </section>
  );
}

function Coverage({
  brand,
  values,
  setValues,
  onBack,
  onNext,
}: {
  brand: string;
  values: AboutValues;
  setValues: (v: AboutValues) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const t = useTranslations('onboarding');
  const locale = useLocale() as Locale;
  const { data, mutate } = useSWR<{ brokers: CoverageBroker[] }>('/api/profile/coverage', fetcher);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (data) setExcluded(new Set(data.brokers.filter((b) => b.skipped === 'excluded').map((b) => b.id)));
  }, [data]);
  const brokers = data?.brokers ?? [];
  // Brokers we write to by e-mail or whose form our robot fills in, and those the person can switch back on.
  // Professional listings and credit bureaus join them once their switch below is on.
  const automatic = brokers.filter((b) => b.route || b.skipped === 'excluded');
  const groups: Array<[string, CoverageBroker[]]> = [[t('coverageAutomatic'), automatic]];
  const missing = brokers.filter((b) => b.skipped === 'missing-identifiers');
  // Form and post brokers our robot cannot file with yet: listed for information, nobody has to do anything.
  const manual = brokers.filter((b) => b.skipped === 'manual-only');
  const count = automatic.filter((b) => !excluded.has(b.id)).length;
  const assisted = manual.length;
  return (
    <div className="space-y-6">
      <p className="text-muted-foreground">
        {t('coverageLead', { country: values.country ? countryNames[values.country][locale] : '' })}
      </p>
      <div className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
        <Field id="interval" label={t('interval')}>
          <Select
            value={String(values.intervalMonths)}
            onValueChange={(value) => setValues({ ...values, intervalMonths: Number(value) as 2 | 3 | 6 })}
          >
            <SelectTrigger id="interval" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[2, 3, 6].map((months) => (
                <SelectItem key={months} value={String(months)}>
                  {t('months', { count: months })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <label className="flex items-center gap-3 self-end text-sm">
          <Switch
            checked={values.includeNewBrokers}
            onCheckedChange={(checked) => setValues({ ...values, includeNewBrokers: checked })}
          />
          {t('includeNew')}
        </label>
      </div>
      {groups.map(([title, list]) =>
        list.length ? (
          <section key={title}>
            <h2 className="mb-3 font-semibold">
              {title} <span className="text-muted-foreground">({list.length})</span>
            </h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {list.map((broker) => (
                <li key={broker.id}>
                  <label className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2 text-sm">
                    <Checkbox
                      checked={!excluded.has(broker.id)}
                      onCheckedChange={(checked) => {
                        const next = new Set(excluded);
                        if (checked === true) next.delete(broker.id);
                        else next.add(broker.id);
                        setExcluded(next);
                      }}
                    />
                    <span className="truncate">{broker.name}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                      {countryLabel(broker.country, locale, t('countryUnknown'))}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
      <ThirdCountryConsent brand={brand} />
      <CreditBureaus />
      <ProfessionalListings />
      {missing.length ? (
        <details className="rounded-lg border bg-muted/40 p-4 text-sm">
          <summary className="cursor-pointer font-medium">
            {t('coverageMissing')} ({missing.length})
          </summary>
          <p className="mt-2 text-muted-foreground">{missing.map((b) => b.name).join(', ')}</p>
        </details>
      ) : null}
      {manual.length ? (
        <details className="rounded-lg border bg-muted/40 p-4 text-sm">
          <summary className="cursor-pointer font-medium">
            {t('coverageTeam', { brand })} ({manual.length})
          </summary>
          <p className="mt-2 text-muted-foreground">{manual.map((b) => b.name).join(', ')}</p>
        </details>
      ) : null}
      <p className="font-medium">{t('coverageSummary', { count, assisted, brand })}</p>
      <ErrorLine error={error} />
      <div className="flex justify-between">
        <Button variant="ghost" onClick={onBack}>
          {t('back')}
        </Button>
        <Button
          size="lg"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await api('/api/profile', { method: 'PUT', body: profileBody(values) });
              await api('/api/profile/exclusions', { method: 'PUT', body: { brokerIds: [...excluded] } });
              await mutate();
              onNext();
            })
          }
        >
          {busy ? <Loader2Icon className="animate-spin" /> : null}
          {t('next')}
        </Button>
      </div>
    </div>
  );
}

interface AuthorizationPreview {
  title: string;
  subtitle: string;
  lead: string;
  parties: Array<{ label: string; lines: string[] }>;
  sections: Array<{ heading: string; paragraphs: string[]; items?: string[] }>;
  agent: string;
  brand: string;
  expectedName: string;
}

/**
 * The confirmation and authorisation with a signature the person draws, and their full name typed below it. Someone
 * who cannot draw on screen can sign by the typed name alone, which the document records. Also used in the settings
 * to sign a new version.
 */
export function Authorize({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const t = useTranslations('onboarding');
  const locale = useLocale();
  const { data } = useSWR<AuthorizationPreview>(`/api/profile/authorization/preview?locale=${locale}`, fetcher);
  const [name, setName] = useState('');
  const [accept, setAccept] = useState(false);
  const [signature, setSignature] = useState<DrawnSignature | null>(null);
  const [typed, setTyped] = useState(false);
  const { busy, error, run } = useAction();
  const signed = typed || signature !== null;
  return (
    <div className="space-y-6">
      <p className="text-muted-foreground">{t('authLead')}</p>
      <article className="max-h-[32rem] overflow-y-auto rounded-xl border bg-card p-6 text-[15px] leading-relaxed">
        {data ? (
          <>
            <p className="text-xs text-muted-foreground">{data.subtitle}</p>
            <h2 className="mt-1 text-xl font-semibold">{data.title}</h2>
            <p className="text-sm text-muted-foreground">{data.lead}</p>
            <dl className="mt-4 grid gap-4 rounded-lg bg-muted/60 p-4 text-sm sm:grid-cols-2">
              {data.parties.map((party) => (
                <div key={party.label}>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-primary">{party.label}</dt>
                  {party.lines.map((line) => (
                    <dd key={line}>{line}</dd>
                  ))}
                </div>
              ))}
            </dl>
            {data.sections.map((section, index) => (
              <section key={section.heading} className="mt-5">
                <h3 className="font-semibold">
                  {index + 1} {section.heading}
                </h3>
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph.slice(0, 40)} className="mt-2">
                    {paragraph}
                  </p>
                ))}
                {section.items?.length ? (
                  <ol className="mt-2 list-[lower-alpha] space-y-1 pl-6">
                    {section.items.map((item) => (
                      <li key={item.slice(0, 40)}>{item}</li>
                    ))}
                  </ol>
                ) : null}
              </section>
            ))}
          </>
        ) : (
          <Loader2Icon className="animate-spin" />
        )}
      </article>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const sign = { signedName: name, locale, accept: true };
            await api('/api/profile/authorization', {
              body: typed || !signature ? { ...sign, typed: true } : { ...sign, signature },
            });
            onDone();
          });
        }}
      >
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">{t('signDraw')}</legend>
          {typed ? (
            <p className="max-w-lg text-sm text-muted-foreground">{t('signTypedNote')}</p>
          ) : (
            <SignaturePad label={t('signDrawLabel')} clearLabel={t('signClear')} onChange={setSignature} />
          )}
          <button
            type="button"
            className="text-xs text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => {
              setTyped(!typed);
              setSignature(null);
            }}
          >
            {typed ? t('signDrawInstead') : t('signTypedInstead')}
          </button>
        </fieldset>
        <Field id="signature" label={t('signName')}>
          <Input
            id="signature"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={data?.expectedName}
            className="max-w-lg font-medium"
            autoComplete="name"
          />
        </Field>
        <label className="flex items-start gap-3 text-sm">
          <Checkbox checked={accept} onCheckedChange={(checked) => setAccept(checked === true)} className="mt-0.5" />
          {t('signAccept', { agent: data?.agent ?? '', brand: data?.brand ?? '' })}
        </label>
        <ErrorLine error={error} />
        <div className="flex justify-between">
          <Button type="button" variant="ghost" onClick={onBack}>
            {t('back')}
          </Button>
          <Button type="submit" size="lg" disabled={busy || !accept || !signed || name.trim().length < 3}>
            {busy ? <Loader2Icon className="animate-spin" /> : <CheckIcon />}
            {t('signSubmit')}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Done() {
  const t = useTranslations('onboarding');
  return (
    <div className="flex flex-col items-center py-10 text-center">
      <Image src="/assets/pixel-kurier.svg" alt="" width={168} height={108} className="pixelated w-40 animate-float" />
      <h2 className="mt-8 text-3xl font-semibold">{t('doneTitle')}</h2>
      <p className="mt-3 max-w-md text-muted-foreground">{t('doneText')}</p>
      <Button asChild size="lg" className="mt-8">
        <Link href="/app">{t('doneCta')}</Link>
      </Button>
    </div>
  );
}

/** The one-time setup: about you, your details, coverage, authorisation. */
export function Onboarding({ brand }: { brand: string }) {
  const t = useTranslations('onboarding');
  const { data } = useProfile();
  const { mutate: refreshSession } = useSession();
  const [step, setStep] = useState<Step>(0);
  const [values, setValues] = useState<AboutValues>({
    given: '',
    family: '',
    alternates: '',
    country: '',
    california: false,
    birthDate: '',
    intervalMonths: 3,
    includeNewBrokers: true,
  });
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loaded || !data) return;
    setLoaded(true);
    if (data.profile) {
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
  }, [data, loaded]);
  return (
    <div className="mx-auto max-w-3xl 2xl:grid 2xl:max-w-5xl 2xl:grid-cols-[13rem_minmax(0,1fr)] 2xl:gap-x-14">
      <h1 className="mb-8 text-3xl font-semibold 2xl:col-span-2">{t('title')}</h1>
      {step < 4 ? <Steps step={step} /> : null}
      <div className={cn('min-w-0', step === 4 && '2xl:col-span-2')}>
        {step === 0 ? <About values={values} setValues={setValues} onNext={() => setStep(1)} /> : null}
        {step === 1 ? <Details onBack={() => setStep(0)} onNext={() => setStep(2)} /> : null}
        {step === 2 ? (
          <Coverage
            brand={brand}
            values={values}
            setValues={setValues}
            onBack={() => setStep(1)}
            onNext={() => setStep(3)}
          />
        ) : null}
        {step === 3 ? (
          <Authorize
            onBack={() => setStep(2)}
            onDone={() => {
              void refreshSession();
              setStep(4);
            }}
          />
        ) : null}
        {step === 4 ? <Done /> : null}
      </div>
    </div>
  );
}
