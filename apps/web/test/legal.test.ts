import { readdirSync, readFileSync } from 'node:fs';
import { TERMS_VERSION } from '@forget-me/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEGAL_FLAGS, LEGAL_SETTINGS, legalSettings, missingLegalSettings, signupOpen } from '../src/lib/site.ts';

const root = new URL('../content/legal/', import.meta.url);
const documents = readdirSync(root).flatMap((locale) =>
  readdirSync(new URL(`${locale}/`, root))
    .filter((file) => file.endsWith('.md'))
    .map((file) => ({ name: `${locale}/${file}`, body: readFileSync(new URL(`${locale}/${file}`, root), 'utf8') })),
);
const placeholders = new Set([...Object.keys(LEGAL_SETTINGS), 'brand', 'origin']);
const conditions = new Set<string>([...Object.keys(LEGAL_SETTINGS), ...LEGAL_FLAGS]);

describe('legal texts', () => {
  it.each(documents)('$name has no operator notes and only known placeholders', ({ body }) => {
    expect(body).not.toContain('[Operator:');
    // Title and description are shown and used as metadata without filling in placeholders.
    expect(/^---\n([\s\S]*?)\n---/.exec(body)?.[1]).not.toMatch(/\{\{|<!--/);
    const used = [...body.matchAll(/\{\{([^}]*)\}\}/g)].map((match) => match[1]!);
    expect(used.filter((key) => !placeholders.has(key))).toEqual([]);
    const opened = [...body.matchAll(/<!-- if ([^ ]+) -->/g)].map((match) => match[1]!);
    expect(opened.filter((key) => !conditions.has(key))).toEqual([]);
    // Conditions open and close in pairs and never nest.
    let open = false;
    for (const marker of body.matchAll(/<!-- (if [^ ]+|endif) -->/g)) {
      const isIf = marker[1]!.startsWith('if ');
      expect(isIf).toBe(!open);
      open = isIf;
    }
    expect(open).toBe(false);
  });
});

describe('terms version', () => {
  it('matches the date of the terms that sign-ups accept', () => {
    for (const locale of ['de', 'en']) {
      const terms = documents.find((doc) => doc.name === `${locale}/terms.md`)!;
      expect(terms.body).toMatch(new RegExp(`^updated: ${TERMS_VERSION}$`, 'm'));
    }
  });
});

describe('legal settings', () => {
  afterEach(() => vi.unstubAllEnvs());

  const complete: Record<string, string> = {
    FM_OPERATOR_LEGAL_FORM: 'GmbH',
    FM_OPERATOR_REPRESENTATIVE: 'Erika Beispiel',
    FM_OPERATOR_REGISTER: 'Amtsgericht Berlin, HRB 1',
    FM_VSBG: 'not-willing',
    FM_HOSTING_LOCATION: 'DE, fr',
    FM_MAIL_LOCATION: 'FR',
    FM_INBOUND_LOCATION: 'DE',
  };

  it('lists every setting production still needs', () => {
    for (const entry of Object.values(LEGAL_SETTINGS)) vi.stubEnv(entry.env, '');
    const missing = missingLegalSettings();
    expect(missing).toEqual(expect.arrayContaining(['FM_OPERATOR_PHONE', 'FM_AUTHORITY_NAME', 'FM_VSBG']));
    expect(missing).toContain('FM_OPERATOR_LEGAL_FORM');
    for (const [name, value] of Object.entries(complete)) vi.stubEnv(name, value);
    for (const entry of Object.values(LEGAL_SETTINGS)) {
      if (entry.required && !complete[entry.env]) vi.stubEnv(entry.env, 'set');
    }
    expect(missingLegalSettings()).toEqual([]);
    vi.stubEnv('FM_OPERATOR_REGISTER', '   ');
    expect(missingLegalSettings()).toEqual(['FM_OPERATOR_REGISTER']);
    vi.stubEnv('FM_OPERATOR_LEGAL_FORM', 'natural-person');
    expect(missingLegalSettings()).toEqual([]);
  });

  it('shows countries in the language of the page and defaults the security log period', () => {
    for (const [name, value] of Object.entries(complete)) vi.stubEnv(name, value);
    vi.stubEnv('FM_RETENTION_SECURITY_LOG_MONTHS', '');
    expect(legalSettings('de').values['hosting.location']).toBe('Deutschland, Frankreich');
    expect(legalSettings('en').values['hosting.location']).toBe('Germany, France');
    expect(legalSettings('en').values['retention.securityLogMonths']).toBe('12');
    expect(legalSettings('en').flags.has('vsbg.notWilling')).toBe(true);
  });
});

describe('sign-up switch', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is closed in production unless enabled, and open elsewhere', () => {
    vi.stubEnv('FM_PUBLIC_SIGNUP', '');
    vi.stubEnv('FM_ENV', 'production');
    expect(signupOpen()).toBe(false);
    vi.stubEnv('FM_PUBLIC_SIGNUP', '1');
    expect(signupOpen()).toBe(true);
    vi.stubEnv('FM_PUBLIC_SIGNUP', '');
    vi.stubEnv('FM_ENV', 'development');
    expect(signupOpen()).toBe(true);
    vi.stubEnv('FM_PUBLIC_SIGNUP', '0');
    expect(signupOpen()).toBe(false);
  });
});
