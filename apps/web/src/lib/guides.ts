import { type Locale, routing } from '@/i18n/routing';
import { type Doc, list, loadDocs, text } from './content';

export interface Guide extends Doc {
  key: string;
  title: string;
  description: string;
  updated: string;
  related: string[];
}

function toGuide(doc: Doc): Guide {
  return {
    ...doc,
    key: text(doc.meta, 'key') || doc.slug,
    title: text(doc.meta, 'title') || doc.slug,
    description: text(doc.meta, 'description'),
    updated: text(doc.meta, 'updated'),
    related: list(doc.meta, 'related'),
  };
}

export function guides(locale: Locale): Guide[] {
  return loadDocs('guides', locale).map(toGuide);
}

export function guideBySlug(locale: Locale, slug: string): Guide | null {
  return guides(locale).find((guide) => guide.slug === slug) ?? null;
}

/** Slug of the same guide in every language, for hreflang alternates and the language switch. */
export function guideTranslations(key: string): Partial<Record<Locale, string>> {
  return Object.fromEntries(
    routing.locales
      .map((locale) => [locale, guides(locale).find((guide) => guide.key === key)?.slug] as const)
      .filter(([, slug]) => !!slug),
  );
}
