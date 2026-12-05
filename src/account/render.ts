import { accountCopy, accountMode } from './copy.ts';
import type { AccountLocale } from './copy.ts';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character] ?? character);

export function renderAccount(template: string, pathname: string, locale: AccountLocale, settings: {
  production: boolean;
  demo: boolean;
}): string {
  const copy = accountCopy[locale];
  const mode = accountMode(pathname);
  const [heading, intro] = copy.modes[mode];
  const values: Record<string, unknown> = {
    ...copy,
    heading,
    intro,
    submit: mode === 'login' ? copy.login : heading,
  };
  let html = template.replace(/{{(\w+)}}/g, (token, key: string) => {
    const value = values[key];
    return typeof value === 'string' ? escapeHtml(value) : token;
  });
  html = html.replace('id="language-' + locale + '"', 'id="language-' + locale + '" aria-current="true"');
  if (settings.production) html = html.replace('<html ', '<html data-production="true" ');
  if (!settings.demo) html = html.replace(/<!-- preview-navigation -->[\s\S]*?<!-- \/preview-navigation -->/, '');
  return html;
}
