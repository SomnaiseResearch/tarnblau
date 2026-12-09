'use client';

import { DownloadIcon, Loader2Icon, ShieldCheckIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import QRCode from 'qrcode';
import { type ReactNode, useEffect, useState } from 'react';
import { toast } from 'sonner';
import useSWR from 'swr';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useRouter } from '@/i18n/navigation';
import { api, fetcher, useErrorMessage } from '@/lib/api';
import { deviceOf } from '@/lib/device';
import { clearAccountCache, formatDateTime, useProfile, useSession } from './hooks';
import { Authorize, CreditBureaus, ProfessionalListings, ThirdCountryConsent } from './onboarding';

interface Account {
  email: string;
  locale: string;
  mfa: boolean;
  notifyDigest: boolean;
  aiClassification: boolean;
  aiAvailable?: boolean;
  sessions: Array<{ id: string; current: boolean; userAgent: string | null; lastSeenAt: string }>;
}

function Card({
  title,
  id,
  className = '',
  children,
}: {
  title: string;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`scroll-mt-24 rounded-xl border bg-card p-6 ${className}`}>
      <h2 className="mb-5 text-lg font-semibold">{title}</h2>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

/** Password confirmation for sensitive actions; resolves once the API accepted it. */
function useReauth() {
  const s = useTranslations('settings');
  const message = useErrorMessage();
  const [pending, setPending] = useState<(() => Promise<void>) | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const dialog = (
    <Dialog open={!!pending} onOpenChange={(open) => !open && setPending(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{s('confirmPassword')}</DialogTitle>
          <DialogDescription />
        </DialogHeader>
        <Input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus
        />
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button
            onClick={async () => {
              try {
                await api('/api/account/reauth', { body: { password } });
                const task = pending;
                setPending(null);
                setPassword('');
                setError(null);
                await task?.();
              } catch (cause) {
                setError(message(cause));
              }
            }}
          >
            OK
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { dialog, confirm: (task: () => Promise<void>) => setPending(() => task) };
}

function MfaSetup({ onDone }: { onDone: () => void }) {
  const s = useTranslations('settings');
  const message = useErrorMessage();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  useEffect(() => {
    if (setup) void QRCode.toDataURL(setup.uri, { margin: 1, width: 192 }).then(setQr);
  }, [setup]);
  if (codes) {
    return (
      <div className="space-y-3">
        <p className="text-sm">{s('mfaRecovery')}</p>
        <ul className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-4 font-mono text-sm">
          {codes.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <Button onClick={onDone}>OK</Button>
      </div>
    );
  }
  if (!setup) {
    return (
      <Button
        variant="outline"
        onClick={() =>
          void api<{ secret: string; uri: string }>('/api/account/mfa/setup', { body: {} })
            .then(setSetup)
            .catch((e) => toast(message(e)))
        }
      >
        <ShieldCheckIcon /> {s('mfaSetup')}
      </Button>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{s('mfaScan')}</p>
      <div className="flex flex-wrap items-center gap-5">
        {/* biome-ignore lint/performance/noImgElement: generated data URL */}
        {qr ? <img src={qr} alt="" width={192} height={192} className="pixelated rounded-lg border" /> : null}
        <code className="break-all rounded bg-muted px-2 py-1 text-xs">{setup.secret}</code>
      </div>
      <div className="flex max-w-sm gap-2">
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="123456"
          inputMode="numeric"
          aria-label={s('mfaConfirm')}
        />
        <Button
          onClick={() =>
            void api<{ recoveryCodes: string[] }>('/api/account/mfa/confirm', { body: { code } })
              .then((result) => setCodes(result.recoveryCodes))
              .catch((e) => toast(message(e)))
          }
        >
          OK
        </Button>
      </div>
    </div>
  );
}

/** Account, security, authorisation and data settings. */
export function Settings({ brand }: { brand: string }) {
  const s = useTranslations('settings');
  const app = useTranslations('app');
  const locale = useLocale();
  const router = useRouter();
  const message = useErrorMessage();
  const { data: account, mutate } = useSWR<Account>('/api/account', fetcher);
  const { data: profile, mutate: refreshProfile } = useProfile();
  const { mutate: refreshSession } = useSession();
  const { dialog, confirm } = useReauth();
  const [passwords, setPasswords] = useState({ current: '', next: '' });
  const [deleteText, setDeleteText] = useState('');
  const [renewing, setRenewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const act = async (task: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await task();
      if (done) toast(done);
    } catch (cause) {
      toast(message(cause));
    } finally {
      setBusy(false);
    }
  };
  if (!account) return <Loader2Icon className="animate-spin" />;
  const deleteWord = locale === 'de' ? 'LÖSCHEN' : 'DELETE';
  return (
    <div className="space-y-6">
      {dialog}
      <h1 className="text-2xl font-semibold">{app('settings')}</h1>
      {/* Cards in rows, so neighbours share their height and every row lines up across the page. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 xl:gap-8">
        <Card title={s('account')}>
          <p className="text-sm text-muted-foreground">{account.email}</p>
          <label className="flex items-start gap-3">
            <Switch
              checked={account.notifyDigest}
              onCheckedChange={(checked) =>
                void act(
                  () => api('/api/account', { method: 'PATCH', body: { notifyDigest: checked } }).then(() => mutate()),
                  s('saved'),
                )
              }
            />
            <span>
              <span className="block text-sm font-medium">{s('digest')}</span>
              <span className="block text-xs text-muted-foreground">{s('digestHint')}</span>
            </span>
          </label>
          {account.aiAvailable ? (
            <label className="flex items-start gap-3">
              <Switch
                checked={account.aiClassification}
                onCheckedChange={(checked) =>
                  void act(
                    () =>
                      api('/api/account', { method: 'PATCH', body: { aiClassification: checked } }).then(() =>
                        mutate(),
                      ),
                    s('saved'),
                  )
                }
              />
              <span>
                <span className="block text-sm font-medium">{s('aiClassification')}</span>
                <span className="block text-xs text-muted-foreground">{s('aiClassificationHint')}</span>
              </span>
            </label>
          ) : null}
        </Card>

        {profile?.authorization ? (
          <Card title={s('authorization')} id="authorization">
            <p className="text-sm text-muted-foreground">
              {s('authorizationSigned', { date: formatDateTime(profile.authorization.signedAt, locale) })}
            </p>
            {profile.authorization.version !== profile.authorizationVersion ? (
              <div className="space-y-3 rounded-lg border border-warning/30 bg-warning-soft p-4 text-sm">
                <p>{s('authorizationOutdated', { version: profile.authorizationVersion })}</p>
                {renewing ? (
                  <Authorize
                    onBack={() => setRenewing(false)}
                    onDone={() => {
                      setRenewing(false);
                      void refreshProfile();
                    }}
                  />
                ) : (
                  <Button variant="outline" onClick={() => setRenewing(true)}>
                    {s('authorizationRenew')}
                  </Button>
                )}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="outline">
                <a href="/api/profile/authorization/pdf">
                  <DownloadIcon /> {s('downloadPdf')}
                </a>
              </Button>
              {profile.profile?.status === 'paused' ? (
                <Button
                  variant="outline"
                  onClick={() => void act(() => api('/api/profile/resume', { body: {} }).then(() => refreshProfile()))}
                >
                  {s('resume')}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => void act(() => api('/api/profile/pause', { body: {} }).then(() => refreshProfile()))}
                >
                  {s('pause')}
                </Button>
              )}
              <Button
                variant="destructive"
                onClick={() => {
                  if (window.confirm(s('revokeConfirm')))
                    void act(() =>
                      api('/api/profile/revoke', { body: {} }).then(() =>
                        Promise.all([refreshProfile(), refreshSession()]),
                      ),
                    );
                }}
              >
                {s('revoke')}
              </Button>
            </div>
          </Card>
        ) : null}

        <Card title={s('security')} className="xl:col-span-2">
          {/* Full width with its three parts side by side, so no neighbour has to stretch to its height. */}
          <div className="grid gap-5 lg:grid-cols-3 lg:gap-0">
            <form
              className="grid content-start gap-3 lg:pr-6"
              onSubmit={(event) => {
                event.preventDefault();
                void act(
                  () =>
                    api('/api/account/password', { body: passwords }).then(() =>
                      setPasswords({ current: '', next: '' }),
                    ),
                  s('saved'),
                );
              }}
            >
              <p className="text-sm font-medium">{s('changePassword')}</p>
              <div className="grid gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="current">{s('currentPassword')}</Label>
                  <Input
                    id="current"
                    type="password"
                    autoComplete="current-password"
                    value={passwords.current}
                    onChange={(e) => setPasswords({ ...passwords, current: e.target.value })}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="next">{s('newPassword')}</Label>
                  <Input
                    id="next"
                    type="password"
                    autoComplete="new-password"
                    minLength={10}
                    value={passwords.next}
                    onChange={(e) => setPasswords({ ...passwords, next: e.target.value })}
                  />
                </div>
              </div>
              <Button
                type="submit"
                variant="outline"
                disabled={busy || !passwords.current || passwords.next.length < 10}
                className="justify-self-start"
              >
                {s('changePassword')}
              </Button>
            </form>
            <div className="border-t pt-5 lg:border-t-0 lg:border-l lg:px-6 lg:pt-0">
              <p className="mb-3 text-sm font-medium">
                {s('mfa')}:{' '}
                <span className={account.mfa ? 'text-success' : 'text-muted-foreground'}>
                  {account.mfa ? s('mfaOn') : s('mfaOff')}
                </span>
              </p>
              {account.mfa ? (
                <Button
                  variant="outline"
                  onClick={() => confirm(() => api('/api/account/mfa/disable', { body: {} }).then(() => void mutate()))}
                >
                  {s('mfaDisable')}
                </Button>
              ) : (
                <MfaSetup onDone={() => void mutate()} />
              )}
            </div>
            <div className="border-t pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
              <p className="mb-3 text-sm font-medium">{s('sessions')}</p>
              <ul className="space-y-2">
                {account.sessions.map((session) => (
                  <li
                    key={session.id}
                    className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm"
                  >
                    <span className="min-w-0">
                      <span className="block truncate" title={session.userAgent ?? undefined}>
                        {(() => {
                          const { browser, system } = deviceOf(session.userAgent);
                          if (browser && system) return s('device', { browser, system });
                          return browser ?? system ?? s('deviceUnknown');
                        })()}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatDateTime(session.lastSeenAt, locale, true)}
                      </span>
                    </span>
                    {session.current ? (
                      <span className="text-xs text-success">{s('thisDevice')}</span>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void act(() =>
                            api(`/api/account/sessions/${session.id}`, { method: 'DELETE' }).then(() => mutate()),
                          )
                        }
                      >
                        {s('signOutDevice')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
        {profile?.profile ? (
          <Card title={s('brokerChoice')} className="xl:col-span-2">
            <p className="text-sm text-muted-foreground">{s('brokerChoiceLead')}</p>
            {/* The blocks sit side by side across the full width instead of stretching a column. */}
            <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2 xl:grid-cols-3">
              {/* Consent to requests to brokers outside the EEA without an adequacy decision: withdrawn here any time. */}
              <ThirdCountryConsent brand={brand} bare />
              <CreditBureaus bare />
              <ProfessionalListings bare />
            </div>
          </Card>
        ) : null}
        <Card title={s('privacy')} className="xl:col-span-2">
          {/* Export and deletion side by side across the full width. */}
          <div className="grid gap-5 lg:grid-cols-2 lg:gap-0">
            <div className="lg:pr-6">
              <Button
                variant="outline"
                onClick={() =>
                  confirm(async () => {
                    const response = await fetch('/api/account/export', { credentials: 'same-origin' });
                    const blob = await response.blob();
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = 'tarnblau-export.json';
                    link.click();
                    URL.revokeObjectURL(url);
                  })
                }
              >
                <DownloadIcon /> {s('export')}
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">{s('exportHint')}</p>
            </div>
            <div className="space-y-3 border-t pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
              <p className="text-sm font-medium text-destructive">{s('delete')}</p>
              <p className="text-xs text-muted-foreground">{s('deleteHint')}</p>
              <div className="flex max-w-md flex-wrap gap-2 sm:flex-nowrap">
                <Input
                  value={deleteText}
                  onChange={(e) => setDeleteText(e.target.value)}
                  placeholder={s('deleteConfirm')}
                  aria-label={s('deleteConfirm')}
                />
                <Button
                  variant="destructive"
                  disabled={deleteText !== deleteWord}
                  onClick={() =>
                    confirm(async () => {
                      await api('/api/account', { method: 'DELETE' });
                      await clearAccountCache();
                      router.replace('/');
                    })
                  }
                >
                  {s('delete')}
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
