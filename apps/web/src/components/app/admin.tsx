'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import useSWR from 'swr';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { api, fetcher, useErrorMessage } from '@/lib/api';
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
    lastEventAt: string;
  }>;
  unmatched: Array<{ id: string; senderDomain: string | null; receivedAt: string }>;
}

interface CaseDetail {
  case: { id: string; brokerId: string; status: string; outcome: string | null; round: number };
  replies: Array<{
    id: string;
    status: string;
    classification: { label: string; confidence: number } | null;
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
  'use-form',
  'acknowledged',
  'rejected',
  'auto-reply',
  'unknown',
];
const outcomes = ['deleted', 'no-data', 'suppressed', 'rejected', 'unsupported'];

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
            {reply.senderDomain} ·{' '}
            {reply.classification
              ? `${reply.classification.label} (${reply.classification.confidence})`
              : 'unclassified'}
          </p>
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

/** Operator queue: cases that need a person. Opening a case is written to the audit log. */
export function Admin() {
  const t = useTranslations('admin');
  const { data, mutate } = useSWR<Review>('/api/admin/review', fetcher, { refreshInterval: 30_000 });
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <Skeleton className="h-96 w-full" />;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="mt-1 text-muted-foreground">{t('lead')}</p>
      </div>
      {data.cases.length ? (
        <ul className="overflow-hidden rounded-xl border bg-card">
          {data.cases.map((item) => (
            <li key={item.id} className="border-b last:border-0">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-muted/40"
                onClick={() => setOpen(open === item.id ? null : item.id)}
              >
                <span>
                  <span className="block font-medium">{item.brokerName}</span>
                  <span className="text-xs text-muted-foreground">
                    {item.automation} {item.formUrl ? `· ${item.formUrl}` : ''}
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
      {data.unmatched.length ? (
        <section>
          <h2 className="mb-3 font-semibold">{t('unmatched')}</h2>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {data.unmatched.map((item) => (
              <li key={item.id}>
                {item.senderDomain} · {item.receivedAt}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
