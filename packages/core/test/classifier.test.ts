import { describe, expect, it } from 'vitest';
import { classifyReply, type ReplyLabel, stripQuoted } from '../src/index.ts';

const reply = (
  text: string,
  extra: Partial<{ subject: string; from: string; headers: Record<string, string> }> = {},
) => ({
  from: extra.from ?? 'privacy@broker.example',
  subject: extra.subject ?? 'Re: Erasure request · FM-ABCD-EFGH',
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
    const text = `Ok.\n\nOn Tue, 3 Nov 2026 at 10:00, Vergissmich <requests@vergissmich.example> wrote:\n> ${sent.replaceAll('\n', '\n> ')}`;
    expect(stripQuoted(text, sent)).toBe('Ok.');
    expect(classifyReply(reply(text), sent).label).toBe('unknown');
    const outlook = `Noted\n\nFrom: Vergissmich <requests@vergissmich.example>\nSent: Tuesday\nSubject: Erasure request\n\n${sent}`;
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
});
