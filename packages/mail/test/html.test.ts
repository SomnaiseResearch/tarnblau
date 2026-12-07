import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { markFlowerRows } from '../src/html/pixels.ts';
import { color } from '../src/html/theme.ts';
import { typeset } from '../src/html/typeset.ts';
import {
  escapeHtml,
  headerSafe,
  html,
  type MailSettings,
  type NoticeMail,
  pageUrl,
  raw,
  renderLetter,
  renderNotice,
  safeUrl,
  sitePaths,
  siteUrl,
} from '../src/index.ts';
import { mailProblems, visibleText } from '../src/testing.ts';

const settings: MailSettings = {
  brand: 'Tarnblau',
  origin: 'https://tarnblau.example/',
  operator: { name: 'Example Operator GmbH', address: 'Example Street 1, 10115 Berlin', legal: ['HRB 1'] },
};

const notice: NoticeMail = {
  locale: 'en',
  subject: 'Confirm your e-mail address',
  preheader: 'Enter the code where you asked for it.',
  eyebrow: 'New account',
  headline: 'Confirm your',
  highlight: 'e-mail address.',
  compact: true,
  courier: true,
  blocks: [
    { type: 'paragraph', text: 'Hello, here is your code:' },
    { type: 'code', code: '48213907', label: 'Your code · Valid for 15 minutes' },
    { type: 'note', text: 'Do not share this code.' },
    { type: 'button', label: 'Open your dashboard', href: 'https://tarnblau.example/en/app' },
    { type: 'rule' },
    { type: 'paragraph', tone: 'muted', text: ['Or ', { text: 'reset your password', href: 'https://x.example/r' }] },
    {
      type: 'stats',
      tiles: [
        { value: 3, label: 'Replies', detail: 'Read and sorted', icon: 'reply' },
        { value: 2, label: 'Deletions confirmed', detail: 'Deleted', icon: 'check', tone: 'success' },
        { value: 1, label: 'With our team', detail: 'Our team takes over', icon: 'team' },
      ],
    },
  ],
  reason: 'You get this because you signed up.',
  action: { label: 'Turn off the weekly summary', href: 'https://tarnblau.example/en/app/settings' },
};

describe('escaping', () => {
  it('escapes every interpolated value but keeps nested markup', () => {
    const name = '<script>alert(1)</script>';
    expect(escapeHtml(`"${name}" & 'x'`)).toBe('&quot;&lt;script&gt;alert(1)&lt;/script&gt;&quot; &amp; &#39;x&#39;');
    const inner = html`<b>${name}</b>`;
    expect(html`<p title="${name}">${inner}${[name, raw('<i>ok</i>')]}${null}${false}</p>`.value).toBe(
      '<p title="&lt;script&gt;alert(1)&lt;/script&gt;"><b>&lt;script&gt;alert(1)&lt;/script&gt;</b>&lt;script&gt;alert(1)&lt;/script&gt;<i>ok</i></p>',
    );
  });

  it('allows only web and mail links', () => {
    expect(safeUrl('https://tarnblau.example/en/app?a=1&b=2')).toBe('https://tarnblau.example/en/app?a=1&b=2');
    expect(safeUrl('mailto:privacy@tarnblau.example')).toBe('mailto:privacy@tarnblau.example');
    expect(safeUrl('javascript:alert(1)')).toBe('#');
    expect(safeUrl('https://x.example/" onclick="alert(1)')).toBe('#');
  });

  it('removes line breaks from header values', () => {
    expect(headerSafe('Hello\r\nBcc: attacker@example.org')).toBe('Hello Bcc: attacker@example.org');
  });

  it('never lets names or brands inject markup into a mail', () => {
    const evil = '<script>alert(1)</script>';
    const mail = renderNotice(
      { ...notice, blocks: [{ type: 'paragraph', text: `Hello ${evil}` }], headline: evil, reason: evil },
      { ...settings, brand: evil, operator: { name: evil, address: evil } },
    );
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(mail.text).toContain(evil);
  });
});

