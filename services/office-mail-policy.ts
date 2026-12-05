import { headerEmail } from './personal.ts';
import { eu, matches } from './store.ts';
import type { Broker } from './engine-types.ts';

const gdpr = {
  subject: 'Request for erasure and objection to direct marketing',
  text: 'Where applicable, please erase the corresponding personal data under Article 17 GDPR. The data subject objects to the processing of their personal data for direct marketing under Article 21 GDPR.',
};
const california = {
  subject: 'California privacy request to delete personal information',
  text: 'The California resident identified in this request asks you to delete the corresponding personal information under California Civil Code section 1798.105, as applicable.',
};
const directoryPublication = {
  subject: 'Widerspruch gegen die Veröffentlichung eines privaten Verzeichniseintrags',
  text: 'Bitte entfernen Sie einen gegebenenfalls zu dieser Rufnummer veröffentlichten privaten Eintrag aus Das Telefonbuch und Das Örtliche. Die betroffene Person widerspricht der weiteren Veröffentlichung dieses Eintrags.',
};
const directoryEmailSource = 'https://www.telefonbuch.de/Datenschutz';
type PrivateEmailMatch = NonNullable<Broker['privateEmailMatch']>;
const legacyPrivateSources = new Map<string, PrivateEmailMatch>([
  ['tagadamedia-fr', { rights: 'https://contest-fr.tagadamedia.com/about/rgpd', lookup: 'https://subscription-fr.tagadamedia.com/' }],
  ['zecible-note-bleue-fr', { rights: 'https://mydata.zecible.fr/faq', lookup: 'https://mydata.zecible.fr/' }],
]);

const privateEmailSources = (broker: Broker) => broker.privateEmailMatch ?? legacyPrivateSources.get(broker.id);
export const privateEmailRoute = (broker: Broker) => !!privateEmailSources(broker);

export function privateEmailRouteEvidence(broker: Broker) {
  const sources = privateEmailSources(broker);
  if (!sources) return null;
  const previous = legacyPrivateSources.get(broker.id);
  const complete = broker.sources.includes(sources.rights) && broker.sources.includes(sources.lookup);
  // The annotation alone does not change approvals for the two previously documented routes.
  if (complete && previous?.rights === sources.rights && previous.lookup === sources.lookup) return null;
  return [sources.rights, sources.lookup, complete];
}

export const directoryPhoneRoute = (broker: Broker) => broker.id === 'dastelefonbuch';

export function deviceEmailRoute(broker: Broker) {
  return broker.dispatch === 'assisted' && broker.route === 'email' && !!broker.email &&
    broker.identifiers.length === 1 && broker.identifiers[0] === 'advertisingId' &&
    typeof broker.advertisingIdEmailMatch === 'string' && broker.sources.includes(broker.advertisingIdEmailMatch);
}

export function officeMailRequest(broker: Broker | undefined, country: string) {
  if (!broker || broker.id === 'abis' || broker.route !== 'email' || !broker.email) return null;
  if (directoryPhoneRoute(broker)) {
    const documented = country === 'DE' && matches(broker, country) &&
      broker.dispatch === 'assisted' && broker.removalScope === 'directory_listing' &&
      broker.identifiers.length === 2 && broker.identifiers.includes('name') && broker.identifiers.includes('phone') &&
      broker.email === 'eintragsservice@dtme.de' &&
      broker.phoneEmailMatch === directoryEmailSource && broker.sources.includes(directoryEmailSource);
    return documented ? directoryPublication : null;
  }
  const privateSources = privateEmailSources(broker);
  if (privateSources && (
    !eu.includes(country) || !matches(broker, country) ||
    broker.dispatch !== 'assisted' || !broker.identifiers.includes('email') ||
    broker.identifiers.some((field) => field !== 'name' && field !== 'email') ||
    !headerEmail.test(broker.email) || !broker.sources.includes(privateSources.rights) ||
    !broker.sources.includes(privateSources.lookup)
  )) return null;
  if (broker.identifiers.includes('advertisingId') && (!deviceEmailRoute(broker) || !eu.includes(country))) return null;
  if (eu.includes(country)) return gdpr;
  if (country === 'US-CA' && broker.agentEmailRegions?.includes(country)) return california;
  return null;
}

export function canAutomateOfficeMail(
  broker: Broker | undefined, country: string,
  { postalAddressEvidence, advertisingIdEvidence, phoneEmailEvidence, acceptsServiceReply }: {
    postalAddressEvidence?: unknown;
    advertisingIdEvidence?: unknown;
    phoneEmailEvidence?: unknown;
    acceptsServiceReply?: unknown;
  } = {},
) {
  if (!broker?.email || !officeMailRequest(broker, country)) return false;
  if (directoryPhoneRoute(broker))
    return typeof phoneEmailEvidence === 'string' && phoneEmailEvidence === broker.phoneEmailMatch &&
      acceptsServiceReply === true && postalAddressEvidence === undefined && advertisingIdEvidence === undefined;
  if (phoneEmailEvidence !== undefined) return false;
  if (privateEmailRoute(broker))
    return acceptsServiceReply === true && postalAddressEvidence === undefined && advertisingIdEvidence === undefined;
  if (advertisingIdEvidence !== undefined)
    return postalAddressEvidence === undefined && eu.includes(country) && matches(broker, country) &&
      deviceEmailRoute(broker) && headerEmail.test(broker.email) && advertisingIdEvidence === broker.advertisingIdEmailMatch;
  if (postalAddressEvidence !== undefined)
    return eu.includes(country) && matches(broker, country) &&
      broker.dispatch === 'assisted' && broker.category === 'Adresshandel' && headerEmail.test(broker.email) &&
      broker.identifiers.length === 2 && broker.identifiers.includes('name') && broker.identifiers.includes('address') &&
      typeof postalAddressEvidence === 'string' && broker.postalEmailMatch === postalAddressEvidence &&
      broker.sources?.includes(postalAddressEvidence);
  return broker.identifiers.some((field) => ['email', 'workEmail'].includes(field)) &&
    broker.identifiers.every((field) => ['name', 'email', 'workEmail'].includes(field));
}
