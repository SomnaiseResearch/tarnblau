import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { SQLOutputValue } from 'node:sqlite';
import PDFDocument from 'pdfkit';
import { brokerById, db, digest, eu, seal, unseal } from './store.ts';
import type { Broker, DeliveryMode, MailDocument, Profile } from './engine-types.ts';
import type { PilotScope } from './pilot-types.ts';

const font = fileURLToPath(new URL('../data/fonts/NotoSans-Regular.ttf', import.meta.url));
const version = 2;
const continuingVersion = 3;
const recipientVersion = 4;
const continuingRecipientVersion = 5;
const directoryVersions = { 2: 6, 3: 7, 4: 8, 5: 9 } as const;
const directoryScope = 'Für die von mir einzeln ausgewählten öffentlichen Telefonverzeichnisse darf der Dienst in meinem Namen der Veröffentlichung meines Eintrags widersprechen und seine Entfernung beantragen. Dafür darf er meinen Namen, die jeweils betroffene von mir angegebene Rufnummer und diese Vollmacht übermitteln.';
const directoryTranslation = 'For the public telephone directories I have individually selected, the service may object to publication of my listing and request its removal on my behalf. It may send my name, the relevant telephone number I have provided and this authorisation for that purpose.';
const localAgent = 'Vergissmich (Testbetrieb)';

interface AuthorizationTerms {
  version: typeof version | typeof continuingVersion | typeof recipientVersion | typeof continuingRecipientVersion | (typeof directoryVersions)[keyof typeof directoryVersions];
  agent: string;
  paragraphs: string[];
}

interface AuthorizationDraft extends AuthorizationTerms {
  name: string;
  id: string;
  signedAt: Date;
  brokers: string[];
  directoryBrokers?: string[];
  coverageCountry?: string;
  recipientTrackingCountry?: string;
}

interface AuthorizationRecord extends Omit<AuthorizationDraft, 'signedAt' | 'version'> {
  version: 1 | AuthorizationTerms['version'];
  signedAt: string;
  pdf: string;
  sha256: string;
}

export function isAuthorizationPdf(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 699052 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
    return false;
  const bytes = Buffer.from(value, 'base64');
  return bytes.length <= 524288 && bytes.subarray(0, 5).equals(Buffer.from('%PDF-'));
}
const statement = (agent: string) => [
  'Ich bevollmächtige ' + agent + ', mich gegenüber den Anbietern aus meinem Schutzprofil zu vertreten.',
  'Der Dienst darf in meinem Namen die Löschung meiner personenbezogenen Daten und den Widerspruch gegen Direktwerbung geltend machen (Art. 17 und 21 DSGVO, soweit anwendbar), Anfragen wiederholen, nachfassen und Antworten entgegennehmen.',
  'Der Dienst darf dazu die jeweils erforderlichen Angaben und diese Vollmacht übermitteln. Er darf seine Versandfreigaben für dieselben Anbieter erneuern. Ich kann diese Vollmacht im Profil jederzeit widerrufen.',
];
const translation = (agent: string) => [
  'I authorise ' + agent + ' to represent me before the providers selected in my privacy profile.',
  'The service may exercise my right to erasure and my objection to direct marketing (Articles 17 and 21 GDPR as applicable), repeat requests, follow up and receive replies on my behalf.',
  'The service may provide the necessary information and this authorisation for those purposes. It may renew its permissions to contact the same providers. I may withdraw this authorisation at any time.',
];
const continuingScope = [
  'Die Vollmacht gilt auch für künftig freigegebene Anbieter beruflicher Kontaktdaten und Adresshändler, die für meinen bei der Unterschrift angegebenen EU-Wohnsitz zuständig sind und diese Vollmacht für Anfragen per E-Mail annehmen.',
  'Für diese Anbieter darf der Dienst nur meinen Namen, meine bestätigte E-Mail-Adresse und diese Vollmacht verwenden, soweit sie zur Zuordnung erforderlich sind. Abgewählte Anbieter bleiben ausgenommen. Ich kann die Aufnahme weiterer Anbieter jederzeit ausschalten.',
];
const continuingTranslation = [
  'This authorisation also covers future business contact data providers and address brokers approved for the EU country I specified when signing, provided they accept this authorisation by email.',
  'For those providers, the service may use only my name, my verified email address and this authorisation as needed to identify the relevant record. Providers I excluded remain outside the scope. I may turn off the addition of further providers at any time.',
];
const recipientScope = 'Ich bevollmächtige den Dienst außerdem, bei Löschanfragen nach Artikel 19 DSGVO Auskunft darüber einzuholen, an welche Empfänger meine Daten weitergegeben wurden und welche Empfänger über die Löschung unterrichtet wurden.';
const recipientTranslation = 'I also authorise the service, in connection with my erasure requests, to ask under Article 19 GDPR which recipients were given my personal data and which recipients were notified of the erasure.';

