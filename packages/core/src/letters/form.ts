import type { Jurisdiction } from '../planning.ts';
import type { LetterLanguage } from './types.ts';

/**
 * The text a form robot writes into a broker's message field: the person's request in the first person, the same for
 * everybody, like the e-mail letter. A form carries no attachment, so it says that the signed authorisation follows
 * on request instead of claiming it is attached.
 */
const TEXTS: Record<string, string> = {
  'gdpr:de':
    'Ich mache meine Rechte nach der Datenschutz-Grundverordnung (DSGVO) geltend und fordere Sie auf, alle personenbezogenen Daten zu meiner Person unverzüglich zu löschen (Art. 17 DSGVO), ihre Verarbeitung für Zwecke der Direktwerbung einschließlich Profiling einzustellen (Widerspruch nach Art. 21 Abs. 2 und 3 DSGVO), mir die Empfänger meiner Daten zu nennen (Art. 19 DSGVO) und mir die Erledigung zu bestätigen. Diesen Antrag habe ich selbst bei {brand} eingerichtet; {brand} übermittelt ihn in meinem Namen über Ihr Formular und sendet Ihnen meine unterschriebene Vollmacht auf Anfrage. Referenz: {ref}',
  'gdpr:en':
    'I am exercising my rights under the General Data Protection Regulation (GDPR) and ask you to erase all personal data about me without undue delay (Article 17 GDPR), to stop processing it for direct marketing including profiling (objection under Article 21(2) and (3) GDPR), to tell me the recipients of my data (Article 19 GDPR) and to confirm when this is done. I set up this request myself with {brand}, which submits it through your form on my behalf and will send you my signed authorisation on request. Reference: {ref}',
  'uk-gdpr:en':
    'I am exercising my rights under the UK GDPR and ask you to erase all personal data about me without undue delay (Article 17 UK GDPR), to stop processing it for direct marketing including profiling (objection under Article 21(2) and (3) UK GDPR), to tell me the recipients of my data (Article 19 UK GDPR) and to confirm when this is done. I set up this request myself with {brand}, which submits it through your form on my behalf and will send you my signed authorisation on request. Reference: {ref}',
  'ch-fadp:de':
    'Gestützt auf das Datenschutzgesetz (DSG) verlange ich, dass Sie alle Personendaten über mich löschen (Art. 32 Abs. 2 Bst. c DSG), und widerspreche jeder Bearbeitung für Werbezwecke (Art. 30 Abs. 2 Bst. b DSG). Bitte bestätigen Sie mir die Erledigung. Dieses Begehren habe ich selbst bei {brand} eingerichtet; {brand} übermittelt es in meinem Namen über Ihr Formular und sendet Ihnen meine unterschriebene Vollmacht auf Anfrage. Referenz: {ref}',
  'generic:en':
    'I ask you to delete all personal data you hold about me, to stop selling, sharing or using it for marketing, and to confirm when this is done. I set up this request myself with {brand}, which submits it through your form on my behalf and will send you my signed authorisation on request. Reference: {ref}',
};

/** The form text for a law and language, falling back to the law's English text, then to the generic English one. */
export function formRequestText(
  jurisdiction: Jurisdiction,
  language: LetterLanguage,
  context: { brand: string; reference: string },
): string {
  const law = jurisdiction === 'ccpa' ? 'generic' : jurisdiction;
  const template = TEXTS[`${law}:${language}`] ?? TEXTS[`${law}:en`] ?? TEXTS['generic:en']!;
  return template.replaceAll('{brand}', context.brand).replaceAll('{ref}', context.reference);
}
