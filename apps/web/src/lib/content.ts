import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { marked } from 'marked';
import type { Locale } from '@/i18n/routing';

/** Markdown content from the repository (guides, legal pages), parsed at build time. */
const root = join(process.cwd(), 'content');

export interface Doc {
  slug: string;
  locale: Locale;
  meta: Record<string, string | string[]>;
  body: string;
}

function parseFrontmatter(source: string): { meta: Doc['meta']; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(source.replace(/\r\n/g, '\n'));
  if (!match) return { meta: {}, body: source };
  const meta: Doc['meta'] = {};
  for (const line of match[1]!.split('\n')) {
    const pair = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!pair) continue;
    const raw = pair[2]!.trim();
    if (raw.startsWith('[') && raw.endsWith(']')) {
      meta[pair[1]!] = raw
        .slice(1, -1)
        .split(',')
        .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    } else {
      meta[pair[1]!] = raw.replace(/^['"]|['"]$/g, '');
    }
  }
  return { meta, body: match[2]!.trim() };
}

export function loadDocs(collection: string, locale: Locale): Doc[] {
  const dir = join(root, collection, locale);
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((file) => file.endsWith('.md'));
  } catch {
    return [];
  }
  return files
    .map((file) => {
      const { meta, body } = parseFrontmatter(readFileSync(join(dir, file), 'utf8'));
      return { slug: file.slice(0, -3), locale, meta, body };
    })
    .sort((a, b) => String(a.meta.title).localeCompare(String(b.meta.title)));
}

export function loadDoc(collection: string, locale: Locale, slug: string): Doc | null {
  return loadDocs(collection, locale).find((doc) => doc.slug === slug) ?? null;
}

/** Renders trusted Markdown from the repository to HTML. */
export function renderMarkdown(body: string, replacements: Record<string, string> = {}): string {
  let text = body;
  for (const [key, value] of Object.entries(replacements)) text = text.replaceAll(`{{${key}}}`, value);
  return marked.parse(text, { async: false, gfm: true }) as string;
}

export function text(meta: Doc['meta'], key: string): string {
  const value = meta[key];
  return Array.isArray(value) ? value.join(', ') : (value ?? '');
}

export function list(meta: Doc['meta'], key: string): string[] {
  const value = meta[key];
  return Array.isArray(value) ? value : value ? [value] : [];
}
