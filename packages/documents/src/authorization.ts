import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { type Country, countryNames, type Locale } from '@tarnblau/catalog';
import PDFDocument from 'pdfkit';

/**
 * The confirmation and authorisation a person signs once during setup; every letter carries it as a PDF. In it the
 * person confirms that the requests are their own declarations, instructs and authorises the service to transmit them
 * unchanged in their name and to receive the replies for them, and sets the limits: no legal assessment of their case
 * and no other acts in their name. Someone who runs the service for themselves signs a plain confirmation instead.
 *
 * The PDF names the person, the country of residence, the signing time and the drawn signature, but no e-mail address
 * or other contact data, because it goes to every broker and each broker should only receive the details it needs.
 */
export const AUTHORIZATION_VERSION = '2026-12-9';

/**
 * The first version under which the service files requests through a data broker's web form without the person
 * approving each filing: older versions limit forms to filings approved case by case, which no longer exist.
 */
export const UNATTENDED_FORMS_SINCE = '2026-12-9';

const versionParts = (version: string) => version.split('-').map((part) => Number.parseInt(part, 10));

/** Whether an authorisation of this version lets the service file through web forms on its own. */
export function allowsUnattendedForms(version: string): boolean {
  const [a, b] = [versionParts(version), versionParts(UNATTENDED_FORMS_SINCE)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (Number.isNaN(difference)) return false;
    if (difference) return difference > 0;
  }
  return true;
}

const FONT = fileURLToPath(new URL('../fonts/NotoSans-Regular.ttf', import.meta.url));
const BOLD = fileURLToPath(new URL('../fonts/NotoSans-Bold.ttf', import.meta.url));

export interface AuthorizationAgent {
  name: string;
  address: string;
  brand: string;
}

/**
 * A signature drawn on screen: strokes of points in 0..1 of the pad, which is `aspect` times as wide as it is high.
 * Coordinates grow to the right and downwards.
 */
export interface DrawnSignature {
  aspect: number;
  strokes: Array<Array<[number, number]>>;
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
  /** The signature as drawn; null or absent when the person signed by typing their full name. */
  signature?: DrawnSignature | null;
  /** The data broker a copy is issued for; adds the per-broker line when a copy is rendered for one letter. */
  broker?: string;
}

export interface AuthorizationSection {
  heading: string;
  paragraphs: string[];
  items?: string[];
}

