'use client';

import { Loader2Icon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { mutate } from 'swr';
import { clearAccountCache, type SessionInfo, useSession } from '@/components/app/hooks';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { Label } from '@/components/ui/label';
import { Link, useRouter } from '@/i18n/navigation';
import { api, fetcher, useErrorMessage } from '@/lib/api';
import { shouldRedirectAuthPageToApp } from '@/lib/session-guard';

type AuthStatus = {
  status: 'signed-in' | 'mfa-required' | 'verification-required' | 'verification-sent' | 'reset-sent';
};

/** Someone who is already signed in and opens sign-in or sign-up goes straight to their account. */
function useAccountWhenSignedIn(active = true) {
  const router = useRouter();
  const { data, error, isLoading, isValidating } = useSession();
  useEffect(() => {
    if (shouldRedirectAuthPageToApp({ data, error, isLoading, isValidating, active })) router.replace('/app');
  }, [active, data, error, isLoading, isValidating, router]);
}

/**
 * Opens the account once signing in worked. Clears any stale cache from a previous user and loads the fresh session
 * before navigating, so the app opens immediately without acting on an earlier signed-out response.
 */
function useOpenAccount() {
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const open = (path: '/app' | '/app/onboarding') => {
    setOpening(true);
    void clearAccountCache()
      .then(() => mutate('/api/auth/session', fetcher<SessionInfo>('/api/auth/session'), { revalidate: false }))
      .catch(() => undefined)
      .finally(() => router.replace(path));
  };
  return { opening, open };
}

function Heading({ title, lead }: { title: string; lead?: ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="text-3xl font-semibold xl:text-4xl">{title}</h1>
      {lead ? <p className="mt-3 text-muted-foreground xl:text-lg">{lead}</p> : null}
    </div>
  );
}

function ErrorText({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {message}
    </p>
  );
}

function Submit({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <Button type="submit" size="lg" className="w-full" disabled={busy || disabled}>
      {busy ? <Loader2Icon className="animate-spin" /> : null}
      {children}
    </Button>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const message = useErrorMessage();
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
  return { busy, error, run };
}

/** 8-digit e-mail code. */
function CodeStep({ email, onDone }: { email: string; onDone: (result: AuthStatus) => void }) {
  const t = useTranslations('auth');
  const [code, setCode] = useState('');
  const { busy, error, run } = useSubmit();
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    void run(async () => onDone(await api<AuthStatus>('/api/auth/verify', { body: { email, code } })));
  };
  return (
    <form onSubmit={submit} className="space-y-6">
      <Heading title={t('codeTitle')} lead={t('codeLead', { email })} />
      <div className="space-y-2">
        <Label htmlFor="code">{t('codeLabel')}</Label>
        <InputOTP
          id="code"
          maxLength={8}
          value={code}
          onChange={setCode}
          autoFocus
          inputMode="numeric"
          pattern="^[0-9]*$"
        >
          <InputOTPGroup>
            {Array.from({ length: 8 }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed slots of the code input
              <InputOTPSlot key={index} index={index} className="size-10 text-base" />
            ))}
          </InputOTPGroup>
        </InputOTP>
      </div>
      <ErrorText message={error} />
      <Submit busy={busy}>{t('codeSubmit')}</Submit>
      <button
        type="button"
        className="text-sm text-primary hover:underline"
        onClick={() => void api('/api/auth/resend', { body: { email } }).then(() => toast(t('codeResent')))}
      >
        {t('codeResend')}
      </button>
    </form>
  );
}

/** TOTP code or recovery code. */
function MfaStep({ onDone }: { onDone: () => void }) {
  const t = useTranslations('auth');
  const [code, setCode] = useState('');
  const { busy, error, run } = useSubmit();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api('/api/auth/mfa', { body: { code } });
          onDone();
        });
      }}
      className="space-y-6"
    >
      <Heading title={t('mfaTitle')} lead={t('mfaLead')} />
      <div className="space-y-2">
        <Label htmlFor="mfa">{t('mfaLabel')}</Label>
        <Input
          id="mfa"
          className="h-10"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="one-time-code"
          autoFocus
        />
      </div>
      <ErrorText message={error} />
      <Submit busy={busy}>{t('loginSubmit')}</Submit>
    </form>
  );
}

