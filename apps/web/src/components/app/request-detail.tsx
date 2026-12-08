'use client';

import { ArrowLeftIcon, CheckIcon, CopyIcon, DownloadIcon, ExternalLinkIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import useSWR from 'swr';
import { PixelIcon } from '@/components/pixel/pixel-icon';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, fetcher } from '@/lib/api';
import { cn } from '@/lib/utils';
import { eventKey, formatDateTime, type SelfServiceReason } from './hooks';
import { CaseBadge } from './status-badge';

interface RobotOffer {
  blocker: string | null;
  brand: string;
  pending: boolean;
  formUrl: string;
  privacyUrl: string;
  replies: 'us' | 'person';
  fields: string[];
  declarations: Array<'agent-authorized' | 'data-accurate' | 'privacy-notice-read'>;
  questions: Array<{ question: string; options: Array<{ value: string; label: Record<string, string> }> }>;
  text: string | null;
}

interface Detail {
  case: {
    id: string;
    status: string;
    outcome: string | null;
    round: number;
    selfService: SelfServiceReason | null;
    robot: RobotOffer | null;
  };
  broker: {
    id: string;
    name: string;
    website: string;
    summary: Record<string, string>;
    automation: 'email' | 'assisted' | 'unsupported';
    removal: { email: string | null; formUrl: string | null; postal: string | null };
  } | null;
  rounds: Array<{
    id: string;
    round: number;
    status: string;
    jurisdiction: string;
    submittedBy: 'person' | 'team' | 'robot' | null;
    repliesTo: 'person' | null;
    sentAt: string | null;
    dueAt: string | null;
  }>;
  events: Array<{ id: string; type: string; createdAt: string; data?: Record<string, unknown> | null }>;
  messages: Array<{
    id: string;
    direction: 'outbound' | 'inbound';
    kind: string;
    status: string;
    createdAt: string;
    subject: string | null;
    text: string | null;
    purged: boolean;
    robotReason?: string | null;
  }>;
}

function Message({ message }: { message: Detail['messages'][number] }) {
  const t = useTranslations('app');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const inbound = message.direction === 'inbound';
  const bounce = message.kind === 'bounce';
  const robot = message.kind === 'form-submission';
  if (robot && message.status !== 'sent') {
    return (
      <li className="rounded-xl border bg-card p-5">
        <span className={`eyebrow ${message.status === 'failed' ? 'text-destructive' : 'text-primary'}`}>
          {t('robotMessage')}
        </span>
        <p className="mt-2 text-sm">
          {message.status === 'failed' ? t('robotMessageFailed') : t('robotMessageQueued')}{' '}
          {message.robotReason && t.has(`robotReasons.${message.robotReason}`)
            ? t(`robotReasons.${message.robotReason}`)
            : null}
        </p>
      </li>
    );
  }
  return (
    <li className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`eyebrow ${bounce ? 'text-destructive' : inbound ? 'text-success' : 'text-primary'}`}>
          {bounce ? t('bounceNotice') : robot ? t('robotMessage') : inbound ? t('inbound') : t('outbound')}
        </span>
        <time className="text-xs text-muted-foreground">{formatDateTime(message.createdAt, locale, true)}</time>
      </div>
      {message.subject ? <p className="mt-2 font-medium">{message.subject}</p> : null}
      {message.purged ? (
        <p className="mt-2 text-sm text-muted-foreground">{t('purged')}</p>
      ) : message.text ? (
        <>
          <Button variant="link" size="sm" className="px-0" onClick={() => setOpen(!open)}>
            {open ? t('hideText') : t('showText')}
          </Button>
          {open ? (
            <pre className="mt-2 max-h-96 max-w-[80ch] overflow-auto whitespace-pre-wrap rounded-lg bg-muted/60 p-4 font-sans text-sm leading-relaxed xl:max-h-[min(70dvh,48rem)]">
              {message.text}
            </pre>
          ) : null}
        </>
      ) : null}
    </li>
  );
}

type FilingReason = Exclude<SelfServiceReason, 'outcome'>;

const SELF_SERVICE_TEXT = {
  assisted: { title: 'selfServiceTitle', text: 'selfServiceText', done: 'selfServiceDoneFiled' },
  form: { title: 'selfServiceFormTitle', text: 'selfServiceFormText', done: 'selfServiceDoneFiled' },
  original: { title: 'selfServiceOriginalTitle', text: 'selfServiceOriginalText', done: 'selfServiceDoneFiled' },
  identity: { title: 'selfServiceIdentityTitle', text: 'selfServiceIdentityText', done: 'selfServiceDoneIdentity' },
  confirmation: {
    title: 'selfServiceConfirmationTitle',
    text: 'selfServiceConfirmationText',
    done: 'selfServiceDoneConfirmation',
  },
} as const;

