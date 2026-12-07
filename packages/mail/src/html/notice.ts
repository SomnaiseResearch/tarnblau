import {
  button,
  codeBox,
  heading,
  link,
  note,
  paragraph,
  rule,
  type StatTile,
  stack,
  statTiles,
} from './components.ts';
import { html, join, type SafeHtml } from './escape.ts';
import { band, card, documentShell, footer } from './layout.ts';
import { type SiteLocale, siteUrl } from './links.ts';
import type { IconName } from './pixels.ts';
import { typeset } from './typeset.ts';

/** Who sends the mail. Nothing in the layout is tied to one brand or operator. */
export interface MailSettings {
  /** Brand name shown in the header, for example TB_BRAND_NAME. */
  brand: string;
  /** Public origin of the website, for links. */
  origin: string;
  /** Origin of the app (account pages, sign-in) when it has its own host; the website's origin otherwise. */
  appOrigin?: string;
  operator: {
    name: string;
    address: string;
    /** Register entry, representatives and similar details, shown as given. */
    legal?: readonly string[];
  };
}

/** Running text with optional links. */
export type Inline = string | ReadonlyArray<string | { text: string; href: string }>;

export type NoticeBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: Inline; tone?: 'default' | 'muted' }
  | { type: 'code'; code: string; label: string }
  | { type: 'button'; label: string; href: string }
  | { type: 'note'; text: Inline; icon?: IconName }
  | { type: 'stats'; tiles: readonly StatTile[] }
  | { type: 'rule' };

/** A mail to a user: account notices, codes and the weekly digest. */
export interface NoticeMail {
  locale: SiteLocale;
  subject: string;
  /** Hidden preview text. Never put codes here: previews show on lock screens. */
  preheader: string;
  eyebrow: string;
  headline: string;
  /** Second headline line in the lighter petal tone. */
  highlight?: string;
  /** Small line above the headline, for example the period of a digest. */
  dateline?: string;
  compact?: boolean;
  courier?: boolean;
  blocks: readonly NoticeBlock[];
  /** Why the person gets this mail. */
  reason: string;
  /** An extra footer link, for example to turn the digest off. */
  action?: { label: string; href: string };
}

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

const CHROME: Record<SiteLocale, { privacy: string; imprint: string; badge: string }> = {
  de: { privacy: 'Datenschutzhinweise', imprint: 'Impressum', badge: 'Ohne Tracking-Pixel' },
  en: { privacy: 'Privacy notice', imprint: 'Legal notice', badge: 'No tracking pixels' },
};

function inlineHtml(value: Inline): SafeHtml {
  if (typeof value === 'string') return typeset(value);
  return join(value.map((part) => (typeof part === 'string' ? typeset(part) : link(typeset(part.text), part.href))));
}

function inlineText(value: Inline): string {
  if (typeof value === 'string') return value;
  return value.map((part) => (typeof part === 'string' ? part : `${part.text} (${part.href})`)).join('');
}

function blockHtml(block: NoticeBlock): SafeHtml {
  switch (block.type) {
    case 'heading':
      return heading(typeset(block.text));
    case 'paragraph':
      return paragraph(inlineHtml(block.text), { tone: block.tone });
    case 'code':
      return codeBox(block.code, block.label);
    case 'button':
      return button(block.label, block.href);
    case 'note':
      return note(inlineHtml(block.text), block.icon);
    case 'stats':
      return statTiles(block.tiles);
    case 'rule':
      return rule();
  }
}

function blockText(block: NoticeBlock): string {
  switch (block.type) {
    case 'heading':
      return block.text;
    case 'paragraph':
    case 'note':
      return inlineText(block.text);
    case 'code':
      return `    ${block.code}\n\n${block.label}`;
    case 'button':
      return `${block.label}: ${block.href}`;
    case 'stats': {
      const width = Math.max(...block.tiles.map((tile) => String(tile.value).length));
      return block.tiles
        .map((tile) => `  ${String(tile.value).padStart(width)}  ${tile.label} · ${tile.detail}`)
        .join('\n');
    }
    case 'rule':
      return '';
  }
}

/** Gap after a block: tighter around the code panel, wider around rules and buttons. */
function gapAfter(block: NoticeBlock, next: NoticeBlock | undefined): number {
  if (!next) return 0;
  if (block.type === 'rule' || next.type === 'rule') return 24;
  if (block.type === 'code' || next.type === 'code') return 20;
  if (block.type === 'button' || next.type === 'button') return 24;
  if (block.type === 'stats' || next.type === 'stats') return 24;
  return 16;
}

/** Renders a user mail as HTML and as the plain-text alternative with the same content. */
export function renderNotice(mail: NoticeMail, settings: MailSettings): RenderedMail {
  const chrome = CHROME[mail.locale];
  const links = html`${link(chrome.privacy, siteUrl(settings.origin, mail.locale, 'privacy'))} &nbsp;·&nbsp; ${link(
    chrome.imprint,
    siteUrl(settings.origin, mail.locale, 'imprint'),
  )}`;
  const content = stack(
    mail.blocks.map((block, index) => ({ html: blockHtml(block), gap: gapAfter(block, mail.blocks[index + 1]) })),
  );
  const body = html`${band({
    brand: settings.brand,
    eyebrow: mail.eyebrow,
    headline: mail.headline,
    highlight: mail.highlight,
    dateline: mail.dateline,
    compact: mail.compact,
    courier: mail.courier,
  })}${card(content)}${footer({
    reason: mail.reason,
    action: mail.action ? link(mail.action.label, mail.action.href) : undefined,
    operator: settings.operator,
    links,
    badge: chrome.badge,
    flower: true,
  })}`;
  const htmlDocument = documentShell({ lang: mail.locale, title: mail.subject, preheader: mail.preheader, body });

  const legal = (settings.operator.legal ?? []).filter(Boolean);
  const heading = [mail.headline, mail.highlight].filter(Boolean).join(' ');
  const lines = [
    heading,
    ...(mail.dateline ? [mail.dateline] : []),
    '',
    mail.blocks
      .map(blockText)
      .filter((value) => value !== '')
      .join('\n\n'),
    '',
    '-- ',
    mail.reason,
    ...(mail.action ? [`${mail.action.label}: ${mail.action.href}`] : []),
    `${settings.operator.name} · ${settings.operator.address}`,
    ...(legal.length ? [legal.join(' · ')] : []),
    `${chrome.privacy}: ${siteUrl(settings.origin, mail.locale, 'privacy')}`,
    `${chrome.imprint}: ${siteUrl(settings.origin, mail.locale, 'imprint')}`,
  ];
  return { subject: mail.subject, text: `${lines.join('\n')}\n`, html: htmlDocument };
}
