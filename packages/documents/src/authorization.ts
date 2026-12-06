import { fileURLToPath } from 'node:url';
import { type Country, countryNames, type Locale } from '@forget-me/catalog';
import PDFDocument from 'pdfkit';

/**
 * The letter of authorisation a person signs once during onboarding. Every request letter carries it as a PDF.
 * The PDF names the person, the country of residence and the signing time, but no e-mail address or other contact
 * data, because it goes to every broker and each broker should only receive the identifiers it needs.
 */
export const AUTHORIZATION_VERSION = '2026-12-1';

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
}

export interface AuthorizationText {
  title: string;
  subtitle: string;
  paragraphs: string[];
  signatureHeading: string;
  signatureLines: string[];
}

export function authorizationText(locale: Locale, input: AuthorizationInput): AuthorizationText {
  const country = countryNames[input.country][locale];
  const time = `${input.signedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  if (locale === 'de') {
    return {
      title: 'Vollmacht',
      subtitle: `${input.agent.brand} · Fassung ${AUTHORIZATION_VERSION}`,
      paragraphs: [
        `Ich, ${input.signedName}, mit Wohnsitz in ${country}, bevollmächtige ${input.agent.name}, ${input.agent.address} (im Folgenden „Bevollmächtigter“), mich gegenüber Unternehmen zu vertreten, die meine personenbezogenen Daten als Datenhändler verarbeiten, insbesondere Personensuchdienste, Adresshändler, Anbieter von Werbelisten, Geschäftskontaktdatenbanken, Auskunfteien und vergleichbare Dienste („Datenhändler“).`,
        'Der Bevollmächtigte darf in meinem Namen die Löschung meiner personenbezogenen Daten verlangen und der Verarbeitung für Zwecke der Direktwerbung einschließlich Profiling widersprechen (Art. 17 und 21 DSGVO oder die entsprechenden Vorschriften der UK GDPR, des schweizerischen Datenschutzgesetzes und anderer anwendbarer Gesetze), Auskunft über die Empfänger meiner Daten verlangen (Art. 19 DSGVO), diese Anträge in regelmäßigen Abständen wiederholen, nachfassen, Rückfragen beantworten und Antworten entgegennehmen.',
        ...(input.california
          ? [
              'Für Kalifornien darf der Bevollmächtigte als mein autorisierter Vertreter (authorized agent) die Löschung meiner personenbezogenen Informationen verlangen und dem Verkauf oder der Weitergabe widersprechen.',
            ]
          : []),
        'Der Bevollmächtigte darf jedem Datenhändler nur die Angaben übermitteln, die zur Zuordnung meiner Daten erforderlich sind, sowie diese Vollmacht.',
        input.includeNewBrokers
          ? `Die Vollmacht gilt für die Datenhändler, die bei der Unterzeichnung in meinem Konto bei ${input.agent.brand} aufgeführt sind, und für Datenhändler, die später in den Dienst aufgenommen werden, mit Ausnahme der von mir abgewählten.`
          : `Die Vollmacht gilt für die Datenhändler, die bei der Unterzeichnung in meinem Konto bei ${input.agent.brand} aufgeführt sind, mit Ausnahme der von mir abgewählten.`,
        'Die Vollmacht umfasst keine Klagen und keine Beschwerden bei Behörden in meinem Namen. Ich kann sie jederzeit in meinem Konto widerrufen. Bereits versandte Anträge bleiben davon unberührt.',
      ],
      signatureHeading: 'Elektronische Unterschrift',
      signatureLines: [
        `Name: ${input.signedName}`,
        `Wohnsitz: ${country}`,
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
      `I, ${input.signedName}, resident in ${country}, authorise ${input.agent.name}, ${input.agent.address} (the "agent"), to represent me towards companies that process my personal data as data brokers, in particular people search services, address traders, marketing list providers, business contact databases, credit reference agencies and similar services ("data brokers").`,
      'The agent may, in my name, request the erasure of my personal data and object to its processing for direct marketing, including profiling (Articles 17 and 21 GDPR or the equivalent provisions of the UK GDPR, the Swiss Federal Act on Data Protection and other applicable law), ask which recipients received my data (Article 19 GDPR), repeat these requests at regular intervals, follow them up, answer questions about them and receive the replies.',
      ...(input.california
        ? [
            'For California, the agent may act as my authorized agent to request the deletion of my personal information and to opt out of its sale or sharing.',
          ]
        : []),
      'The agent may disclose to each data broker only the details needed to locate my records, together with this authorisation.',
      input.includeNewBrokers
        ? `This authorisation covers the data brokers listed in my ${input.agent.brand} account when I signed it and data brokers added to the service later, except those I exclude.`
        : `This authorisation covers the data brokers listed in my ${input.agent.brand} account when I signed it, except those I exclude.`,
      'It does not include lawsuits or complaints to authorities in my name. I can revoke it at any time in my account. Requests already sent remain unaffected.',
    ],
    signatureHeading: 'Electronic signature',
    signatureLines: [
      `Name: ${input.signedName}`,
      `Residence: ${country}`,
      `Signed: ${time}`,
      `Reference: ${input.id}`,
      'Signed by typing the full name in a verified account (simple electronic signature).',
    ],
  };
}

/** Renders the authorisation as a two-page PDF: the person's language first, then the other one. */
export function renderAuthorizationPdf(input: AuthorizationInput): Promise<Buffer> {
  const pdf = new PDFDocument({
    size: 'A4',
    margins: { top: 64, left: 64, right: 64, bottom: 64 },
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
      pdf.font(FONT).fontSize(22).fillColor('#10223e').text(text.title);
      pdf.moveDown(0.2).fontSize(10).fillColor('#5b6b82').text(text.subtitle);
      pdf.moveDown(1.4).fontSize(10.5).fillColor('#1f2a3a');
      for (const paragraph of text.paragraphs) pdf.text(paragraph, { lineGap: 2.5, align: 'left' }).moveDown(0.7);
      pdf.moveDown(0.8).fontSize(11).fillColor('#10223e').text(text.signatureHeading);
      pdf.moveDown(0.4).fontSize(10).fillColor('#1f2a3a');
      for (const line of text.signatureLines) pdf.text(line, { lineGap: 2 });
    });
    pdf.end();
  });
}
