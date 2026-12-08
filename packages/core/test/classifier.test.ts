import { describe, expect, it } from 'vitest';
import { classifyReply, extractRedirectEmail, type ReplyLabel, requestedDetails, stripQuoted } from '../src/index.ts';

const reply = (
  text: string,
  extra: Partial<{ subject: string; from: string; headers: Record<string, string> }> = {},
) => ({
  from: extra.from ?? 'privacy@broker.example',
  subject: extra.subject ?? 'Re: Erasure request · TB-ABCD-EFGH',
  text,
  headers: extra.headers ?? {},
});

const cases: Array<[ReplyLabel, string]> = [
  ['deleted', 'Hello, your personal data has been permanently deleted from our systems.'],
  ['deleted', 'Guten Tag, Ihre Daten wurden vollständig gelöscht.'],
  ['deleted', 'Bonjour, vos données ont été supprimées de notre base.'],
  ['deleted', 'Hola, sus datos han sido suprimidos.'],
  ['deleted', 'Buongiorno, i suoi dati sono stati cancellati.'],
  ['deleted', 'Beste, uw gegevens zijn verwijderd.'],
  ['deleted', 'Dzień dobry, dane zostały usunięte.'],
  ['no-data', 'We could not find any personal data associated with this e-mail address.'],
  ['no-data', 'Wir speichern keine personenbezogenen Daten zu dieser Person.'],
  ['no-data', 'Nous ne détenons aucune donnée vous concernant.'],
  ['no-data', 'No tenemos ningún dato sobre esta persona.'],
  ['no-data', 'Non risultano dati associati a questo indirizzo.'],
  ['no-data', 'Er zijn geen gegevens gevonden.'],
  ['no-data', 'Nie posiadamy żadnych danych tej osoby.'],
  ['suppressed', 'We have added the e-mail address to our suppression list.'],
  ['suppressed', 'Die Anschrift wurde in unsere Sperrliste aufgenommen.'],
  ['identity-required', 'Before we can proceed we need to verify your identity. Please send a copy of your ID.'],
  ['identity-required', 'Bitte senden Sie uns eine Ausweiskopie, damit wir Ihre Identität prüfen können.'],
  ['identity-required', "Merci de nous transmettre une copie d'une pièce d'identité."],
  ['authorization-original', 'We can only act on an original signed authorisation sent to us by post.'],
  [
    'authorization-original',
    'Wir weisen Ihre Anfrage gemäß § 174 BGB zurück, da keine Originalvollmacht vorgelegt wurde.',
  ],
  ['authorization-original', 'Merci de nous adresser la procuration originale par courrier.'],
  ['authorization-original', 'La preghiamo di inviarci la delega in originale con firma autografa.'],
  ['authorization-original', 'Stuur ons de originele machtiging per post.'],
  ['use-form', 'Please use our online form at https://broker.example/privacy to submit the request.'],
  ['use-form', 'Bitte nutzen Sie unser Online-Formular für Datenschutzanfragen.'],
  ['extension', 'We have received your request. Under Article 12(3) GDPR we need two further months to respond.'],
  ['extension', 'Aufgrund der Komplexität verlängern wir die Frist um zwei weitere Monate.'],
  ['extension', 'En raison du nombre de demandes, nous devons prolonger le délai de deux mois supplémentaires.'],
  ['extension', 'Debido a la complejidad, prorrogamos el plazo dos meses más.'],
  ['extension', 'Per la complessità della richiesta abbiamo bisogno di ulteriori due mesi.'],
  ['extension', 'Wij verlengen de termijn met twee maanden.'],
  ['extension', 'Musimy przedłużyć termin o kolejne dwa miesiące.'],
  ['acknowledged', 'Thank you for contacting us. Your ticket number is 12345. We will respond within 30 days.'],
  ['acknowledged', 'Vielen Dank für Ihre Anfrage, sie wird derzeit bearbeitet.'],
  ['rejected', 'We are unable to delete the data because we have a legal obligation to retain it.'],
  ['rejected', 'Wir können Ihrem Antrag nicht nachkommen, da gesetzliche Aufbewahrungspflichten bestehen.'],
];

