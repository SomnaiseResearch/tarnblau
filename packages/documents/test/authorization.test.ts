import { describe, expect, it } from 'vitest';
import { authorizationText, renderAuthorizationPdf } from '../src/index.ts';

const input = {
  id: '0193a5b2-7c00-7abc-8def-0123456789ab',
  signedName: 'Zoë Łukasiewicz-Müller',
  signedAt: new Date('2026-12-06T10:15:00Z'),
  country: 'DE' as const,
  california: false,
  includeNewBrokers: true,
  agent: { name: 'Somnaise Research', address: 'Example Street 1, 12345 Example City, Germany', brand: 'Forget Me' },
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

  it('renders a PDF', async () => {
    const pdf = await renderAuthorizationPdf(input);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.byteLength).toBeGreaterThan(5_000);
  });
});