/** Reloads the case a moment after a step was queued, so the page shows the state the engine wrote. */
function refreshSoon(onDone: () => void) {
  setTimeout(onDone, 1500);
  setTimeout(onDone, 5000);
}

/**
 * Cases the service cannot carry on: the broker accepts only a form or a letter, or it asked for its form or for an
 * authorisation on paper. The person gets what they need to send the request themselves; for themselves they need no
 * authorisation.
 */
function SelfService({
  caseId,
  reason,
  removal,
  robot,
  brokerName,
  lastRobotFailure,
  onDone,
}: {
  caseId: string;
  reason: FilingReason;
  removal: NonNullable<Detail['broker']>['removal'];
  robot: RobotOffer | null;
  brokerName: string;
  lastRobotFailure: string | null;
  onDone: () => void;
}) {
  const t = useTranslations('app');
  const text = SELF_SERVICE_TEXT[reason];
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // With the robot on offer the lead names it; the robot panel itself says when it cannot help.
  const lead =
    robot && !robot.blocker && (reason === 'assisted' || reason === 'form')
      ? reason === 'assisted'
        ? 'selfServiceTextRobot'
        : 'selfServiceFormTextRobot'
      : text.text;
  return (
    <section className="space-y-3 rounded-xl border border-warning/30 bg-warning-soft p-5 lg:col-span-2 3xl:col-span-3">
      <h2 className="font-semibold">{t(text.title)}</h2>
      <p className="max-w-[70ch] text-sm leading-relaxed">{t(lead)}</p>
      <div className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
        {(reason === 'original' || reason === 'identity') && removal.email ? (
          <a href={`mailto:${removal.email}`} className="font-medium text-primary hover:underline">
            {t('selfServiceEmail')}
          </a>
        ) : null}
        {removal.formUrl ? (
          <a
            href={removal.formUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            {t('selfServiceForm')} <ExternalLinkIcon className="size-3.5" />
          </a>
        ) : null}
        {removal.postal ? (
          <p>
            <span className="block text-xs text-muted-foreground">{t('selfServicePost')}</span>
            <span className="whitespace-pre-line">{removal.postal}</span>
          </p>
        ) : null}
      </div>
      {robot ? (
        <RobotFiling
          caseId={caseId}
          offer={robot}
          brokerName={brokerName}
          lastFailure={lastRobotFailure}
          onDone={onDone}
        />
      ) : null}
      <div className="space-y-2 border-t border-warning/30 pt-4">
        {saved ? (
          <p className="text-sm font-medium text-success">{t('selfServiceDoneSaved')}</p>
        ) : (
          <Button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void api(`/api/dashboard/cases/${caseId}/done`, { body: {} })
                .then(() => {
                  setSaved(true);
                  refreshSoon(onDone);
                })
                .finally(() => setBusy(false));
            }}
          >
            <CheckIcon className="size-4" />
            {t(text.done)}
          </Button>
        )}
        <p className="max-w-[70ch] text-xs text-muted-foreground">
          {t(reason === 'confirmation' ? 'selfServiceDoneConfirmationHint' : 'selfServiceDoneFiledHint')}
        </p>
      </div>
    </section>
  );
}

/**
 * The form robot, for this case only and only with the person's go: it shows what will be entered, the exact request
 * text, the boxes it would tick (each needs the person's confirmation), the choices only they can make and where the
 * broker answers.
 */
