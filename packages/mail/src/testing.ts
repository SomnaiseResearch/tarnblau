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

/** Removes every block from `open` to `close` (case-insensitive), scanning forward with indexOf. */
function cutBlocks(html: string, open: string, close: string, first = false): string {
  const lower = html.toLowerCase();
  let out = '';
  let cursor = 0;
  for (;;) {
    const start = lower.indexOf(open, cursor);
    if (start === -1) break;
    const end = lower.indexOf(close, start + open.length);
    if (end === -1) break;
    out += html.slice(cursor, start);
    cursor = end + close.length;
    if (first) break;
  }
  return out + html.slice(cursor);
}

const LINE_ENDING_TAGS = new Set(['p', 'div', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'table']);
const ENTITY = /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi;

function decode(text: string): string {
  return text.replace(ENTITY, (match, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? match;
    const code = name[1] === 'x' || name[1] === 'X' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

/**
 * The text a reader sees: no head, no Outlook-only markup, no hidden preview line, whitespace collapsed. One forward
 * scan per step, so crafted markup cannot make it slow.
 */
export function visibleText(html: string): string {
  let rest = cutBlocks(html, '<head>', '</head>', true);
  rest = cutBlocks(rest, '<!--[if mso]>', '<![endif]-->');
  rest = cutBlocks(rest, '<!--', '-->');
  rest = cutBlocks(rest, '<div class="preheader"', '</div>', true);
  // The invisible padding after the preview line.
  if (rest.toLowerCase().includes('<div style="display:none;'))
    rest = cutBlocks(rest, '<div style="display:none;', '</div>', true);
  let out = '';
  let i = 0;
  while (i < rest.length) {
    const open = rest.indexOf('<', i);
    if (open === -1) {
      out += rest.slice(i);
      break;
    }
    out += rest.slice(i, open);
    const close = rest.indexOf('>', open + 1);
    if (close === -1) {
      out += rest.slice(open);
      break;
    }
    const tag = rest.slice(open + 1, Math.min(close, open + 12)).toLowerCase();
    const name = /^\/?([a-z][a-z0-9]*)/.exec(tag)?.[1] ?? '';
    if (name === 'br') out += '\n';
    else if (tag.startsWith('/') && LINE_ENDING_TAGS.has(name)) out += '\n';
    else if (tag.startsWith('/') && (name === 'td' || name === 'th')) out += ' ';
    i = close + 1;
  }
  return decode(out)
    .replace(/\u034f/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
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
    ['css url()', /url\s*\(/i],
    ['css import', /@import/i],
    ['data uri', /data:[a-z]+\/[a-z0-9.+-]+[;,]/i],
    ['cid reference', /cid:/i],
    ['web font', /@font-face/i],
  ] as const) {
    if (pattern.test(html)) problems.push(`contains ${name}`);
  }
  // Attributes that load remote content, checked tag by tag (no backtracking over long markup).
  let open = html.indexOf('<');
  while (open !== -1) {
    const close = html.indexOf('>', open + 1);
    if (close === -1) break;
    const tag = html.slice(open, close).toLowerCase();
    if (/\ssrc(set)?\s*=/.test(tag)) problems.push('contains src attribute');
    if (/\sbackground\s*=/.test(tag)) problems.push('contains background attribute');
    open = html.indexOf('<', close + 1);
  }
  for (const table of html.match(/<table\b[^>]*>/gi) ?? []) {
    if (!table.includes('role="presentation"')) problems.push(`table without role=presentation: ${table.slice(0, 80)}`);
  }
  for (const href of html.match(/\shref="[^"]*"/gi) ?? []) {
    if (!/href="(https?:\/\/|mailto:)/i.test(href)) problems.push(`unexpected link ${href}`);
  }
  if (!/<div class="preheader" style="display:none;/.test(html)) problems.push('missing hidden preheader');
  if (/[\u2013\u2014]/.test(visibleText(html))) problems.push('copy contains an en or em dash');
  const preheaderStart = html.indexOf('<div class="preheader"');
  const preheaderEnd = preheaderStart === -1 ? -1 : html.indexOf('</div>', preheaderStart);
  if (preheaderEnd !== -1 && /[\u2013\u2014]/.test(html.slice(preheaderStart, preheaderEnd))) {
    problems.push('preheader contains an en or em dash');
  }
  return problems;
}