describe('renderNotice', () => {
  const mail = renderNotice(notice, settings);

  it('passes the structural mail checks', () => {
    expect(mailProblems(mail.html, { lang: 'en', maxBytes: 55 * 1024 })).toEqual([]);
  });

  it('carries the content in the HTML and in the text alternative', () => {
    const visible = visibleText(mail.html);
    for (const part of [
      'Confirm your\ne-mail address.',
      'Hello, here is your code:',
      'Your code · Valid for 15 minutes',
      'Do not share this code.',
      'Open your dashboard',
      'Deletions confirmed',
      'You get this because you signed up.',
      'Example Operator GmbH · Example Street 1, 10115 Berlin',
      'HRB 1',
      'Privacy notice',
      'Legal notice',
      'No tracking pixels',
    ]) {
      expect(visible).toContain(part);
    }
    expect(visible).toContain('48213907');
    expect(mail.text).toContain('    48213907');
    expect(mail.text).toContain('Open your dashboard: https://tarnblau.example/en/app');
    expect(mail.text).toContain('Or reset your password (https://x.example/r)');
    expect(mail.text).toContain('3  Replies · Read and sorted');
    expect(mail.text).toContain('Privacy notice: https://tarnblau.example/en/privacy');
    expect(mail.text).toContain('Turn off the weekly summary: https://tarnblau.example/en/app/settings');
  });

  it('hides the preview line and keeps the code out of it', () => {
    expect(mail.html).toMatch(/<div class="preheader" style="display:none;[^"]*">Enter the code where you asked/);
    const preheader = mail.html.match(/<div class="preheader"[^>]*>([\s\S]*?)<\/div>/)![1]!;
    expect(preheader).not.toContain('48213907');
  });

  it('groups the code four and four without a space character', () => {
    expect(visibleText(mail.html)).not.toMatch(/4821\s+3907/);
    expect(mail.html).toMatch(
      /<span style="letter-spacing:6px">482<\/span><span style="letter-spacing:18px">1<\/span>/,
    );
  });

  it('marks the decoration as hidden and keeps the mark visible to Outlook', () => {
    // Every pixel of the mark sets its own 1 px font so Word cannot stretch the rows.
    const flower = mail.html.match(/<td bgcolor="#6194fa"[^>]*>/)![0];
    expect(flower).toContain('font-size:1px;line-height:1px');
    expect(mail.html).toContain('<!--[if !mso]><!--><table role="presentation" aria-hidden="true"');
  });
});

describe('renderLetter', () => {
  const letter = {
    language: 'de',
    subject: 'Antrag auf Löschung nach Art. 17 DSGVO · TB-7Q2K-9XRT',
    title: 'Antrag auf Löschung nach Art. 17 DSGVO',
    reference: 'TB-7Q2K-9XRT',
    blocks: [
      { kind: 'paragraph' as const, text: 'Sehr geehrte Damen und Herren,' },
      { kind: 'list' as const, items: [{ marker: '1.', text: 'alle Daten zu <script>x</script> löschen' }] },
      {
        kind: 'details' as const,
        rows: [
          { label: 'Name:', value: '<script>alert(1)</script>' },
          { label: 'E-Mail:', value: 'mika.muster@example.org' },
        ],
      },
      { kind: 'paragraph' as const, text: 'Bitte behalten Sie die Referenz TB-7Q2K-9XRT im Betreff bei.' },
      {
        kind: 'signature' as const,
        closing: 'Mit freundlichen Grüßen',
        lines: ['Example Operator GmbH', 'im Auftrag von Mika Muster'],
        contact: ['Example Street 1', 'privacy@tarnblau.example', 'https://tarnblau.example'],
      },
    ],
    recipient: { name: 'Beispiel Daten GmbH', address: 'datenschutz@beispiel-daten.example' },
  };
  const output = renderLetter(letter, settings);

  it('passes the structural mail checks', () => {
    expect(mailProblems(output, { lang: 'de', maxBytes: 40 * 1024 })).toEqual([]);
  });

  it('escapes personal data and links only the sender contact details', () => {
    expect(output).not.toContain('<script>');
    expect(output).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(output).toContain('href="mailto:privacy@tarnblau.example"');
    expect(output).toContain('href="https://tarnblau.example"');
    expect(output.match(/<a /g)).toHaveLength(2);
  });

  it('shows letterhead, recipient and reference without colours of a marketing mail', () => {
    const visible = visibleText(output);
    expect(visible).toContain('Tarnblau');
    expect(visible).toContain('Beispiel Daten GmbH');
    expect(visible).toContain('TB-7Q2K-9XRT');
    expect(output).not.toContain(':#2f5fdb;border-radius:8px');
    expect(output).not.toContain('class="btn');
  });

  it('sets the request reference of a letter in monospace', () => {
    const value = typeset('Referenz TB-7Q2K-9XRT im Betreff', { legal: true }).value;
    expect(value).toContain('class="m"');
    expect(value).toContain('>TB-7Q2K-9XRT</span>');
  });

  it('keeps citations together and lets addresses break after @', () => {
    expect(typeset('nach Art. 17 DSGVO und Art. 21 Abs. 2', { legal: true }).value).toBe(
      'nach <span style="white-space:nowrap">Art. 17 DSGVO</span> und <span style="white-space:nowrap">Art. 21</span> <span style="white-space:nowrap">Abs. 2</span>',
    );
    expect(typeset('mika.muster@beispiel-daten.example').value).toBe(
      '<span style="white-space:nowrap">mika.muster</span>@<wbr><span style="white-space:nowrap">beispiel-daten.example</span>',
    );
    expect(typeset('privacy@mail.a-very-long-company-name.example.').value).toBe(
      '<span style="white-space:nowrap">privacy</span>@<wbr><span style="white-space:nowrap">mail</span><wbr>.<span style="white-space:nowrap">a-very-long-company-name</span>.example.',
    );
    expect(typeset('E-Mail-Adresse').value).toBe('<span style="white-space:nowrap">E-Mail-Adresse</span>');
    expect(typeset('(siehe https://example.org/a).').value).toBe('(siehe https://<wbr>example.org/<wbr>a).');
    expect(typeset('Nous demandons : la suppression', { legal: true }).value).toBe(
      'Nous <span style="white-space:nowrap">demandons :</span> la suppression',
    );
  });

  it('typesets crafted text in linear time', () => {
    for (const text of [
      '@'.repeat(30_000),
      `${'a@'.repeat(15_000)}.`,
      `x@${'.'.repeat(30_000)}y`,
      'a.'.repeat(20_000),
      'a'.repeat(30_000),
      '1'.repeat(30_000),
      `${'x'.repeat(30_000)} :`,
    ]) {
      const started = performance.now();
      typeset(text, { legal: true });
      expect(performance.now() - started).toBeLessThan(500);
    }
  });
});

