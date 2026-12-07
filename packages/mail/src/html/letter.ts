import { heading, keyValueTable, numberedList, paragraph, quote, rule, signature, stack } from './components.ts';
import { html, raw, type SafeHtml } from './escape.ts';
import { documentShell, sheet } from './layout.ts';
import type { MailSettings } from './notice.ts';
import { color, EXACT, SANS } from './theme.ts';
import { typeset } from './typeset.ts';

/**
 * Formal letters to data brokers. The HTML shows exactly the words of the plain-text letter, block by block:
 * paragraphs, the numbered demands, the identifier lines as a key value table and the signature. Only the
 * letterhead (brand, reference) and the recipient line come from the message itself. No colour beyond the
 * letterhead rule, no images, no links except the sender's own contact details.
 */
export type LetterBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: ReadonlyArray<{ marker: string; text: string }> }
  | { kind: 'details'; rows: ReadonlyArray<{ label: string; value: string }> }
  | { kind: 'signature'; closing: string; lines: readonly string[]; contact: readonly string[] };

export interface FormalLetter {
  /** Language of the letter, for the lang attribute. */
  language: string;
  subject: string;
  /** The subject without the reference, shown as the heading. */
  title: string;
  reference: string;
  blocks: readonly LetterBlock[];
  /** The broker the letter goes to, shown like the address field of a paper letter. */
  recipient?: { name: string; address: string } | null;
  /** The original request, quoted under a reminder exactly as in the plain text. */
  quoted?: { subject: string; text: string } | null;
}

const exact = raw(EXACT);

function blockHtml(block: LetterBlock): SafeHtml {
  switch (block.kind) {
    case 'paragraph':
      return paragraph(typeset(block.text, { legal: true }));
    case 'list':
      return numberedList(block.items);
    case 'details':
      return keyValueTable(block.rows);
    case 'signature':
      return signature(block);
  }
}

/** The letter itself: heading and blocks, without letterhead and recipient. */
export function renderLetterBody(letter: Pick<FormalLetter, 'title' | 'blocks' | 'quoted'>): SafeHtml {
  const title = heading(typeset(letter.title, { legal: true }), { level: 1 });
  const blocks = [
    { html: title, gap: 20 },
    ...letter.blocks.map((block, index) => {
      const next = letter.blocks[index + 1];
      const gap = block.kind === 'details' || next?.kind === 'details' || next?.kind === 'signature' ? 20 : 16;
      return { html: blockHtml(block), gap };
    }),
  ];
  if (letter.quoted) {
    blocks.at(-1)!.gap = 28;
    blocks.push({ html: rule(), gap: 20 }, { html: quote(letter.quoted.subject, letter.quoted.text), gap: 0 });
  }
  return stack(blocks);
}

function recipientBlock(recipient: NonNullable<FormalLetter['recipient']>): SafeHtml {
  return html`<p class="f dm-strong" style="margin:0;font-family:${raw(SANS)};font-size:16px;line-height:24px;font-weight:700;color:${color.foreground};${exact}">${typeset(recipient.name)}</p><p class="f dm-muted" style="margin:0;font-family:${raw(SANS)};font-size:15px;line-height:22px;color:${color.mutedForeground};${exact}">${typeset(recipient.address)}</p>`;
}

/** The opening sentence after the salutation as the inbox preview, starting with a capital letter. */
function previewText(letter: FormalLetter): string {
  const paragraphs = letter.blocks.filter((block) => block.kind === 'paragraph');
  const text = paragraphs[1]?.text ?? paragraphs[0]?.text ?? letter.title;
  return text.charAt(0).toLocaleUpperCase(letter.language) + text.slice(1);
}

/**
 * Renders a letter in the formal layout. The plain-text letter stays the text part of the message; the business
 * details sit in the signature of both, so the HTML adds no footer of its own.
 */
export function renderLetter(letter: FormalLetter, settings: MailSettings): string {
  const content = html`${letter.recipient ? html`${recipientBlock(letter.recipient)}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse"><tr><td height="24" style="height:24px;font-size:1px;line-height:1px">&nbsp;</td></tr></table>` : ''}${renderLetterBody(letter)}`;
  const body = sheet({ brand: settings.brand, reference: letter.reference }, content);
  return documentShell({ lang: letter.language, title: letter.subject, preheader: previewText(letter), body });
}
