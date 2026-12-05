import { eu } from './store.js';

const gdpr = {
  subject: 'Request for erasure and objection to direct marketing',
  text: 'Where applicable, please erase the corresponding personal data under Article 17 GDPR. The data subject objects to the processing of their personal data for direct marketing under Article 21 GDPR.',
};
const california = {
  subject: 'California privacy request to delete personal information',
  text: 'The California resident identified in this request asks you to delete the corresponding personal information under California Civil Code section 1798.105, as applicable.',
};

export function officeMailRequest(broker, country) {
  if (broker.id === 'abis' || broker.route !== 'email' || !broker.email) return null;
  if (eu.includes(country)) return gdpr;
  if (country === 'US-CA' && broker.agentEmailRegions?.includes(country)) return california;
  return null;
}

export function canAutomateOfficeMail(broker, country) {
  return !!officeMailRequest(broker, country) &&
    broker.identifiers.some((field) => ['email', 'workEmail'].includes(field)) &&
    broker.identifiers.every((field) => ['name', 'email', 'workEmail'].includes(field));
}
