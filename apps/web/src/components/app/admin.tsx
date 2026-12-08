'use client';

import { type Country, countryNames, residenceCountries } from '@tarnblau/catalog';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import useSWR from 'swr';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { getPathname } from '@/i18n/navigation';
import { api, fetcher, useErrorMessage } from '@/lib/api';
import { useSession } from './hooks';
import { CaseBadge } from './status-badge';

interface Review {
  cases: Array<{
    id: string;
    brokerId: string;
    brokerName: string;
    status: string;
    round: number;
    automation: string | null;
    formUrl: string | null;
    reviewEvent?: string | null;
    reviewReason?: string | null;
    lastEventAt: string;
  }>;
  unmatched: Array<{ id: string; senderDomain: string | null; receivedAt: string }>;
  aiMode?: 'off' | 'shadow' | 'safe' | 'full';
  verifierMode?: 'off' | 'auto' | 'always';
}

interface CaseDetail {
  case: { id: string; brokerId: string; status: string; outcome: string | null; round: number };
  broker: { id: string; name: string } | null;
  trustedDomains: string[];
  replies: Array<{
    id: string;
    status: string;
    dmarc: 'pass' | 'fail' | 'none';
    ownDomain: boolean;
    classification: {
      label: string;
      confidence: number;
      rule?: string | null;
      method?: string;
      suggestion?: {
        label: string;
        confidence: number;
        model: string;
        evidenceQuote: string;
        requestedDetails?: string[];
        verifier?: {
          approved: boolean;
          label: string;
          confidence: number;
          model: string;
          rationale: string;
        } | null;
        reason: string;
      } | null;
    } | null;
    subject: string | null;
    text: string | null;
    senderDomain: string | null;
  }>;
}

const labels = [
  'deleted',
  'no-data',
  'suppressed',
  'identity-required',
  'authorization-original',
  'confirmation-link',
  'use-form',
  'extension',
  'acknowledged',
  'rejected',
  'auto-reply',
  'unknown',
];
const outcomes = ['deleted', 'no-data', 'suppressed', 'rejected', 'unsupported'];

const DMARC_TEXT = { pass: 'dmarcPass', fail: 'dmarcFail', none: 'dmarcNone' } as const;

/**
 * A reply that passed DMARC from a domain that is not the broker's yet (its external data protection officer, a
 * ticket system on another domain): the operator may confirm the domain as the broker's own, after a second click.
 */
function TrustDomain({
  brokerId,
  brokerName,
  messageId,
  domain,
  onDone,
}: {
  brokerId: string;
  brokerName: string;
  messageId: string;
  domain: string;
  onDone: () => void;
}) {
  const t = useTranslations('admin');
  const message = useErrorMessage();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!confirming) {
    return (
      <Button size="xs" variant="outline" className="mt-2" onClick={() => setConfirming(true)}>
        {t('trustDomain', { domain, broker: brokerName })}
      </Button>
    );
  }
  return (
    <div className="mt-2 space-y-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs">
      <p className="max-w-[70ch]">{t('trustDomainConfirm', { domain, broker: brokerName })}</p>
      <div className="flex gap-2">
        <Button
          size="xs"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void api<{ requeued: number }>(`/api/admin/brokers/${brokerId}/reply-domains`, { body: { messageId } })
              .then((result) => {
                toast(t('trustedDomain', { domain, count: result.requeued }));
                onDone();
              })
              .catch((error) => toast(message(error)))
              .finally(() => {
                setBusy(false);
                setConfirming(false);
              });
          }}
        >
          {t('trustDomainYes')}
        </Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
          {t('trustDomainNo')}
        </Button>
      </div>
    </div>
  );
}

