import { type HtmlValue, html, raw, type SafeHtml } from './escape.ts';
import { mark, sceneFlower, star, swallow, swallowWidth } from './pixels.ts';
import { color, EXACT, MONO, SANS, text } from './theme.ts';
import { typeset } from './typeset.ts';

const exact = raw(EXACT);

/**
 * The one style block. Inline styles carry the phone layout, so a client that drops this block still shows a
 * correct, compact mail. Base rules here give Outlook on Windows (which ignores media queries) and desktop
 * clients the roomier sizes; the max-width queries take them back on phones. Outlook gets Segoe UI and Consolas
 * from the base rules, everyone else gets the system stacks back inside a media query Outlook does not read.
 * Rules that some webmail sanitisers dislike (attribute and id selectors) come last, so nothing before them is
 * lost if a client stops reading there.
 */
const CSS = [
  'body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}',
  'table,td{mso-table-lspace:0pt;mso-table-rspace:0pt}',
  ".f{font-family:'Segoe UI',Arial,sans-serif!important}",
  ".m{font-family:Consolas,'Courier New',monospace!important}",
  '.gutter{padding-left:16px!important;padding-right:16px!important}',
  '.pad,.sheet-pad{padding-left:44px!important;padding-right:44px!important}',
  '.h1{font-size:36px!important;line-height:42px!important}',
  '.code{font-size:40px!important;line-height:48px!important}',
  '.tile{padding:16px 18px 15px!important}',
  '.num{font-size:34px!important;line-height:40px!important}',
  '.lh-ref{width:168px!important}',
  `@media (min-width:1px){.f{font-family:${SANS}!important}.m{font-family:${MONO}!important}}`,
  '@media (max-width:620px){',
  '.gutter{padding-left:12px!important;padding-right:12px!important}',
  '.pad,.sheet-pad{padding-left:22px!important;padding-right:22px!important}',
  '.band-top{padding-top:22px!important}',
  '.h1{font-size:28px!important;line-height:34px!important}',
  '.code{font-size:32px!important;line-height:42px!important}',
  '.tile{padding:14px 14px 13px!important}',
  '.num{font-size:30px!important;line-height:36px!important}',
  '.btn-t{width:100%!important}',
  '.btn-a{display:block!important}',
  '.lh-ref{width:auto!important}',
  '}',
  '@media (max-width:400px){.hide-s{display:none!important}}',
  '@media (max-width:480px){',
  '.tile,.tile-gap{display:block!important;width:auto!important}',
  '.tile-gap{height:12px!important}',
  '.code{font-size:28px!important;line-height:38px!important}',
  '}',
  '@media (prefers-color-scheme:dark){',
  `.dm-page{background-color:${color.ink950}!important}`,
  `.dm-card{background-color:${color.ink800}!important;border-color:${color.ink700}!important;border-bottom-color:#030912!important}`,
  `.dm-sheet{background-color:${color.ink900}!important;border-color:${color.ink700}!important;border-bottom-color:#030912!important}`,
  `.dm-text{color:${color.accent}!important}`,
  '.dm-strong{color:#ffffff!important}',
  `.dm-muted{color:${color.ink300}!important}`,
  `.dm-link{color:${color.petal300}!important}`,
  `.dm-rule,.dm-hair{border-color:${color.ink700}!important}`,
  `.dm-book{border-color:${color.ink300}!important}`,
  `.dm-tile{background-color:${color.ink900}!important;border-color:${color.ink700}!important}`,
  `.dm-ok{background-color:${color.darkSuccess}!important;border-color:${color.darkSuccessBorder}!important}`,
  `.dm-oktext{color:${color.darkSuccessText}!important}`,
  `.dm-code{background-color:${color.ink950}!important}`,
  `.dm-note{background-color:${color.ink900}!important;border-color:${color.ink600}!important}`,
  `.dm-chip{background-color:${color.ink800}!important;border-color:${color.ink600}!important;color:${color.accent}!important}`,
  `.dm-quote{border-color:${color.ink600}!important}`,
  '}',
  '@media print{',
  '.dm-band{background-color:#ffffff!important}',
  `.on-dark{color:${color.foreground}!important}`,
  `.on-dark-soft{color:${color.primary}!important}`,
  `.pill{background-color:#ffffff!important;border-color:${color.input}!important}`,
  `.code{color:${color.ink900}!important}`,
  '.px,.px td{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}',
  '}',
  `[data-ogsc] .dm-text{color:${color.accent}!important}`,
  '[data-ogsc] .dm-strong{color:#ffffff!important}',
  `[data-ogsc] .dm-muted{color:${color.ink300}!important}`,
  `[data-ogsc] .dm-link{color:${color.petal300}!important}`,
  `[data-ogsc] .dm-oktext{color:${color.darkSuccessText}!important}`,
  `[data-ogsb] .dm-page{background-color:${color.ink950}!important}`,
  `[data-ogsb] .dm-card{background-color:${color.ink800}!important}`,
  `[data-ogsb] .dm-sheet{background-color:${color.ink900}!important}`,
  `[data-ogsb] .dm-tile,[data-ogsb] .dm-note{background-color:${color.ink900}!important}`,
  `[data-ogsb] .dm-ok{background-color:${color.darkSuccess}!important}`,
  `[data-ogsb] .dm-code{background-color:${color.ink950}!important}`,
  'a[x-apple-data-detectors],#MessageViewBody a{color:inherit!important;text-decoration:none!important;font-size:inherit!important;font-family:inherit!important;font-weight:inherit!important;line-height:inherit!important}',
  // Samsung Email wraps every mail in #MessageViewBody: only its auto-detected links lose their colour, ours keep it.
  `#MessageViewBody a.dm-link{color:${color.primary}!important;text-decoration:underline!important}`,
  '#MessageViewBody a.btn-a{color:#ffffff!important}',
].join('');

