import type { MailSettings } from '@forget-me/mail';
import { mailProblems, visibleText } from '@forget-me/mail/testing';
import { describe, expect, it } from 'vitest';
import { type AccountMailKind, accountMail, accountMailKinds } from '../src/mails.ts';

const settings: MailSettings = {
  brand: 'Vergissmich',
  origin: 'https://vergissmich.example',
  operator: { name: 'Example Operator GmbH', address: 'Example Street 1, 10115 Berlin' },
};
const code = '48213907';
const codeMails: AccountMailKind[] = ['verify', 'reset', 'identifier'];

describe('account mails', () => {
  for (const locale of ['de', 'en'] as const) {
    for (const kind of accountMailKinds) {
      it(`${kind} renders in ${locale}`, () => {
        const mail = accountMail(kind, locale, settings, code);
        expect(mailProblems(mail.html, { lang: locale, maxBytes: 50 * 1024 })).toEqual([]);
        expect(mail.subject.length).toBeGreaterThan(5);
        expect(mail.subject).not.toContain(code);
        expect(mail.text).toContain(locale === 'de' ? 'Datenschutzhinweise:' : 'Privacy notice:');
        expect(mail.text).not.toMatch(/[\u2013\u2014]/);
        const visible = visibleText(mail.html);
        // The text alternative carries the same content as the HTML.
        for (const line of mail.text.split('\n').filter((value) => value.length > 30 && !value.includes('http'))) {
          expect(visible.replace(/\s+/g, ' ')).toContain(
            line
              .trim()
              .replace(/\s+/g, ' ')
              .replace(/ \(https?:\S+\)/g, ''),
          );
        }
        const preheader = mail.html.match(/<div class="preheader"[^>]*>([\s\S]*?)<\/div>/)![1]!;
        expect(preheader).not.toContain(code);
        if (locale === 'de') expect(visible).not.toMatch(/\b(Sie|Ihnen|Ihr|Ihre|Ihrem)\b/);
        if (codeMails.includes(kind)) {
          expect(visible).toContain(code);
          expect(mail.html).toContain(
            '482</span><span style="letter-spacing:18px">1</span><span style="letter-spacing:6px">3907',
          );
          expect(mail.text).toContain(`    ${code}`);
          // Code mails carry no link besides the legal links in the footer, so nobody learns to follow links in
          // mails that ask for a code.
          expect(mail.html.match(/<a /g)).toHaveLength(2);
        } else {
          expect(mail.text).not.toContain(code);
        }
      });
    }
  }

  it('links to the translated pages of the website', () => {
    const exists = accountMail('account-exists', 'de', settings);
    expect(exists.html).toContain('href="https://vergissmich.example/de/anmelden"');
    expect(exists.html).toContain('href="https://vergissmich.example/de/passwort-zuruecksetzen"');
    expect(exists.html).toContain('href="https://vergissmich.example/de/datenschutz"');
    expect(exists.html).toContain('href="https://vergissmich.example/de/impressum"');
    const changed = accountMail('password-changed', 'en', settings);
    expect(changed.html).toContain('href="https://vergissmich.example/en/reset-password"');
    expect(changed.text).toContain('Reset your password: https://vergissmich.example/en/reset-password');
  });

  it('takes the brand from the settings and escapes it', () => {
    const mail = accountMail('verify', 'en', { ...settings, brand: '<script>alert(1)</script> Erase' }, code);
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; Erase');
    expect(mail.html).not.toContain('Vergissmich');
    expect(mail.text).toContain('<script>alert(1)</script> Erase');
  });

  it('falls back to English for other locales', () => {
    expect(accountMail('deleted', 'fr', settings).html).toContain('<html lang="en"');
  });
});
