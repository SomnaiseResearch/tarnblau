import { describe, expect, it } from 'vitest';
import { authorizationText, renderAuthorizationPdf } from '../src/index.ts';

const input = {
  id: '0193a5b2-7c00-7abc-8def-0123456789ab',
  signedName: 'Zoë Łukasiewicz-Müller',
  signedAt: new Date('2026-12-06T10:15:00Z'),
  country: 'DE' as const,
  california: false,
  includeNewBrokers: true,
  agent: { name: 'Somnaise Research', address: 'Example Street 1, 12345 Example City, Germany', brand: 'Vergissmich' },
  locale: 'de' as const,
};

describe('authorization', () => {
  it('names the person, agent, scope and revocation in both languages without contact data', () => {
    for (const locale of ['de', 'en'] as const) {
      const text = authorizationText(locale, input);
      const all = [text.title, ...text.paragraphs, ...text.signatureLines].join('\n');
      expect(all).toContain('Zoë Łukasiewicz-Müller');
      expect(all).toContain('Somnaise Research');
      expect(all).toMatch(locale === 'de' ? /widerrufen/ : /revoke/);
      expect(all).not.toMatch(/@/);
      expect(all).not.toMatch(/[–—]/);
    }
    expect(authorizationText('en', { ...input, includeNewBrokers: false }).paragraphs.join(' ')).not.toContain(
      'added to the service later',
    );
    expect(authorizationText('en', { ...input, california: true }).paragraphs.join(' ')).toContain('authorized agent');
  });

  it('names California as the residence and the broker a copy is issued for', () => {
    const copy = authorizationText('de', { ...input, country: 'US', california: true, broker: 'Example Data' });
    expect(copy.signatureLines).toContain('Wohnsitz: Kalifornien, Vereinigte Staaten');
    expect(copy.paragraphs.at(-1)).toBe(
      'Diese Ausfertigung ist für Example Data bestimmt; der Datenhändler ist von dieser Vollmacht umfasst.',
    );
    expect(authorizationText('en', input).paragraphs.join(' ')).not.toContain('This copy is issued for');
  });

  it('puts the article before country names that need one', () => {
    const first = (locale: 'de' | 'en', country: 'US' | 'CH' | 'GB' | 'NL' | 'DE') =>
      authorizationText(locale, { ...input, country }).paragraphs[0]!;
    expect(first('de', 'US')).toContain('mit Wohnsitz in den Vereinigten Staaten,');
    expect(first('de', 'CH')).toContain('mit Wohnsitz in der Schweiz,');
    expect(first('de', 'GB')).toContain('mit Wohnsitz im Vereinigten Königreich,');
    expect(first('de', 'DE')).toContain('mit Wohnsitz in Deutschland,');
    expect(first('en', 'US')).toContain('resident in the United States,');
    expect(first('en', 'NL')).toContain('resident in the Netherlands,');
    expect(first('en', 'DE')).toContain('resident in Germany,');
  });

  it('promises nothing after revocation that the service does not do', () => {
    const de = authorizationText('de', input).paragraphs.join(' ');
    expect(de).toContain('schreibt den Datenhändlern nicht mehr');
    expect(de).not.toContain('nicht mehr für mich handelt');
    const en = authorizationText('en', input).paragraphs.join(' ');
    expect(en).toContain('no longer writes to data brokers');
    expect(en).not.toContain('no longer acts for me');
  });

  it('renders a tagged PDF with its language and title', async () => {
    const pdf = await renderAuthorizationPdf(input);
    expect(pdf.subarray(0, 8).toString()).toBe('%PDF-1.7');
    expect(pdf.byteLength).toBeGreaterThan(5_000);
    const raw = pdf.toString('latin1');
    expect(raw).toContain('/StructTreeRoot');
    expect(raw).toContain('/MarkInfo');
    expect(raw).toContain('/Marked true');
    expect(raw).toContain('/DisplayDocTitle true');
    expect(raw).toContain('/Lang (de-DE)');
    expect(raw).toContain('/Lang (en-GB)');
    expect(raw).toContain('/S /H1');
  });
});
