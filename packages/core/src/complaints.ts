import { type Country, slugify } from '@tarnblau/catalog';
import { formatDate } from './letters/gdpr.ts';
import type { Jurisdiction } from './planning.ts';

export interface SupervisoryAuthority {
  name: string;
  country: string;
  portalUrl: string;
  legalBasis: { de: string; en: string };
}

export interface ComplaintInput {
  locale: 'de' | 'en';
  country: Country;
  california: boolean;
  jurisdiction: Jurisdiction;
  outcome: 'unresponsive' | 'rejected';
  reference: string;
  subjectName: string;
  subjectEmail: string;
  brokerName: string;
  brokerLegalName?: string | null;
  brokerWebsite: string;
  brokerEmail?: string | null;
  brokerPostal?: string | null;
  sentAt: Date | null;
  reminderAt?: Date | null;
  rejectedAt?: Date | null;
  brand: string;
  /**
   * The person filed the request with the controller themselves (its form, a letter): no reference of ours, no signed
   * confirmation, and we do not know whether it carried the objection to direct marketing.
   */
  filedByPerson?: boolean;
}

export interface ComplaintDraft {
  subject: string;
  text: string;
  authority: SupervisoryAuthority;
  filename: string;
}

const GDPR_BASIS = { de: 'Art. 77 DSGVO', en: 'Article 77 GDPR' };

const AUTHORITIES: Partial<Record<Country, SupervisoryAuthority>> = {
  DE: {
    name: 'Zuständige Landesdatenschutzbehörde (Übersicht beim BfDI)',
    country: 'DE',
    portalUrl: 'https://www.bfdi.bund.de/DE/Service/Anschriften/Laender/Laender-node.html',
    legalBasis: GDPR_BASIS,
  },
  AT: {
    name: 'Österreichische Datenschutzbehörde (DSB)',
    country: 'AT',
    portalUrl: 'https://www.dsb.gv.at/buergerservice/beschwerde',
    legalBasis: GDPR_BASIS,
  },
  CH: {
    name: 'Eidgenössischer Datenschutz- und Öffentlichkeitsbeauftragter (EDÖB)',
    country: 'CH',
    portalUrl: 'https://www.edoeb.admin.ch/de/kontakt',
    legalBasis: { de: 'Art. 49 DSG', en: 'Article 49 Swiss FADP' },
  },
  GB: {
    name: "Information Commissioner's Office (ICO)",
    country: 'GB',
    portalUrl: 'https://ico.org.uk/make-a-complaint/data-protection-complaints/',
    legalBasis: { de: 'Section 165 Data Protection Act 2018', en: 'Section 165 of the Data Protection Act 2018' },
  },
  FR: {
    name: "Commission Nationale de l'Informatique et des Libertés (CNIL)",
    country: 'FR',
    portalUrl: 'https://www.cnil.fr/fr/plaintes',
    legalBasis: GDPR_BASIS,
  },
  ES: {
    name: 'Agencia Española de Protección de Datos (AEPD)',
    country: 'ES',
    portalUrl: 'https://sedeagpd.gob.es/sede-electronica-web/vistas/formNuevaReclamacion/reclamacion.jsf',
    legalBasis: GDPR_BASIS,
  },
  IT: {
    name: 'Garante per la protezione dei dati personali',
    country: 'IT',
    portalUrl: 'https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/4535524',
    legalBasis: GDPR_BASIS,
  },
  NL: {
    name: 'Autoriteit Persoonsgegevens (AP)',
    country: 'NL',
    portalUrl: 'https://www.autoriteitpersoonsgegevens.nl/een-tip-of-klacht-indienen-bij-de-ap',
    legalBasis: GDPR_BASIS,
  },
  PL: {
    name: 'Urząd Ochrony Danych Osobowych (UODO)',
    country: 'PL',
    portalUrl: 'https://uodo.gov.pl/pl/83/155',
    legalBasis: GDPR_BASIS,
  },
  BE: {
    name: 'Gegevensbeschermingsautoriteit / Autorité de protection des données',
    country: 'BE',
    portalUrl: 'https://www.gegevensbeschermingsautoriteit.be/burger/acties/klacht-indienen',
    legalBasis: GDPR_BASIS,
  },
  SE: {
    name: 'Integritetsskyddsmyndigheten (IMY)',
    country: 'SE',
    portalUrl: 'https://www.imy.se/privatperson/utfora-arenden/lamna-ett-klagomal/',
    legalBasis: GDPR_BASIS,
  },
  DK: {
    name: 'Datatilsynet',
    country: 'DK',
    portalUrl: 'https://www.datatilsynet.dk/borger/klage',
    legalBasis: GDPR_BASIS,
  },
  FI: {
    name: 'Tietosuojavaltuutetun toimisto',
    country: 'FI',
    portalUrl: 'https://tietosuoja.fi/en/notification-to-the-data-protection-ombudsman',
    legalBasis: GDPR_BASIS,
  },
  NO: {
    name: 'Datatilsynet',
    country: 'NO',
    portalUrl:
      'https://www.datatilsynet.no/en/about-us/contact-us/how-to-complain-to-the-norwegian-data-protection-authority/',
    legalBasis: GDPR_BASIS,
  },
  IE: {
    name: 'Data Protection Commission (DPC)',
    country: 'IE',
    portalUrl: 'https://forms.dataprotection.ie/contact',
    legalBasis: GDPR_BASIS,
  },
  PT: {
    name: 'Comissão Nacional de Proteção de Dados (CNPD)',
    country: 'PT',
    portalUrl: 'https://www.cnpd.pt/cidadaos/participacoes/',
    legalBasis: GDPR_BASIS,
  },
  CZ: {
    name: 'Úřad pro ochranu osobních údajů (ÚOOÚ)',
    country: 'CZ',
    portalUrl: 'https://uoou.gov.cz/podani',
    legalBasis: GDPR_BASIS,
  },
  CA: {
    name: 'Office of the Privacy Commissioner of Canada (OPC)',
    country: 'CA',
    portalUrl: 'https://www.priv.gc.ca/en/report-a-concern/',
    legalBasis: { de: 'PIPEDA', en: 'PIPEDA' },
  },
};