describe('colours', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
    const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
  };
  const contrast = (a: string, b: string) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light! + 0.05) / (dark! + 0.05);
  };

  it('keep every text at a contrast of at least 4.5:1, in light and in dark mode', () => {
    const pairs: Array<[string, string, string]> = [
      ['body', color.foreground, color.card],
      ['muted', color.mutedForeground, color.card],
      ['muted on the page and tiles', color.mutedForeground, color.muted],
      ['muted on the success tile', color.mutedForeground, color.successSoft],
      ['success on its tile', color.leaf600, color.successSoft],
      ['link', color.primary, color.card],
      ['link on the page', color.primary, color.muted],
      ['button', '#ffffff', color.primary],
      ['eyebrow', color.petal300, color.pillBackground],
      ['highlight and dateline', color.ink300, color.ink950],
      ['code', color.sun300, color.ink900],
      ['code label', color.petal300, color.ink900],
      ['note', color.foreground, color.petal50],
      ['reference', color.ink900, color.muted],
      ['dark text', color.accent, color.ink800],
      ['dark muted', color.ink300, color.ink800],
      ['dark link', color.petal300, color.ink800],
      ['dark muted on tiles and sheet', color.ink300, color.ink900],
      ['dark success', color.darkSuccessText, color.darkSuccess],
      ['dark muted on the success tile', color.ink300, color.darkSuccess],
      ['dark footer', color.ink300, color.ink950],
    ];
    for (const [name, text, background] of pairs) expect(contrast(text, background), name).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the pixel mark', () => {
  it('matches the flower of docs/assets/mark.svg', () => {
    expect(markFlowerRows).toHaveLength(16);
    expect(markFlowerRows[0]).toBe('.......llll.......');
    expect(markFlowerRows[7]).toBe('bbbbbbbywyybbbbbdd');
    expect(markFlowerRows[15]).toBe('...bddd...dddd....');
  });
});

describe('site links', () => {
  it('match the translated paths of the website', () => {
    const routing = readFileSync(new URL('../../../apps/web/src/i18n/routing.ts', import.meta.url), 'utf8');
    for (const [page, paths] of Object.entries(sitePaths)) {
      expect(routing, page).toContain(`en: '${paths.en}', de: '${paths.de}'`);
    }
    expect(siteUrl('https://x.example/', 'de', 'settings')).toBe('https://x.example/de/einstellungen');
  });

  it('lead to the app on its own host and to the website for the legal pages', () => {
    const split = { origin: 'https://x.example', appOrigin: 'https://app.x.example' };
    expect(pageUrl(split, 'de', 'app')).toBe('https://app.x.example/de/uebersicht');
    expect(pageUrl(split, 'en', 'login')).toBe('https://app.x.example/en/login');
    expect(pageUrl(split, 'de', 'privacy')).toBe('https://x.example/de/datenschutz');
    expect(pageUrl({ origin: 'https://x.example' }, 'de', 'settings')).toBe('https://x.example/de/einstellungen');
  });
});