/**
 * A hidden preview line for the inbox list, followed by invisible padding so clients do not pull body text into
 * the preview. Text and padding sit in separate elements, so a reply that quotes the mail as plain text keeps the
 * preview line intact (the reply classifier recognises quoted lines of our own letters).
 */
function preheader(value: string): SafeHtml {
  const hidden =
    'display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:transparent';
  return html`<div class="preheader" style="${raw(hidden)}">${value}</div><div style="${raw(hidden)}">${raw('&#847;&zwnj;&nbsp;'.repeat(24))}</div>`;
}

/** The fluid 600 px column, pinned to 600 px in Outlook by a ghost table. */
export function column(inner: HtmlValue, options: { style?: string } = {}): SafeHtml {
  return html`<!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" align="center"><tr><td><![endif]--><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" align="center" style="border-collapse:separate;max-width:600px;${raw(options.style ?? '')}">${inner}</table><!--[if mso]></td></tr></table><![endif]-->`;
}

export function documentShell(input: { lang: string; title: string; preheader: string; body: SafeHtml }): string {
  return html`<!DOCTYPE html>
<html lang="${input.lang}" dir="ltr" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${input.title}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>${raw(CSS)}</style>
</head>
<body class="dm-page" style="margin:0;padding:0;width:100%;background-color:${color.muted};-webkit-font-smoothing:antialiased">
<div role="article" aria-roledescription="email" aria-label="${input.title}" lang="${input.lang}" dir="ltr" style="font-size:16px">
${preheader(input.preheader)}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="${color.muted}" class="dm-page" style="border-collapse:collapse;background-color:${color.muted}">${input.body}</table>
</div>
</body>
</html>
`.value;
}

