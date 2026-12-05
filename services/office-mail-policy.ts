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
const privateEmailSources = new Map<string, readonly string[]>([
  ['tagadamedia-fr', ['https://contest-fr.tagadamedia.com/about/rgpd', 'https://subscription-fr.tagadamedia.com/']],
  ['zecible-note-bleue-fr', ['https://mydata.zecible.fr/faq', 'https://mydata.zecible.fr/']],
]);

export const privateEmailRoute = (broker: Broker) => privateEmailSources.has(broker.id);

export function deviceEmailRoute(broker: Broker) {
  return broker.dispatch === 'assisted' && broker.route === 'email' && !!broker.email &&
    broker.identifiers.length === 1 && broker.identifiers[0] === 'advertisingId' &&
    typeof broker.advertisingIdEmailMatch === 'string' && broker.sources.includes(broker.advertisingIdEmailMatch);
}

export function officeMailRequest(broker: Broker | undefined, country: string) {
  if (!broker || broker.id === 'abis' || broker.route !== 'email' || !broker.email) return null;
  const privateSources = privateEmailSources.get(broker.id);
  if (privateSources && (
    !eu.includes(country) || !matches(broker, country) ||
    broker.dispatch !== 'assisted' || broker.category !== 'Adresshandel' ||
    broker.identifiers.length !== 1 || broker.identifiers[0] !== 'email' ||
    !headerEmail.test(broker.email) || !privateSources.every((source) => broker.sources.includes(source))
  )) return null;
  if (broker.identifiers.includes('advertisingId') && (!deviceEmailRoute(broker) || !eu.includes(country))) return null;
  if (eu.includes(country)) return gdpr;
  if (country === 'US-CA' && broker.agentEmailRegions?.includes(country)) return california;
  return null;
}

export function canAutomateOfficeMail(
  broker: Broker | undefined, country: string,
  { postalAddressEvidence, advertisingIdEvidence, acceptsServiceReply }: {
    postalAddressEvidence?: unknown;
    advertisingIdEvidence?: unknown;
    acceptsServiceReply?: unknown;
  } = {},
) {
  if (!broker?.email || !officeMailRequest(broker, country)) return false;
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
