'use client';

import { type Category, type Country, categoryLabels, countryNames } from '@forget-me/catalog';
import { SearchIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useDeferredValue, useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { AutomationBadge } from './automation-badge';

export interface DirectoryEntry {
  id: string;
  name: string;
  summary: string;
  categories: Category[];
  jurisdictions: string[];
  automation: 'email' | 'assisted' | 'unsupported';
  /** An e-mail entry that is not verified yet; production does not write to it. */
  pending: boolean;
}

const gdpr = new Set([
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
  'IS',
  'LI',
  'NO',
]);

/** Searchable, filterable broker list. Rendered on the server first, so every link is in the HTML. */
export function BrokerDirectory({
  entries,
  countries,
  categories,
}: {
  entries: DirectoryEntry[];
  countries: Country[];
  categories: Category[];
}) {
  const t = useTranslations('brokers');
  const locale = useLocale() as Locale;
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState<string>('all');
  const [category, setCategory] = useState<string>('all');
  const [automated, setAutomated] = useState(false);
  const deferredQuery = useDeferredValue(query);

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return entries.filter(
      (entry) =>
        (!q || entry.name.toLowerCase().includes(q)) &&
        (category === 'all' || entry.categories.includes(category as Category)) &&
        (!automated || (entry.automation === 'email' && !entry.pending)) &&
        (country === 'all' ||
          entry.jurisdictions.includes(country) ||
          (gdpr.has(country) && entry.jurisdictions.includes('EU'))),
    );
  }, [entries, deferredQuery, category, automated, country]);

  return (
    <div>
      <div className="grid gap-4 rounded-xl border bg-card p-4 md:grid-cols-[1.4fr_1fr_1fr_auto] md:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="broker-search">{t('searchLabel')}</Label>
          <div className="relative">
            <SearchIcon
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="broker-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('searchPlaceholder', { count: entries.length })}
              className="pl-9"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-country">{t('filterCountry')}</Label>
          <Select value={country} onValueChange={setCountry}>
            <SelectTrigger id="filter-country" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('allCountries')}</SelectItem>
              {countries.map((code) => (
                <SelectItem key={code} value={code}>
                  {countryNames[code][locale]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="filter-category">{t('filterCategory')}</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger id="filter-category" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('allCategories')}</SelectItem>
              {categories.map((value) => (
                <SelectItem key={value} value={value}>
                  {categoryLabels[value][locale]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex h-9 items-center gap-2">
          <Switch id="automated-only" checked={automated} onCheckedChange={setAutomated} />
          <Label htmlFor="automated-only" className="whitespace-nowrap">
            {t('automatedOnly')}
          </Label>
        </div>
      </div>

      <p className="mt-6 text-sm text-muted-foreground" aria-live="polite">
        {t('results', { count: visible.length })}
      </p>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((entry) => (
          <li key={entry.id}>
            <Link
              href={{ pathname: '/data-brokers/[id]', params: { id: entry.id } }}
              className="group flex h-full flex-col rounded-xl border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-petal-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="font-semibold leading-snug group-hover:text-primary">{entry.name}</span>
                <AutomationBadge mode={entry.automation} pending={entry.pending} className="shrink-0" />
              </div>
              <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{entry.summary}</p>
              <p className="mt-auto pt-4 text-xs text-muted-foreground">
                {entry.categories.map((value) => categoryLabels[value][locale]).join(' · ')}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
