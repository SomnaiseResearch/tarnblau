import { z } from 'zod';
import type { Broker, Profile } from './engine-types.ts';
import { readFileSync } from 'node:fs';
import { brokerById, db, digest, eu, matches } from './store.ts';

const routeSchema = z.object({
  language: z.enum(['de', 'en', 'fr', 'nl']),
  identifiers: z.array(z.enum(['name', 'email', 'workEmail'])).min(1),
  source: z.url(),
});
type PersonalRoute = z.infer<typeof routeSchema>;
export const personalRoutes = Object.freeze(z.record(z.string(), routeSchema)
  .parse(JSON.parse(readFileSync(new URL('../data/personal-routes.json', import.meta.url), 'utf8'))));
export const headerEmail = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

export function personalRoute(broker: Broker, profile: Profile) {
  const route = Object.hasOwn(personalRoutes, broker.id) ? personalRoutes[broker.id] : null;
  if (
    !route ||
    !eu.includes(profile.country) ||
    !matches(broker, profile.country) ||
    !broker.email || !headerEmail.test(broker.email) ||
    !headerEmail.test(profile.email) ||
    (route.identifiers.includes('workEmail') && !profile.workEmail)
  )
    return null;
  return route;
}
const fingerprint = (broker: Broker, route: PersonalRoute) => digest(JSON.stringify([broker.email, broker.regions, route]));
export function savePersonalSelection(space: string, profile: Profile, brokers: Broker[]) {
  const add = db.prepare('INSERT INTO personal_routes(space,broker,fingerprint) VALUES(?,?,?)');
  let automatic = 0;
  for (const broker of brokers) {
    const route = personalRoute(broker, profile);
    if (!route) continue;
    add.run(space, broker.id, fingerprint(broker, route));
    automatic++;
  }
  return automatic > 0;
}
export function authorizedPersonalRoute(space: string, profile: Profile, brokerId: string) {
  const broker = brokerById.get(brokerId);
  if (!broker?.email) return null;
  const route = personalRoute(broker, profile);
  if (!route) return null;
  const approved = db
    .prepare('SELECT fingerprint FROM personal_routes WHERE space=? AND broker=?')
    .get(space, brokerId);
  return approved?.fingerprint === fingerprint(broker, route) ? { broker, route } : null;
}

const messages = {
  de: {
    subject: 'Löschantrag und Widerspruch gegen Direktwerbung',
    greeting: 'Guten Tag,',
    origin:
      'Ich stelle diese Anfrage zu meinen eigenen personenbezogenen Daten. Sie wird mit meiner Freigabe über mein Postfach versendet.',
    request:
      'Bitte löschen Sie die dieser E-Mail-Adresse eindeutig zugeordneten Daten, soweit Artikel 17 DSGVO Anwendung findet. Der Verarbeitung meiner personenbezogenen Daten für Direktwerbung widerspreche ich nach Artikel 21 DSGVO.',
    reply: 'Bitte bestätigen Sie den Ausgang oder nennen Sie die notwendigen weiteren Schritte.',
    follow: 'Bitte teilen Sie mir den Stand meiner bestehenden Datenschutzanfrage mit.',
    label: 'Name',
  },
  en: {
    subject: 'Erasure request and objection to direct marketing',
    greeting: 'Dear Privacy Team,',
    origin: 'This request concerns my own personal data. It is sent from my mailbox with my authorization.',
    request:
      'Please erase personal data reliably associated with this email address where Article 17 GDPR applies. I object to the processing of my personal data for direct marketing under Article 21 GDPR.',
    reply: 'Please confirm the outcome or advise on the verification needed.',
    follow: 'Please let me know the status of my existing privacy request.',
    label: 'Name',
  },
  fr: {
    subject: 'Demande d’effacement et opposition à la prospection',
    greeting: 'Bonjour,',
    origin:
      'Cette demande concerne mes propres données personnelles. Elle est envoyée depuis ma boîte de messagerie avec mon autorisation.',
    request:
      'Je demande l’effacement des données rattachées à cette adresse électronique, dans les conditions de l’article 17 du RGPD. Conformément à l’article 21 du RGPD, je m’oppose au traitement de mes données à des fins de prospection.',
    reply: 'Veuillez me confirmer la suite donnée à ma demande ou préciser les vérifications nécessaires.',
    follow: 'Je vous remercie de m’indiquer l’état de ma demande de protection des données.',
    label: 'Nom',
  },
  nl: {
    subject: 'Verzoek om gegevenswissing en bezwaar tegen direct marketing',
    greeting: 'Geachte privacyafdeling,',
    origin:
      'Dit verzoek betreft mijn eigen persoonsgegevens en wordt met mijn toestemming vanuit mijn mailbox verstuurd.',
    request:
      'Ik verzoek u de persoonsgegevens die aantoonbaar bij dit e-mailadres horen te wissen waar artikel 17 AVG van toepassing is. Op grond van artikel 21 AVG maak ik bezwaar tegen verwerking van mijn persoonsgegevens voor direct marketing.',
    reply: 'Wilt u de uitkomst of benodigde aanvullende verificatie laten weten?',
    follow: 'Wilt u mij informeren over de status van mijn eerdere privacyverzoek?',
    label: 'Naam',
  },
};
export function personalMessage(approved: NonNullable<ReturnType<typeof authorizedPersonalRoute>>, profile: Profile, caseId: string, initialJob?: string) {
  const { broker, route } = approved;
  const language = messages[route.language];
  const subject = language.subject + ' [' + caseId + ']';
  const lines = initialJob
    ? [language.greeting, '', language.follow]
    : [
        language.greeting,
        '',
        language.origin,
        language.request,
        language.reply,
        '',
        ...(route.identifiers.includes('name') ? [language.label + ': ' + profile.name] : []),
      ];
  return { to: broker.email, subject: initialJob ? 'Re: ' + subject : subject, text: lines.join('\n') };
}
