import {
  classifyReply,
  composeLetter,
  type Jurisdiction,
  type LetterKind,
  type LetterLanguage,
  letterLanguages,
} from '@forget-me/core';
import { htmlToText, type MailSettings, renderLetter, renderLetterBody } from '@forget-me/mail';
import { mailProblems, visibleText } from '@forget-me/mail/testing';
import { describe, expect, it } from 'vitest';

const settings: MailSettings = {
  brand: 'Vergissmich',
  origin: 'https://vergissmich.example',
  operator: { name: 'Example Operator GmbH', address: 'Example Street 1, 10115 Berlin', legal: ['HRB 1'] },
};
const flat = (value: string) => value.replace(/\s+/g, ' ').trim();

const context = {
  reference: 'FM-7Q2K-9XRT',
  brokerName: 'Example Data',
  subjectName: 'Mika Muster',
  identifiers: [
    { kind: 'email' as const, value: 'mika.muster@example.org' },
    { kind: 'address' as const, value: 'Musterweg 1, 72762 Reutlingen, DE' },
    { kind: 'phone' as const, value: '+49 151 12345678' },
  ],
  agent: {
    name: 'Example Operator GmbH',
    address: 'Example Street 1, 10115 Berlin',
    email: 'requests@vergissmich.example',
    website: 'https://vergissmich.example',
  },
  requestDate: new Date('2026-11-03T10:00:00Z'),
};
const variants: Array<[Jurisdiction, LetterLanguage]> = [
  ...letterLanguages.map((language) => ['gdpr', language] as [Jurisdiction, LetterLanguage]),
  ['uk-gdpr', 'en'],
  ['ch-fadp', 'de'],
  ['ch-fadp', 'fr'],
  ['ch-fadp', 'it'],
  ['ch-fadp', 'en'],
  ['ccpa', 'en'],
  ['generic', 'en'],
];
const recipient = { name: 'Example Data Ltd', address: 'privacy@example-data.example' };

describe('letters to brokers', () => {
  for (const [jurisdiction, language] of variants) {
    for (const kind of ['request', 'followup', 'identity-reply'] as LetterKind[]) {
      it(`${jurisdiction}/${language}/${kind} shows exactly the words of the text`, () => {
        const letter = composeLetter(kind, jurisdiction, language, context);
        const original = composeLetter('request', jurisdiction, language, context);
        const quoted = kind === 'followup' ? { subject: original.subject, text: original.text } : null;
        const html = renderLetter({ ...letter.document, recipient, quoted }, settings);
        expect(mailProblems(html, { lang: letter.document.language, maxBytes: 40 * 1024 })).toEqual([]);
        // Every paragraph of the plain text is in the HTML.
        const shown = flat(visibleText(html));
        for (const paragraph of letter.text.split(/\n{2,}/)) expect(shown).toContain(flat(paragraph));
        // The letter body holds the subject line and the text, word for word, and nothing else.
        const body = renderLetterBody({ ...letter.document, quoted }).value;
        const expected = `${letter.document.title} ${letter.text}${quoted ? ` ${quoted.subject} ${quoted.text}` : ''}`;
        expect(flat(visibleText(`<body>${body}</body>`))).toBe(flat(expected));
        // A reply that pastes the HTML version of the letter as text is recognised as our own words.
        const pasted = classifyReply(
          {
            from: 'privacy@example-data.example',
            subject: `Re: ${letter.subject}`,
            text: htmlToText(html),
            headers: {},
          },
          `${letter.subject}\n${letter.document.title}\n${letter.text}`,
        );
        expect(pasted.label).toBe('unknown');
      });
    }
  }

  it('escapes personal data', () => {
    const letter = composeLetter('request', 'gdpr', 'en', {
      ...context,
      subjectName: '<script>alert(1)</script>',
      brokerName: '<img src=x onerror=alert(1)>',
    });
    const html = renderLetter({ ...letter.document, recipient }, settings);
    expect(html).not.toMatch(/<script|<img/);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(mailProblems(html, { lang: 'en' })).toEqual([]);
  });
});
