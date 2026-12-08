import { describe, expect, it } from 'vitest';
import { validateOutboundLetter } from '../src/outbound-guard.ts';

const subject = {
  birthDate: '1989-06-15',
  identifiers: [
    { id: 'id-email', kind: 'email' as const, value: 'max@example.org', verified: true },
    { id: 'id-phone', kind: 'phone' as const, value: '+4915112345678', verified: true },
    {
      id: 'id-addr',
      kind: 'address' as const,
      value: { street: 'Musterweg 1', postalCode: '72762', city: 'Reutlingen', country: 'DE' as const },
      verified: true,
    },
  ],
};

describe('validateOutboundLetter (Wall 3 outbound guard)', () => {
  it('approves a clean info-reply containing only the requested detail', () => {
    const result = validateOutboundLetter({
      kind: 'info-reply',
      recipientEmail: 'privacy@broker.example',
      allowedDomains: ['broker.example'],
      reference: 'TB-ABCD-EFGH',
      letter: {
        subject: 'AW: Weitere Angaben zum Löschantrag · TB-ABCD-EFGH',
        text: 'Anschrift: Musterweg 1, 72762 Reutlingen, DE\nReferenz TB-ABCD-EFGH',
      },
      subject,
      includedIdentifiers: [{ kind: 'address', value: 'Musterweg 1, 72762 Reutlingen, DE' }],
      allowedDetailKinds: new Set(['address']),
    });
    expect(result).toEqual({ ok: true, reasons: [] });
  });

  it('blocks an info-reply that leaks unrequested user details or sends to an unverified domain', () => {
    const leaked = validateOutboundLetter({
      kind: 'info-reply',
      recipientEmail: 'privacy@evil.example',
      allowedDomains: ['broker.example'],
      reference: 'TB-ABCD-EFGH',
      letter: {
        subject: 'AW: Weitere Angaben · TB-ABCD-EFGH',
        text: 'Anschrift: Musterweg 1, 72762 Reutlingen, DE\nTelefon: +4915112345678\nGeburtsdatum: 1989-06-15\nTB-ABCD-EFGH',
      },
      subject,
      includedIdentifiers: [{ kind: 'address', value: 'Musterweg 1, 72762 Reutlingen, DE' }],
      allowedDetailKinds: new Set(['address']),
    });
    expect(leaked.ok).toBe(false);
    expect(leaked.reasons).toEqual(
      expect.arrayContaining(['recipient-domain-mismatch', 'leaked-unrequested:phone', 'leaked-unrequested:birthDate']),
    );
  });

  it('blocks a clarification-reply that accidentally discloses an undisclosed profile detail', () => {
    const leaked = validateOutboundLetter({
      kind: 'clarification-reply',
      recipientEmail: 'privacy@broker.example',
      allowedDomains: ['broker.example'],
      reference: 'TB-ABCD-EFGH',
      letter: {
        subject: 'AW: Löschantrag · TB-ABCD-EFGH',
        text: 'E-Mail: max@example.org\nTelefon: +4915112345678\nTB-ABCD-EFGH',
      },
      subject,
      includedIdentifiers: [{ kind: 'email', value: 'max@example.org' }],
      allowedDetailKinds: new Set(['email']),
      alreadyDisclosedIds: new Set(['id-email']),
    });
    expect(leaked.ok).toBe(false);
    expect(leaked.reasons).toContain('leaked-undisclosed:phone');
  });
});