export function authorizationTerms(mode: DeliveryMode, continuing = false, recipientTracking = false, directory = false): AuthorizationTerms | null {
  const configured = process.env.PRIVACY_MANDATE_AGENT?.trim().normalize('NFC');
  const agent =
    configured && configured.length <= 160 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(configured)
      ? configured
      : mode === 'live'
        ? null
        : localAgent;
  if (!agent) return null;
  if (mode !== 'live') return { version, agent, paragraphs: statement(agent) };
  const generalVersion = recipientTracking ? (continuing ? continuingRecipientVersion : recipientVersion)
    : (continuing ? continuingVersion : version);
  return {
    version: directory ? directoryVersions[generalVersion] : generalVersion,
    agent,
    paragraphs: [
      ...statement(agent),
      ...(directory ? [directoryScope] : []),
      ...(continuing ? continuingScope : []),
      ...(recipientTracking ? [recipientScope] : []),
    ],
  };
}

function documentFor(record: AuthorizationDraft) {
  const pdf = new PDFDocument({
    size: 'A4',
    margins: { top: 56, left: 58, right: 58, bottom: 56 },
    info: { Title: 'Vollmacht / Letter of authorisation', CreationDate: new Date(record.signedAt.getTime()) },
  });
  const chunks: Uint8Array[] = [];
  return new Promise<string>((resolve, reject) => {
    pdf.on('data', (chunk: Uint8Array) => chunks.push(chunk));
    pdf.on('error', reject);
    pdf.on('end', () => resolve(Buffer.concat(chunks).toString('base64')));
    const section = (title: string, paragraphs: readonly string[]) => {
      pdf.fontSize(11).fillColor('#153a66').text(title).moveDown(0.35);
      pdf.fontSize(10).fillColor('#263345');
      for (const paragraph of paragraphs) pdf.text(paragraph, { lineGap: 2 }).moveDown(0.4);
      pdf.moveDown(0.55);
    };
    const country = record.coverageCountry ?? record.recipientTrackingCountry;
    const time = record.signedAt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const deferred = !!record.coverageCountry && record.brokers.length === 0;
    for (const language of ['de', 'en'] as const) {
      const german = language === 'de';
      if (!german) pdf.addPage();
      pdf.font(font).fontSize(23).fillColor('#102641')
        .text(german ? 'Vollmacht' : 'Letter of authorisation').moveDown(0.18);
      pdf.fontSize(11).fillColor('#506782')
        .text(german ? 'Schutzauftrag  /  Deutsch' : 'Privacy request  /  English').moveDown(1.6);
      section(german ? 'Vertretungsauftrag' : 'Scope of representation', german ? record.paragraphs : [
        ...translation(record.agent),
        ...(record.directoryBrokers?.length ? [directoryTranslation] : []),
        ...(record.coverageCountry ? continuingTranslation : []),
        ...(record.recipientTrackingCountry ? [recipientTranslation] : []),
      ]);
      if (deferred) {
        section(german ? 'Anbieter bei Unterzeichnung' : 'Providers at signing', [german
          ? 'Bei Unterzeichnung war kein Anbieter ausgewählt. Es gilt der oben beschriebene Umfang für künftig freigegebene Anbieter.'
          : 'At signing, no provider was selected. Future providers are covered within the scope described above.']);
      }
      section(german ? 'Elektronische Unterschrift' : 'Electronic signature', [
        record.name,
        ...(country ? [(german ? 'EU-Wohnsitz  ' : 'EU country of residence  ') + country] : []),
        time,
        (german ? 'Referenz  ' : 'Reference  ') + record.id,
      ]);
    }
    pdf.end();
  });
}

