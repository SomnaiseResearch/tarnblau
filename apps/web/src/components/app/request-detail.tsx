'use client';

import { ArrowLeftIcon, ExternalLinkIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import useSWR from 'swr';
import { PixelIcon } from '@/components/pixel/pixel-icon';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { fetcher } from '@/lib/api';
import { eventKey, formatDateTime } from './hooks';
import { CaseBadge } from './status-badge';

interface Detail {
  case: { id: string; status: string; outcome: string | null; round: number };
  broker: { id: string; name: string; website: string; summary: Record<string, string> } | null;
  events: Array<{ id: string; type: string; createdAt: string }>;
  messages: Array<{
    id: string;
    direction: 'outbound' | 'inbound';
    kind: string;
    status: string;
    createdAt: string;
    subject: string | null;
    text: string | null;
    purged: boolean;
  }>;
}

function Message({ message }: { message: Detail['messages'][number] }) {
  const t = useTranslations('app');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const inbound = message.direction === 'inbound';
  return (
    <li className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`eyebrow ${inbound ? 'text-success' : 'text-primary'}`}>
          {inbound ? t('inbound') : t('outbound')}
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
            <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/60 p-4 font-sans text-sm leading-relaxed">
              {message.text}
            </pre>
          ) : null}
        </>
      ) : null}
    </li>
  );
}

/** One broker case: its status, the timeline and every letter and reply. */
export function RequestDetail({ id }: { id: string }) {
  const t = useTranslations('app');
  const events = useTranslations('events');
  const locale = useLocale() as Locale;
  const { data } = useSWR<Detail>(`/api/dashboard/cases/${id}`, fetcher, { refreshInterval: 30_000 });
  if (!data) return <Skeleton className="h-96 w-full" />;
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link href="/app/requests">
          <ArrowLeftIcon /> {t('requests')}
        </Link>
      </Button>
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-2xl font-semibold">{data.broker?.name ?? data.case.id}</h1>
          <CaseBadge status={data.case.status} outcome={data.case.outcome} className="text-sm" />
        </div>
        {data.broker ? <p className="max-w-3xl text-muted-foreground">{data.broker.summary[locale]}</p> : null}
        {data.broker ? (
          <Link
            href={{ pathname: '/data-brokers/[id]', params: { id: data.broker.id } }}
            className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            {t('brokerPage')} <ExternalLinkIcon className="size-3.5" />
          </Link>
        ) : null}
      </header>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] xl:gap-8 2xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <section>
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
        <section>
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