/** One strip of night sky: cells with percentage widths, each with at most one star at its own height. */
function sky(height: number, stars: ReadonlyArray<{ width: string; top?: number; right?: boolean; art?: SafeHtml }>) {
  const cells = stars.map(
    (item, index) =>
      html`<td width="${item.width}" align="${item.right ? 'right' : 'left'}" valign="top"${index === 0 ? raw(` height="${height}"`) : ''} style="padding-top:${item.top ?? 0}px;font-size:1px;line-height:1px;${exact}">${item.art ?? ''}</td>`,
  );
  return html`<table role="presentation" aria-hidden="true" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse"><tr>${cells}</tr></table>`;
}

const STAR = {
  dim: color.starDim,
  mid: color.starMid,
  bright: color.starBright,
};

/** Small uppercase label with the site's sun square in front; a pill on the night band. */
export function eyebrow(label: string, options: { pill?: boolean; tone?: string } = {}): SafeHtml {
  const pill = options.pill ?? true;
  const inner = html`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td width="6" valign="middle" style="width:6px"><table role="presentation" aria-hidden="true" cellpadding="0" cellspacing="0" border="0" width="6" style="border-collapse:collapse"><tr><td width="6" height="6" bgcolor="${color.sun400}" style="font-size:1px;line-height:1px"></td></tr></table></td><td valign="middle" style="padding-left:9px"><span class="m${pill ? ' on-dark-soft' : ' dm-muted'}" style="${raw(text.label)};white-space:nowrap;color:${options.tone ?? (pill ? color.petal300 : color.mutedForeground)}">${label}</span></td></tr></table>`;
  if (!pill) return inner;
  return html`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate"><tr><td class="pill" bgcolor="${color.pillBackground}" style="background-color:${color.pillBackground};border:1px solid ${color.pillBorder};border-radius:999px;padding:7px 14px 7px 12px">${inner}</td></tr></table>`;
}

function brandName(brand: string, options: { size: number; tone: 'light' | 'dark' }): SafeHtml {
  const light = options.tone === 'light';
  return html`<span class="f ${light ? 'on-dark' : 'dm-strong'}" style="font-family:${raw(SANS)};font-size:${options.size}px;line-height:${options.size + 4}px;font-weight:700;letter-spacing:-0.2px;color:${light ? '#ffffff' : color.ink900};word-break:break-word;${exact}">${typeset(brand)}</span>`;
}

export interface BandInput {
  brand: string;
  eyebrow: string;
  headline: string;
  highlight?: string;
  dateline?: string;
  /** Code mails: less height, so the code is visible without scrolling on small phones. */
  compact?: boolean;
  /** Show the courier swallow (hidden on small phones and in Outlook). */
  courier?: boolean;
}

