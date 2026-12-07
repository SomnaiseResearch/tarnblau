import { fileURLToPath } from 'node:url';
import { type Country, countryNames, type Locale } from '@forget-me/catalog';
import PDFDocument from 'pdfkit';

/**
 * The letter of authorisation a person signs once during onboarding. Every request letter carries it as a PDF.
 * The PDF names the person, the country of residence and the signing time, but no e-mail address or other contact
 * data, because it goes to every broker and each broker should only receive the identifiers it needs.
 */
export const AUTHORIZATION_VERSION = '2026-12-3';

const FONT = fileURLToPath(new URL('../fonts/NotoSans-Regular.ttf', import.meta.url));

export interface AuthorizationAgent {
  name: string;
  address: string;
  brand: string;
}

export interface AuthorizationInput {
  id: string;
  signedName: string;
  signedAt: Date;
  country: Country;
  california: boolean;
  includeNewBrokers: boolean;
  agent: AuthorizationAgent;
  locale: Locale;
  /** The data broker a copy is issued for; adds the per-broker line when a copy is rendered for one letter. */
  broker?: string;
}

export interface AuthorizationText {
  title: string;
  subtitle: string;
  paragraphs: string[];
  signatureHeading: string;
  signatureLines: string[];
}

/** German "in" with the article some country names need: "in der Schweiz", "im Vereinigten Königreich". */
const GERMAN_IN: Partial<Record<Country, string>> = {
  CH: 'in der Schweiz',
  GB: 'im Vereinigten Königreich',
  NL: 'in den Niederlanden',
  SK: 'in der Slowakei',
  US: 'in den Vereinigten Staaten',
};

/** Country names that take "the" in English. */
const ENGLISH_THE = new Set<Country>(['GB', 'NL', 'US']);

