import { describe, expect, it } from 'vitest';
import {
  composeLetter,
  type Jurisdiction,
  type LetterKind,
  letterLanguages,
  requestReference,
  uuidv7,
} from '../src/index.ts';

const context = {
  reference: requestReference(uuidv7()),
  brokerName: 'Example Data',
  subjectName: 'Mika Muster',
  identifiers: [
    { kind: 'email' as const, value: 'mika@example.org' },
    { kind: 'address' as const, value: 'Musterweg 1, 72762 Reutlingen, DE' },
  ],
  agent: { name: 'Forget Me', address: 'Example Street 1, 12345 Example City', email: 'requests@forget-me.example' },
  requestDate: new Date('2026-11-03T10:00:00Z'),
};

const combos: Array<[Jurisdiction, (typeof letterLanguages)[number]]> = [
  ...letterLanguages.map((language) => ['gdpr', language] as [Jurisdiction, (typeof letterLanguages)[number]]),
  ['uk-gdpr', 'en'],
  ['ch-fadp', 'de'],
  ['ch-fadp', 'fr'],
  ['ch-fadp', 'it'],
  ['ch-fadp', 'en'],
  ['ccpa', 'en'],
  ['generic', 'en'],
];

describe('composeLetter', () => {
  for (const [jurisdiction, language] of combos) {
    for (const kind of ['request', 'followup', 'identity-reply'] as LetterKind[]) {
      it(`${jurisdiction}/${language}/${kind} is complete`, () => {
        const letter = composeLetter(kind, jurisdiction, language, context);
        expect(letter.subject).toContain(context.reference);
        expect(letter.text).toContain('Mika Muster');
        expect(letter.text).toContain('requests@forget-me.example');
        expect(`${letter.subject}${letter.text}`).not.toMatch(/\{\w+\}/);
        expect(`${letter.subject}${letter.text}`).not.toMatch(/[–—]/);
        if (kind === 'request') {
          expect(letter.text).toContain('mika@example.org');
          expect(letter.text).toContain('Musterweg 1');
        }
        if (kind === 'followup') expect(letter.text).toMatch(/2026/);
      });
    }
  }

  it('formats the reference from the random part of the id', () => {
    expect(requestReference('0193a5b2-7c00-7abc-8def-0123456789ab')).toMatch(
      /^FM-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/,
    );
  });
});