/** The night band of the user mails, ending with the top edge of the white card that overlaps it. */
export function band(input: BandInput): SafeHtml {
  const cluster = html`<table role="presentation" aria-hidden="true" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td valign="top" style="padding:0 26px 0 0">${star('plus', 3, STAR.bright)}</td><td valign="top" style="padding:12px 0 0">${star('spark', 4, color.sun400, '#ffe5ab')}</td></tr></table>`;
  const brandRow = html`<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse"><tr><td width="48" valign="middle" style="width:48px">${mark(2)}</td><td valign="middle" style="padding-left:12px">${brandName(input.brand, { size: 20, tone: 'light' })}</td><td class="hide-s" width="64" valign="top" align="right" style="width:64px">${cluster}</td></tr></table>`;
  const courier = input.courier
    ? html`<td class="hide-s" valign="bottom" align="right" width="${swallowWidth}" style="width:${swallowWidth}px">${swallow()}</td>`
    : '';
  const besidePill = input.compact
    ? html`<td valign="bottom" style="padding-left:12px">${sky(28, [{ width: '55%' }, { width: '45%', top: 6, art: star('plus', 2, STAR.dim) }])}</td>`
    : html`<td valign="bottom" style="padding-left:12px">${sky(30, [
        { width: '30%' },
        { width: '26%', top: 4, art: star('dot', 3, STAR.bright) },
        { width: '26%', top: 18, art: star('plus', 3, STAR.dim) },
        { width: '18%', top: 0, right: true, art: star('dot', 3, STAR.mid) },
      ])}</td>`;
  const eyebrowRow = html`<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse"><tr><td valign="bottom" style="padding-bottom:4px">${eyebrow(input.eyebrow)}</td>${besidePill}${courier}</tr></table>`;
  const headline = html`<h1 class="f h1 on-dark" style="margin:0;font-family:${raw(SANS)};font-size:28px;line-height:34px;font-weight:700;letter-spacing:-0.6px;color:#ffffff;${exact}">${typeset(input.headline)}${input.highlight ? html`<br><span class="on-dark-soft" style="color:${color.petal300}">${typeset(input.highlight)}</span>` : ''}</h1>`;
  const dateline = input.dateline
    ? html`<tr><td style="padding:16px 0 0"><span class="m on-dark-soft" style="${raw(text.label)};letter-spacing:1px;color:${color.ink300}">${input.dateline}</span></td></tr>`
    : '';
  const rows = input.compact
    ? html`<tr><td class="band-top" style="padding:22px 0 0">${brandRow}</td></tr>
<tr><td style="padding:16px 0 0">${eyebrowRow}</td></tr>${dateline}
<tr><td style="padding:14px 0 0">${headline}</td></tr>
<tr><td>${sky(26, [{ width: '62%' }, { width: '24%', top: 12, art: star('dot', 2, STAR.mid) }, { width: '14%', right: true, top: 4, art: star('plus', 2, STAR.dim) }])}</td></tr>`
    : html`<tr><td class="band-top" style="padding:28px 0 0">${brandRow}</td></tr>
<tr><td>${sky(34, [
        { width: '6%' },
        { width: '14%', top: 20, art: star('plus', 2, STAR.dim) },
        { width: '22%', top: 4, art: star('dot', 3, STAR.mid) },
        { width: '20%', top: 16, art: star('plus', 3, STAR.mid) },
        { width: '15%', top: 0, art: star('dot', 2, STAR.bright) },
        { width: '14%', top: 26, art: star('dot', 3, STAR.dim) },
        { width: '9%', top: 8, right: true, art: star('plus', 2, STAR.mid) },
      ])}</td></tr>
<tr><td>${eyebrowRow}</td></tr>${dateline}
<tr><td style="padding:16px 0 0">${headline}</td></tr>
<tr><td>${sky(46, [
        { width: '4%', top: 30, art: star('dot', 3, STAR.mid) },
        { width: '26%' },
        { width: '20%', top: 8, art: star('plus', 3, STAR.dim) },
        { width: '22%', top: 28, art: star('dot', 2, STAR.bright) },
        { width: '16%', top: 12, art: star('plus', 2, STAR.mid) },
        { width: '12%', top: 34, right: true, art: star('dot', 3, STAR.mid) },
      ])}</td></tr>`;
  const cardTop = html`<tr><td class="dm-card" height="${input.compact ? 28 : 34}" bgcolor="${color.card}" style="height:${input.compact ? 28 : 34}px;background-color:${color.card};border:1px solid ${color.border};border-bottom:0;border-radius:16px 16px 0 0;font-size:1px;line-height:1px;${exact}">&nbsp;</td></tr>`;
  return html`<tr><td class="gutter dm-band" align="center" bgcolor="${color.ink950}" style="background-color:${color.ink950};padding:0 12px">${column(html`${rows}${cardTop}`)}</td></tr>`;
}

/** The rest of the card on the light page. Its bottom border is the site's hard offset shadow. */
export function card(content: SafeHtml): SafeHtml {
  return html`<tr><td class="gutter" align="center" style="padding:0 12px">${column(
    html`<tr><td class="dm-card pad" bgcolor="${color.card}" style="background-color:${color.card};border:1px solid ${color.border};border-top:0;border-bottom:4px solid ${color.input};border-radius:0 0 16px 16px;padding:0 22px 34px;overflow-wrap:break-word;word-wrap:break-word">${content}</td></tr>`,
  )}</td></tr>`;
}

