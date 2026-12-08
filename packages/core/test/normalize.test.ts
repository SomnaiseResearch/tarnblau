import { describe, expect, it } from 'vitest';
import {
  addressKey,
  brokerDomains,
  isSharedMailDomain,
  knownHostDomains,
  normalizeAdvertisingId,
  normalizeEmail,
  normalizePhone,
  normalizeProfileUrl,
  senderMatchesDomains,
  uuidv7,
} from '../src/index.ts';

describe('normalization', () => {
  it('normalizes e-mail addresses', () => {
    expect(normalizeEmail('  Mika.Muster@Example.ORG ')).toBe('mika.muster@example.org');
    expect(normalizeEmail('no-at-sign')).toBeNull();
    expect(normalizeEmail('a..b@example.org')).toBeNull();
  });

  it('normalizes phone numbers to E.164', () => {
    expect(normalizePhone('0151 12345678', 'DE')).toBe('+4915112345678');
    expect(normalizePhone('+44 20 7946 0958', 'DE')).toBe('+442079460958');
    expect(normalizePhone('123', 'DE')).toBeNull();
  });

  it('builds address keys and validates URLs and ad IDs', () => {
    expect(addressKey({ street: ' Musterweg  1', postalCode: '72762', city: 'Reutlingen', country: 'DE' })).toBe(
      'musterweg 1|72762|reutlingen|de',
    );
    expect(normalizeProfileUrl('https://user:password@example.org/x')).toBeNull();
    expect(normalizeProfileUrl('https://people.example/p/123#top')).toBe('https://people.example/p/123');
    expect(normalizeAdvertisingId('00000000-0000-0000-0000-000000000000')).toBeNull();
    expect(normalizeAdvertisingId('6D92078A-8246-4BA4-AE5B-76104861E7DC')).toBe('6d92078a-8246-4ba4-ae5b-76104861e7dc');
  });

  it('creates time-ordered UUIDv7 values', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
});

describe('senderMatchesDomains', () => {
  const domains = ['www.broker.example', 'privacy.example', null];

  it("accepts the broker's domains and their subdomains", () => {
    expect(senderMatchesDomains('dpo@broker.example', domains)).toBe(true);
    expect(senderMatchesDomains('noreply@mail.broker.example', domains)).toBe(true);
    expect(senderMatchesDomains('Team@PRIVACY.EXAMPLE.', domains)).toBe(true);
  });

  it('rejects look-alikes, other domains and missing senders', () => {
    expect(senderMatchesDomains('dpo@evil-broker.example', domains)).toBe(false);
    expect(senderMatchesDomains('dpo@broker.example.evil.example', domains)).toBe(false);
    expect(senderMatchesDomains('support@ticketing.example', domains)).toBe(false);
    expect(senderMatchesDomains('', domains)).toBe(false);
    expect(senderMatchesDomains(null, domains)).toBe(false);
    expect(senderMatchesDomains('no-at-sign', domains)).toBe(false);
    expect(senderMatchesDomains('dpo@example', ['example'])).toBe(false);
  });

  it('compares internationalised domains in their ASCII form', () => {
    expect(senderMatchesDomains('info@bücher.example', ['xn--bcher-kva.example'])).toBe(true);
    expect(senderMatchesDomains('info@xn--bcher-kva.example', ['bücher.example'])).toBe(true);
  });

  it('expands common web/country host prefixes without stripping down to public suffixes', () => {
    expect(knownHostDomains('de.broker.example')).toEqual(['de.broker.example', 'broker.example']);
    expect(knownHostDomains('privacy.broker.example')).toEqual(['privacy.broker.example', 'broker.example']);
    expect(knownHostDomains('www.broker.co.uk')).toEqual(['www.broker.co.uk', 'broker.co.uk']);
    expect(knownHostDomains('uk.co.uk')).toEqual(['uk.co.uk']);
    expect(knownHostDomains('broker.example')).toEqual(['broker.example']);
  });
});

describe('reply domains of a broker', () => {
  const broker = {
    website: 'https://www.trusty.example',
    removal: { email: 'privacy@mail.trusty.example', replyDomains: ['trusty-group.example'] },
  } as unknown as Parameters<typeof brokerDomains>[0];

  it('joins website, privacy mailbox, catalog domains, confirmed domains and the letters sent', () => {
    const domains = brokerDomains(broker, [{ recipientDomain: 'Redirect.Example' }], ['dpo-service.example']);
    expect(domains).toEqual(
      expect.arrayContaining([
        'trusty.example',
        'mail.trusty.example',
        'trusty-group.example',
        'dpo-service.example',
        'redirect.example',
      ]),
    );
    expect(brokerDomains(broker, [])).not.toContain('dpo-service.example');
  });

  it('never takes a public mailbox provider for a broker domain', () => {
    expect(isSharedMailDomain('gmail.com')).toBe(true);
    expect(isSharedMailDomain(' GMX.de ')).toBe(true);
    expect(isSharedMailDomain('dpo-service.example')).toBe(false);
  });
});