function RobotFiling({
  caseId,
  offer,
  brokerName,
  lastFailure,
  onDone,
}: {
  caseId: string;
  offer: RobotOffer;
  brokerName: string;
  lastFailure: string | null;
  onDone: () => void;
}) {
  const t = useTranslations('app');
  const locale = useLocale() as Locale;
  const [showText, setShowText] = useState(false);
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set());
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(false);
  const reason = (code: string) => (t.has(`robotReasons.${code}`) ? t(`robotReasons.${code}`) : code);
  if (offer.blocker) {
    return (
      <p className="max-w-[70ch] text-sm text-muted-foreground">
        {t('robotUnavailable', { reason: reason(offer.blocker) })}
      </p>
    );
  }
  if (offer.pending || queued) {
    return <p className="text-sm font-medium">{t('robotQueued')}</p>;
  }
  const fields = offer.fields
    .map((field) => (t.has(`robotField.${field}`) ? t(`robotField.${field}`) : field))
    .join(', ');
  const ready =
    offer.declarations.every((declaration) => confirmed.has(declaration)) &&
    offer.questions.every((question) => answers[question.question]);
  return (
    <div className="space-y-3 rounded-lg border border-primary/25 bg-card p-4">
      <h3 className="font-medium">{t('robotTitle')}</h3>
      {lastFailure ? (
        <p className="max-w-[70ch] text-sm text-destructive">{t('robotFailed', { reason: reason(lastFailure) })}</p>
      ) : null}
      <p className="max-w-[70ch] text-sm leading-relaxed">{t('robotText', { fields })}</p>
      <p className="max-w-[70ch] text-sm leading-relaxed text-muted-foreground">
        {t(offer.replies === 'us' ? 'robotRepliesUs' : 'robotRepliesPerson')}
      </p>
      {offer.text ? (
        <div>
          <Button variant="link" size="sm" className="px-0" onClick={() => setShowText(!showText)}>
            {showText ? t('robotHideText') : t('robotShowText')}
          </Button>
          {showText ? (
            <p className="max-w-[80ch] rounded-lg bg-muted/60 p-3 text-sm leading-relaxed">{offer.text}</p>
          ) : null}
        </div>
      ) : null}
      {offer.questions.map((question) => (
        <fieldset key={question.question} className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {t.has(`robotQuestion.${question.question}`) ? (
            <legend className="mb-1 w-full font-medium">{t(`robotQuestion.${question.question}`)}</legend>
          ) : null}
          {question.options.map((option) => (
            <label key={option.value} className="inline-flex items-center gap-2">
              <input
                type="radio"
                name={`robot-${question.question}`}
                value={option.value}
                checked={answers[question.question] === option.value}
                onChange={() => setAnswers({ ...answers, [question.question]: option.value })}
              />
              {option.label[locale] ?? option.label.en ?? option.value}
            </label>
          ))}
        </fieldset>
      ))}
      {offer.declarations.length ? (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">{t('robotConfirmLead')}</p>
          {offer.declarations.map((declaration) => (
            <label key={declaration} className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmed.has(declaration)}
                onChange={(event) => {
                  const next = new Set(confirmed);
                  if (event.target.checked) next.add(declaration);
                  else next.delete(declaration);
                  setConfirmed(next);
                }}
              />
              <span>
                {t(`robotDeclaration.${declaration}`, { broker: brokerName, brand: offer.brand })}
                {declaration === 'privacy-notice-read' ? (
                  <>
                    {' '}
                    <a
                      href={offer.privacyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      {t('robotPrivacyLink', { broker: brokerName })} <ExternalLinkIcon className="size-3" />
                    </a>
                  </>
                ) : null}
              </span>
            </label>
          ))}
        </div>
      ) : null}
      <Button
        disabled={!ready || busy}
        onClick={() => {
          setBusy(true);
          void api(`/api/dashboard/cases/${caseId}/robot`, { body: { declarations: [...confirmed], answers } })
            .then(() => {
              setQueued(true);
              refreshSoon(onDone);
            })
            .finally(() => setBusy(false));
        }}
      >
        {t('robotSubmit')}
      </Button>
    </div>
  );
}

const OUTCOME_CHOICES = [
  { outcome: 'deleted', label: 'outcomeDeleted' },
  { outcome: 'no-data', label: 'outcomeNoData' },
  { outcome: 'suppressed', label: 'outcomeSuppressed' },
  { outcome: 'rejected', label: 'outcomeRejected' },
  { outcome: 'extended', label: 'outcomeExtended' },
  { outcome: 'unresponsive', label: 'outcomeUnresponsive' },
] as const;

/**
 * A request the person filed themselves: the broker answers them, so they tell us how it went. Before the deadline a
 * reported extension or answer is enough; "no answer" only counts once the deadline has passed.
 */
