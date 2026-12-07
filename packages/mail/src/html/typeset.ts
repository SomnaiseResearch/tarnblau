import { escapeHtml, raw, type SafeHtml } from './escape.ts';
import { MONO } from './theme.ts';

/**
 * Presentation-only typography for text runs: the words stay exactly the same, only line breaking and the look of
 * a few tokens change. Hyphenated words never break at their hyphen, legal citations stay on one line
 * ("Art. 17", "17 DSGVO"), e-mail addresses and links get break opportunities after "@" and before dots, and
 * request references are set in the monospace face.
 */

type Kind = 'keep' | 'address' | 'reference';
type Range = { start: number; end: number; kind: Kind };

const ADDRESS =
  /(?:https?:\/\/|mailto:)[^\s<>"']*[^\s<>"'.,;:!?)]|[^\s<>"'(]+@[^\s<>"')]+\.[^\s<>"'),;]*[^\s<>"'),;.:]/g;
const REFERENCE = /\bFM-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}\b/g;
const HYPHENATED = /[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+/gu;
const CITATIONS = [
  // Abbreviation or word plus number: Art. 17, Abs. 3, § 1798.105, Article 17, artículo 17, ust. 2, lid 3
  /(?:\b(?:Art|Artt|Abs|Bst|Buchst|lit|ust|art|al|let|lett|cpv|par|tit)\.|§|\b(?:Article|Articles|article|articles|artículo|artículos|articolo|articoli|artikel|artikelen|apartado|apartados|paragraphe|paragraphes|paragrafo|paragrafi|lid|leden|letra|lettera|point|punto))\s+(?:\d+(?:[.()]\d+)*(?:\([a-z0-9]+\))*|[a-z]\b)/gu,
  // Number plus law: 17 DSGVO, 12(3) GDPR, 17 UK GDPR, 32 DSG
  /\d+(?:\(\d+\))*(?:\([a-z]\))?\s+(?:UK\s+)?(?:DSGVO|GDPR|RGPD|AVG|RODO|DSG|LPD|FADP)\b/gu,
  /\bUK GDPR\b/gu,
  // French spacing before high punctuation: the sign never starts a line ("demandons :")
  /[^\s]+ [:;!?»](?=\s|$)/gu,
  /« [^\s]+/gu,
  // Numbers with their unit: 14 Tagen, 30 days, 14 jours
  /\b\d+\s+(?:Tagen|Tage|Monaten|days|business days|calendar days|jours|días|giorni|dagen|dni|Minuten|minutes)\b/gu,
];

function collect(text: string, pattern: RegExp, kind: Kind, into: Range[]) {
  for (const match of text.matchAll(pattern)) {
    into.push({ start: match.index, end: match.index + match[0].length, kind });
  }
}

const overlaps = (a: Range, b: Range) => a.start < b.end && b.start < a.end;

const nowrap = (value: string) => `<span style="white-space:nowrap">${escapeHtml(value)}</span>`;

/**
 * Line breaking for e-mail addresses and links without changing what gets copied. An address breaks after the
 * "@", never at a hyphen; a long domain may also break before its inner dots, never before the last one, so a
 * lone ".org" cannot end up on its own line. Links break after slashes.
 */
function breakable(value: string): string {
  const at = value.lastIndexOf('@');
  if (at < 0 || /^(https?:|mailto:)/i.test(value)) return escapeHtml(value).replace(/\/(?=[^/])/g, '/<wbr>');
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const head = local.length <= 24 ? nowrap(local) : escapeHtml(local);
  if (domain.length <= 24) return `${head}@<wbr>${nowrap(domain)}`;
  const labels = domain.split('.');
  const last = labels.pop()!;
  return `${head}@<wbr>${labels.map(nowrap).join('<wbr>.')}.${escapeHtml(last)}`;
}

export interface TypesetOptions {
  /** Legal citations and request references, for letters. */
  legal?: boolean;
}

/** Escapes a text run and applies the presentation rules above. Line breaks become <br>. */
export function typeset(text: string, options: TypesetOptions = {}): SafeHtml {
  const special: Range[] = [];
  collect(text, ADDRESS, 'address', special);
  if (options.legal) collect(text, REFERENCE, 'reference', special);
  const keep: Range[] = [];
  collect(text, HYPHENATED, 'keep', keep);
  if (options.legal) for (const pattern of CITATIONS) collect(text, pattern, 'keep', keep);
  // Merge overlapping keep-together ranges ("Art. 17" and "17 DSGVO" become "Art. 17 DSGVO").
  keep.sort((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const range of keep) {
    if (special.some((other) => overlaps(range, other))) continue;
    const last = merged.at(-1);
    if (last && range.start < last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  const ranges = [...special, ...merged].sort((a, b) => a.start - b.start);
  let out = '';
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor) continue;
    out += escapeHtml(text.slice(cursor, range.start));
    const value = text.slice(range.start, range.end);
    if (range.kind === 'address') out += breakable(value);
    else if (range.kind === 'reference')
      out += `<span class="m" style="font-family:${MONO};font-weight:600;white-space:nowrap">${escapeHtml(value)}</span>`;
    else out += `<span style="white-space:nowrap">${escapeHtml(value)}</span>`;
    cursor = range.end;
  }
  out += escapeHtml(text.slice(cursor));
  return raw(out.replace(/\n/g, '<br>'));
}
