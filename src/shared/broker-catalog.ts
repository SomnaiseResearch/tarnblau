import { z } from 'zod';

const identifier = z.enum(['name', 'email', 'workEmail', 'address', 'birthDate', 'profileUrl', 'phone', 'advertisingId']);
const source = z.url({ protocol: /^https$/ });
const text = z.string().trim().min(1);

const broker = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: text,
  category: text,
  regions: z.array(text).min(1),
  route: z.enum(['email', 'form', 'portal']),
  email: z.email().nullable(),
  url: source,
  identifiers: z.array(identifier),
  agentPolicy: text,
  dispatch: z.enum(['mandate', 'signed_mandate', 'assisted']),
  notes: text,
  sources: z.array(source).min(1),
  checkedAt: z.iso.date(),
  removalScope: z.literal('directory_listing').optional(),
  phoneEmailMatch: source.optional(),
  privateEmailMatch: z.strictObject({ rights: source, lookup: source }).optional(),
  postalEmailMatch: source.optional(),
  advertisingIdEmailMatch: source.optional(),
  advertisingIdPlatform: z.boolean().optional(),
  agentEmailRegions: z.array(text).optional(),
  requestScope: text.optional(),
  requestSubject: text.optional(),
  suppression: z.literal('preventive').optional(),
}).superRefine((entry, ctx) => {
  function invalid(field: keyof typeof entry, message: string) {
    ctx.addIssue({ code: 'custom', path: [field], message });
  }
  if (entry.route === 'email' && !entry.email) invalid('email', 'Für den E-Mail-Weg fehlt die Empfängeradresse.');
  if (entry.dispatch !== 'assisted' && (entry.route !== 'email' || !entry.identifiers.length))
    invalid('dispatch', 'Für den Versand fehlen ein E-Mail-Weg oder Angaben zur Zuordnung.');
  if (new Set(entry.identifiers).size !== entry.identifiers.length)
    invalid('identifiers', 'Eine Kennung ist doppelt eingetragen.');
  const device = entry.identifiers.includes('advertisingId');
  if (device && (entry.dispatch !== 'assisted' || entry.identifiers.length !== 1))
    invalid('identifiers', 'Ein Geräteverfahren benötigt eine gesonderte Freigabe und eine einzelne Werbe-ID.');
  if (entry.advertisingIdPlatform && !device)
    invalid('advertisingIdPlatform', 'Die Plattform ist nur bei einem Geräteverfahren zulässig.');
  if (entry.advertisingIdEmailMatch && (!device || entry.route !== 'email' || !entry.sources.includes(entry.advertisingIdEmailMatch)))
    invalid('advertisingIdEmailMatch', 'Für den Geräteabgleich fehlt ein belegter E-Mail-Weg.');
  if (entry.phoneEmailMatch && (
    entry.removalScope !== 'directory_listing' || entry.route !== 'email' || entry.dispatch !== 'assisted' ||
    entry.identifiers.length !== 2 || !entry.identifiers.includes('name') || !entry.identifiers.includes('phone') ||
    !entry.sources.includes(entry.phoneEmailMatch)
  )) invalid('phoneEmailMatch', 'Für diesen Weg sind Name, Rufnummer und ein Beleg zum öffentlichen Verzeichniseintrag erforderlich.');
  if (entry.privateEmailMatch && (
    entry.route !== 'email' || !entry.email || entry.dispatch !== 'assisted' || !entry.identifiers.includes('email') ||
    entry.identifiers.some((field) => field !== 'email' && field !== 'name') ||
    !entry.sources.includes(entry.privateEmailMatch.rights) || !entry.sources.includes(entry.privateEmailMatch.lookup)
  )) invalid('privateEmailMatch', 'Für den privaten Mailabgleich fehlen der betreute E-Mail-Weg oder die Belege zum Recht und zur Zuordnung.');
  if (entry.postalEmailMatch && (entry.route !== 'email' || !entry.identifiers.includes('address') || !entry.sources.includes(entry.postalEmailMatch)))
    invalid('postalEmailMatch', 'Für den Adressabgleich fehlt ein belegter E-Mail-Weg.');
});

export const brokerCatalog = z.array(broker).min(1).refine(
  (entries) => new Set(entries.map(({ id }) => id)).size === entries.length,
  'Anbieter-IDs müssen eindeutig sein.',
);
export type Broker = z.infer<typeof broker>;
export type IdentifierField = z.infer<typeof identifier>;
