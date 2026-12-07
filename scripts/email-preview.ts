import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  composeLetter,
  type Jurisdiction,
  type LetterContext,
  type LetterKind,
  type LetterLanguage,
} from '@forget-me/core';
import { renderAuthorizationPdf } from '@forget-me/documents';
import { escapeHtml, type MailSettings, renderLetter } from '@forget-me/mail';
import { accountMail, accountMailKinds } from '../apps/api/src/mails.ts';
import { type DigestCounts, digestMail } from '../apps/engine/src/digest.ts';

/**
 * Renders every mail the system sends, in every locale and letter language, with synthetic sample data:
 *
 *   npm run emails:preview -- [--out <dir>] [--mailpit <url>] [--brand <name>]
 *
 * Writes one .html and one .txt file per mail plus an index.html. With --mailpit the mails also go to a Mailpit
 * inbox through its HTTP API (POST <url>/api/v1/send), letters with a sample authorisation PDF attached.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    mailpit: { type: 'string' },
    brand: { type: 'string' },
  },
});
const base = process.env.INIT_CWD ?? process.cwd();
const out = values.out
  ? isAbsolute(values.out)
    ? values.out
    : resolve(base, values.out)
  : join(root, '.runtime', 'email-previews');

const settings: MailSettings = {
  brand: values.brand ?? 'Vergissmich',
  origin: 'https://vergissmich.example',
  operator: {
    name: 'Beispiel Datenschutz GmbH',
    address: 'Musterweg 2, 10115 Berlin, Deutschland',
    legal: ['Amtsgericht Berlin-Charlottenburg, HRB 123456 B', 'Geschäftsführung: Erika Beispiel'],
  },
};
const sender = { account: 'hello@vergissmich.example', requests: 'requests@vergissmich.example' };
const code = '48213907';
const reference = 'VM-7Q2K-9XRT';

interface Preview {
  group: string;
  name: string;
  file: string;
  subject: string;
  to: string;
  from: string;
  text: string;
  html: string;
  attachment?: boolean;
}

const previews: Preview[] = [];

// Account mails: every kind in both locales.
for (const locale of ['de', 'en'] as const) {
  for (const kind of accountMailKinds) {
    const mail = accountMail(kind, locale, settings, code);
    previews.push({
      group: 'Account mails',
      name: `${kind} (${locale})`,
      file: `account-${kind}-${locale}`,
      subject: mail.subject,
      to: locale === 'de' ? 'erika.mustermann@example.org' : 'alex.taylor@example.org',
      from: sender.account,
      text: mail.text,
      html: mail.html,
    });
  }
}

// Weekly digest: a busy week, a typical week and a quiet one, in both locales.
const weeks: Array<[string, DigestCounts]> = [
  ['busy', { replies: 9, deleted: 4, noData: 3, sent: 38, late: 2, team: 1, you: 1 }],
  ['typical', { replies: 3, deleted: 2, noData: 0, sent: 0, late: 1, team: 0, you: 0 }],
  ['quiet', { replies: 0, deleted: 0, noData: 0, sent: 14, late: 0, team: 0, you: 0 }],
];
const period = { from: new Date('2026-11-30T07:00:00Z'), to: new Date('2026-12-07T07:00:00Z') };
for (const locale of ['de', 'en'] as const) {
  for (const [variant, counts] of weeks) {
    const mail = digestMail(counts, locale, settings, period);
    previews.push({
      group: 'Weekly digest',
      name: `${variant} week (${locale})`,
      file: `digest-${variant}-${locale}`,
      subject: mail.subject,
      to: locale === 'de' ? 'erika.mustermann@example.org' : 'alex.taylor@example.org',
      from: sender.account,
      text: mail.text,
      html: mail.html,
    });
  }
}

// Letters: every legal variant in every language it exists in, each as request, reminder and identity reply.
interface Person {
  name: string;
  email: string;
  address: string;
  phone?: string;
  broker: { name: string; email: string };
}
const people: Record<string, Person> = {
  en: {
    name: 'Alex Taylor',
    email: 'alex.taylor@example.org',
    address: '12 Example Road, Dublin D02 X285, Ireland',
    phone: '+353 1 555 0123',
    broker: { name: 'Example Data Ltd', email: 'privacy@example-data.example' },
  },
  de: {
    name: 'Erika Mustermann',
    email: 'erika.mustermann@example.org',
    address: 'Musterstraße 1, 10115 Berlin, Deutschland',
    phone: '+49 30 5550123',
    broker: { name: 'Beispiel Daten GmbH', email: 'datenschutz@beispiel-daten.example' },
  },
  fr: {
    name: 'Camille Martin',
    email: 'camille.martin@example.org',
    address: "12 rue de l'Exemple, 75001 Paris, France",
    broker: { name: 'Exemple Données SAS', email: 'dpo@exemple-donnees.example' },
  },
  es: {
    name: 'Lucía García López',
    email: 'lucia.garcia@example.org',
    address: 'Calle Ejemplo 12, 28001 Madrid, España',
    broker: { name: 'Datos de Ejemplo S.L.', email: 'privacidad@datos-ejemplo.example' },
  },
  it: {
    name: 'Giulia Rossi',
    email: 'giulia.rossi@example.org',
    address: 'Via Esempio 12, 00184 Roma, Italia',
    broker: { name: 'Dati Esempio S.r.l.', email: 'privacy@dati-esempio.example' },
  },
  nl: {
    name: 'Sanne de Vries',
    email: 'sanne.devries@example.org',
    address: 'Voorbeeldstraat 12, 1011 AB Amsterdam, Nederland',
    broker: { name: 'Voorbeeld Data B.V.', email: 'privacy@voorbeeld-data.example' },
  },
  pl: {
    name: 'Anna Kowalska',
    email: 'anna.kowalska@example.org',
    address: 'ul. Przykładowa 12, 00-001 Warszawa, Polska',
    broker: { name: 'Przykładowe Dane sp. z o.o.', email: 'iod@przykladowe-dane.example' },
  },
  ch: {
    name: 'Laura Meier',
    email: 'laura.meier@example.org',
    address: 'Beispielweg 3, 8001 Zürich, Schweiz',
    broker: { name: 'Beispiel Adressen AG', email: 'datenschutz@beispiel-adressen.example' },
  },
  uk: {
    name: 'Sam Patel',
    email: 'sam.patel@example.org',
    address: '1 Example Street, London SW1A 1AA, United Kingdom',
    broker: { name: 'Example Lists Ltd', email: 'dataprotection@example-lists.example' },
  },
  us: {
    name: 'Jordan Lee',
    email: 'jordan.lee@example.org',
    address: '123 Example Street, San Francisco, CA 94105, USA',
    phone: '+1 415 555 0123',
    broker: { name: 'Example People Search Inc.', email: 'privacy@example-people.example' },
  },
};

const variants: Array<[Jurisdiction, LetterLanguage, string]> = [
  ...(['en', 'de', 'fr', 'es', 'it', 'nl', 'pl'] as const).map(
    (language) => ['gdpr', language, language] as [Jurisdiction, LetterLanguage, string],
  ),
  ['uk-gdpr', 'en', 'uk'],
  ['ch-fadp', 'de', 'ch'],
  ['ch-fadp', 'fr', 'ch'],
  ['ch-fadp', 'it', 'ch'],
  ['ch-fadp', 'en', 'ch'],
  ['ccpa', 'en', 'us'],
  ['generic', 'en', 'en'],
];
// As agentFrom() builds it in production: the brand names the service, the name the operator behind it.
const agent = {
  name: settings.operator.name,
  address: settings.operator.address,
  email: 'privacy@vergissmich.example',
  website: 'https://vergissmich.example',
  brand: settings.brand,
};
const kinds: LetterKind[] = ['request', 'followup', 'identity-reply'];
for (const [jurisdiction, language, who] of variants) {
  const person = people[who]!;
  const context: LetterContext = {
    reference,
    brokerName: person.broker.name.replace(/ (GmbH|Ltd|SAS|S\.L\.|S\.r\.l\.|B\.V\.|sp\. z o\.o\.|AG|Inc\.)$/, ''),
    subjectName: person.name,
    identifiers: [
      { kind: 'email', value: person.email },
      { kind: 'address', value: person.address },
      ...(person.phone ? [{ kind: 'phone' as const, value: person.phone }] : []),
    ],
    agent,
    requestDate: new Date('2026-11-03T09:00:00Z'),
  };
  const original = composeLetter('request', jurisdiction, language, context);
  for (const kind of kinds) {
    const letter = composeLetter(kind, jurisdiction, language, context);
    const quoted = kind === 'followup' ? { subject: original.subject, text: original.text } : null;
    const html = renderLetter(
      { ...letter.document, recipient: { name: person.broker.name, address: person.broker.email }, quoted },
      settings,
    );
    previews.push({
      group: 'Letters to brokers',
      name: `${jurisdiction} ${language} ${kind}`,
      file: `letter-${jurisdiction}-${language}-${kind}`,
      subject: letter.subject,
      to: person.broker.email,
      from: sender.requests,
      text: quoted ? `${letter.text}\n\n---\n${quoted.subject}\n\n${quoted.text}` : letter.text,
      html,
      attachment: true,
    });
  }
}

mkdirSync(out, { recursive: true });
for (const preview of previews) {
  writeFileSync(join(out, `${preview.file}.html`), preview.html);
  writeFileSync(join(out, `${preview.file}.txt`), preview.text);
}

const kb = (value: string) => `${(Buffer.byteLength(value) / 1024).toFixed(1)} KB`;
const groups = [...new Set(previews.map((preview) => preview.group))];
const index = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(settings.brand)} e-mail previews</title>
<style>
body{margin:0;background:#f1f4fa;color:#0e1f3a;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}
main{max-width:980px;margin:0 auto;padding:40px 20px 64px}
h1{margin:0 0 4px;font-size:28px}h2{margin:36px 0 10px;font-size:18px}
p{margin:0;color:#55667f}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e1e7f2;border-radius:10px;overflow:hidden}
th,td{padding:9px 14px;text-align:left;border-top:1px solid #e1e7f2;vertical-align:top}
th{border-top:0;font:600 12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.08em;text-transform:uppercase;color:#55667f;background:#f8faff}
td.size{white-space:nowrap;color:#55667f;font-variant-numeric:tabular-nums}
a{color:#2f5fdb}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(settings.brand)} e-mail previews</h1>
<p>${previews.length} mails rendered with synthetic sample data. Open the HTML part or the plain-text alternative.</p>
${groups
  .map(
    (group) => `<h2>${escapeHtml(group)}</h2>
<table>
<tr><th>Mail</th><th>Subject</th><th>HTML</th><th>Text</th></tr>
${previews
  .filter((preview) => preview.group === group)
  .map(
    (preview) =>
      `<tr><td>${escapeHtml(preview.name)}</td><td>${escapeHtml(preview.subject)}</td><td class="size"><a href="${preview.file}.html">${kb(preview.html)}</a></td><td class="size"><a href="${preview.file}.txt">text</a></td></tr>`,
  )
  .join('\n')}
</table>`,
  )
  .join('\n')}
</main>
</body>
</html>
`;
writeFileSync(join(out, 'index.html'), index);
console.log(`Wrote ${previews.length} mails to ${out} (open index.html).`);

if (values.mailpit) {
  const endpoint = `${values.mailpit.replace(/\/+$/, '')}/api/v1/send`;
  const pdf = await renderAuthorizationPdf({
    id: '0193a5b2-7c00-7abc-8def-0123456789ab',
    signedName: 'Erika Mustermann',
    signedAt: new Date('2026-11-02T18:30:00Z'),
    country: 'DE',
    california: false,
    includeNewBrokers: true,
    agent: { name: settings.operator.name, address: settings.operator.address, brand: settings.brand },
    locale: 'de',
  });
  for (const preview of previews) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: { Email: preview.from, Name: settings.brand },
        To: [{ Email: preview.to }],
        Subject: preview.subject,
        Text: preview.text,
        HTML: preview.html,
        Tags: ['preview', preview.group],
        ...(preview.attachment
          ? {
              Attachments: [
                { Filename: 'authorisation.pdf', ContentType: 'application/pdf', Content: pdf.toString('base64') },
              ],
            }
          : {}),
      }),
    });
    if (!response.ok) throw new Error(`Mailpit refused ${preview.file}: ${response.status} ${await response.text()}`);
  }
  console.log(`Sent ${previews.length} mails to ${endpoint}.`);
}
