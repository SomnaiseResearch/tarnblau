import { describe, expect, it } from 'vitest';
import {
  detectReplyLanguage,
  findUnredactedPii,
  type RedactionSubject,
  redactForClassifier,
  templateFingerprint,
} from '../src/redact.ts';

const subject: RedactionSubject = {
  name: { given: 'Erika', family: 'Mustermann', alternates: ['Erika Beispiel'] },
  birthDate: '1988-04-17',
  identifiers: [
    { id: '1', kind: 'email', value: 'erika.mustermann@example.org', verified: true },
    { id: '2', kind: 'workEmail', value: 'e.mustermann@work.example', verified: true },
    { id: '3', kind: 'phone', value: '+49 151 98765432', verified: true },
    {
      id: '4',
      kind: 'address',
      value: { street: 'Musterstraße 42a', postalCode: '10115', city: 'Berlin', country: 'DE' },
      verified: true,
    },
    { id: '5', kind: 'profileUrl', value: 'https://directory.example/people/erika-mustermann', verified: true },
    { id: '6', kind: 'advertisingId', value: { id: 'ADID-9988-7766', platform: 'ios' }, verified: true },
  ],
};

describe('deterministic PII redaction', () => {
  it('masks all profile details, references, links, non-broker emails and IBANs while preserving broker email slots', () => {
    const reply = {
      subject: 'Re: Löschantrag Erika Mustermann · TB-A2B3-C4D5',
      text: [
        'Sehr geehrte Frau Mustermann,',
        'zu Ihrer Anfrage TB-A2B3-C4D5 für Erika Beispiel (geb. 17.04.1988, wohnhaft Musterstraße 42a, 10115 Berlin)',
        'sowie E-Mail erika.mustermann@example.org, Telefon 0151-98765432 und Konto DE89 3704 0044 0532 0130 00:',
        'Bitte bestätigen Sie über https://portal.broker.example/confirm?token=secret123 oder schreiben Sie an datenschutz@broker.example.',
        'Kopie an extern@thirdparty.example. Profil https://directory.example/people/erika-mustermann (ADID-9988-7766).',
        '',
        '> On Mon wrote:',
        '> Our original letter text here',
      ].join('\n'),
    };

    const redacted = redactForClassifier(reply, 'Our original letter text here', subject, ['broker.example']);

    expect(redacted.hasHttpsLink).toBe(true);
    expect(redacted.brokerEmails).toEqual(['datenschutz@broker.example']);
    expect(redacted.language).toBe('de');
    expect(redacted.text).not.toContain('Erika');
    expect(redacted.text).not.toContain('Mustermann');
    expect(redacted.text).not.toContain('Beispiel');
    expect(redacted.text).not.toContain('17.04.1988');
    expect(redacted.text).not.toContain('Musterstraße');
    expect(redacted.text).not.toContain('erika.mustermann@example.org');
    expect(redacted.text).not.toContain('98765432');
    expect(redacted.text).not.toContain('DE89');
    expect(redacted.text).not.toContain('secret123');
    expect(redacted.text).not.toContain('extern@thirdparty.example');
    expect(redacted.text).not.toContain('TB-A2B3-C4D5');
    expect(redacted.text).not.toContain('ADID-9988-7766');
    expect(redacted.text).toContain('[PERSON_NAME]');
    expect(redacted.text).toContain('[USER_EMAIL]');
    expect(redacted.text).toContain('[USER_ADDRESS]');
    expect(redacted.text).toContain('[BIRTH_DATE]');
    expect(redacted.text).toContain('[USER_PHONE]');
    expect(redacted.text).toContain('[REF]');
    expect(redacted.text).toContain('[HTTPS_LINK_PRESENT]');
    expect(redacted.text).toContain('[BROKER_EMAIL_1]');
    expect(redacted.text).toContain('[OTHER_EMAIL]');
    expect(redacted.text).toContain('[SENSITIVE_ID]');
    expect(findUnredactedPii(redacted.text)).toEqual([]);
  });

  it('produces identical anonymized template hashes for the same broker macro sent to two different people', () => {
    const other: RedactionSubject = {
      name: { given: 'Jonas', family: 'Weber', alternates: [] },
      birthDate: '1991-11-02',
      identifiers: [{ id: '9', kind: 'email', value: 'jonas@other.example', verified: true }],
    };

    const a = redactForClassifier(
      {
        subject: 'Ticket #48219 - Anfrage TB-A2B3-C4D5',
        text: 'Hallo Erika Mustermann, am 04.12.2026 haben wir Ihren Vorgang #48219 für erika.mustermann@example.org bearbeitet.',
      },
      '',
      subject,
      ['broker.example'],
    );
    const b = redactForClassifier(
      {
        subject: 'Ticket #99104 - Anfrage TB-X9Y8-Z7W6',
        text: 'Hallo Jonas Weber, am 08.12.2026 haben wir Ihren Vorgang #99104 für jonas@other.example bearbeitet.',
      },
      '',
      other,
      ['broker.example'],
    );

    expect(a.templateKey).toBe(b.templateKey);
    expect(a.templateKey).toMatch(/^[0-9a-f]{64}$/);
  });

  it('detects languages cleanly for Bienenelfe-1 vs. multilingual routing', () => {
    expect(detectReplyLanguage('Sehr geehrte Damen und Herren, Ihre Daten wurden gelöscht.')).toBe('de');
    expect(
      detectReplyLanguage(
        'Guten Tag Frau [PERSON_NAME], Ihr Profil im gewerblichen Vertriebsverzeichnis ist nun vollständig bereinigt und aus unserem aktiven Bestand genommen worden.',
      ),
    ).toBe('de');
    expect(detectReplyLanguage('Dear [PERSON_NAME], thank you for your erasure request under GDPR.')).toBe('en');
    expect(detectReplyLanguage('Bonjour, nous avons bien procédé à la suppression de vos données personnelles.')).toBe(
      'fr',
    );
    expect(detectReplyLanguage('Estimado cliente, hemos eliminado sus datos personales de nuestra base.')).toBe('es');
    expect(detectReplyLanguage('Szanowni Państwo, dziękujemy za wniosek o usunięcie danych RODO.')).toBe('pl');
  });

  it('second-wall check flags unredacted emails, URLs, references, IBANs and oversized text', () => {
    expect(findUnredactedPii('Clean redacted text for [PERSON_NAME] ([REF]).')).toEqual([]);
    expect(findUnredactedPii('Contact user@example.org for details')).toContain('raw-email');
    expect(findUnredactedPii('Click https://example.org/confirm now')).toContain('raw-url');
    expect(findUnredactedPii('Regarding TB-2345-6789')).toContain('raw-reference');
    expect(findUnredactedPii('Account DE89 3704 0044 0532 0130 00')).toContain('raw-iban');
    expect(findUnredactedPii('x'.repeat(4000))).toContain('text-too-long');
    expect(templateFingerprint('Hello [PERSON_NAME] 12.12.2026')).toBe(
      templateFingerprint('Hello [PERSON_NAME] 01.02.2027'),
    );
  });
});
