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

export function officeMailRequest(broker: Broker | undefined, country: string) {
  if (!broker || broker.id === 'abis' || broker.route !== 'email' || !broker.email) return null;
  if (eu.includes(country)) return gdpr;
  if (country === 'US-CA' && broker.agentEmailRegions?.includes(country)) return california;
  return null;
}

export function canAutomateOfficeMail(broker: Broker | undefined, country: string, postalAddressEvidence?: unknown) {
  if (!broker?.email || !officeMailRequest(broker, country)) return false;
  if (postalAddressEvidence !== undefined)
    return eu.includes(country) && matches(broker, country) &&
      broker.dispatch === 'assisted' && broker.category === 'Adresshandel' && headerEmail.test(broker.email) &&
      broker.identifiers.length === 2 && broker.identifiers.includes('name') && broker.identifiers.includes('address') &&
      typeof postalAddressEvidence === 'string' && broker.postalEmailMatch === postalAddressEvidence &&
      broker.sources?.includes(postalAddressEvidence);
  return broker.identifiers.some((field) => ['email', 'workEmail'].includes(field)) &&
    broker.identifiers.every((field) => ['name', 'email', 'workEmail'].includes(field));
}
