import { describe, expect, it } from 'vitest';
import { detailKindsFor, jurisdictionFor, jurisdictionForBroker, languageFor, planRequests } from '../src/index.ts';
import { broker, subject } from './fixtures.ts';

describe('planRequests', () => {
  it('discloses only the identifiers a broker needs, and only verified ones', () => {
    const { planned } = planRequests(subject, [broker({ id: 'mail' })]);
    expect(planned).toHaveLength(1);
    expect(planned[0]!.identifierIds).toEqual(['e1']);
    expect(planned[0]!.channel).toBe('email');
    expect(planned[0]!.jurisdiction).toBe('gdpr');
  });

  it('sends only what a broker needs unless the person allows the helpful extras', () => {
    const b = broker({
      id: 'addr',
      removal: { identifiers: ['name', 'address'], optionalIdentifiers: ['phone'] } as never,
    });
    expect(planRequests(subject, [b]).planned[0]!.identifierIds).toEqual(['a1']);
    expect(planRequests({ ...subject, optionalKinds: ['phone'] }, [b]).planned[0]!.identifierIds).toEqual(['p1', 'a1']);
    expect(planRequests({ ...subject, optionalKinds: ['email'] }, [b]).planned[0]!.identifierIds).toEqual(['a1']);
  });

  it('gives brokers that document nothing the name, and the e-mail address only when allowed', () => {
    const b = broker({ id: 'undocumented', removal: { identifiers: [], optionalIdentifiers: [] } as never });
    const plain = planRequests(subject, [b]).planned[0]!;
    expect(plain.identifierIds).toEqual([]);
    expect(plain.includeBirthDate).toBe(false);
    const withEmail = planRequests({ ...subject, optionalKinds: ['email'] }, [b]).planned[0]!;
    expect(withEmail.identifierIds).toEqual(
      subject.identifiers.filter((i) => i.kind === 'email' && i.verified).map((i) => i.id),
    );
  });

  it('decides the birth date the same way for planning and letters', () => {
    const b = broker({
      id: 'dob',
      removal: { identifiers: ['name', 'email'], optionalIdentifiers: ['birthDate'] } as never,
    });
    expect(detailKindsFor(b).sent.has('birthDate')).toBe(false);
    expect(detailKindsFor(b, ['birthDate']).sent.has('birthDate')).toBe(true);
    const withBirthDate = { ...subject, birthDate: '1990-01-01' };
    expect(planRequests(withBirthDate, [b]).planned[0]!.includeBirthDate).toBe(false);
    expect(planRequests({ ...withBirthDate, optionalKinds: ['birthDate'] }, [b]).planned[0]!.includeBirthDate).toBe(
      true,
    );
  });

  it('leaves out brokers outside the EEA without adequate protection unless the person consented', () => {
    const catalog = [
      broker({ id: 'eu', headquarters: 'FR' }),
      broker({ id: 'uk', headquarters: 'GB' }),
      broker({ id: 'us', headquarters: 'US' }),
      broker({ id: 'unknown', headquarters: null }),
      broker({ id: 'elsewhere', headquarters: 'other' }),
    ];
    const without = planRequests(subject, catalog);
    expect(without.planned.map((p) => p.broker.id)).toEqual(['eu', 'uk']);
    expect(without.skipped).toEqual([
      { brokerId: 'us', reason: 'third-country' },
      { brokerId: 'unknown', reason: 'third-country' },
      { brokerId: 'elsewhere', reason: 'third-country' },
    ]);
    const withConsent = planRequests(subject, catalog, { thirdCountryConsent: true });
    expect(withConsent.planned.map((p) => p.broker.id)).toEqual(['eu', 'uk', 'us', 'unknown', 'elsewhere']);
  });

  it('writes to brokers that take only own requests when the person runs the service themselves', () => {
    const ownOnly = (id: string, identityCheck: 'may-request-id' | 'id-required') =>
      broker({
        id,
        automation: 'assisted',
        removal: { agents: 'not-accepted', identityCheck } as Parameters<typeof broker>[0]['removal'],
      } as Parameters<typeof broker>[0]);
    const brokers = [ownOnly('own-only', 'may-request-id'), ownOnly('id-copy', 'id-required')];
    const self = planRequests(subject, brokers, { selfOperated: true });
    expect(self.planned.map((plan) => [plan.broker.id, plan.channel])).toEqual([['own-only', 'email']]);
    // A broker that always wants an identity document stays out: the service never sends one.
    expect(self.skipped).toEqual([{ brokerId: 'id-copy', reason: 'manual-only' }]);
    // For anybody else the request would come from an agent, which these brokers refuse.
    expect(planRequests(subject, brokers, {}).skipped.map((skip) => skip.reason)).toEqual([
      'manual-only',
      'manual-only',
    ]);
  });

  it('skips brokers it cannot or must not contact', () => {
    const catalog = [
      broker({ id: 'uk-only', jurisdictions: ['GB'] }),
      broker({ id: 'needs-work-mail', removal: { identifiers: ['workEmail'] } as never }),
      broker({ id: 'register', automation: 'unsupported' }),
      broker({ id: 'unverified', verification: 'unverified' }),
      broker({ id: 'excluded' }),
      broker({ id: 'paused' }),
      broker({
        id: 'form',
        automation: 'assisted',
        removal: { email: null, formUrl: 'https://form.example' } as never,
      }),
    ];
    const { planned, skipped } = planRequests(subject, catalog, {
      excluded: new Set(['excluded']),
      paused: new Set(['paused']),
    });
    // A form-only broker gets no case that would wait for the person; it is planned only when our robot files there.
    expect(planned).toEqual([]);
    expect(Object.fromEntries(skipped.map((s) => [s.brokerId, s.reason]))).toEqual({
      'uk-only': 'not-covered',
      'needs-work-mail': 'missing-identifiers',
      register: 'unsupported',
      unverified: 'unverified',
      excluded: 'excluded',
      paused: 'paused',
      form: 'manual-only',
    });
    const withRobot = planRequests(subject, catalog, {
      excluded: new Set(['excluded']),
      paused: new Set(['paused']),
      formRobot: (candidate) => candidate.id === 'form',
    });
    expect(withRobot.planned.map((p) => [p.broker.id, p.channel])).toEqual([['form', 'assisted']]);
  });

  it('writes to brokers in the EU, the EEA, the UK and Switzerland under the law of their seat', () => {
    const at = (headquarters: string | null) => broker({ id: `hq-${headquarters}`, headquarters } as never);
    // A Californian's request to a German broker invokes the GDPR, which binds the broker for everyone's data.
    expect(jurisdictionForBroker(at('DE'), 'US', true)).toBe('gdpr');
    expect(jurisdictionForBroker(at('NO'), 'US', false)).toBe('gdpr');
    expect(jurisdictionForBroker(at('FR'), 'GB', false)).toBe('gdpr');
    expect(jurisdictionForBroker(at('GB'), 'DE', false)).toBe('uk-gdpr');
    expect(jurisdictionForBroker(at('CH'), 'DE', false)).toBe('ch-fadp');
    // Elsewhere, and where the seat is not recorded, the law of the person's residence decides.
    expect(jurisdictionForBroker(at('US'), 'DE', false)).toBe('gdpr');
    expect(jurisdictionForBroker(at('US'), 'US', true)).toBe('ccpa');
    expect(jurisdictionForBroker(at(null), 'GB', false)).toBe('uk-gdpr');
    const californian = { ...subject, country: 'US' as const, california: true };
    const eu = broker({ id: 'eu-seat', jurisdictions: ['US'], headquarters: 'IE' });
    expect(planRequests(californian, [eu]).planned[0]!.jurisdiction).toBe('gdpr');
  });

  it('writes to credit bureaus only when the person chose to include them', () => {
    const bureau = broker({ id: 'bureau', categories: ['credit-bureau', 'address-trading'] });
    expect(planRequests(subject, [bureau]).skipped).toEqual([{ brokerId: 'bureau', reason: 'credit-bureau' }]);
    expect(planRequests(subject, [bureau], { creditBureaus: true }).planned.map((p) => p.broker.id)).toEqual([
      'bureau',
    ]);
  });

  it('writes to brokers about people at work only when the person has a professional presence', () => {
    const listing = broker({ id: 'listing', audience: 'professionals', categories: ['b2b-contacts'] });
    expect(planRequests(subject, [listing]).skipped).toEqual([{ brokerId: 'listing', reason: 'professional' }]);
    expect(planRequests(subject, [listing], { professionals: true }).planned.map((p) => p.broker.id)).toEqual([
      'listing',
    ]);
  });

  it('picks jurisdiction and letter language', () => {
    expect(jurisdictionFor('AT', false)).toBe('gdpr');
    expect(jurisdictionFor('NO', false)).toBe('gdpr');
    expect(jurisdictionFor('GB', false)).toBe('uk-gdpr');
    expect(jurisdictionFor('CH', false)).toBe('ch-fadp');
    expect(jurisdictionFor('US', true)).toBe('ccpa');
    expect(jurisdictionFor('US', false)).toBe('generic');
    expect(languageFor(broker({ id: 'x', removal: { emailLanguages: ['sv', 'fr'] } as never }), 'gdpr')).toBe('fr');
    expect(languageFor(broker({ id: 'y', removal: { emailLanguages: ['pl'] } as never }), 'ch-fadp')).toBe('en');
    expect(languageFor(broker({ id: 'z', removal: { emailLanguages: ['de'] } as never }), 'uk-gdpr')).toBe('en');
    expect(
      languageFor(broker({ id: 'at', jurisdictions: ['AT'], removal: { emailLanguages: [] } as never }), 'gdpr'),
    ).toBe('de');
    expect(
      languageFor(broker({ id: 'be', jurisdictions: ['BE'], removal: { emailLanguages: [] } as never }), 'gdpr'),
    ).toBe('en');
    expect(
      languageFor(broker({ id: 'eu', jurisdictions: ['EU'], removal: { emailLanguages: [] } as never }), 'gdpr'),
    ).toBe('en');
  });
});