export function SignupForm({ brand }: { brand: string }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const { opening, open: openAccount } = useOpenAccount();
  const [step, setStep] = useState<'form' | 'code' | 'mfa'>('form');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adult, setAdult] = useState(false);
  const { busy, error, run } = useSubmit();
  useAccountWhenSignedIn(step === 'form' && !opening);
  const finish = (result: AuthStatus) => {
    if (result.status === 'mfa-required') setStep('mfa');
    else openAccount('/app/onboarding');
  };
  if (step === 'code') return <CodeStep email={email} onDone={finish} />;
  if (step === 'mfa') return <MfaStep onDone={() => openAccount('/app')} />;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!adult) return;
        void run(async () => {
          await api('/api/auth/signup', { body: { email, password, locale, acceptTerms: true, adult } });
          setStep('code');
        });
      }}
      className="space-y-5"
    >
      <Heading title={t('signupTitle')} lead={t('signupLead', { brand })} />
      <div className="space-y-2">
        <Label htmlFor="email">{t('email')}</Label>
        <Input
          id="email"
          className="h-10"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">{t('password')}</Label>
        <Input
          id="password"
          className="h-10"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-describedby="password-hint"
        />
        <p id="password-hint" className="text-xs text-muted-foreground">
          {t('passwordHint')}
        </p>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <Checkbox
          checked={adult}
          onCheckedChange={(checked) => setAdult(checked === true)}
          required
          className="mt-0.5"
        />
        {t('adult')}
      </label>
      <ErrorText message={error} />
      {/* Shown above the button so that the terms are referenced before the sign-up. */}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t.rich('consent', {
          brand,
          terms: (chunks) => (
            <Link href="/terms" className="underline">
              {chunks}
            </Link>
          ),
          privacy: (chunks) => (
            <Link href="/privacy" className="underline">
              {chunks}
            </Link>
          ),
        })}
      </p>
      <Submit busy={busy} disabled={!adult}>
        {t('signupSubmit')}
      </Submit>
      <p className="text-sm text-muted-foreground">
        {t('haveAccount')}{' '}
        <Link href="/login" className="font-medium text-primary hover:underline">
          {t('loginSubmit')}
        </Link>
      </p>
    </form>
  );
}

export function LoginForm() {
  const t = useTranslations('auth');
  const { opening, open: openAccount } = useOpenAccount();
  const [step, setStep] = useState<'form' | 'code' | 'mfa'>('form');
  useAccountWhenSignedIn(step === 'form' && !opening);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit();
  const route = (result: AuthStatus) => {
    if (result.status === 'mfa-required') setStep('mfa');
    else if (result.status === 'verification-required') setStep('code');
    else openAccount('/app');
  };
  if (step === 'code') return <CodeStep email={email} onDone={route} />;
  if (step === 'mfa') return <MfaStep onDone={() => openAccount('/app')} />;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => route(await api<AuthStatus>('/api/auth/login', { body: { email, password } })));
      }}
      className="space-y-5"
    >
      <Heading title={t('loginTitle')} lead={t('loginLead')} />
      <div className="space-y-2">
        <Label htmlFor="email">{t('email')}</Label>
        <Input
          id="email"
          className="h-10"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">{t('password')}</Label>
          <Link href="/reset-password" className="text-sm text-primary hover:underline">
            {t('forgot')}
          </Link>
        </div>
        <Input
          id="password"
          className="h-10"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>
      <ErrorText message={error} />
      <Submit busy={busy}>{t('loginSubmit')}</Submit>
      <p className="text-sm text-muted-foreground">
        {t('noAccount')}{' '}
        <Link href="/signup" className="font-medium text-primary hover:underline">
          {t('signupSubmit')}
        </Link>
      </p>
    </form>
  );
}

export function ResetForm() {
  const t = useTranslations('auth');
  const { open: openAccount } = useOpenAccount();
  const [step, setStep] = useState<'email' | 'confirm' | 'mfa'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit();
  if (step === 'mfa') return <MfaStep onDone={() => openAccount('/app')} />;
  if (step === 'confirm') {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const result = await api<AuthStatus>('/api/auth/reset/confirm', { body: { email, code, password } });
            if (result.status === 'mfa-required') setStep('mfa');
            else openAccount('/app');
          });
        }}
        className="space-y-5"
      >
        <Heading title={t('resetTitle')} lead={t('codeLead', { email })} />
        <div className="space-y-2">
          <Label htmlFor="code">{t('codeLabel')}</Label>
          <InputOTP
            id="code"
            maxLength={8}
            value={code}
            onChange={setCode}
            autoFocus
            inputMode="numeric"
            pattern="^[0-9]*$"
          >
            <InputOTPGroup>
              {Array.from({ length: 8 }, (_, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed slots of the code input
                <InputOTPSlot key={index} index={index} className="size-10 text-base" />
              ))}
            </InputOTPGroup>
          </InputOTP>
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">{t('resetNewPassword')}</Label>
          <Input
            id="password"
            className="h-10"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">{t('passwordHint')}</p>
        </div>
        <ErrorText message={error} />
        <Submit busy={busy}>{t('resetConfirm')}</Submit>
      </form>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api('/api/auth/reset/request', { body: { email } });
          setStep('confirm');
        });
      }}
      className="space-y-5"
    >
      <Heading title={t('resetTitle')} lead={t('resetLead')} />
      <div className="space-y-2">
        <Label htmlFor="email">{t('email')}</Label>
        <Input
          id="email"
          className="h-10"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <ErrorText message={error} />
      <Submit busy={busy}>{t('resetSubmit')}</Submit>
      <Link href="/login" className="block text-sm text-primary hover:underline">
        {t('back')}
      </Link>
    </form>
  );
}

/** Shown instead of the form while public sign-up is closed (TB_PUBLIC_SIGNUP). */
export function SignupClosed({ brand }: { brand: string }) {
  const t = useTranslations('auth');
  return (
    <div className="space-y-5">
      <Heading title={t('signupClosedTitle')} lead={t('signupClosedText', { brand })} />
      <p className="text-sm text-muted-foreground">
        {t('haveAccount')}{' '}
        <Link href="/login" className="font-medium text-primary hover:underline">
          {t('loginSubmit')}
        </Link>
      </p>
    </div>
  );
}
