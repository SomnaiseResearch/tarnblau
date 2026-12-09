'use client';

import { type Country, countryNames, residenceCountries } from '@tarnblau/catalog';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Fragment, useState } from 'react';
import { toast } from 'sonner';
import useSWR from 'swr';
import { PixelIcon, type PixelIconName } from '@/components/pixel/pixel-icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { getPathname } from '@/i18n/navigation';
import { api, fetcher, useErrorMessage } from '@/lib/api';
import { formatDateTime, useSession } from './hooks';

interface Operations {
  people: number;
  cases: { done: number; active: number };
  week: {
    sent: number;
    replies: number;
    resolved: number;
    clarifications: number;
    robotFiled: number;
    robotFailed: number;
    bounced: number;
  };
  queues: { waiting: number; dead: number };
  unmatched: Array<{ id: string; senderDomain: string | null; receivedAt: string; label: string | null }>;
  aiMode: 'off' | 'shadow' | 'safe' | 'full';
}

function Figure({ label, value, hint, icon }: { label: string; value: number; hint?: string; icon: PixelIconName }) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">{label}</p>
        <PixelIcon name={icon} size={14} className="text-muted-foreground" />
      </div>
      <div>
        <p className="text-2xl font-semibold">{value}</p>
        {/* Always one line, so the values of a row sit at the same height whether a tile has a hint or not. */}
        <p className="mt-1 min-h-4 text-xs leading-4 text-muted-foreground">{hint ?? '\u00a0'}</p>
      </div>
    </div>
  );
}

/**
 * The operator's page: how the service runs. Every case runs on its own, so nothing here waits for anybody: figures,
 * the catalog's health, mail that fits no request (for information), invitations and abuse reports.
 */