export async function makeAuthorization(
  profile: Pick<Profile, 'name' | 'country'>,
  mode: DeliveryMode,
  accepted: unknown,
  brokers: readonly (Pick<Broker, 'id'> | Readonly<Record<string, SQLOutputValue>>)[],
  continuing = false,
  recipientTracking = false,
): Promise<AuthorizationRecord> {
  const selectedIds = brokers.map(({ id }) => {
    if (typeof id !== 'string' || !id)
      throw Object.assign(new Error('Ein Anbieter der Vollmacht fehlt.'), { status: 409 });
    return id;
  }).sort();
  const directoryBrokers = mode === 'live' ? selectedIds.filter(id => brokerById.get(id)?.removalScope === 'directory_listing') : [];
  const terms = authorizationTerms(mode, continuing, recipientTracking, directoryBrokers.length > 0);
  if (!terms)
    throw Object.assign(
      new Error('Versand durch den Dienst ist erst nach Einrichtung der Vollmacht möglich.'),
      { status: 409 },
    );
  const signature = accepted && typeof accepted === 'object' ? accepted : {};
  const name = 'name' in signature && typeof signature.name === 'string' ? signature.name.trim().normalize('NFC') : '';
  if (
    ((continuing || recipientTracking) && (mode !== 'live' || !eu.includes(profile.country))) ||
    !('version' in signature) || signature.version !== terms.version ||
    !('agent' in signature) || signature.agent !== terms.agent ||
    !name ||
    name !== profile.name.normalize('NFC') ||
    /[\p{C}\p{Zl}\p{Zp}]/u.test(name)
  )
    throw Object.assign(new Error('Bitte unterschreibe die Vollmacht mit deinem vollständigen Namen.'), {
      status: 400,
    });
  const record: AuthorizationDraft = {
    ...terms,
    name,
    id: randomUUID(),
    signedAt: new Date(),
    brokers: selectedIds,
    ...(directoryBrokers.length ? { directoryBrokers } : {}),
    ...(continuing ? { coverageCountry: profile.country } : {}),
    ...(recipientTracking ? { recipientTrackingCountry: profile.country } : {}),
  };
  const pdf = await documentFor(record);
  return {
    ...record,
    signedAt: record.signedAt.toISOString(),
    pdf,
    sha256: digest(Buffer.from(pdf, 'base64')),
  };
}

export function saveAuthorization(space: string, record: AuthorizationRecord) {
  db.prepare('INSERT INTO authorizations(space,signed_at,document,revision) VALUES(?,?,?,?)').run(
    space,
    record.signedAt,
    seal(record),
    record.version,
  );
  if (record.recipientTrackingCountry)
    db.prepare('INSERT INTO recipient_tracking(space,authorization_id,enabled) VALUES(?,?,1)').run(space, record.id);
}

export function storedAuthorization(space: string) {
  const sealed = db.prepare('SELECT document FROM authorizations WHERE space=?').get(space)?.document;
  return typeof sealed === 'string' ? unseal<AuthorizationRecord>(sealed) : null;
}

function directoryAuthorized(record: AuthorizationRecord | null, broker: string) {
  return !!record && Object.values<number>(directoryVersions).includes(record.version) &&
    record.brokers.includes(broker) && record.directoryBrokers?.includes(broker) === true;
}

export function hasDirectoryMandate(space: string, broker: string) {
  return directoryAuthorized(storedAuthorization(space), broker);
}

export function authorizationAttachment(space: string, broker: string): MailDocument | null {
  const record = storedAuthorization(space);
  if (!record || (brokerById.get(broker)?.removalScope === 'directory_listing' && !directoryAuthorized(record, broker))) return null;
  if (!record.brokers.includes(broker)) {
    if (![continuingVersion, continuingRecipientVersion, directoryVersions[3], directoryVersions[5]].includes(record.version) || !record.coverageCountry)
      return null;
    const sealed = db.prepare(`
      SELECT p.scope FROM pilot_scopes p JOIN automatic_coverage a ON p.space=a.space WHERE p.space=?
    `).get(space)?.scope;
    const scope = typeof sealed === 'string' ? unseal<PilotScope>(sealed) : null;
    if (
      !scope?.automatic || scope.country !== record.coverageCountry || scope.agent !== record.agent ||
      scope.coverage?.authorization !== record.id ||
      !scope.routes.some((route) => route.id === broker && route.coveredBy === record.id)
    ) return null;
  }
  return { filename: 'Vollmacht.pdf', content: record.pdf };
}
