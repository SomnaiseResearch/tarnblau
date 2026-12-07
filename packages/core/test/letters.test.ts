import { describe, expect, it } from 'vitest';
import {
  composeLetter,
  type Jurisdiction,
  type LetterKind,
  letterLanguages,
  letterText,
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

      it(`${jurisdiction}/${language}/${kind} splits into parts with exactly the same words`, () => {
        const letter = composeLetter(kind, jurisdiction, language, context);
        const { document } = letter;
        expect(letterText(document)).toBe(letter.text);
        expect(document.subject).toBe(letter.subject);
        expect(document.title).toBe(letter.subject.replace(` · ${context.reference}`, ''));
        expect(document.reference).toBe(context.reference);
        expect(document.blocks.at(-1)?.kind).toBe('signature');
        if (kind === 'request') {
          const details = document.blocks.find((block) => block.kind === 'details');
          expect(details?.kind === 'details' && details.rows.map((row) => row.value)).toEqual([
            'Mika Muster',
            'mika@example.org',
            'Musterweg 1, 72762 Reutlingen, DE',
          ]);
          const list = document.blocks.find((block) => block.kind === 'list');
          expect(list?.kind === 'list' && list.items.map((item) => item.marker)).toEqual(
            jurisdiction === 'ccpa' || jurisdiction === 'generic' ? ['1.', '2.', '3.'] : ['1.', '2.', '3.', '4.'],
          );
        }
        const english = jurisdiction === 'ccpa' || jurisdiction === 'uk-gdpr' || jurisdiction === 'generic';
        expect(document.language).toBe(english ? 'en' : language);
      });
    }
  }

  it('adds the GDPR to UK and Swiss requests only for people in the EU or the EEA', () => {
    for (const [jurisdiction, language, phrase] of [
      ['uk-gdpr', 'en', 'Article 3(2) GDPR'],
      ['ch-fadp', 'de', 'Art. 3 Abs. 2 DSGVO'],
      ['ch-fadp', 'fr', 'art. 3, par. 2, RGPD'],
      ['ch-fadp', 'it', 'art. 3 par. 2 RGPD'],
      ['ch-fadp', 'en', 'Article 3(2) GDPR'],
    ] as const) {
      const plain = composeLetter('request', jurisdiction, language, context);
      expect(plain.text).not.toContain(phrase);
      const eu = composeLetter('request', jurisdiction, language, { ...context, gdprAlso: true });
      expect(eu.text).toContain(phrase);
      expect(eu.text).toContain('Mika Muster');
      expect(eu.text).not.toMatch(/\{\w+\}|\n\n\n/);
      expect(letterText(eu.document)).toBe(eu.text);
      expect(letterText(plain.document)).toBe(plain.text);
      expect(composeLetter('followup', jurisdiction, language, { ...context, gdprAlso: true }).text).not.toContain(
        phrase,
      );
    }
    // GDPR letters already rest on the GDPR.
    expect(composeLetter('request', 'gdpr', 'de', { ...context, gdprAlso: true }).text).not.toContain('Art. 3 Abs. 2');
  });

  it('reports the language the text is actually written in', () => {
    expect(composeLetter('request', 'ch-fadp', 'es', context).document.language).toBe('en');
    expect(composeLetter('request', 'ccpa', 'de', context).document.language).toBe('en');
  });

  it('ends every letter with the business details and a link to the privacy notice', () => {
    const agent = {
      ...context.agent,
      legalLine: 'Example GmbH, Example City, HRB 12345',
      origin: 'https://forget.example',
    };
    const german = composeLetter('request', 'gdpr', 'de', { ...context, agent });
    expect(german.text).toContain(
      'Example GmbH, Example City, HRB 12345\nDatenschutzhinweise: https://forget.example/de/datenschutz\n',
    );
    const french = composeLetter('identity-reply', 'gdpr', 'fr', { ...context, agent });
    expect(french.text).toContain('Privacy notice: https://forget.example/en/privacy\n');
    expect(composeLetter('request', 'gdpr', 'de', context).text).not.toContain('Datenschutzhinweise');
  });

  it('builds the business line from the register entry and the representatives, in the letter language', () => {
    const agent = { ...context.agent, register: 'Amtsgericht Berlin, HRB 1', representative: 'Erika Beispiel' };
    expect(composeLetter('request', 'gdpr', 'de', { ...context, agent }).text).toContain(
      'Amtsgericht Berlin, HRB 1 · Vertreten durch: Erika Beispiel\n',
    );
    expect(composeLetter('request', 'gdpr', 'fr', { ...context, agent }).text).toContain(
      'Amtsgericht Berlin, HRB 1 · Représenté par : Erika Beispiel\n',
    );
    expect(composeLetter('request', 'ccpa', 'en', { ...context, agent: { ...agent, register: ' ' } }).text).toContain(
      'Represented by: Erika Beispiel\n',
    );
  });

  it('formats the reference from the random part of the id', () => {
    expect(requestReference('0193a5b2-7c00-7abc-8def-0123456789ab')).toMatch(
      /^FM-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/,
    );
  });
});
