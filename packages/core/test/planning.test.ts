import { describe, expect, it } from 'vitest';
import { jurisdictionFor, languageFor, planRequests } from '../src/index.ts';
import { broker, subject } from './fixtures.ts';

describe('planRequests', () => {
  it('discloses only the identifiers a broker needs, and only verified ones', () => {
    const { planned } = planRequests(subject, [broker({ id: 'mail' })]);
    expect(planned).toHaveLength(1);
    expect(planned[0]!.identifierIds).toEqual(['e1']);
    expect(planned[0]!.channel).toBe('email');
    expect(planned[0]!.jurisdiction).toBe('gdpr');
  });

  it('adds optional identifiers the person provided', () => {
    const b = broker({
      id: 'addr',
      removal: { identifiers: ['name', 'address'], optionalIdentifiers: ['phone'] } as never,
    });
    expect(planRequests(subject, [b]).planned[0]!.identifierIds).toEqual(['p1', 'a1']);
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
    expect(planned.map((p) => [p.broker.id, p.channel])).toEqual([['form', 'assisted']]);
    expect(Object.fromEntries(skipped.map((s) => [s.brokerId, s.reason]))).toEqual({
      'uk-only': 'not-covered',
      'needs-work-mail': 'missing-identifiers',
      register: 'unsupported',
      unverified: 'unverified',
      excluded: 'excluded',
      paused: 'paused',
    });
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
