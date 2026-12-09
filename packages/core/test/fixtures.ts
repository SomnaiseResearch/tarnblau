import type { Broker } from '@tarnblau/catalog';
import type { Subject } from '../src/index.ts';

export function broker(overrides: Partial<Broker> & { id: string }): Broker {
  const base: Broker = {
    id: overrides.id,
    name: overrides.id,
    legalName: null,
    website: `https://${overrides.id}.example`,
    categories: ['people-search'],
    audience: 'consumers',
    jurisdictions: ['EU'],
    headquarters: 'DE',
    summary: { en: 'A test broker.', de: 'Ein Testanbieter.' },
    dataCategories: [],
    removal: {
      email: `privacy@${overrides.id}.example`,
      emailLanguages: ['en'],
      replyDomains: [],
      formUrl: null,
      postal: null,
      identifiers: ['name', 'email'],
      optionalIdentifiers: [],
      agents: 'accepted',
      identityCheck: 'none',
      suppressionList: null,
      notes: null,
    },
    automation: 'email',
    status: 'active',
    sources: [{ url: `https://${overrides.id}.example/privacy`, supports: ['email'], checkedAt: '2026-12-06' }],
    verifiedAt: '2026-12-06',
    verification: 'verified',
  };
  return { ...base, ...overrides, removal: { ...base.removal, ...overrides.removal } };
}

export const subject: Subject = {
  name: { given: 'Mika', family: 'Muster', alternates: [] },
  birthDate: null,
  country: 'DE',
  california: false,
  identifiers: [
    { id: 'e1', kind: 'email', value: 'mika@example.org', verified: true },
    { id: 'e2', kind: 'email', value: 'unverified@example.org', verified: false },
    { id: 'p1', kind: 'phone', value: '+4915112345678', verified: true },
    {
      id: 'a1',
      kind: 'address',
      value: { street: 'Musterweg 1', postalCode: '72762', city: 'Reutlingen', country: 'DE' },
      verified: true,
    },
  ],
};
