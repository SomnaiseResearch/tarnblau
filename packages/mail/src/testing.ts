/**
 * Checks for rendered mails, shared by the tests of every service that sends HTML. Pure functions that return
 * problems instead of asserting, so they work with any test runner.
 */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  zwnj: '',
  zwj: '',
  shy: '',
};

/** The text a reader sees: no head, no Outlook-only markup, no hidden preview line, whitespace collapsed. */
export function visibleText(html: string): string {
  return html
    .replace(/<head>[\s\S]*?<\/head>/i, '')
    .replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<div class="preheader"[\s\S]*?<\/div>(<div style="display:none;[^"]*">[^<]*<\/div>)?/, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6]|li|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<wbr\s*\/?>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, name: string) => {
      if (name.startsWith('#x') || name.startsWith('#X'))
        return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
      if (name.startsWith('#')) return String.fromCodePoint(Number(name.slice(1)));
      return ENTITIES[name.toLowerCase()] ?? match;
    })
    .replace(/\u034f/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n[\s]*/g, '\n')
    .trim();
}

/** Problems that would break the promises of the mails: no remote content, accessible markup, size budget. */
export function mailProblems(html: string, options: { lang: string; maxBytes?: number }): string[] {
  const problems: string[] = [];
  const bytes = Buffer.byteLength(html);
  const max = options.maxBytes ?? 100 * 1024;
  if (bytes > max) problems.push(`size ${bytes} bytes exceeds ${max}`);
  if (!html.startsWith('<!DOCTYPE html>')) problems.push('missing doctype');
  if (!html.includes(`<html lang="${options.lang}"`)) problems.push(`missing lang="${options.lang}"`);
  if (!/<meta name="viewport"/.test(html)) problems.push('missing viewport');
  if (!/<title>[^<]+<\/title>/.test(html)) problems.push('missing title');
  const styles = html.match(/<style[\s>]/g)?.length ?? 0;
  if (styles !== 1) problems.push(`expected one style block, found ${styles}`);
  for (const [name, pattern] of [
    ['image', /<img\b/i],
    ['svg', /<svg\b/i],
    ['script', /<script\b/i],
    ['iframe', /<iframe\b/i],
    ['object or embed', /<(object|embed)\b/i],
    ['media', /<(video|audio|source|picture)\b/i],
    ['stylesheet link', /<link\b/i],
    ['src attribute', /<[^>]*\ssrc(set)?\s*=/i],
    ['background attribute', /<[^>]*\sbackground\s*=/i],
    ['css url()', /url\s*\(/i],
    ['css import', /@import/i],
    ['data uri', /data:[a-z]+\/[a-z0-9.+-]+[;,]/i],
    ['cid reference', /cid:/i],
    ['web font', /@font-face/i],
  ] as const) {
    if (pattern.test(html)) problems.push(`contains ${name}`);
  }
  for (const table of html.match(/<table\b[^>]*>/gi) ?? []) {
    if (!table.includes('role="presentation"')) problems.push(`table without role=presentation: ${table.slice(0, 80)}`);
  }
  for (const href of html.match(/\shref="[^"]*"/gi) ?? []) {
    if (!/href="(https?:\/\/|mailto:)/i.test(href)) problems.push(`unexpected link ${href}`);
  }
  if (!/<div class="preheader" style="display:none;/.test(html)) problems.push('missing hidden preheader');
  if (/[\u2013\u2014]/.test(visibleText(html))) problems.push('copy contains an en or em dash');
  if (/[\u2013\u2014]/.test(html.match(/<div class="preheader"[\s\S]*?<\/div>/)?.[0] ?? '')) {
    problems.push('preheader contains an en or em dash');
  }
  return problems;
}
