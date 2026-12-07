import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { routing } from '../src/i18n/routing.ts';

/**
 * Guards for promises the privacy notice makes about the website: the browser keeps nothing but the session cookie,
 * the pages load nothing from other origins, and no text points to the EU's online dispute resolution platform, which
 * closed in July 2025.
 */

function files(directory: URL, extensions: readonly string[]): Array<{ name: string; body: string }> {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return files(new URL(`${entry.name}/`, directory), extensions);
    if (!extensions.some((extension) => entry.name.endsWith(extension))) return [];
    const url = new URL(entry.name, directory);
    return [{ name: url.pathname, body: readFileSync(url, 'utf8') }];
  });
}

const source = files(new URL('../src/', import.meta.url), ['.ts', '.tsx']);
const copy = [
  ...files(new URL('../content/', import.meta.url), ['.md']),
  ...files(new URL('../messages/', import.meta.url), ['.json']),
];

describe('privacy guards', () => {
  it('stores nothing in the browser from our own code', () => {
    const storage = /\b(localStorage|sessionStorage|indexedDB)\b|document\.cookie/;
    expect(source.filter((file) => storage.test(file.body)).map((file) => file.name)).toEqual([]);
  });

  it('sets no locale cookie', () => {
    expect(routing.localeCookie).toBe(false);
  });

  it('allows no other origin in the content security policy', () => {
    const config = readFileSync(new URL('../next.config.ts', import.meta.url), 'utf8');
    const start = config.indexOf("key: 'Content-Security-Policy'");
    const end = config.indexOf("].join('; ')", start);
    expect(start).toBeGreaterThan(0);
    const directives = [...config.slice(start, end).matchAll(/[`"](.+?)[`"],?$/gm)].map((match) =>
      match[1]!.replace(/\$\{[^}]*\}/g, ''),
    );
    expect(directives.length).toBeGreaterThan(5);
    const allowed = new Set(["'self'", "'none'", "'unsafe-inline'", "'unsafe-eval'", 'data:']);
    for (const directive of directives) {
      const [, ...sources] = directive.split(/\s+/);
      expect(
        sources.filter((value) => !allowed.has(value)),
        directive,
      ).toEqual([]);
    }
  });

  it('does not refer to the closed EU online dispute resolution platform', () => {
    const odr = /consumers\/odr|ec\.europa\.eu\/odr|OS-Plattform|ODR platform/i;
    expect(copy.filter((file) => odr.test(file.body)).map((file) => file.name)).toEqual([]);
  });
});