describe('classifyReply', () => {
  for (const [label, text] of cases) {
    it(`labels "${text.slice(0, 50)}" as ${label}`, () => {
      const result = classifyReply(reply(text));
      expect(result.label).toBe(label);
      expect(result.confidence).toBeGreaterThanOrEqual(0.7);
    });
  }

  it('detects bounces and auto-replies', () => {
    expect(classifyReply(reply('Delivery failed', { from: 'MAILER-DAEMON@mx.example' })).label).toBe('bounce');
    expect(classifyReply(reply('...', { subject: 'Undeliverable: Erasure request' })).label).toBe('bounce');
    expect(
      classifyReply(reply('I am out of the office until Monday.', { headers: { 'auto-submitted': 'auto-replied' } }))
        .label,
    ).toBe('auto-reply');
    expect(classifyReply(reply('Ich bin bis 12. Januar im Urlaub.')).label).toBe('auto-reply');
  });

  it('does not act on the quoted copy of our own request', () => {
    const sent =
      'On behalf of Mika Muster we request that you:\n1. erase all personal data you hold about them without undue delay (Article 17 GDPR);\nA copy of an identity document is not needed to erase data.';
    const text = `Ok.\n\nOn Tue, 3 Nov 2026 at 10:00, Tarnblau <requests@tarnblau.example> wrote:\n> ${sent.replaceAll('\n', '\n> ')}`;
    expect(stripQuoted(text, sent)).toBe('Ok.');
    expect(classifyReply(reply(text), sent).label).toBe('unknown');
    const outlook = `Noted\n\nFrom: Tarnblau <requests@tarnblau.example>\nSent: Tuesday\nSubject: Erasure request\n\n${sent}`;
    expect(classifyReply(reply(outlook), sent).label).toBe('unknown');
  });

  it('recognises our letter when a reply pastes its HTML part as text', () => {
    const sent =
      'On behalf of Mika Muster we request that you:\n1. erase all personal data you hold about them without undue delay (Article 17 GDPR);\nA copy of an identity document is not needed to erase data that you can already match.';
    const pasted =
      'On behalf of Mika Muster we request that you:\n1.\terase all personal data you hold about them without undue delay (Article\u00a017 GDPR);\nA copy of an identity  document is not needed to erase data that you can already match.';
    expect(stripQuoted(pasted, sent)).toBe('');
    expect(classifyReply(reply(pasted), sent).label).toBe('unknown');
  });

  it('lowers confidence on contradicting statements', () => {
    const result = classifyReply(
      reply('Your data has been deleted, but we have a legal obligation to retain invoices.'),
    );
    expect(result.confidence).toBeLessThan(0.7);
  });

  it('recognises real-world German and English deletion and no-data phrasings', () => {
    expect(
      classifyReply(
        reply(
          'Guten Tag,\n\nvielen Dank für Ihre Anfrage. Wir haben Ihre personenbezogenen Daten aus unserer Datenbank gelöscht, soweit keine gesetzlichen Aufbewahrungspflichten bestehen.',
        ),
      ),
    ).toMatchObject({ label: 'deleted', confidence: 0.85 });
    expect(
      classifyReply(
        reply(
          'After reviewing your request, your personal data has been removed from our systems, subject to statutory retention obligations.',
        ),
      ),
    ).toMatchObject({ label: 'deleted', confidence: 0.85 });
    expect(classifyReply(reply('Hiermit bestätigen wir die vollständige Löschung Ihrer Daten.'))).toMatchObject({
      label: 'deleted',
      confidence: 0.85,
    });
    expect(classifyReply(reply('Es liegen uns keine personenbezogenen Daten zu Ihrer Person vor.'))).toMatchObject({
      label: 'no-data',
      confidence: 0.85,
    });
    expect(
      classifyReply(reply('Zu den angegebenen Merkmalen konnten wir keinen Eintrag in unserem Datenbestand finden.')),
    ).toMatchObject({ label: 'no-data', confidence: 0.85 });
    expect(classifyReply(reply('We found no personal data on file for this address.'))).toMatchObject({
      label: 'no-data',
      confidence: 0.85,
    });
  });

  it('does not falsely classify negated or future deletions or bare suppression mentions', () => {
    expect(classifyReply(reply('Ihre Daten wurden nicht gelöscht.')).label).toBe('unknown');
    expect(
      classifyReply(reply('Für eine Aufnahme in unsere Sperrliste benötigen wir noch Ihre aktuelle Postanschrift.'))
        .label,
    ).toBe('unknown');
    expect(
      classifyReply(
        reply(
          'Vielen Dank für Ihre Anfrage. Bitte teilen Sie uns noch Ihre Kundennummer mit, damit wir Sie zuordnen können.',
        ),
      ).label,
    ).toBe('unknown');
  });

  it('does not trigger use-form on generic footers, receipts or out-of-office messages', () => {
    expect(
      classifyReply(
        reply(
          'Vielen Dank für Ihre Anfrage. Ihre Ticketnummer lautet #4821. Bei weiteren Fragen erreichen Sie uns jederzeit über unser Kontaktformular.',
        ),
      ).label,
    ).toBe('acknowledged');
    expect(
      classifyReply(
        reply('Ich bin bis 15. Januar im Urlaub. In dringenden Fällen nutzen Sie bitte unser Kontaktformular.'),
      ).label,
    ).toBe('auto-reply');
    expect(
      classifyReply(reply('We received your request submitted via our privacy portal and will review it shortly.'))
        .label,
    ).toBe('acknowledged');
    expect(
      classifyReply(
        reply(
          'Diese E-Mail-Adresse wird nicht mehr überwacht. Stellen Sie Ihren Antrag bitte über unser Datenschutzportal.',
        ),
      ).label,
    ).toBe('use-form');
  });

  it('does not trigger identity-required on negations, completed verifications or conditional auto-responders', () => {
    expect(
      classifyReply(
        reply('Bitte senden Sie uns zunächst keine Ausweiskopie. Wir haben Ihre Anfrage erhalten und bearbeiten sie.'),
      ).label,
    ).toBe('acknowledged');
    expect(
      classifyReply(
        reply('Wir konnten Ihre Identität bestätigen und haben Ihre personenbezogenen Daten unverzüglich gelöscht.'),
      ).label,
    ).toBe('deleted');
    expect(
      classifyReply(
        reply(
          'Wir haben Ihre Anfrage erhalten (Ticketnummer 9912). Bitte beachten Sie, dass wir ggf. bei begründeten Zweifeln Ihre Identität prüfen.',
          { headers: { 'auto-submitted': 'auto-replied' } },
        ),
      ).label,
    ).toBe('acknowledged');
    // Partial deletion that still explicitly asks for an ID copy goes to operator review instead of closing.
    const partial = classifyReply(
      reply('We have deleted your marketing profile, please send a copy of your passport to erase billing records.'),
    );
    expect(partial.label).toBe('identity-required');
    expect(partial.confidence).toBeLessThan(0.7);
  });

  it('treats delivery delay warnings as auto-reply and unmonitored mailboxes as bounce', () => {
    expect(
      classifyReply(
        reply('Delivery is delayed; we will keep trying.', {
          from: 'MAILER-DAEMON@mx.example',
          subject: 'Delivery Status Notification (Delay)',
        }),
      ).label,
    ).toBe('auto-reply');
    expect(classifyReply(reply('This e-mail address is no longer monitored.')).label).toBe('bounce');
    expect(
      classifyReply(reply('Herr Schmidt hat das Unternehmen verlassen. Bitte wenden Sie sich an dpo@broker.example.')),
    ).toMatchObject({ label: 'bounce', rule: expect.stringMatching(/^unmonitored#/) });
    expect(
      classifyReply(reply('Jane Doe is no longer with the company. Please contact privacy@broker.example.')),
    ).toMatchObject({ label: 'bounce', rule: expect.stringMatching(/^unmonitored#/) });
  });

  it('strips multi-line Gmail quotes, Exchange separators and re-wrapped copies of our letter', () => {
    const sent =
      'Antrag auf Löschung nach Art. 17 DSGVO · TB-ABCD-EFGH\n1. alle personenbezogenen Daten zu meiner Person unverzüglich zu löschen (Art. 17 DSGVO),\nEine Ausweiskopie ist zur Löschung nicht erforderlich, solange Sie die Daten zuordnen können.';
    const gmailWrapped =
      'Ok, wir schauen uns das an.\n\nOn Tue, 8 Dec 2026 at 10:00, Tarnblau <requests@tarnblau.example>\nwrote:\nEine Ausweiskopie ist zur Löschung nicht erforderlich.';
    expect(stripQuoted(gmailWrapped, sent)).toBe('Ok, wir schauen uns das an.');
    expect(classifyReply(reply(gmailWrapped), sent).label).toBe('unknown');

    const exchange =
      'Vielen Dank, Ihr Antrag ist eingegangen.\n\n________________________________\nVon: Tarnblau <requests@tarnblau.example>\nAn: Datenschutz <privacy@broker.example>\nBetreff: Antrag auf Löschung\n\nBitte senden Sie eine Ausweiskopie.';
    expect(stripQuoted(exchange, sent)).toBe('Vielen Dank, Ihr Antrag ist eingegangen.');
    expect(classifyReply(reply(exchange), sent).label).toBe('acknowledged');

    // Re-wrapped 60-char lines without ">" prefix.
    const rewrapped =
      'Verstanden.\n1. alle personenbezogenen Daten zu meiner Person unverzüglich\nzu löschen (Art. 17 DSGVO),\nEine Ausweiskopie ist zur Löschung nicht erforderlich,\nsolange Sie die Daten zuordnen können.';
    expect(classifyReply(reply(rewrapped), sent).label).toBe('unknown');
  });

  it('extracts requested profile details while ignoring negations, boilerplate and ID demands', () => {
    expect(
      requestedDetails(
        reply(
          'Guten Tag,\n\nvielen Dank für Ihre Anfrage. Um Ihren Datensatz eindeutig zuordnen zu können, benötigen wir noch Ihre Postanschrift und Ihr Geburtsdatum.',
        ),
      ).sort(),
    ).toEqual(['address', 'birthDate']);
    expect(
      requestedDetails(
        reply('We have received your request. Please provide your phone number and full address so we can locate you.'),
      ).sort(),
    ).toEqual(['address', 'phone']);
    // An acknowledgment that asks for a concrete detail must not be swallowed as a passive acknowledged.
    expect(
      classifyReply(reply('We have received your request. We need your postal address to locate your record.')).label,
    ).toBe('unknown');
    // Work email must not double-match generic email, and e-mail address must not match postal address.
    expect(requestedDetails(reply('Please provide your work e-mail address.'))).toEqual(['workEmail']);
    expect(requestedDetails(reply('Bitte teilen Sie uns Ihre E-Mail-Adresse mit.'))).toEqual(['email']);
    // Negations, conditional boilerplate and ID copy demands are ignored.
    expect(requestedDetails(reply('We do not need your postal address or phone number.'))).toEqual([]);
    expect(requestedDetails(reply('Falls erforderlich benötigen wir ggf. Ihre Postanschrift.'))).toEqual([]);
    expect(
      requestedDetails(reply('Bitte senden Sie uns eine Ausweiskopie mit Ihrer Anschrift und Ihrem Geburtsdatum.')),
    ).toEqual([]);
  });

  it('detects confirmation-link replies only when an https link is present and no deletion is complete', () => {
    expect(
      classifyReply(
        reply(
          'We received your request. Please click the confirmation link below to confirm your request:\nhttps://broker.example/confirm?token=abc',
        ),
      ),
    ).toMatchObject({ label: 'confirmation-link', confidence: 0.8 });
    expect(
      classifyReply(
        reply(
          'Bitte klicken Sie auf den Bestätigungslink, um Ihren Antrag zu bestätigen: https://broker.example/verify/123',
        ),
      ),
    ).toMatchObject({ label: 'confirmation-link', confidence: 0.8 });
    // Verification link mentioning identity without demanding an ID copy routes to confirmation-link, not Art. 12(6).
    expect(
      classifyReply(
        reply(
          'To verify your identity and confirm your deletion request, click this verification link: https://privacy.broker.example/v/1',
        ),
      ).label,
    ).toBe('confirmation-link');
    // Without an https URL, a mention of a confirmation link must not trigger confirmation-link.
    expect(classifyReply(reply('We sent a confirmation link to your e-mail address.')).label).toBe('unknown');
    // A completed deletion with a survey/privacy link stays deleted.
    expect(
      classifyReply(
        reply('Your data has been deleted. Follow this link to confirm your feedback: https://broker.example/survey'),
      ).label,
    ).toBe('deleted');
  });

  it('extracts an unambiguous same-domain redirect address and rejects external or ambiguous addresses', () => {
    const allowed = ['broker.example'];
    expect(
      extractRedirectEmail(
        reply('This e-mail address is no longer monitored. Please send your privacy request to dpo@broker.example.'),
        undefined,
        ['privacy@broker.example'],
        allowed,
      ),
    ).toBe('dpo@broker.example');
    expect(
      extractRedirectEmail(
        reply('Dieses Postfach wird nicht mehr bearbeitet. Bitte wenden Sie sich an datenschutz@mail.broker.example.'),
        undefined,
        ['privacy@broker.example'],
        allowed,
      ),
    ).toBe('datenschutz@mail.broker.example');
    // External domains must never be auto-redirected to.
    expect(
      extractRedirectEmail(
        reply('This address is not monitored. Please send your request to dpo@other-company.example.'),
        undefined,
        ['privacy@broker.example'],
        allowed,
      ),
    ).toBeNull();
    // No-reply, already-tried, further-questions footers, and multiple ambiguous addresses return null.
    expect(
      extractRedirectEmail(
        reply('Please write to noreply@broker.example instead.'),
        undefined,
        ['privacy@broker.example'],
        allowed,
      ),
    ).toBeNull();
    expect(
      extractRedirectEmail(
        reply('For further questions please contact info@broker.example.'),
        undefined,
        ['privacy@broker.example'],
        allowed,
      ),
    ).toBeNull();
    expect(
      extractRedirectEmail(
        reply('Please contact dpo@broker.example or legal@broker.example.'),
        undefined,
        ['privacy@broker.example'],
        allowed,
      ),
    ).toBeNull();
  });
});
