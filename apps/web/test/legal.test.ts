import { readdirSync, readFileSync } from 'node:fs';
import { TERMS_VERSION } from '@tarnblau/core';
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
    TB_OPERATOR_LEGAL_FORM: 'GmbH',
    TB_OPERATOR_REPRESENTATIVE: 'Erika Beispiel',
    TB_OPERATOR_REGISTER: 'Amtsgericht Berlin, HRB 1',
    TB_VSBG: 'not-willing',
    TB_HOSTING_LOCATION: 'DE, fr',
    TB_MAIL_LOCATION: 'FR',
    TB_INBOUND_LOCATION: 'DE',
  };

  it('lists every setting production still needs', () => {
    for (const entry of Object.values(LEGAL_SETTINGS)) vi.stubEnv(entry.env, '');
    const missing = missingLegalSettings();
    expect(missing).toEqual(expect.arrayContaining(['TB_OPERATOR_PHONE', 'TB_AUTHORITY_NAME', 'TB_VSBG']));
    expect(missing).toContain('TB_OPERATOR_LEGAL_FORM');
    for (const [name, value] of Object.entries(complete)) vi.stubEnv(name, value);
    for (const entry of Object.values(LEGAL_SETTINGS)) {
      if (entry.required && !complete[entry.env]) vi.stubEnv(entry.env, 'set');
    }
    expect(missingLegalSettings()).toEqual([]);
    vi.stubEnv('TB_OPERATOR_REGISTER', '   ');
    expect(missingLegalSettings()).toEqual(['TB_OPERATOR_REGISTER']);
    vi.stubEnv('TB_OPERATOR_LEGAL_FORM', 'natural-person');
    expect(missingLegalSettings()).toEqual([]);
  });

  it('shows countries in the language of the page and defaults the security log period', () => {
    for (const [name, value] of Object.entries(complete)) vi.stubEnv(name, value);
    vi.stubEnv('TB_RETENTION_SECURITY_LOG_MONTHS', '');
    expect(legalSettings('de').values['hosting.location']).toBe('Deutschland, Frankreich');
    expect(legalSettings('en').values['hosting.location']).toBe('Germany, France');
    expect(legalSettings('en').values['retention.securityLogMonths']).toBe('12');
    expect(legalSettings('en').flags.has('vsbg.notWilling')).toBe(true);
  });

  it('names the days the mail provider keeps delivery records, or that it keeps them while the domain is set up', () => {
    const retention = (flags: Set<string>) => [...flags].filter((flag) => flag.startsWith('retention.'));
    vi.stubEnv('TB_RETENTION_MAIL_PROVIDER_DAYS', '31');
    const days = legalSettings('de');
    expect(days.values['retention.mailProviderDays']).toBe('31');
    expect(retention(days.flags)).toEqual(['retention.mailProviderForDays']);
    vi.stubEnv('TB_RETENTION_MAIL_PROVIDER_DAYS', 'domain');
    const domain = legalSettings('de');
    expect(domain.values['retention.mailProviderDays']).toBeNull();
    expect(retention(domain.flags)).toEqual(['retention.mailProviderWhileDomain']);
    expect(missingLegalSettings()).not.toContain('TB_RETENTION_MAIL_PROVIDER_DAYS');
    for (const locale of ['de', 'en']) {
      const privacy = documents.find((doc) => doc.name === `${locale}/privacy.md`)!.body;
      for (const flag of ['retention.mailProviderForDays', 'retention.mailProviderWhileDomain']) {
        expect(privacy.split(`<!-- if ${flag} -->`)).toHaveLength(3);
      }
    }
  });

  it('toggles AI reply sorting wording in the privacy notice based on TB_AI_PROVIDER', () => {
    vi.stubEnv('TB_AI_PROVIDER', '');
    vi.stubEnv('TB_AI_LOCATION', '');
    const off = legalSettings('de');
    expect(off.flags.has('ai.disabled')).toBe(true);
    expect(off.flags.has('ai.enabled')).toBe(false);

    vi.stubEnv('TB_AI_PROVIDER', 'Hetzner Online GmbH (Hetzner Inference)');
    vi.stubEnv('TB_AI_LOCATION', 'DE, FI');
    const on = legalSettings('de');
    expect(on.flags.has('ai.enabled')).toBe(true);
    expect(on.flags.has('ai.disabled')).toBe(false);
    expect(on.values['ai.location']).toBe('Deutschland, Finnland');
  });
});

describe('sign-up switch', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is closed in production unless enabled, and open elsewhere', () => {
    vi.stubEnv('TB_PUBLIC_SIGNUP', '');
    vi.stubEnv('TB_ENV', 'production');
    expect(signupOpen()).toBe(false);
    vi.stubEnv('TB_PUBLIC_SIGNUP', '1');
    expect(signupOpen()).toBe(true);
    vi.stubEnv('TB_PUBLIC_SIGNUP', '');
    vi.stubEnv('TB_ENV', 'development');
    expect(signupOpen()).toBe(true);
    vi.stubEnv('TB_PUBLIC_SIGNUP', '0');
    expect(signupOpen()).toBe(false);
  });
});