function CasePanel({ id, onDone }: { id: string; onDone: () => void }) {
  const t = useTranslations('admin');
  const message = useErrorMessage();
  const { data } = useSWR<CaseDetail>(`/api/admin/cases/${id}`, fetcher);
  const [outcome, setOutcome] = useState('deleted');
  const act = (path: string, body: unknown) =>
    void api(path, { body })
      .then(() => {
        toast('OK');
        onDone();
      })
      .catch((error) => toast(message(error)));
  if (!data) return <Skeleton className="h-40" />;
  return (
    <div className="space-y-4 border-t bg-muted/30 p-5">
      {data.replies.map((reply) => (
        <div key={reply.id} className="rounded-lg border bg-card p-4 text-sm">
          <p className="font-medium">{reply.subject}</p>
          <p className="text-xs text-muted-foreground">
            {t('senderLine', { domain: reply.senderDomain ?? '?', dmarc: t(DMARC_TEXT[reply.dmarc]) })} ·{' '}
            {reply.classification
              ? `${reply.classification.label} (${reply.classification.confidence})${reply.classification.rule ? ` · ${reply.classification.rule}` : ''}`
              : 'unclassified'}
          </p>
          {!reply.ownDomain && reply.dmarc === 'pass' && reply.senderDomain && data.broker ? (
            <TrustDomain
              brokerId={data.broker.id}
              brokerName={data.broker.name}
              messageId={reply.id}
              domain={reply.senderDomain}
              onDone={onDone}
            />
          ) : null}
          {reply.classification?.suggestion ? (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/25 bg-info-soft px-3 py-2 text-xs">
              <div className="min-w-0 space-y-0.5">
                <p className="font-medium text-foreground">
                  {t('modelSuggestion', {
                    label: reply.classification.suggestion.label,
                    confidence: Math.round(reply.classification.suggestion.confidence * 100),
                    model: reply.classification.suggestion.model,
                  })}
                </p>
                {reply.classification.suggestion.evidenceQuote ? (
                  <p className="truncate text-muted-foreground">
                    &ldquo;{reply.classification.suggestion.evidenceQuote}&rdquo;
                  </p>
                ) : null}
                {reply.classification.suggestion.verifier ? (
                  <p className="text-muted-foreground">
                    {t('verifierStatus', {
                      model: reply.classification.suggestion.verifier.model,
                      result: reply.classification.suggestion.verifier.approved
                        ? t('verifierApproved')
                        : t('verifierHeld'),
                      rationale: reply.classification.suggestion.verifier.rationale,
                    })}
                  </p>
                ) : null}
              </div>
              {reply.classification.suggestion.label !== 'unknown' ? (
                <Button
                  size="xs"
                  onClick={() =>
                    act(`/api/admin/messages/${reply.id}/label`, { label: reply.classification!.suggestion!.label })
                  }
                >
                  {t('modelApply')}
                </Button>
              ) : null}
            </div>
          ) : null}
          {reply.text ? (
            <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap font-sans">{reply.text}</pre>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {labels.map((label) => (
              <Button
                key={label}
                size="xs"
                variant="outline"
                onClick={() => act(`/api/admin/messages/${reply.id}/label`, { label })}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => act(`/api/admin/cases/${id}/action`, { action: 'submitted' })}
        >
          {t('submitted')}
        </Button>
        <Select value={outcome} onValueChange={setOutcome}>
          <SelectTrigger className="h-8 w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {outcomes.map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          variant="outline"
          onClick={() => act(`/api/admin/cases/${id}/action`, { action: 'resolve', outcome })}
        >
          {t('resolve')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => act(`/api/admin/cases/${id}/action`, { action: 'retry' })}>
          {t('retry')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => act(`/api/admin/cases/${id}/action`, { action: 'cancel' })}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}

interface UnmatchedMail {
  id: string;
  receivedAt: string;
  senderDomain: string | null;
  from: string | null;
  subject: string | null;
  text: string | null;
  reference: string | null;
}

/**
 * A mail that matched no request. Opening it is logged; the operator assigns it with the reference from the letter
 * it answers, which moves it to the person's case and key and starts the classification.
 */
function UnmatchedPanel({ id, onDone }: { id: string; onDone: () => void }) {
  const t = useTranslations('admin');
  const message = useErrorMessage();
  const { data } = useSWR<UnmatchedMail>(`/api/admin/messages/${id}`, fetcher, { revalidateOnFocus: false });
  const [reference, setReference] = useState<string | null>(null);
  if (!data) return <Skeleton className="h-24" />;
  const value = reference ?? data.reference ?? '';
  return (
    <div className="mt-2 space-y-3 rounded-lg border bg-card p-4 text-sm text-foreground">
      <p className="text-xs text-muted-foreground">{data.from}</p>
      <p className="font-medium">{data.subject}</p>
      {data.text ? (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-sans text-sm">{data.text}</pre>
      ) : null}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void api(`/api/admin/messages/${id}/assign`, { body: { reference: value } })
            .then(() => {
              toast(t('assigned'));
              onDone();
            })
            .catch((error) => toast(message(error)));
        }}
      >
        <label className="grid gap-1 text-xs">
          {t('reference')}
          <Input
            value={value}
            onChange={(event) => setReference(event.target.value)}
            placeholder="TB-XXXX-XXXX"
            className="w-40 font-mono"
          />
        </label>
        <Button type="submit" size="sm" disabled={!value.trim()}>
          {t('assign')}
        </Button>
      </form>
    </div>
  );
}

/**
 * Operator queue: cases that need a person. Opening a case is written to the audit log. From xl the unmatched mail
 * and the catalog health sit in a column next to the queue instead of below it.
 */
export function Admin() {
  const t = useTranslations('admin');
  const message = useErrorMessage();
  const { data: session } = useSession();
  const { data, mutate } = useSWR<Review>('/api/admin/review', fetcher, { refreshInterval: 30_000 });
  const [open, setOpen] = useState<string | null>(null);
  const [mail, setMail] = useState<string | null>(null);
  const [reprocessing, setReprocessing] = useState(false);
  if (!data) return <Skeleton className="h-96 w-full" />;
  const canReprocess = (data.aiMode === 'safe' || data.aiMode === 'full') && data.cases.length > 0;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t('title')}</h1>
          <p className="mt-1 text-muted-foreground">{t('lead')}</p>
        </div>
        {canReprocess ? (
          <Button
            size="sm"
            variant="outline"
            disabled={reprocessing}
            onClick={() => {
              setReprocessing(true);
              void api<{ queued: number }>('/api/admin/review/reprocess', { body: {} })
                .then((result) => {
                  toast(result.queued ? t('reprocessQueued', { count: result.queued }) : t('reprocessEmpty'));
                  void mutate();
                })
                .catch((error) => toast(message(error)))
                .finally(() => setReprocessing(false));
            }}
          >
            {t('reprocessButton')}
          </Button>
        ) : null}
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)] 2xl:gap-8">
        <div className="min-w-0">
          {data.cases.length ? (
            <ul className="overflow-hidden rounded-xl border bg-card">
              {data.cases.map((item) => (
                <li key={item.id} className="border-b last:border-0">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-muted/40"
                    onClick={() => setOpen(open === item.id ? null : item.id)}
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{item.brokerName}</span>
                      <span className="block text-xs break-words text-muted-foreground">
                        {[item.automation, item.reviewReason, item.formUrl].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <CaseBadge status={item.status} outcome={null} />
                  </button>
                  {open === item.id ? (
                    <CasePanel
                      id={item.id}
                      onDone={() => {
                        setOpen(null);
                        void mutate();
                      }}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">{t('empty')}</p>
          )}
        </div>
        <div className="min-w-0 space-y-6 xl:sticky xl:top-10 xl:max-h-[calc(100dvh-5rem)] xl:self-start xl:overflow-y-auto xl:overscroll-y-contain">
          {data.unmatched.length ? (
            <section className="rounded-xl border bg-card p-5">
              <h2 className="font-semibold">{t('unmatched')}</h2>
              <p className="mt-1 mb-3 text-xs text-muted-foreground">{t('unmatchedHint')}</p>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {data.unmatched.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="text-left hover:text-foreground hover:underline"
                      aria-expanded={mail === item.id}
                      onClick={() => setMail(mail === item.id ? null : item.id)}
                    >
                      {item.senderDomain} · {item.receivedAt}
                    </button>
                    {mail === item.id ? (
                      <UnmatchedPanel
                        id={item.id}
                        onDone={() => {
                          setMail(null);
                          void mutate();
                        }}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {session?.user.role === 'admin' ? <Invitations /> : null}
          <AbuseReport />
          <CatalogHealth />
        </div>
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