export function Admin() {
  const t = useTranslations('admin');
  const locale = useLocale();
  const { data: session } = useSession();
  const { data } = useSWR<Operations>('/api/admin/overview', fetcher, { refreshInterval: 60_000 });
  if (!data) return <Skeleton className="h-96 w-full" />;
  const unmatched = (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="font-semibold">{t('unmatched')}</h2>
      <p className="mt-1 mb-3 text-sm text-muted-foreground">{t('unmatchedHint')}</p>
      {data.unmatched.length ? (
        <ul className="divide-y text-sm">
          {data.unmatched.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-medium">{item.senderDomain ?? '?'}</span>
              <span className="text-muted-foreground">
                {[
                  item.label && t.has(`label_${item.label}`) ? t(`label_${item.label}`) : item.label,
                  formatDateTime(item.receivedAt, locale),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('unmatchedEmpty')}</p>
      )}
    </section>
  );
  const left = [<CatalogHealth key="health" />, unmatched];
  const right = [
    session?.user.role === 'admin' ? <Invitations key="invites" /> : null,
    <AbuseReport key="abuse" />,
  ].filter(Boolean);
  const rows = Array.from({ length: Math.max(left.length, right.length) }, (_, index) => [left[index], right[index]]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="mt-1 max-w-[80ch] text-muted-foreground">{t('lead')}</p>
      </div>
      <section aria-label={t('figures')} className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Figure label={t('people')} value={data.people} icon="user" />
        <Figure label={t('casesDone')} value={data.cases.done} icon="shield" />
        <Figure label={t('casesActive')} value={data.cases.active} icon="clock" />
        <Figure label={t('sentWeek')} value={data.week.sent} icon="send" />
        <Figure
          label={t('repliesWeek')}
          value={data.week.replies}
          hint={t('resolvedWeek', { count: data.week.resolved })}
          icon="inbox"
        />
        <Figure label={t('clarificationsWeek')} value={data.week.clarifications} icon="file" />
        <Figure
          label={t('robotWeek')}
          value={data.week.robotFiled}
          hint={data.week.robotFailed ? t('robotFailedWeek', { count: data.week.robotFailed }) : undefined}
          icon="stamp"
        />
        <Figure
          label={t('queues')}
          value={data.queues.waiting}
          hint={data.queues.dead ? t('queuesDead', { count: data.queues.dead }) : t('aiMode', { mode: data.aiMode })}
          icon="activity"
        />
      </section>
      {/* Cards in rows: neighbours share their height, so the page lines up across both columns. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)] xl:gap-8">
        {rows.map(([left, right], index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed rows
          <Fragment key={index}>
            {left ?? <div className="hidden xl:block" />}
            {right ?? <div className="hidden xl:block" />}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

interface InvitationItem {
  id: string;
  email: string;
  locale: 'de' | 'en';
  createdAt: string;
  expiresAt: string;
}

/**
 * Invitations while public sign-up is closed (admins only): the admin enters an address, copies the sign-up link and
 * sends it personally; the service sends no invitation mail. Only that address can sign up through the link.
 */
function Invitations() {
  const t = useTranslations('admin');
  const locale = useLocale() as 'de' | 'en';
  const format = useFormatter();
  const message = useErrorMessage();
  const { data, mutate } = useSWR<{ invitations: InvitationItem[]; days: number }>('/api/admin/invitations', fetcher);
  const [email, setEmail] = useState('');
  const [language, setLanguage] = useState<'de' | 'en'>(locale);
  const [busy, setBusy] = useState(false);
  const link = (item: InvitationItem) =>
    `${window.location.origin}${getPathname({ locale: item.locale, href: '/signup' })}?invite`;
  const copy = (item: InvitationItem) =>
    void navigator.clipboard.writeText(link(item)).then(
      () => toast(t('inviteCopied')),
      () => toast(link(item)),
    );
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
      <h2 className="font-semibold">{t('invitesTitle')}</h2>
      <p className="text-xs text-muted-foreground">{t('invitesLead', { days: data?.days ?? 30 })}</p>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          void api('/api/admin/invitations', { body: { email, locale: language } })
            .then(async () => {
              setEmail('');
              await mutate();
              toast(t('inviteCreated'));
            })
            .catch((error) => toast(message(error)))
            .finally(() => setBusy(false));
        }}
      >
        <Input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="name@example.org"
          aria-label={t('inviteEmail')}
          className="min-w-0 flex-1"
        />
        <Select value={language} onValueChange={(next) => setLanguage(next as 'de' | 'en')}>
          <SelectTrigger className="w-20" aria-label={t('inviteLanguage')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="de">DE</SelectItem>
            <SelectItem value="en">EN</SelectItem>
          </SelectContent>
        </Select>
        <Button type="submit" disabled={busy || !email.trim()}>
          {t('invite')}
        </Button>
      </form>
      {data?.invitations.length ? (
        <ul className="divide-y rounded-lg border">
          {data.invitations.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium" title={item.email}>
                  {item.email}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {item.locale.toUpperCase()} ·{' '}
                  {t('inviteUntil', { date: format.dateTime(new Date(item.expiresAt), { dateStyle: 'medium' }) })}
                </span>
              </span>
              <span className="flex shrink-0 gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => copy(item)}>
                  {t('inviteCopy')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void api(`/api/admin/invitations/${item.id}`, { method: 'DELETE' })
                      .then(() => mutate())
                      .catch((error) => toast(message(error)))
                  }
                >
                  {t('inviteRevoke')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{t('invitesEmpty')}</p>
      )}
    </section>
  );
}

interface CatalogHealthData {
  lastCheckedAt: string | null;
  failing: {
    brokerId: string;
    brokerName: string;
    kind: 'mx' | 'http';
    target: string;
    detail: string | null;
    consecutiveFailures: number;
  }[];
  paused: { brokerId: string; brokerName: string; reason: string | null; automatic: boolean }[];
  replyDomains: { brokerId: string; brokerName: string; domains: string[] }[];
}

/** Findings of the catalog monitor: paused brokers and checks that keep failing. */
interface Holder {
  identifierId: string;
  userId: string;
  verified: boolean;
  profileStatus: string | null;
}

/**
 * Abuse reports: the person a detail belongs to says someone else entered it. The lookup goes through the keyed
 * index; the operator sees which accounts hold the detail, removes it there or stops the account's requests. Every
 * step is written to the audit log; reply to the reporter and the account holder by e-mail (docs/support/abuse.md).
 */
function AbuseReport() {
  const t = useTranslations('admin');
  const locale = useLocale() as 'de' | 'en';
  const message = useErrorMessage();
  const [kind, setKind] = useState<'email' | 'phone' | 'address'>('address');
  const [country, setCountry] = useState<Country>('DE');
  const [value, setValue] = useState('');
  const [address, setAddress] = useState({ street: '', postalCode: '', city: '' });
  const [holders, setHolders] = useState<Holder[] | null>(null);
  const identifier = kind === 'address' ? { kind, value: { ...address, country } } : { kind, value: value.trim() };
  const lookup = () =>
    void api<{ holders: Holder[] }>('/api/admin/abuse/lookup', { body: { country, identifier } })
      .then((result) => setHolders(result.holders))
      .catch((error) => toast(message(error)));
  const act = (path: string, body: unknown) =>
    void api(path, { body })
      .then(() => {
        toast('OK');
        lookup();
      })
      .catch((error) => toast(message(error)));
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
      <h2 className="font-semibold">{t('abuseTitle')}</h2>
      <p className="text-xs text-muted-foreground">{t('abuseLead')}</p>
      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          lookup();
        }}
      >
        <div className="flex flex-wrap gap-2">
          <Select value={kind} onValueChange={(next) => setKind(next as typeof kind)}>
            <SelectTrigger className="w-36" aria-label={t('abuseKind')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="address">{t('abuseAddress')}</SelectItem>
              <SelectItem value="phone">{t('abusePhone')}</SelectItem>
              <SelectItem value="email">{t('abuseEmail')}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={country} onValueChange={(next) => setCountry(next as Country)}>
            <SelectTrigger className="w-44" aria-label={t('abuseCountry')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {residenceCountries.map((code) => (
                <SelectItem key={code} value={code}>
                  {countryNames[code][locale]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {kind === 'address' ? (
          <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1.5fr]">
            {(['street', 'postalCode', 'city'] as const).map((field) => (
              <Input
                key={field}
                aria-label={t(`abuse_${field}`)}
                placeholder={t(`abuse_${field}`)}
                value={address[field]}
                onChange={(event) => setAddress({ ...address, [field]: event.target.value })}
              />
            ))}
          </div>
        ) : (
          <Input aria-label={t('abuseValue')} value={value} onChange={(event) => setValue(event.target.value)} />
        )}
        <Button type="submit" size="sm" className="justify-self-start">
          {t('abuseLookup')}
        </Button>
      </form>
      {holders ? (
        holders.length ? (
          <ul className="space-y-2">
            {holders.map((holder) => (
              <li key={holder.identifierId} className="rounded-lg border p-3">
                <p className="font-mono text-xs">{holder.userId}</p>
                <p className="text-xs text-muted-foreground">
                  {holder.verified ? t('abuseVerified') : t('abuseUnverified')} ·{' '}
                  {holder.profileStatus ?? t('abuseNoProfile')}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      act('/api/admin/abuse/remove-identifier', {
                        userId: holder.userId,
                        identifierId: holder.identifierId,
                      })
                    }
                  >
                    {t('abuseRemove')}
                  </Button>
                  <Button
                    size="xs"
                    variant="destructive"
                    onClick={() => act('/api/admin/abuse/revoke', { userId: holder.userId })}
                  >
                    {t('abuseRevoke')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t('abuseNone')}</p>
        )
      ) : null}
    </section>
  );
}

function CatalogHealth() {
  const t = useTranslations('admin');
  const format = useFormatter();
  const { data, mutate } = useSWR<CatalogHealthData>('/api/admin/catalog-health', fetcher);
  if (!data) return null;
  async function resume(brokerId: string) {
    await api(`/api/admin/brokers/${brokerId}`, { method: 'PUT', body: { paused: false } });
    toast(t('resumed'));
    void mutate();
  }
  async function removeDomain(brokerId: string, domain: string) {
    await api(`/api/admin/brokers/${brokerId}/reply-domains/${encodeURIComponent(domain)}`, { method: 'DELETE' });
    toast(t('removedDomain', { domain }));
    void mutate();
  }
  return (
    <section className="space-y-4 rounded-xl border bg-card p-5">
      <div>
        <h2 className="font-semibold">{t('catalogHealth')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('catalogHealthLead')}{' '}
          {data.lastCheckedAt
            ? t('lastRun', {
                date: format.dateTime(new Date(data.lastCheckedAt), { dateStyle: 'medium', timeStyle: 'short' }),
              })
            : t('neverRun')}
        </p>
      </div>
      {data.paused.length ? (
        <div>
          <h3 className="mb-2 text-sm font-medium">{t('pausedBrokers')}</h3>
          <ul className="divide-y rounded-lg border">
            {data.paused.map((item) => (
              <li
                key={item.brokerId}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm"
              >
                <span className="min-w-0">
                  <span className="block font-medium">{item.brokerName}</span>
                  <span className="text-xs text-muted-foreground">
                    {item.automatic ? t('pausedAutomatically') : item.reason}
                  </span>
                </span>
                <Button size="sm" variant="outline" onClick={() => void resume(item.brokerId)}>
                  {t('resume')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.replyDomains.length ? (
        <div>
          <h3 className="text-sm font-medium">{t('replyDomains')}</h3>
          <p className="mb-2 text-xs text-muted-foreground">{t('replyDomainsLead')}</p>
          <ul className="divide-y rounded-lg border">
            {data.replyDomains.flatMap((item) =>
              item.domains.map((domain) => (
                <li
                  key={`${item.brokerId}-${domain}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm"
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="font-medium">{item.brokerName}</span>{' '}
                    <span className="text-muted-foreground">· {domain}</span>
                  </span>
                  <Button size="sm" variant="outline" onClick={() => void removeDomain(item.brokerId, domain)}>
                    {t('removeDomain')}
                  </Button>
                </li>
              )),
            )}
          </ul>
        </div>
      ) : null}
      <div>
        <h3 className="mb-2 text-sm font-medium">{t('failingChecks')}</h3>
        {data.failing.length ? (
          <ul className="divide-y rounded-lg border text-sm">
            {data.failing.map((item) => (
              <li key={`${item.brokerId}-${item.kind}-${item.target}`} className="px-4 py-3 [overflow-wrap:anywhere]">
                <span className="font-medium">{item.brokerName}</span>{' '}
                <span className="text-muted-foreground">
                  · {item.kind === 'mx' ? t('checkMx') : t('checkHttp')} · {item.target}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {item.detail} · {t('failures', { count: item.consecutiveFailures })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('noFailures')}</p>
        )}
      </div>
    </section>
  );
}