export function authorizationText(locale: Locale, input: AuthorizationInput): AuthorizationText {
  const country = countryNames[input.country][locale];
  const time = `${input.signedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  if (locale === 'de') {
    return {
      title: 'Vollmacht',
      subtitle: `${input.agent.brand} · Fassung ${AUTHORIZATION_VERSION}`,
      paragraphs: [
        `Ich, ${input.signedName}, mit Wohnsitz ${GERMAN_IN[input.country] ?? `in ${country}`}, bevollmächtige ${input.agent.name}, ${input.agent.address} (im Folgenden „Bevollmächtigter“), gegenüber Unternehmen, die meine personenbezogenen Daten als Datenhändler verarbeiten, insbesondere Personensuchdiensten, Adresshändlern, Anbietern von Werbelisten, Geschäftskontaktdatenbanken, Auskunfteien und vergleichbaren Diensten („Datenhändler“), in meinem Namen ausschließlich folgende Handlungen vorzunehmen:`,
        'die Löschung meiner personenbezogenen Daten zu verlangen und der Verarbeitung für Zwecke der Direktwerbung einschließlich Profiling zu widersprechen (Art. 17 und 21 DSGVO oder die entsprechenden Vorschriften der UK GDPR, der Art. 30 bis 32 des schweizerischen Datenschutzgesetzes und anderer anwendbarer Gesetze), Auskunft über die Empfänger meiner Daten zu verlangen (Art. 19 DSGVO), diese Anträge in regelmäßigen Abständen zu wiederholen, nachzufassen, Rückfragen dazu zu beantworten, Beschwerden beim Verantwortlichen selbst einzulegen (etwa nach Section 164A des britischen Data Protection Act 2018) und Antworten entgegenzunehmen. Der Bevollmächtigte darf Anträge auch über Webformulare der Datenhändler stellen.',
        ...(input.california
          ? [
              'Für Kalifornien darf der Bevollmächtigte als mein autorisierter Vertreter (authorized agent) die Löschung meiner personenbezogenen Informationen verlangen und dem Verkauf oder der Weitergabe widersprechen. Ich bestätige, dass ich meinen Wohnsitz in Kalifornien habe.',
            ]
          : []),
        'Der Bevollmächtigte darf jedem Datenhändler nur die Angaben übermitteln, die zur Zuordnung meiner Daten erforderlich sind oder deren Übermittlung ich in meinem Konto zugestimmt habe, sowie diese Vollmacht. Er gibt in meinem Namen keine Erklärungen über Tatsachen ab, die ich nicht selbst bestätigt habe, schließt keine Verträge, nimmt keine Bedingungen von Datenhändlern an, legt keine Konten an, verzichtet auf keine meiner Rechte und erhebt in meinem Namen weder Klagen noch Beschwerden bei Behörden.',
        input.includeNewBrokers
          ? `Die Vollmacht gilt für die Datenhändler, die bei der Unterzeichnung in meinem Konto bei ${input.agent.brand} aufgeführt sind, und für Datenhändler, die später in den Dienst aufgenommen werden, mit Ausnahme der von mir abgewählten.`
          : `Die Vollmacht gilt für die Datenhändler, die bei der Unterzeichnung in meinem Konto bei ${input.agent.brand} aufgeführt sind, mit Ausnahme der von mir abgewählten.`,
        'Ich kann die Vollmacht jederzeit gegenüber dem Bevollmächtigten widerrufen, etwa in meinem Konto oder per E-Mail. Sie endet außerdem, wenn mein Vertrag mit dem Bevollmächtigten endet. Danach stellt der Bevollmächtigte keine neuen Anträge und schreibt den Datenhändlern nicht mehr. Antworten auf bereits versandte Anträge nimmt er nur noch entgegen, um sie mir in meinem Konto zu zeigen, solange es besteht. Bereits versandte Anträge bleiben unberührt. Auf Verlangen bestätige ich diese Vollmacht einem Datenhändler auch unmittelbar. Für diese Vollmacht gilt deutsches Recht.',
        ...(input.broker
          ? [`Diese Ausfertigung ist für ${input.broker} bestimmt; der Datenhändler ist von dieser Vollmacht umfasst.`]
          : []),
      ],
      signatureHeading: 'Elektronische Unterschrift',
      signatureLines: [
        `Name: ${input.signedName}`,
        `Wohnsitz: ${input.california ? 'Kalifornien, Vereinigte Staaten' : country}`,
        `Unterzeichnet: ${time}`,
        `Referenz: ${input.id}`,
        'Unterzeichnet durch Eingabe des vollständigen Namens in einem bestätigten Konto (einfache elektronische Signatur).',
      ],
    };
  }
  return {
    title: 'Letter of authorisation',
    subtitle: `${input.agent.brand} · Version ${AUTHORIZATION_VERSION}`,
    paragraphs: [
      `I, ${input.signedName}, resident in ${ENGLISH_THE.has(input.country) ? 'the ' : ''}${country}, authorise ${input.agent.name}, ${input.agent.address} (the “agent”), to perform only the following acts in my name towards companies that process my personal data as data brokers, in particular people search services, address traders, marketing list providers, business contact databases, credit reference agencies and similar services (“data brokers”):`,
      "to request the erasure of my personal data and to object to its processing for direct marketing, including profiling (Articles 17 and 21 GDPR or the equivalent provisions of the UK GDPR, Articles 30 to 32 of the Swiss Federal Act on Data Protection and other applicable law), to ask which recipients received my data (Article 19 GDPR), to repeat these requests at regular intervals, to follow them up, to answer questions about them, to complain to the controller itself (for example under section 164A of the UK Data Protection Act 2018) and to receive the replies. The agent may also submit requests through the data brokers' web forms.",
      ...(input.california
        ? [
            'For California, the agent may act as my authorized agent to request the deletion of my personal information and to opt out of its sale or sharing. I confirm that I am a resident of California.',
          ]
        : []),
      "The agent may disclose to each data broker only the details needed to locate my records or whose disclosure I allowed in my account, together with this authorisation. It will not make statements of fact in my name that I have not confirmed myself, conclude contracts, accept data brokers' terms, open accounts, waive any of my rights, or bring lawsuits or complaints to authorities in my name.",
      input.includeNewBrokers
        ? `This authorisation covers the data brokers listed in my ${input.agent.brand} account when I signed it and data brokers added to the service later, except those I exclude.`
        : `This authorisation covers the data brokers listed in my ${input.agent.brand} account when I signed it, except those I exclude.`,
      'I can revoke this authorisation at any time by telling the agent, for example in my account or by e-mail. It also ends when my contract with the agent ends. After that, the agent files no new requests and no longer writes to data brokers. It receives replies to requests already sent only to show them to me in my account while the account exists. Requests already sent remain unaffected. On request, I will confirm this authorisation directly to a data broker. This authorisation is governed by German law.',
      ...(input.broker ? [`This copy is issued for ${input.broker}, which is covered by this authorisation.`] : []),
    ],
    signatureHeading: 'Electronic signature',
    signatureLines: [
      `Name: ${input.signedName}`,
      `Residence: ${input.california ? 'California, United States' : country}`,
      `Signed: ${time}`,
      `Reference: ${input.id}`,
      'Signed by typing the full name in a verified account (simple electronic signature).',
    ],
  };
}

const LANGUAGE_TAG: Record<Locale, string> = { de: 'de-DE', en: 'en-GB' };

/**
 * Renders the authorisation as a two-page PDF: the person's language first, then the other one. The PDF is tagged
 * (headings and paragraphs, each page with its language) and shows its title, so screen readers can read it.
 */
export function renderAuthorizationPdf(input: AuthorizationInput): Promise<Buffer> {
  const pdf = new PDFDocument({
    size: 'A4',
    margins: { top: 64, left: 64, right: 64, bottom: 64 },
    pdfVersion: '1.7',
    tagged: true,
    lang: LANGUAGE_TAG[input.locale],
    displayTitle: true,
    info: {
      Title: input.locale === 'de' ? 'Vollmacht' : 'Letter of authorisation',
      Author: input.agent.name,
      CreationDate: input.signedAt,
    },
  });
  const chunks: Buffer[] = [];
  return new Promise((resolve, reject) => {
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('error', reject);
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    const order: Locale[] = input.locale === 'de' ? ['de', 'en'] : ['en', 'de'];
    order.forEach((locale, index) => {
      if (index > 0) pdf.addPage();
      const text = authorizationText(locale, input);
      const section = pdf.struct('Sect', { lang: LANGUAGE_TAG[locale] });
      pdf.addStructure(section);
      const tag = (structType: string) => ({ structParent: section, structType });
      pdf.font(FONT).fontSize(22).fillColor('#10223e').text(text.title, tag('H1'));
      pdf.moveDown(0.2).fontSize(10).fillColor('#5b6b82').text(text.subtitle, tag('P'));
      pdf.moveDown(1.4).fontSize(10.5).fillColor('#1f2a3a');
      for (const paragraph of text.paragraphs) {
        pdf.text(paragraph, { lineGap: 2.5, align: 'left', ...tag('P') }).moveDown(0.7);
      }
      pdf.moveDown(0.8).fontSize(11).fillColor('#10223e').text(text.signatureHeading, tag('H2'));
      pdf.moveDown(0.4).fontSize(10).fillColor('#1f2a3a');
      for (const line of text.signatureLines) pdf.text(line, { lineGap: 2, ...tag('P') });
      section.end();
    });
    pdf.end();
  });
}