function PersonOutcome({
  caseId,
  round,
  onDone,
}: {
  caseId: string;
  round: Detail['rounds'][number];
  onDone: () => void;
}) {
  const t = useTranslations('app');
  const locale = useLocale() as Locale;
  const [choice, setChoice] = useState<(typeof OUTCOME_CHOICES)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const overdue = round.dueAt !== null && new Date(round.dueAt).getTime() <= Date.now();
  const extendable = ['gdpr', 'uk-gdpr', 'ccpa'].includes(round.jurisdiction);
  const choices = OUTCOME_CHOICES.filter(
    (item) => (item.outcome !== 'unresponsive' || overdue) && (item.outcome !== 'extended' || (extendable && !overdue)),
  );
  const due = round.dueAt ? formatDateTime(round.dueAt, locale) : '';
  const save = (picked: (typeof OUTCOME_CHOICES)[number]) => {
    setBusy(true);
    void api(`/api/dashboard/cases/${caseId}/outcome`, { body: { outcome: picked.outcome } })
      .then(() => {
        setMessage(t('outcomeSaved'));
        refreshSoon(onDone);
      })
      .catch(() => setMessage(picked.outcome === 'extended' ? t('outcomeCannotExtend') : null))
      .finally(() => {
        setBusy(false);
        setChoice(null);
      });
  };
  return (
    <section className="space-y-3 rounded-xl border border-primary/25 bg-info-soft p-5 lg:col-span-2 3xl:col-span-3">
      <h2 className="font-semibold">{t(overdue ? 'outcomeOverdueTitle' : 'outcomeTitle')}</h2>
      <p className="max-w-[70ch] text-sm leading-relaxed">
        {overdue
          ? t('outcomeOverdueText', { due })
          : t(round.submittedBy === 'robot' ? 'outcomeTextRobot' : 'outcomeText', {
              sent: round.sentAt ? formatDateTime(round.sentAt, locale) : '',
              due,
            })}
      </p>
      {message ? <p className="text-sm font-medium">{message}</p> : null}
      {choice ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{t('outcomeConfirm', { choice: t(choice.label) })}</span>
          <Button size="sm" disabled={busy} onClick={() => save(choice)}>
            {t('outcomeConfirmYes')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setChoice(null)}>
            {t('outcomeConfirmNo')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {choices.map((item) => (
            <Button key={item.outcome} size="sm" variant="outline" onClick={() => setChoice(item)}>
              {t(item.label)}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}

/** A refusal is shown as it is; a new request goes out only when the person asks for it. */
function Refused({ caseId, onDone }: { caseId: string; onDone: () => void }) {
  const t = useTranslations('app');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5 lg:col-span-2 3xl:col-span-3">
      <h2 className="font-semibold">{t('refusedTitle')}</h2>
      <p className="max-w-[70ch] text-sm leading-relaxed text-muted-foreground">{t('refusedText')}</p>
      {sent ? (
        <p className="text-sm font-medium text-success">{t('refusedRepeated')}</p>
      ) : (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void api(`/api/dashboard/cases/${caseId}/repeat`, { body: {} })
              .then(() => {
                setSent(true);
                onDone();
              })
              .finally(() => setBusy(false));
          }}
        >
          {t('refusedRepeat')}
        </Button>
      )}
    </section>
  );
}

interface ComplaintDraftResponse {
  subject: string;
  text: string;
  filename: string;
  authority: { name: string; country: string; portalUrl: string; legalBasis: { de: string; en: string } };
}

/** Ready-to-submit supervisory authority complaint draft for unanswered or refused cases. */
function ComplaintDraft({ caseId, outcome }: { caseId: string; outcome: 'unresponsive' | 'rejected' }) {
  const t = useTranslations('app');
  const locale = useLocale() as Locale;
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<ComplaintDraftResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const load = () => {
    setBusy(true);
    void api<ComplaintDraftResponse>(`/api/dashboard/cases/${caseId}/complaint?locale=${locale}`)
      .then((result) => setDraft(result))
      .finally(() => setBusy(false));
  };

  const copy = () => {
    if (!draft) return;
    void navigator.clipboard.writeText(draft.text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  const download = () => {
    if (!draft) return;
    const blob = new Blob([draft.text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = draft.filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-3 rounded-xl border bg-card p-5 lg:col-span-2 3xl:col-span-3">
      <h2 className="font-semibold">
        {outcome === 'unresponsive' ? t('complaintTitleUnresponsive') : t('complaintTitleRejected')}
      </h2>
      <p className="max-w-[70ch] text-sm leading-relaxed text-muted-foreground">{t('complaintText')}</p>
      {draft ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="font-medium">{draft.authority.name}</span>
            <a
              href={draft.authority.portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              {t('complaintOpenPortal')} <ExternalLinkIcon className="size-3.5" />
            </a>
          </div>
          <pre className="max-h-80 max-w-[80ch] overflow-auto whitespace-pre-wrap rounded-lg bg-muted/60 p-4 font-sans text-sm leading-relaxed">
            {draft.text}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={copy}>
              {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
              {copied ? t('complaintCopied') : t('complaintCopy')}
            </Button>
            <Button variant="outline" size="sm" onClick={download}>
              <DownloadIcon className="size-4" />
              {t('complaintDownload')}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" disabled={busy} onClick={load}>
          {busy ? t('loading') : t('complaintPrepare')}
        </Button>
      )}
    </section>
  );
}

/**
 * One broker case: its status, the timeline and every letter and reply. The broker description sits under the name;
 * on very wide screens it moves into a third column, level with the timeline and letter cards.
 */
export function RequestDetail({ id }: { id: string }) {
  const t = useTranslations('app');
  const events = useTranslations('events');
  const locale = useLocale() as Locale;
  const { data, mutate } = useSWR<Detail>(`/api/dashboard/cases/${id}`, fetcher, { refreshInterval: 30_000 });
  if (!data) return <Skeleton className="h-96 w-full" />;
  const selfService = data.case.status === 'action-needed' ? data.case.selfService : null;
  const latestRound = data.rounds.at(-1) ?? null;
  const filedByPerson =
    (latestRound?.submittedBy === 'person' || latestRound?.repliesTo === 'person') &&
    (data.case.status === 'awaiting-reply' || data.case.status === 'action-needed');
  // The latest robot attempt, if it failed after the latest approval.
  const robotEvents = data.events.filter(
    (event) => event.type === 'request.robot-approved' || event.type === 'request.robot-needs-you',
  );
  const lastRobot = robotEvents.at(-1);
  const lastRobotFailure =
    lastRobot?.type === 'request.robot-needs-you' && typeof lastRobot.data?.reason === 'string'
      ? lastRobot.data.reason
      : null;
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link href="/app/requests">
          <ArrowLeftIcon /> {t('requests')}
        </Link>
      </Button>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl font-semibold">{data.broker?.name ?? data.case.id}</h1>
        <CaseBadge
          status={data.case.status}
          outcome={data.case.outcome}
          selfService={selfService}
          className="text-sm"
        />
      </header>
      <div
        className={cn(
          'grid items-start gap-6 lg:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)] xl:gap-8',
          data.broker && '3xl:grid-cols-[minmax(0,22rem)_minmax(0,1.6fr)_minmax(0,1fr)]',
        )}
      >
        {selfService && selfService !== 'outcome' && data.broker ? (
          <SelfService
            caseId={data.case.id}
            reason={selfService}
            removal={data.broker.removal}
            robot={data.case.robot}
            brokerName={data.broker.name}
            lastRobotFailure={lastRobotFailure}
            onDone={() => void mutate()}
          />
        ) : null}
        {filedByPerson && latestRound ? (
          <PersonOutcome caseId={data.case.id} round={latestRound} onDone={() => void mutate()} />
        ) : null}
        {data.case.status === 'completed' && data.case.outcome === 'rejected' ? (
          <Refused caseId={data.case.id} onDone={() => void mutate()} />
        ) : null}
        {data.case.status === 'completed' &&
        (data.case.outcome === 'unresponsive' || data.case.outcome === 'rejected') ? (
          <ComplaintDraft caseId={data.case.id} outcome={data.case.outcome} />
        ) : null}
        {data.broker ? (
          <div className="space-y-3 lg:col-span-2 3xl:row-start-1 3xl:mt-10 3xl:rounded-xl 3xl:border 3xl:bg-card 3xl:p-6 3xl:[grid-column:3]">
            <p className="max-w-[70ch] text-muted-foreground 3xl:text-sm 3xl:leading-relaxed">
              {data.broker.summary[locale]}
            </p>
            <Link
              href={{ pathname: '/data-brokers/[id]', params: { id: data.broker.id } }}
              className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
            >
              {t('brokerPage')} <ExternalLinkIcon className="size-3.5" />
            </Link>
          </div>
        ) : null}
        <section className="3xl:row-start-1">
          <h2 className="mb-4 font-semibold">{t('timeline')}</h2>
          <div className="rounded-xl border bg-card p-5 xl:p-6">
            <ol className="relative space-y-5 border-l pl-6">
              {data.events.map((event) => (
                <li key={event.id} className="relative">
                  <span className="absolute -left-[29px] top-0.5 grid size-4 place-items-center bg-card text-primary">
                    <PixelIcon name="chevron" size={10} />
                  </span>
                  <p className="text-sm font-medium">
                    {events.has(eventKey(event.type)) ? events(eventKey(event.type)) : event.type}
                  </p>
                  <time className="text-xs text-muted-foreground">{formatDateTime(event.createdAt, locale, true)}</time>
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section className="3xl:row-start-1">
          <h2 className="mb-4 font-semibold">{t('letters')}</h2>
          <ul className="space-y-4">
            {data.messages.map((message) => (
              <Message key={message.id} message={message} />
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