const CALIFORNIA_AUTHORITY: SupervisoryAuthority = {
  name: 'California Privacy Protection Agency (CPPA)',
  country: 'US-CA',
  portalUrl: 'https://cppa.ca.gov/webapplications/complaint',
  legalBasis: { de: 'Cal. Civ. Code § 1798.199.45 (CCPA)', en: 'Cal. Civ. Code § 1798.199.45 (CCPA)' },
};

const US_AUTHORITY: SupervisoryAuthority = {
  name: 'Federal Trade Commission (FTC)',
  country: 'US',
  portalUrl: 'https://reportfraud.ftc.gov/',
  legalBasis: { de: 'FTC Act Section 5', en: 'FTC Act Section 5' },
};

const EDPB_FALLBACK: SupervisoryAuthority = {
  name: 'European Data Protection Board (EDPB) member authorities',
  country: 'EU',
  portalUrl: 'https://www.edpb.europa.eu/about-edpb/about-edpb/members_en',
  legalBasis: GDPR_BASIS,
};

/** Returns the competent data protection supervisory authority and official complaint portal for a resident. */
export function supervisoryAuthorityFor(
  country: Country,
  options: { california?: boolean } = {},
): SupervisoryAuthority {
  if (country === 'US') return options.california ? CALIFORNIA_AUTHORITY : US_AUTHORITY;
  return AUTHORITIES[country] ?? { ...EDPB_FALLBACK, country };
}

