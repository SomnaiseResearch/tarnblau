/**
 * Minimal safe-HTML building blocks. Every value interpolated into the `html` template is escaped unless it is
 * markup that was itself built with `html` (or deliberately marked with `raw`), so personal data such as names or
 * addresses can never inject markup into a mail.
 */

const MARK = Symbol('safe-html');

/** Markup that is already escaped and may be inserted as is. */
export interface SafeHtml {
  readonly [MARK]: true;
  readonly value: string;
}

export type HtmlValue = SafeHtml | string | number | boolean | null | undefined | readonly HtmlValue[];

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapes text for element content and for double- or single-quoted attribute values. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ENTITIES[char]!);
}

/** Marks trusted markup (built from constants, never from input) as safe. */
export function raw(value: string): SafeHtml {
  return { [MARK]: true, value };
}

export function isSafeHtml(value: unknown): value is SafeHtml {
  return typeof value === 'object' && value !== null && MARK in value;
}

function render(value: HtmlValue): string {
  if (value === null || value === undefined || value === false || value === true) return '';
  if (Array.isArray(value)) return value.map(render).join('');
  if (isSafeHtml(value)) return value.value;
  return escapeHtml(String(value));
}

/** Tagged template that escapes every interpolated value. `false`, `null` and `undefined` render as nothing. */
export function html(strings: TemplateStringsArray, ...values: HtmlValue[]): SafeHtml {
  let out = strings[0] ?? '';
  for (let i = 0; i < values.length; i++) out += render(values[i]!) + (strings[i + 1] ?? '');
  return raw(out);
}

/** Joins fragments without a separator. */
export function join(parts: readonly HtmlValue[]): SafeHtml {
  return raw(render(parts));
}

/** Allows only web and mail links, so a misconfigured value can never become a script URL. */
export function safeUrl(url: string): string {
  const value = url.trim();
  return /^(https?:\/\/|mailto:)[^\s"'<>]*$/i.test(value) ? value : '#';
}

/** Removes line breaks from values that end up in mail headers such as the subject or a display name. */
export function headerSafe(value: string): string {
  return value
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