export interface AuthorizationText {
  title: string;
  subtitle: string;
  lead: string;
  parties: Array<{ label: string; lines: string[] }>;
  sections: AuthorizationSection[];
  signatureHeading: string;
  signatureLines: string[];
  protocolHeading: string;
  protocol: Array<[string, string]>;
  /** Every section as plain paragraphs, in reading order: for the preview in the app and for tests. */
  paragraphs: string[];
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

const sameName = (a: string, b: string) =>
  a.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase() ===
  b.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();

/** True when the person signing also runs the service, so nobody acts for anybody else. */
export function selfOperated(input: Pick<AuthorizationInput, 'signedName' | 'agent'>): boolean {
  return sameName(input.signedName, input.agent.name);
}

function residence(locale: Locale, input: AuthorizationInput): string {
  const country = countryNames[input.country][locale];
  if (!input.california) return country;
  return locale === 'de' ? `Kalifornien, ${country}` : `California, ${country}`;
}

function signedAtText(locale: Locale, date: Date): string {
  const day = new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
  const time = date.toISOString().slice(11, 16);
  return locale === 'de' ? `${day}, ${time} Uhr (UTC)` : `${day}, ${time} UTC`;
}

function germanText(input: AuthorizationInput): Omit<AuthorizationText, 'paragraphs' | 'protocol'> {
  const { agent } = input;
  const self = selfOperated(input);
  const where = GERMAN_IN[input.country] ?? `in ${countryNames[input.country].de}`;
  const sections: AuthorizationSection[] = [
    {
      heading: 'Meine Anträge',
      paragraphs: [
        `Ich, ${input.signedName}, mit Wohnsitz ${where}, mache gegenüber Unternehmen, die meine personenbezogenen Daten als Datenhändler verarbeiten, insbesondere Personensuchdiensten, Adresshändlern, Anbietern von Werbelisten, Geschäftskontaktdatenbanken, Auskunfteien und vergleichbaren Diensten („Datenhändler“), meine Datenschutzrechte geltend. Die Anträge, die ${agent.brand} übermittelt, sind meine eigenen Erklärungen. Ihr Wortlaut folgt den Vorlagen, die ich in meinem Konto einsehen kann, und ist für alle Empfänger gleich. Sie umfassen:`,
      ],
      items: [
        'die Löschung meiner personenbezogenen Daten (Art. 17 DSGVO),',
        'den Widerspruch gegen ihre Verarbeitung für Direktwerbung einschließlich Profiling (Art. 21 Abs. 2 und 3 DSGVO),',
        'das Verlangen, mir die Empfänger meiner Daten zu nennen (Art. 19 Satz 2 DSGVO),',
        'gegenüber Datenhändlern, für die anderes Recht gilt, die entsprechenden Rechte nach der UK GDPR, nach Art. 30 bis 32 des schweizerischen Datenschutzgesetzes, nach dem California Consumer Privacy Act oder nach anderem anwendbarem Recht,',
        'Erinnerungen, wenn die gesetzliche Frist oder, wo das Gesetz keine vorsieht, die im Antrag erbetene Frist abgelaufen ist, Beschwerden beim Verantwortlichen selbst (etwa nach Section 164A des britischen Data Protection Act 2018) und gleichlautende Antworten auf Rückfragen, etwa zu meiner Identität, zu weiteren Angaben, zu einem Formular oder zu einer unklaren Antwort.',
      ],
    },
    self
      ? {
          heading: 'Übermittlung',
          paragraphs: [
            `Ich betreibe ${agent.brand} selbst. Über ${agent.brand} übermittle ich meine Anträge unverändert an die Datenhändler in meinem Konto, wiederhole sie in den Abständen, die ich gewählt habe, und empfange die Antworten.`,
          ],
        }
      : {
          heading: 'Auftrag und Vollmacht',
          paragraphs: [
            `Ich beauftrage und bevollmächtige ${agent.name}, ${agent.address} (im Folgenden „${agent.brand}“),`,
          ],
          items: [
            input.includeNewBrokers
              ? 'meine Anträge in meinem Namen unverändert an die Datenhändler zu übermitteln, die bei der Unterzeichnung in meinem Konto aufgeführt sind, und an Datenhändler, die später in den Dienst aufgenommen werden, jeweils mit Ausnahme der von mir abgewählten,'
              : 'meine Anträge in meinem Namen unverändert an die Datenhändler zu übermitteln, die bei der Unterzeichnung in meinem Konto aufgeführt sind, mit Ausnahme der von mir abgewählten,',
            'die Anträge in den Abständen zu wiederholen, die ich gewählt habe,',
            'Antworten der Datenhändler für mich entgegenzunehmen und mir in meinem Konto anzuzeigen,',
            'den Datenhändlern dieses Dokument vorzulegen,',
            `meine Anträge über das Webformular eines Datenhändlers zu übermitteln, wenn er sie nur so annimmt oder auf sein Formular verweist; dabei trägt ${agent.brand} nur die Angaben ein, die der Datenhändler auch per E-Mail erhielte, und wählt nur aus, was mein Antrag verlangt. Verlangt das Formular eine Bestätigung, bestätigt ${agent.brand} nur, dass ${agent.brand} mit meiner Vollmacht handelt, dass meine Angaben zutreffen, was ich hiermit bestätige, und dass die Datenschutzhinweise zur Kenntnis genommen wurden, auf die das Formular verweist (${agent.brand} nimmt sie für mich zur Kenntnis); weitere Erklärungen gibt ${agent.brand} nicht ab, und`,
            `Bestätigungslinks aufzurufen, die ein Datenhändler zu meinem Antrag an die Antwortadresse von ${agent.brand} schickt.`,
          ],
        },
    ...(self
      ? []
      : [
          {
            heading: 'Grenzen',
            paragraphs: [
              `${agent.brand} übermittelt nur gleichlautende, vorbereitete Erklärungen und prüft weder meinen Fall noch die Antworten der Datenhändler rechtlich. ${agent.brand} berät mich nicht rechtlich, gibt in meinem Namen keine Erklärungen über Tatsachen ab, die ich nicht selbst bestätigt habe, schließt keine Verträge, nimmt keine Bedingungen von Datenhändlern an, legt keine Konten an, verzichtet auf keines meiner Rechte, übermittelt keine Ausweisdokumente und erhebt in meinem Namen weder Klagen noch Beschwerden bei Behörden. Ob ich rechtlich weiter vorgehe, etwa nach einer Ablehnung, entscheide ich selbst; ${agent.brand} wiederholt meine Anträge auch dann nur in den Abständen, die ich gewählt habe.`,
            ],
          },
        ]),
    {
      heading: 'Meine Angaben',
      paragraphs: [
        'Jeder Datenhändler erhält nur die Angaben, die er nach eigener Auskunft braucht, um meine Daten zu finden, die Angaben, deren Übermittlung ich in meinem Konto zugestimmt habe, und dieses Dokument. Dieses Dokument enthält keine Kontaktdaten.',
      ],
    },
    ...(input.california
      ? [
          {
            heading: 'Kalifornien',
            paragraphs: [
              `Ich bestätige, dass ich meinen Wohnsitz in Kalifornien habe. Soweit ein Datenhändler ${agent.brand} als meinen autorisierten Vertreter (authorized agent) behandelt, gilt dieses Dokument als meine unterschriebene Erlaubnis, die Löschung meiner personenbezogenen Informationen zu verlangen und ihrem Verkauf und ihrer Weitergabe zu widersprechen (Cal. Code Regs. tit. 11, §§ 7026(j) und 7063).`,
            ],
          },
        ]
      : []),
    {
      heading: self ? 'Dauer' : 'Dauer und Widerruf',
      paragraphs: [
        self
          ? 'Diese Bestätigung gilt, bis ich sie in meinem Konto widerrufe. Bereits versandte Anträge bleiben unberührt. Auf Verlangen bestätige ich einem Datenhändler diese Erklärung auch unmittelbar.'
          : `Ich kann diese Vollmacht jederzeit gegenüber ${agent.brand} widerrufen, etwa in meinem Konto oder per E-Mail. Sie endet außerdem, wenn mein Vertrag mit ${agent.brand} endet. Danach übermittelt ${agent.brand} keine neuen Anträge und schreibt den Datenhändlern nicht mehr. Antworten auf bereits versandte Anträge nimmt ${agent.brand} nur noch entgegen, um sie mir in meinem Konto zu zeigen, solange es besteht. Bereits versandte Anträge bleiben unberührt. Auf Verlangen bestätige ich einem Datenhändler diese Erklärung auch unmittelbar.`,
      ],
    },
    {
      heading: 'Anwendbares Recht',
      paragraphs: [
        self
          ? 'Für diese Erklärung gilt deutsches Recht. Welche Datenschutzvorschriften für einen Antrag gelten, richtet sich nach dem Recht, das für den jeweiligen Datenhändler gilt.'
          : 'Für diese Vollmacht gilt deutsches Recht (Art. 8 Abs. 1 EGBGB). Welche Datenschutzvorschriften für einen Antrag gelten, richtet sich nach dem Recht, das für den jeweiligen Datenhändler gilt.',
      ],
    },
    ...(input.broker
      ? [
          {
            heading: 'Ausfertigung',
            paragraphs: [
              `Diese Ausfertigung ist für ${input.broker} bestimmt; der Datenhändler ist von dieser Erklärung umfasst.`,
            ],
          },
        ]
      : []),
  ];
  return {
    title: self ? 'Bestätigung' : 'Bestätigung und Vollmacht',
    subtitle: `${agent.brand} · Fassung ${AUTHORIZATION_VERSION}`,
    lead: self
      ? 'zu meinen Anträgen an Datenhändler'
      : 'für die Übermittlung meiner Anträge an Datenhändler und den Empfang der Antworten',
    parties: [
      { label: 'Erklärende Person', lines: [input.signedName, `Wohnsitz: ${residence('de', input)}`] },
      {
        label: 'Übermittlung durch',
        lines: self ? [agent.brand, 'von mir selbst betrieben'] : [agent.brand, agent.name, agent.address],
      },
    ],
    sections,
    signatureHeading: 'Unterschrift',
    signatureLines: [
      `Name: ${input.signedName}`,
      `Wohnsitz: ${residence('de', input)}`,
      `Unterzeichnet: ${signedAtText('de', input.signedAt)}`,
    ],
    protocolHeading: 'Signaturprotokoll',
  };
}

function englishText(input: AuthorizationInput): Omit<AuthorizationText, 'paragraphs' | 'protocol'> {
  const { agent } = input;
  const self = selfOperated(input);
  const country = `${ENGLISH_THE.has(input.country) ? 'the ' : ''}${countryNames[input.country].en}`;
  const sections: AuthorizationSection[] = [
    {
      heading: 'My requests',
      paragraphs: [
        `I, ${input.signedName}, resident in ${country}, exercise my data protection rights towards companies that process my personal data as data brokers, in particular people search services, address traders, marketing list providers, business contact databases, credit reference agencies and similar services (“data brokers”). The requests that ${agent.brand} transmits are my own declarations. Their wording follows the templates I can see in my account and is the same for every recipient. They cover:`,
      ],
      items: [
        'the erasure of my personal data (Article 17 GDPR);',
        'my objection to its processing for direct marketing, including profiling (Article 21(2) and (3) GDPR);',
        'my request to be told the recipients of my data (Article 19, second sentence, GDPR);',
        'towards data brokers subject to other law, the corresponding rights under the UK GDPR, Articles 30 to 32 of the Swiss Federal Act on Data Protection, the California Consumer Privacy Act or other applicable law;',
        'reminders once the statutory period or, where the law sets none, the period asked for in the request has passed, complaints to the controller itself (for example under section 164A of the UK Data Protection Act 2018) and identical standard answers to questions, for example about my identity, further details, a form or an unclear reply.',
      ],
    },
    self
      ? {
          heading: 'Transmission',
          paragraphs: [
            `I run ${agent.brand} myself. Through ${agent.brand} I transmit my requests unchanged to the data brokers in my account, repeat them at the intervals I chose and receive the replies.`,
          ],
        }
      : {
          heading: 'Instruction and authorisation',
          paragraphs: [`I instruct and authorise ${agent.name}, ${agent.address} (“${agent.brand}”),`],
          items: [
            input.includeNewBrokers
              ? 'to transmit my requests unchanged in my name to the data brokers listed in my account when I sign this, and to data brokers added to the service later, in each case except those I exclude;'
              : 'to transmit my requests unchanged in my name to the data brokers listed in my account when I sign this, except those I exclude;',
            'to repeat the requests at the intervals I chose;',
            'to receive the data brokers’ replies for me and show them to me in my account;',
            'to present this document to the data brokers;',
            `to submit my requests through a data broker’s web form where it accepts them only that way or refers me to its form; ${agent.brand} then enters only the details the data broker would also receive by e-mail and selects only what my request asks for. Where the form asks for a confirmation, ${agent.brand} confirms only that it acts with my authorisation, that my details are accurate, which I hereby confirm, and that the privacy notice the form refers to has been taken note of (${agent.brand} takes note of it for me); it makes no further statements; and`,
            `to open confirmation links that a data broker sends about my request to the reply address of ${agent.brand}.`,
          ],
        },
    ...(self
      ? []
      : [
          {
            heading: 'Limits',
            paragraphs: [
              `${agent.brand} only transmits identical, prepared declarations and does not legally assess my case or the data brokers’ replies. ${agent.brand} does not give me legal advice, does not make statements of fact in my name that I have not confirmed myself, does not conclude contracts, does not accept data brokers’ terms, does not open accounts, does not waive any of my rights, does not send identity documents and does not bring lawsuits or complaints to authorities in my name. I decide myself whether to take legal steps, for example after a refusal; even then, ${agent.brand} repeats my requests only at the intervals I chose.`,
            ],
          },
        ]),
    {
      heading: 'My details',
      paragraphs: [
        'Each data broker receives only the details it says it needs to find my data, the details I allowed in my account, and this document. This document contains no contact data.',
      ],
    },
    ...(input.california
      ? [
          {
            heading: 'California',
            paragraphs: [
              `I confirm that I am a resident of California. Where a data broker treats ${agent.brand} as my authorized agent, this document is my signed permission to request the deletion of my personal information and to opt out of its sale and sharing (Cal. Code Regs. tit. 11, §§ 7026(j) and 7063).`,
            ],
          },
        ]
      : []),
    {
      heading: self ? 'Duration' : 'Duration and revocation',
      paragraphs: [
        self
          ? 'This confirmation applies until I revoke it in my account. Requests already sent remain unaffected. On request, I will confirm this declaration directly to a data broker.'
          : `I can revoke this authorisation at any time by telling ${agent.brand}, for example in my account or by e-mail. It also ends when my contract with ${agent.brand} ends. After that, ${agent.brand} files no new requests and no longer writes to data brokers. It receives replies to requests already sent only to show them to me in my account while the account exists. Requests already sent remain unaffected. On request, I will confirm this declaration directly to a data broker.`,
      ],
    },
    {
      heading: 'Governing law',
      paragraphs: [
        self
          ? 'This declaration is governed by German law. The data protection law that applies to a request is the law that applies to the data broker concerned.'
          : 'This authorisation is governed by German law (Article 8(1) EGBGB). The data protection law that applies to a request is the law that applies to the data broker concerned.',
      ],
    },
    ...(input.broker
      ? [
          {
            heading: 'Copy',
            paragraphs: [`This copy is issued for ${input.broker}, which is covered by this declaration.`],
          },
        ]
      : []),
  ];
  return {
    title: self ? 'Confirmation' : 'Confirmation and authorisation',
    subtitle: `${agent.brand} · Version ${AUTHORIZATION_VERSION}`,
    lead: self
      ? 'about my requests to data brokers'
      : 'to transmit my requests to data brokers and to receive the replies',
    parties: [
      { label: 'Declarant', lines: [input.signedName, `Residence: ${residence('en', input)}`] },
      {
        label: 'Transmitted by',
        lines: self ? [agent.brand, 'run by myself'] : [agent.brand, agent.name, agent.address],
      },
    ],
    sections,
    signatureHeading: 'Signature',
    signatureLines: [
      `Name: ${input.signedName}`,
      `Residence: ${residence('en', input)}`,
      `Signed: ${signedAtText('en', input.signedAt)}`,
    ],
    protocolHeading: 'Signature record',
  };
}

/** SHA-256 of the declaration text, so that any copy can be checked against the signed wording. */
function textDigest(text: Omit<AuthorizationText, 'paragraphs' | 'protocol'>): string {
  const body = text.sections.map((section) => [section.heading, ...section.paragraphs, ...(section.items ?? [])]);
  return createHash('sha256')
    .update(JSON.stringify([text.title, text.parties, body]))
    .digest('hex');
}

export function authorizationText(locale: Locale, input: AuthorizationInput): AuthorizationText {
  const base = locale === 'de' ? germanText(input) : englishText(input);
  const drawn = !!input.signature?.strokes.length;
  const digest = textDigest(base).slice(0, 32);
  const time = `${input.signedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  const protocol: Array<[string, string]> =
    locale === 'de'
      ? [
          ['Referenz', input.id],
          ['Fassung', AUTHORIZATION_VERSION],
          ['Unterzeichnet', time],
          [
            'Unterschrift',
            drawn
              ? 'Handschriftlich auf dem Bildschirm, in einem per E-Mail-Code bestätigten Konto'
              : 'Durch Eingabe des vollständigen Namens, in einem per E-Mail-Code bestätigten Konto',
          ],
          [
            'Rechtsnatur',
            'Einfache elektronische Signatur (Art. 3 Nr. 10 der Verordnung (EU) Nr. 910/2014); die Vollmacht ist formfrei (§ 167 Abs. 2 BGB)',
          ],
          ['Prüfsumme des Textes', digest],
        ]
      : [
          ['Reference', input.id],
          ['Version', AUTHORIZATION_VERSION],
          ['Signed', time],
          [
            'Signature',
            drawn
              ? 'Handwritten on screen, in an account confirmed by an e-mail code'
              : 'By typing the full name, in an account confirmed by an e-mail code',
          ],
          [
            'Legal nature',
            'Simple electronic signature (Article 3(10) of Regulation (EU) No 910/2014); no form is required for the authorisation (section 167(2) BGB)',
          ],
          ['Text checksum', digest],
        ];
  const paragraphs = base.sections.flatMap((section) => [...section.paragraphs, ...(section.items ?? [])]);
  return { ...base, protocol, paragraphs };
}

/** Short statements for recipients who read neither German nor English. */
export function recipientSummary(input: AuthorizationInput): Array<{ language: string; label: string; text: string }> {
  const { brand, name: agent } = input.agent;
  const name = input.signedName;
  return [
    {
      language: 'fr',
      label: 'Français',
      text: `Par sa signature, ${name} confirme que les demandes transmises par ${brand} (${agent}) émanent de cette personne. ${brand} les transmet sans modification au nom de ${name} et reçoit les réponses pour cette personne. Merci de répondre à l'adresse de réponse de l'e-mail.`,
    },
    {
      language: 'es',
      label: 'Español',
      text: `Con su firma, ${name} confirma que las solicitudes transmitidas por ${brand} (${agent}) proceden de esta persona. ${brand} las transmite sin modificaciones en nombre de ${name} y recibe las respuestas para esta persona. Respondan a la dirección de respuesta del correo electrónico.`,
    },
    {
      language: 'it',
      label: 'Italiano',
      text: `Con la propria firma, ${name} conferma che le richieste trasmesse da ${brand} (${agent}) provengono da questa persona. ${brand} le trasmette senza modifiche a nome di ${name} e riceve le risposte per questa persona. Si prega di rispondere all'indirizzo di risposta dell'e-mail.`,
    },
    {
      language: 'nl',
      label: 'Nederlands',
      text: `Met de handtekening bevestigt ${name} dat de verzoeken die ${brand} (${agent}) doorstuurt van deze persoon afkomstig zijn. ${brand} stuurt ze ongewijzigd door namens ${name} en ontvangt de antwoorden voor deze persoon. Antwoord op het antwoordadres van de e-mail.`,
    },
    {
      language: 'pl',
      label: 'Polski',
      text: `Podpisem ${name} potwierdza, że żądania przekazywane przez ${brand} (${agent}) pochodzą od tej osoby. ${brand} przekazuje je w niezmienionej formie w imieniu tej osoby i odbiera dla niej odpowiedzi. Prosimy o odpowiedź na adres zwrotny wiadomości e-mail.`,
    },
  ];
}

const LANGUAGE_TAG: Record<string, string> = {
  de: 'de-DE',
  en: 'en-GB',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
  nl: 'nl-NL',
  pl: 'pl-PL',
};

const INK = '#0b1a33';
const BODY = '#1f2a3a';
const MUTED = '#5b6b82';
const RULE = '#d5dceb';
const PANEL = '#f3f6fc';
const ACCENT = '#2f5fdb';

/** The pixel forget-me-not of the brand (docs/assets/mark.svg), drawn from its paths at the given size. */
function drawMark(pdf: PDFKit.PDFDocument, x: number, y: number, size: number) {
  pdf.save();
  pdf.translate(x, y).scale(size / 24);
  pdf.roundedRect(0.5, 0.5, 23, 23, 5).fillAndStroke('#192f50', '#3b557a');
  const paths: Array<[string, string]> = [
    [
      '#6194fa',
      'M10 4h4v1h1v5h1V8h4v1h1v4h-1v1h-4v1h2v4h-1v1h-4v-1h-1v-3h-1v3h-1v1H6v-1H5v-4h2v-1H4v-1H3V9h1V8h4v2h1V5h1z',
    ],
    ['#a9c8ff', 'M10 4h4v1h-3v2H9V5h1zM4 8h4v1H5v2H3V9h1zM17 8h3v1h-3zM6 15h2v1H7v2H5v-2h1z'],
    ['#416cce', 'M14 6h1v4h-1zM19 11h2v2h-1v1h-4v-1h3zM15 18h3v1h-1v1h-4v-1h2zM9 17h2v2h-1v1H7v-1h2z'],
    ['#f3d288', 'M11 10h2v1h1v2h-1v1h-2v-1h-1v-2h1z'],
    ['#ffe5ab', 'M11 11h1v1h-1z'],
  ];
  for (const [fill, d] of paths) pdf.path(d).fill(fill);
  pdf.restore();
}

/** Draws the strokes into the box, keeping their proportions; smooth curves through the midpoints of the points. */
function drawSignature(
  pdf: PDFKit.PDFDocument,
  signature: DrawnSignature,
  box: { x: number; y: number; width: number; height: number },
) {
  const points = signature.strokes.flat();
  const minX = Math.min(...points.map(([x]) => x));
  const maxX = Math.max(...points.map(([x]) => x));
  const minY = Math.min(...points.map(([, y]) => y));
  const maxY = Math.max(...points.map(([, y]) => y));
  const width = Math.max((maxX - minX) * signature.aspect, 0.01);
  const height = Math.max(maxY - minY, 0.01);
  const scale = Math.min(box.width / width, box.height / height);
  const offsetX = box.x + (box.width - width * scale) / 2;
  const offsetY = box.y + (box.height - height * scale) / 2;
  const at = ([x, y]: [number, number]): [number, number] => [
    offsetX + (x - minX) * signature.aspect * scale,
    offsetY + (y - minY) * scale,
  ];
  pdf.save();
  pdf.lineWidth(1.4).lineCap('round').lineJoin('round').strokeColor(INK);
  for (const stroke of signature.strokes) {
    const scaled = stroke.map(at);
    if (scaled.length === 1) {
      const [x, y] = scaled[0]!;
      pdf.circle(x, y, 0.8).fill(INK);
      continue;
    }
    pdf.moveTo(...scaled[0]!);
    for (let i = 1; i < scaled.length - 1; i++) {
      const [x, y] = scaled[i]!;
      const [nx, ny] = scaled[i + 1]!;
      pdf.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    }
    pdf.lineTo(...scaled.at(-1)!);
    pdf.stroke();
  }
  pdf.restore();
}

/** One language version: letterhead, parties, sections, signature and record. Starts on a new page. */
function renderVersion(
  pdf: PDFKit.PDFDocument,
  locale: Locale,
  input: AuthorizationInput,
  first: boolean,
): PDFKit.PDFStructureElement {
  if (!first) pdf.addPage();
  const text = authorizationText(locale, input);
  const section = pdf.struct('Sect', { lang: LANGUAGE_TAG[locale] });
  pdf.addStructure(section);
  const tag = (structType: string) => ({ structParent: section, structType });
  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;

  // Letterhead: mark, brand, version on the right.
  const top = pdf.page.margins.top;
  pdf.markContent('Artifact', { type: 'Layout' });
  drawMark(pdf, left, top - 4, 26);
  pdf
    .font(BOLD)
    .fontSize(13)
    .fillColor(INK)
    .text(input.agent.brand, left + 34, top + 2, { lineBreak: false });
  pdf.font(FONT).fontSize(8).fillColor(MUTED);
  pdf.text(text.subtitle, left, top + 6, { width, align: 'right', lineBreak: false });
  pdf
    .moveTo(left, top + 32)
    .lineTo(left + width, top + 32)
    .lineWidth(0.6)
    .strokeColor(RULE)
    .stroke();
  pdf.endMarkedContent();

  pdf.x = left;
  pdf.y = top + 48;
  pdf
    .font(BOLD)
    .fontSize(22)
    .fillColor(INK)
    .text(text.title, { ...tag('H1') });
  pdf
    .moveDown(0.15)
    .font(FONT)
    .fontSize(10.5)
    .fillColor(MUTED)
    .text(text.lead, { ...tag('P') });

  // Parties side by side in a light panel.
  pdf.moveDown(1);
  const panelTop = pdf.y;
  const column = (width - 24) / 2;
  pdf.font(FONT).fontSize(9.5);
  const partyHeight = Math.max(
    ...text.parties.map(
      (party) => 16 + party.lines.reduce((sum, line) => sum + pdf.heightOfString(line, { width: column - 24 }) + 2, 0),
    ),
  );
  pdf.markContent('Artifact', { type: 'Layout' });
  pdf.roundedRect(left, panelTop, width, partyHeight + 16, 6).fill(PANEL);
  pdf.endMarkedContent();
  text.parties.forEach((party, index) => {
    const x = left + 12 + index * (column + 24);
    pdf.font(BOLD).fontSize(7.5).fillColor(ACCENT);
    pdf.text(party.label.toUpperCase(), x, panelTop + 10, { width: column - 24, characterSpacing: 0.6, ...tag('P') });
    pdf.font(FONT).fontSize(9.5).fillColor(BODY);
    for (const line of party.lines) pdf.text(line, x, pdf.y + 2, { width: column - 24, ...tag('P') });
  });
  pdf.x = left;
  pdf.y = panelTop + partyHeight + 30;

  // Numbered sections.
  text.sections.forEach((part, index) => {
    if (pdf.y > pdf.page.height - pdf.page.margins.bottom - 80) pdf.addPage();
    pdf.font(BOLD).fontSize(10.5).fillColor(INK);
    pdf.text(`${index + 1}  ${part.heading}`, left, pdf.y, { width, ...tag('H2') });
    pdf.moveDown(0.25).font(FONT).fontSize(9.5).fillColor(BODY);
    for (const paragraph of part.paragraphs) {
      pdf.text(paragraph, left, pdf.y, { width, lineGap: 2, align: 'left', ...tag('P') }).moveDown(0.35);
    }
    if (part.items?.length) {
      const list = pdf.struct('L');
      section.add(list);
      for (const [itemIndex, item] of part.items.entries()) {
        const y = pdf.y;
        pdf.markContent('Artifact', { type: 'Layout' });
        pdf.text(`${String.fromCharCode(97 + itemIndex)})`, left + 6, y, { width: 16, lineBreak: false });
        pdf.endMarkedContent();
        pdf.text(item, left + 22, y, { width: width - 22, lineGap: 2, structParent: list, structType: 'LI' });
        pdf.moveDown(0.2);
      }
      list.end();
    }
    pdf.moveDown(0.6);
  });

  // Signature box: the drawn signature on a line, the typed name and the time below it.
  const signatureHeight = 132;
  if (pdf.y > pdf.page.height - pdf.page.margins.bottom - signatureHeight - 110) pdf.addPage();
  const boxTop = pdf.y + 4;
  pdf.markContent('Artifact', { type: 'Layout' });
  pdf.roundedRect(left, boxTop, width, signatureHeight, 6).lineWidth(0.8).strokeColor(RULE).stroke();
  pdf.endMarkedContent();
  pdf.font(BOLD).fontSize(7.5).fillColor(ACCENT);
  pdf.text(text.signatureHeading.toUpperCase(), left + 14, boxTop + 12, { characterSpacing: 0.6, ...tag('H2') });
  const pad = { x: left + 14, y: boxTop + 26, width: 230, height: 62 };
  const signature = input.signature;
  if (signature?.strokes.length) {
    section.add(
      pdf.struct('Figure', { alt: `${text.signatureHeading}: ${input.signedName}` }, () =>
        drawSignature(pdf, signature, pad),
      ),
    );
  } else {
    pdf.font(FONT).fontSize(18).fillColor(INK);
    pdf.text(input.signedName, pad.x, pad.y + 26, { width: pad.width, lineBreak: false, ...tag('P') });
  }
  pdf.markContent('Artifact', { type: 'Layout' });
  pdf
    .moveTo(pad.x, pad.y + pad.height + 4)
    .lineTo(pad.x + pad.width, pad.y + pad.height + 4)
    .lineWidth(0.6)
    .strokeColor(MUTED)
    .stroke();
  pdf.endMarkedContent();
  pdf.font(FONT).fontSize(8.5).fillColor(BODY);
  const linesX = left + 270;
  pdf.y = boxTop + 30;
  for (const line of text.signatureLines) pdf.text(line, linesX, pdf.y + 2, { width: width - 284, ...tag('P') });
  pdf.font(FONT).fontSize(7.5).fillColor(MUTED);
  pdf.text(input.signedName, pad.x, pad.y + pad.height + 8, { width: pad.width, ...tag('P') });

  // Signature record.
  pdf.x = left;
  pdf.y = boxTop + signatureHeight + 14;
  pdf.font(BOLD).fontSize(7.5).fillColor(ACCENT);
  pdf.text(text.protocolHeading.toUpperCase(), left, pdf.y, { characterSpacing: 0.6, ...tag('H2') });
  pdf.moveDown(0.3);
  for (const [label, value] of text.protocol) {
    const y = pdf.y;
    pdf
      .font(BOLD)
      .fontSize(7.5)
      .fillColor(MUTED)
      .text(label, left, y, { width: 110, ...tag('P') });
    pdf
      .font(FONT)
      .fontSize(7.5)
      .fillColor(BODY)
      .text(value, left + 116, y, { width: width - 116, ...tag('P') });
    pdf.y = Math.max(pdf.y, y + 10) + 1.5;
  }
  return section;
}

/** The last page: what the document says, for recipients who read neither German nor English. */
function renderSummary(pdf: PDFKit.PDFDocument, input: AuthorizationInput) {
  pdf.addPage();
  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const section = pdf.struct('Sect');
  pdf.addStructure(section);
  pdf.font(BOLD).fontSize(14).fillColor(INK);
  pdf.text('Kurzfassung · Summary', left, pdf.page.margins.top, {
    width,
    structParent: section,
    structType: 'H1',
  });
  pdf.moveDown(0.8);
  for (const entry of recipientSummary(input)) {
    const part = pdf.struct('Sect', { lang: LANGUAGE_TAG[entry.language] });
    section.add(part);
    pdf.font(BOLD).fontSize(8).fillColor(ACCENT).text(entry.label.toUpperCase(), left, pdf.y, {
      characterSpacing: 0.6,
      structParent: part,
      structType: 'H2',
    });
    pdf.moveDown(0.2).font(FONT).fontSize(9.5).fillColor(BODY);
    pdf.text(entry.text, left, pdf.y, { width, lineGap: 2, structParent: part, structType: 'P' }).moveDown(0.9);
    part.end();
  }
  section.end();
}

/** Footer on every page: brand, document, reference and page number. Drawn last, as decoration. */
function renderFooters(pdf: PDFKit.PDFDocument, input: AuthorizationInput) {
  const range = pdf.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index++) {
    pdf.switchToPage(index);
    // Text below the bottom margin would start a new page; the footer sits there on purpose.
    const bottom = pdf.page.margins.bottom;
    pdf.page.margins.bottom = 0;
    const left = pdf.page.margins.left;
    const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
    const y = pdf.page.height - bottom + 18;
    pdf.markContent('Artifact', { type: 'Pagination' });
    pdf.font(FONT).fontSize(7).fillColor(MUTED);
    pdf.text(`${input.agent.brand} · ${input.id}`, left, y, { width, lineBreak: false });
    pdf.text(`${index + 1} / ${range.count}`, left, y, { width, align: 'right', lineBreak: false });
    pdf.endMarkedContent();
    pdf.page.margins.bottom = bottom;
  }
}

/**
 * Renders the document: the person's language first, then the other one, then a short summary in the other letter
 * languages. Tagged PDF with the language of every part and the title shown, so screen readers can read it.
 */
export function renderAuthorizationPdf(input: AuthorizationInput): Promise<Buffer> {
  const pdf = new PDFDocument({
    size: 'A4',
    margins: { top: 56, left: 56, right: 56, bottom: 64 },
    pdfVersion: '1.7',
    tagged: true,
    lang: LANGUAGE_TAG[input.locale],
    displayTitle: true,
    bufferPages: true,
    info: {
      Title: authorizationText(input.locale, input).title,
      Author: input.agent.name,
      Subject: `${input.agent.brand} · ${input.signedName}`,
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
      renderVersion(pdf, locale, input, index === 0).end();
    });
    renderSummary(pdf, input);
    renderFooters(pdf, input);
    pdf.end();
  });
}