function lawReference(jurisdiction: Jurisdiction, locale: 'de' | 'en'): string {
  switch (jurisdiction) {
    case 'gdpr':
      return locale === 'de' ? 'Art. 17 und Art. 21 DSGVO' : 'Articles 17 and 21 GDPR';
    case 'uk-gdpr':
      return locale === 'de' ? 'Art. 17 und Art. 21 UK GDPR' : 'Articles 17 and 21 UK GDPR';
    case 'ch-fadp':
      return locale === 'de'
        ? 'Art. 30 Abs. 2 Bst. b und Art. 32 Abs. 2 Bst. c DSG'
        : 'Art. 30(2)(b) and Art. 32(2)(c) FADP';
    case 'ccpa':
      return 'Cal. Civ. Code §§ 1798.105 and 1798.120 (CCPA)';
    case 'generic':
      return locale === 'de' ? 'geltendem Datenschutzrecht' : 'applicable data protection law';
  }
}

/**
 * Generates a ready-to-submit supervisory authority complaint draft for a broker that ignored the statutory deadline
 * and reminder (`unresponsive`) or refused erasure (`rejected`), in German or English.
 */
export function composeComplaintDraft(input: ComplaintInput): ComplaintDraft {
  const authority = supervisoryAuthorityFor(input.country, { california: input.california });
  const dateLocale = input.locale === 'de' ? 'de-DE' : 'en-GB';
  const sent = input.sentAt ? formatDate(input.sentAt, dateLocale) : null;
  const reminder = input.reminderAt ? formatDate(input.reminderAt, dateLocale) : null;
  const rejected = input.rejectedAt ? formatDate(input.rejectedAt, dateLocale) : null;
  const respondent = input.brokerLegalName ? `${input.brokerLegalName} (${input.brokerName})` : input.brokerName;
  const law = lawReference(input.jurisdiction, input.locale);
  const slug = slugify(input.brokerName) || 'broker';
  const filename = `${input.locale === 'de' ? 'beschwerde' : 'complaint'}-${slug}-${input.reference.toLowerCase()}.txt`;
  const own = Boolean(input.filedByPerson);
  const ref = own ? '' : ` (${input.reference})`;

  if (input.locale === 'de') {
    const basis = authority.legalBasis.de;
    const subject =
      input.outcome === 'unresponsive'
        ? `Beschwerde nach ${basis} wegen unbeantwortetem Löschantrag gegen ${input.brokerName}${ref}`
        : `Beschwerde nach ${basis} wegen abgelehntem Löschantrag gegen ${input.brokerName}${ref}`;
    const brokerLines = [
      `Verantwortlicher: ${respondent}`,
      `Website: ${input.brokerWebsite}`,
      ...(input.brokerEmail ? [`Datenschutz-E-Mail: ${input.brokerEmail}`] : []),
      ...(input.brokerPostal ? [`Anschrift: ${input.brokerPostal}`] : []),
    ];
    const timeline = [
      own
        ? `1. ${sent ? `Am ${sent} habe ich` : 'Ich habe'} beim Verantwortlichen selbst die Löschung meiner personenbezogenen Daten beantragt.`
        : sent
          ? `1. Am ${sent} habe ich über ${input.brand} (mit von mir unterschriebener Bestätigung im Anhang) einen Antrag auf Löschung meiner personenbezogenen Daten sowie einen Werbewiderspruch nach ${law} gestellt (Referenz: ${input.reference}).`
          : `1. Ich habe über ${input.brand} (mit von mir unterschriebener Bestätigung im Anhang) einen Antrag auf Löschung meiner personenbezogenen Daten sowie einen Werbewiderspruch nach ${law} gestellt (Referenz: ${input.reference}).`,
      ...(reminder
        ? [
            `2. Nach Ablauf der gesetzlichen Antwortfrist habe ich am ${reminder} eine schriftliche Erinnerung mit einer Nachfrist von 14 Tagen übermittelt.`,
          ]
        : []),
      input.outcome === 'unresponsive'
        ? `${reminder ? '3.' : '2.'} Bis heute habe ich weder eine abschließende Antwort noch eine begründete Fristverlängerung oder eine Mitteilung über Gründe für ein Nichttätigwerden erhalten.`
        : `${reminder ? '3.' : '2.'} ${rejected ? `Am ${rejected} hat der Verantwortliche` : 'Der Verantwortliche hat'} meinen Löschantrag abgelehnt, ohne dass aus meiner Sicht ein tragfähiger gesetzlicher Ausnahmegrund vorliegt.`,
    ];
    const text = [
      `An: ${authority.name}`,
      `Online-Portal: ${authority.portalUrl}`,
      '',
      `Betreff: ${subject}`,
      '',
      'Sehr geehrte Damen und Herren,',
      '',
      `hiermit reiche ich gemäß ${basis} Beschwerde gegen den nachfolgend genannten Verantwortlichen ein:`,
      '',
      ...brokerLines,
      '',
      'Sachverhalt:',
      '',
      ...timeline,
      '',
      own
        ? 'Ich bitte Sie, den Vorgang aufsichtsrechtlich zu prüfen und gegenüber dem Verantwortlichen auf die unverzügliche Löschung meiner personenbezogenen Daten hinzuwirken. Nachweise über meinen Antrag stelle ich auf Anfrage gerne zur Verfügung.'
        : 'Ich bitte Sie, den Vorgang aufsichtsrechtlich zu prüfen und gegenüber dem Verantwortlichen auf die unverzügliche Löschung meiner personenbezogenen Daten sowie die Beachtung meines Werbewiderspruchs hinzuwirken. Den vollständigen E-Mail-Verlauf inklusive meiner unterschriebenen Bestätigung stelle ich auf Anfrage gerne zur Verfügung.',
      '',
      'Mit freundlichen Grüßen',
      '',
      input.subjectName,
      input.subjectEmail,
    ].join('\n');
    return { subject, text: `${text}\n`, authority, filename };
  }

  const basis = authority.legalBasis.en;
  const subject =
    input.outcome === 'unresponsive'
      ? `Complaint under ${basis} regarding unanswered erasure request to ${input.brokerName}${ref}`
      : `Complaint under ${basis} regarding refused erasure request to ${input.brokerName}${ref}`;
  const brokerLines = [
    `Controller: ${respondent}`,
    `Website: ${input.brokerWebsite}`,
    ...(input.brokerEmail ? [`Privacy e-mail: ${input.brokerEmail}`] : []),
    ...(input.brokerPostal ? [`Postal address: ${input.brokerPostal}`] : []),
  ];
  const timeline = [
    own
      ? `1. ${sent ? `On ${sent}, I` : 'I'} asked the controller directly to erase my personal data.`
      : sent
        ? `1. On ${sent}, I submitted an erasure request and marketing objection under ${law} through ${input.brand}, accompanied by my signed confirmation (reference: ${input.reference}).`
        : `1. I submitted an erasure request and marketing objection under ${law} through ${input.brand}, accompanied by my signed confirmation (reference: ${input.reference}).`,
    ...(reminder
      ? [
          `2. After the statutory response period expired, I sent a written reminder on ${reminder} allowing a further 14 days to comply.`,
        ]
      : []),
    input.outcome === 'unresponsive'
      ? `${reminder ? '3.' : '2.'} To date, I have received neither a final answer nor a reasoned notice of extension or refusal.`
      : `${reminder ? '3.' : '2.'} ${rejected ? `On ${rejected}, the controller` : 'The controller'} refused my erasure request without a valid statutory exception in my view.`,
  ];
  const text = [
    `To: ${authority.name}`,
    `Complaint portal: ${authority.portalUrl}`,
    '',
    `Subject: ${subject}`,
    '',
    'Dear Sir or Madam,',
    '',
    `I hereby lodge a complaint under ${basis} against the controller named below:`,
    '',
    ...brokerLines,
    '',
    'Facts:',
    '',
    ...timeline,
    '',
    own
      ? 'I kindly ask you to investigate this matter and require the controller to erase my personal data without undue delay. I can provide evidence of my request if needed.'
      : 'I kindly ask you to investigate this matter and require the controller to erase my personal data without undue delay and honour my objection to direct marketing. I can provide the full correspondence history and my signed confirmation on request.',
    '',
    'Yours faithfully,',
    '',
    input.subjectName,
    input.subjectEmail,
  ].join('\n');
  return { subject, text: `${text}\n`, authority, filename };
}
