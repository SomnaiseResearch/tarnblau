import { residenceCountries } from '@tarnblau/catalog';
import { describe, expect, it } from 'vitest';
import { composeComplaintDraft, supervisoryAuthorityFor } from '../src/index.ts';

describe('supervisory complaints', () => {
  it('resolves an official https complaint portal for every supported country and California', () => {
    for (const country of residenceCountries) {
      const authority = supervisoryAuthorityFor(country);
      expect(authority.name.length).toBeGreaterThan(3);
      expect(authority.portalUrl).toMatch(/^https:\/\//);
      expect(`${authority.name}${authority.legalBasis.de}${authority.legalBasis.en}`).not.toMatch(/[–—]/);
    }
    const ca = supervisoryAuthorityFor('US', { california: true });
    expect(ca.name).toContain('CPPA');
    expect(new URL(ca.portalUrl).hostname).toBe('cppa.ca.gov');
  });

  it('composes complete DE and EN complaint drafts without dashes or leftover placeholders', () => {
    for (const locale of ['de', 'en'] as const) {
      for (const outcome of ['unresponsive', 'rejected'] as const) {
        const draft = composeComplaintDraft({
          locale,
          country: 'DE',
          california: false,
          jurisdiction: 'gdpr',
          outcome,
          reference: 'TB-7Q2K-9XRT',
          subjectName: 'Mika Muster',
          subjectEmail: 'mika@example.org',
          brokerName: 'Example Data',
          brokerLegalName: 'Example Data GmbH',
          brokerWebsite: 'https://example-data.example',
          brokerEmail: 'privacy@example-data.example',
          brokerPostal: 'Datastrasse 1, 10115 Berlin',
          sentAt: new Date('2026-11-03T10:00:00Z'),
          reminderAt: outcome === 'unresponsive' ? new Date('2026-12-05T12:00:00Z') : null,
          rejectedAt: outcome === 'rejected' ? new Date('2026-11-12T10:00:00Z') : null,
          brand: 'Tarnblau',
        });
        expect(draft.subject).toContain('TB-7Q2K-9XRT');
        expect(draft.subject).toContain('Example Data');
        expect(draft.text).toContain('Mika Muster');
        expect(draft.text).toContain('mika@example.org');
        expect(draft.text).toContain('Example Data GmbH');
        expect(draft.text).toContain('privacy@example-data.example');
        expect(draft.text).toContain('2026');
        expect(`${draft.subject}${draft.text}`).not.toMatch(/[–—]|\{\w+\}/);
        expect(draft.filename).toMatch(/\.txt$/);
      }
    }
  });

  it('describes a request the person filed themselves without our reference or authorisation', () => {
    for (const locale of ['de', 'en'] as const) {
      const draft = composeComplaintDraft({
        locale,
        country: 'DE',
        california: false,
        jurisdiction: 'gdpr',
        outcome: 'unresponsive',
        reference: 'TB-7Q2K-9XRT',
        subjectName: 'Mika Muster',
        subjectEmail: 'mika@example.org',
        brokerName: 'Example Data',
        brokerWebsite: 'https://example-data.example',
        sentAt: new Date('2026-11-03T10:00:00Z'),
        brand: 'Tarnblau',
        filedByPerson: true,
      });
      const all = `${draft.subject}${draft.text}`;
      expect(all).not.toContain('TB-7Q2K-9XRT');
      expect(all).not.toContain('Tarnblau');
      expect(all).not.toMatch(/unterschrieben|signed/);
      expect(draft.text).toContain(locale === 'de' ? 'selbst die Löschung' : 'asked the controller directly');
      expect(all).not.toMatch(/[–—]|\{\w+\}/);
    }
  });
});