export interface FooterInput {
  reason?: string;
  action?: SafeHtml;
  operator: { name: string; address: string; legal?: readonly string[] };
  links?: SafeHtml;
  badge?: string;
  flower?: boolean;
  align?: 'center' | 'left';
}

/** Footer under the card: why the mail came, the operator, legal links and the no-tracking note. */
export function footer(input: FooterInput): SafeHtml {
  const align = input.align ?? 'center';
  const small = raw(text.small);
  const line = (content: HtmlValue, top = 10) =>
    html`<tr><td align="${align}" class="f dm-muted" style="padding:${top}px 8px 0;${small}">${content}</td></tr>`;
  const legal = (input.operator.legal ?? []).filter(Boolean);
  const rows = html`${input.flower ? html`<tr><td align="${align}" style="padding:32px 8px 0">${sceneFlower()}</td></tr>` : ''}${
    input.reason ? line(typeset(input.reason), input.flower ? 12 : 28) : ''
  }${input.action ? line(input.action, 6) : ''}${line(
    html`${typeset(input.operator.name)} · ${typeset(input.operator.address)}`,
    input.reason || input.flower ? 10 : 22,
  )}${legal.length ? line(typeset(legal.join(' · ')), 4) : ''}${input.links ? line(input.links) : ''}${
    input.badge
      ? html`<tr><td align="${align}" style="padding:20px 8px 0">${eyebrow(input.badge, { pill: false })}</td></tr>`
      : ''
  }<tr><td style="padding:0 0 40px;font-size:1px;line-height:1px">&nbsp;</td></tr>`;
  return html`<tr><td class="gutter" align="center" style="padding:0 12px">${column(rows)}</td></tr>`;
}

export interface LetterheadInput {
  brand: string;
  reference: string;
}

/**
 * The sheet of a formal letter: a light letterhead (it prints, and survives ticket systems that drop background
 * colours) with the mark, the brand and the reference, closed by the sun rule; then the content. Brand and
 * reference are two inline blocks, so on a narrow screen the reference wraps below the brand even when the
 * client drops the style block; Outlook gets a two-cell table instead.
 */
export function sheet(input: LetterheadInput, content: SafeHtml): SafeHtml {
  const reference = html`<table role="presentation" align="right" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate"><tr><td class="dm-chip m" bgcolor="${color.muted}" style="background-color:${color.muted};border:1px solid ${color.border};border-radius:6px;padding:5px 9px;font-family:${raw(MONO)};font-size:13px;line-height:18px;font-weight:600;letter-spacing:0.6px;color:${color.ink900};white-space:nowrap;${exact}">${input.reference}</td></tr></table>`;
  const brand = html`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td width="48" valign="middle" style="width:48px">${mark(2)}</td><td valign="middle" style="padding-left:12px">${brandName(input.brand, { size: 18, tone: 'dark' })}</td></tr></table>`;
  const head = html`<!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td valign="middle"><![endif]--><div style="display:inline-block;width:100%;max-width:340px;vertical-align:middle;font-size:16px">${brand}</div><!--[if mso]></td><td valign="middle" align="right"><![endif]--><div class="lh-ref" style="display:inline-block;vertical-align:middle;padding:8px 0;font-size:16px">${reference}</div><!--[if mso]></td></tr></table><![endif]-->`;
  return html`<tr><td class="gutter" align="center" style="padding:24px 12px 0">${column(
    html`<tr><td class="dm-sheet" bgcolor="${color.card}" style="background-color:${color.card};border:1px solid ${color.border};border-bottom:3px solid ${color.input};border-radius:12px">${html`<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse"><tr><td class="sheet-pad" style="padding:20px 22px 20px;border-bottom:3px solid ${color.sun400};font-size:0">${head}</td></tr><tr><td class="sheet-pad" style="padding:26px 22px 34px;overflow-wrap:break-word;word-wrap:break-word">${content}</td></tr></table>`}</td></tr>`,
  )}</td></tr>`;
}
