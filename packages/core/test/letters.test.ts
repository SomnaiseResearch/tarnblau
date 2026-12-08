import { describe, expect, it } from 'vitest';
import {
  composeLetter,
  findReference,
  type Jurisdiction,
  type LetterKind,
  letterLanguages,
  letterText,
  referenceTail,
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
  agent: {
    name: 'Tarnblau',
    address: 'Example Street 1, 12345 Example City',
    email: 'requests@tarnblau.example',
  },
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

const kinds: LetterKind[] = [
  'request',
  'followup',
  'identity-reply',
  'form-pushback',
  'info-reply',
  'clarification-reply',
];

describe('composeLetter', () => {
  for (const [jurisdiction, language] of combos) {
    for (const kind of kinds) {
      it(`${jurisdiction}/${language}/${kind} is complete`, () => {
        const letter = composeLetter(kind, jurisdiction, language, context);
        expect(letter.subject).toContain(context.reference);
        expect(letter.text).toContain('Mika Muster');
        expect(letter.text).toContain('requests@tarnblau.example');
        expect(`${letter.subject}${letter.text}`).not.toMatch(/\{\w+\}/);
        expect(`${letter.subject}${letter.text}`).not.toMatch(/[–—]/);
        if (kind === 'request' || kind === 'info-reply' || kind === 'clarification-reply') {
          expect(letter.text).toContain('mika@example.org');
          expect(letter.text).toContain('Musterweg 1');
        }
        if (kind === 'followup' || kind === 'form-pushback') expect(letter.text).toMatch(/2026/);
      });

      it(`${jurisdiction}/${language}/${kind} splits into parts with exactly the same words`, () => {
        const letter = composeLetter(kind, jurisdiction, language, context);
        const { document } = letter;
        expect(letterText(document)).toBe(letter.text);
        expect(document.subject).toBe(letter.subject);
        expect(document.title).toBe(letter.subject.replace(` · ${context.reference}`, ''));
        expect(document.reference).toBe(context.reference);
        expect(document.blocks.at(-1)?.kind).toBe('signature');
        if (kind === 'request' || kind === 'info-reply' || kind === 'clarification-reply') {
          const details = document.blocks.find((block) => block.kind === 'details');
          expect(details?.kind === 'details' && details.rows.map((row) => row.value)).toEqual([
            'Mika Muster',
            'mika@example.org',
            'Musterweg 1, 72762 Reutlingen, DE',
          ]);
        }
        if (kind === 'request') {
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
      ['ch-fadp', 'it', 'art. 3 par. 2 GDPR'],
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

  it('refers to the earlier request in later rounds, in the law of the letter', () => {
    const previousRequestDate = new Date('2026-08-03T10:00:00Z');
    const expected: Array<[Jurisdiction, (typeof letterLanguages)[number], string]> = [
      ['gdpr', 'en', 'My objection of 3 August 2026 under Article 21 GDPR remains in force.'],
      ['gdpr', 'de', 'Mein Widerspruch nach Art. 21 DSGVO vom 3. August 2026 gilt fort.'],
      ['gdpr', 'fr', "Mon opposition du 3 août 2026 fondée sur l'article 21 du RGPD reste en vigueur."],
      ['gdpr', 'es', 'Mi oposición del 3 de agosto de 2026 conforme al artículo 21 del RGPD sigue vigente.'],
      ['gdpr', 'it', "La mia opposizione del 3 agosto 2026 ai sensi dell'articolo 21 del GDPR resta valida."],
      ['gdpr', 'nl', 'Mijn bezwaar van 3 augustus 2026 op grond van artikel 21 AVG blijft van kracht.'],
      ['gdpr', 'pl', 'Mój sprzeciw z dnia 3 sierpnia 2026 na podstawie art. 21 RODO pozostaje w mocy.'],
      ['uk-gdpr', 'en', 'under Article 21 UK GDPR remains in force.'],
      ['ch-fadp', 'de', 'Mein Widerspruch vom 3. August 2026 nach Art. 30 Abs. 2 Bst. b DSG gilt fort.'],
      ['ch-fadp', 'fr', 'selon l’art. 30, al. 2, let. b, LPD reste valable.'.replace('’', "'")],
      ['ch-fadp', 'it', 'ai sensi dell’art. 30 cpv. 2 lett. b LPD resta valida.'.replace('’', "'")],
      ['ch-fadp', 'en', 'under Art. 30(2)(b) FADP remains in force.'],
      ['ccpa', 'en', 'My request of August 3, 2026 to opt out of the sale and sharing'],
      ['generic', 'en', 'This request concerns all personal data you hold about me today.'],
    ];
    for (const [jurisdiction, language, sentence] of expected) {
      const first = composeLetter('request', jurisdiction, language, context);
      const later = composeLetter('request', jurisdiction, language, { ...context, previousRequestDate });
      expect(first.text).not.toContain(sentence);
      expect(later.text, `${jurisdiction}/${language}`).toContain(sentence);
      expect(later.text).not.toMatch(/\{\w+\}|\n\n\n/);
      expect(letterText(later.document)).toBe(later.text);
      // The paragraph follows the introduction, before the list of demands.
      const paragraphs = later.document.blocks.map((block) => block.kind);
      expect(paragraphs.slice(0, 4)).toEqual(['paragraph', 'paragraph', 'paragraph', 'paragraph']);
    }
    expect(composeLetter('followup', 'gdpr', 'en', { ...context, previousRequestDate }).text).not.toContain(
      'renewed request',
    );
  });

  it('speaks in the voice of the person, names the transmitting service and needs no gender', () => {
    const withBrand = { ...context, agent: { ...context.agent, brand: 'Tarnblau' } };
    for (const [jurisdiction, language] of combos) {
      for (const kind of kinds) {
        const { text } = composeLetter(kind, jurisdiction, language, withBrand);
        expect(text, `${jurisdiction}/${language}/${kind}`).toContain('Tarnblau');
        // The closing names the person, not the service.
        const signature = text.slice(text.lastIndexOf('Mika Muster'));
        expect(signature.startsWith('Mika Muster\n'), `${jurisdiction}/${language}/${kind}`).toBe(true);
        expect(text).not.toMatch(/on behalf of Mika|im Auftrag von Mika|au nom de Mika|en nombre de Mika/);
        expect(text).not.toMatch(/per conto di Mika|namens Mika|w imieniu następującej osoby/);
        // Polish first-person past tense and French or Spanish participles about the person carry a gender.
        if (language === 'pl') expect(text).not.toMatch(/\b\p{L}+(łem|łam)\b/u);
        expect(text).not.toMatch(/\p{L}\((e|a|es|as)\)/u);
      }
    }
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

  it('finds the request a reference belongs to from the end of its id', () => {
    for (let i = 0; i < 50; i++) {
      const id = uuidv7();
      const reference = requestReference(id);
      expect(id.endsWith(referenceTail(reference)!)).toBe(true);
      expect(findReference(`AW: Löschantrag · ${reference.toLowerCase()} (Ticket 123)`)).toBe(reference);
    }
    expect(referenceTail('TB-0000-1111')).toBeNull();
    // Ticket systems sometimes replace hyphens with spaces/underscores, wrap across lines, or strip hyphens.
    expect(findReference('Ticket TB 7K3Q 9XPA')).toBe('TB-7K3Q-9XPA');
    expect(findReference('Ref: TB_7K3Q_9XPA')).toBe('TB-7K3Q-9XPA');
    expect(findReference('Ref: TB-7K3Q-\n9XPA')).toBe('TB-7K3Q-9XPA');
    expect(findReference('Ref: TB7K3Q9XPA')).toBe('TB-7K3Q-9XPA');
    // Only the TB prefix is a reference; similar codes of other senders are not.
    expect(findReference('Re: Antrag · XY-7K3Q-9XPA')).toBeNull();
    expect(referenceTail('VM-7K3Q-9XPA')).toBeNull();
    expect(findReference('no reference here')).toBeNull();
  });

  it('formats the reference from the random part of the id', () => {
    expect(requestReference('0193a5b2-7c00-7abc-8def-0123456789ab')).toMatch(
      /^TB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/,
    );
  });
});
