import { type HtmlValue, html, raw, type SafeHtml, safeUrl } from './escape.ts';
import { type IconName, icon, star } from './pixels.ts';
import { color, EXACT, MONO, SANS, text } from './theme.ts';
import { typeset } from './typeset.ts';

/**
 * Content components. Everything that matters is inline CSS on table cells, because Outlook on Windows ignores
 * padding on most other elements; classes only hook into the single style block (wider screens, dark mode).
 */

const exact = raw(EXACT);

/** A layout table: role=presentation, no spacing, collapsed borders unless rounded corners need `separate`. */
export function table(
  inner: HtmlValue,
  options: { width?: string | null; className?: string; style?: string; separate?: boolean } = {},
): SafeHtml {
  const width = options.width === undefined ? '100%' : options.width;
  return html`<table role="presentation" cellpadding="0" cellspacing="0" border="0"${width === null ? '' : raw(` width="${width}"`)}${options.className ? raw(` class="${options.className}"`) : ''} style="border-collapse:${options.separate ? 'separate' : 'collapse'};${raw(options.style ?? '')}">${inner}</table>`;
}

/** Stacks blocks in one column with reliable gaps (table rows, not margins). */
export function stack(blocks: ReadonlyArray<{ html: SafeHtml; gap?: number }>): SafeHtml {
  const rows = blocks.map(
    (block, index) =>
      html`<tr><td style="padding:0 0 ${index === blocks.length - 1 ? 0 : (block.gap ?? 18)}px">${block.html}</td></tr>`,
  );
  return table(rows);
}

/** A heading inside the card or the letter sheet, for example the subject line of a letter. */
export function heading(content: SafeHtml, options: { level?: 1 | 2 } = {}): SafeHtml {
  const tag = raw(`h${options.level ?? 2}`);
  return html`<${tag} class="f dm-strong" style="margin:0;font-family:${raw(SANS)};font-size:20px;line-height:28px;font-weight:700;letter-spacing:-0.2px;color:${color.foreground};${exact}">${content}</${tag}>`;
}

export function paragraph(content: SafeHtml, options: { tone?: 'default' | 'muted'; style?: string } = {}): SafeHtml {
  const muted = options.tone === 'muted';
  return html`<p class="f ${muted ? 'dm-muted' : 'dm-text'}" style="margin:0;${raw(muted ? text.muted : text.body)};${raw(options.style ?? '')}">${content}</p>`;
}

export function link(label: HtmlValue, href: string, options: { style?: string } = {}): SafeHtml {
  return html`<a class="dm-link" href="${safeUrl(href)}" style="color:${color.primary};text-decoration:underline;${raw(options.style ?? '')}">${label}</a>`;
}

/** A hairline between sections. */
export function rule(): SafeHtml {
  return table(
    html`<tr><td class="dm-rule" height="1" style="height:1px;border-top:1px solid ${color.border};font-size:1px;line-height:1px;${exact}">&nbsp;</td></tr>`,
  );
}

/**
 * The code panel: a small night screen with the label on top and the digits in sun yellow. The two groups of
 * four are spaced with letter-spacing, not a space character, so copying still yields the bare digits that the
 * digits-only code inputs accept.
 */
export function codeBox(code: string, label: string): SafeHtml {
  const digits = [...code];
  const runs: Array<{ chars: string; wide: boolean }> = [];
  digits.forEach((char, index) => {
    const wide = index % 4 === 3 && index < digits.length - 1;
    const last = runs.at(-1);
    if (last && last.wide === wide && !wide) last.chars += char;
    else runs.push({ chars: char, wide });
  });
  const spans = runs.map((run) => html`<span style="letter-spacing:${run.wide ? 18 : 6}px">${run.chars}</span>`);
  const top = table(
    html`<tr><td width="14" valign="top" style="width:14px;padding-top:4px">${star('dot', 2, color.starMid)}</td><td align="center" valign="top" style="padding:0 4px"><span class="m on-dark-soft" style="${raw(text.label)};color:${color.petal300}">${label}</span></td><td width="14" valign="top" align="right" style="width:14px">${star('plus', 2, color.starMid)}</td></tr>`,
  );
  return table(
    html`<tr><td class="dm-code" align="center" bgcolor="${color.ink900}" style="background-color:${color.ink900};border-radius:12px;border-bottom:4px solid ${color.sun400};padding:14px 12px 18px">${top}<p class="m code" style="margin:10px 0 0;padding-left:6px;font-family:${raw(MONO)};font-size:28px;line-height:38px;font-weight:700;color:${color.sun300};${exact}">${spans}</p></td></tr>`,
    { separate: true },
  );
}

/**
 * The primary button with the site's hard offset shadow, drawn as a bottom border because Outlook drops
 * box-shadow. Outlook takes the padding from the cell (mso-padding-alt), every other client from the link, so
 * the whole button is clickable there.
 */
export function button(label: string, href: string): SafeHtml {
  return table(
    html`<tr><td class="btn-td" align="center" bgcolor="${color.primary}" style="background-color:${color.primary};border-radius:8px;border-bottom:3px solid ${color.primaryShadow};mso-padding-alt:14px 28px"><a class="f btn-a" href="${safeUrl(href)}" style="display:inline-block;padding:14px 28px;font-family:${raw(SANS)};font-size:16px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;${exact}"><span style="color:#ffffff">${label}</span></a></td></tr>`,
    { width: null, separate: true, className: 'btn-t' },
  );
}

/** A tinted box with a pixel icon, for security hints. */
export function note(content: SafeHtml, name: IconName = 'lock'): SafeHtml {
  return table(
    html`<tr><td class="dm-note" bgcolor="${color.petal50}" style="background-color:${color.petal50};border:1px solid #dde6fb;border-radius:10px;padding:14px 16px">${table(
      html`<tr><td width="16" valign="top" style="width:16px;padding-top:5px">${icon(name, color.primary, color.petal300)}</td><td class="f dm-text" valign="top" style="padding-left:12px;font-family:${raw(SANS)};font-size:16px;line-height:24px;color:${color.foreground};${exact}">${content}</td></tr>`,
    )}</td></tr>`,
    { separate: true },
  );
}

export interface StatTile {
  value: number;
  label: string;
  detail: string;
  icon: IconName;
  tone?: 'default' | 'success';
}

function tileStyle(tone: StatTile['tone']) {
  const success = tone === 'success';
  return {
    className: success ? 'dm-ok' : 'dm-tile',
    textClass: success ? 'dm-oktext' : 'dm-text',
    background: success ? color.successSoft : color.muted,
    border: success ? color.successBorder : color.border,
    shadow: success ? color.successShadow : color.input,
    ink: success ? color.leaf600 : color.foreground,
    mark: success ? color.leaf400 : color.petal500,
  };
}

function tileNumber(value: number, ink: string, textClass: string) {
  return html`<p class="f num ${textClass}" style="margin:0;font-family:${raw(SANS)};font-size:30px;line-height:36px;font-weight:700;letter-spacing:-0.6px;color:${ink};${exact}">${value}</p>`;
}

function tileText(tile: StatTile, ink: string, textClass: string) {
  return html`<p class="f ${textClass}" style="margin:0;font-family:${raw(SANS)};font-size:16px;line-height:22px;font-weight:700;color:${ink};${exact}">${typeset(tile.label)}</p><p class="f dm-muted" style="margin:2px 0 0;font-family:${raw(SANS)};font-size:14px;line-height:20px;color:${color.mutedForeground};${exact}">${typeset(tile.detail)}</p>`;
}

function tileCell(tile: StatTile, wide: boolean): SafeHtml {
  const s = tileStyle(tile.tone);
  const cellStyle = raw(
    `background-color:${s.background};border:1px solid ${s.border};border-bottom:3px solid ${s.shadow};border-radius:10px;padding:12px 12px 11px`,
  );
  const glyph = icon(tile.icon, s.mark);
  if (wide) {
    const inner = table(
      html`<tr><td valign="middle" width="56" style="width:56px">${tileNumber(tile.value, s.ink, s.textClass)}</td><td valign="middle">${tileText(tile, s.ink, s.textClass)}</td><td valign="top" align="right" width="20" style="width:20px;padding:4px 0 0 8px">${glyph}</td></tr>`,
    );
    return html`<td class="tile ${s.className}" valign="top" bgcolor="${s.background}" style="${cellStyle}">${inner}</td>`;
  }
  const head = table(
    html`<tr><td valign="top">${tileNumber(tile.value, s.ink, s.textClass)}</td><td valign="top" align="right" width="20" style="width:20px;padding-top:6px">${glyph}</td></tr>`,
  );
  return html`<td class="tile ${s.className}" width="48%" valign="top" bgcolor="${s.background}" style="${cellStyle}">${head}${tileText(tile, s.ink, s.textClass)}</td>`;
}

/**
 * Dashboard-style tiles, two per row; an odd last tile spans the row. Below 380 px the tiles stack into one
 * column (style block); without the style block they stay side by side and wrap their text.
 */
export function statTiles(tiles: readonly StatTile[]): SafeHtml {
  const rows: SafeHtml[] = [];
  for (let i = 0; i < tiles.length; i += 2) {
    const pair = tiles.slice(i, i + 2);
    const cells =
      pair.length === 2
        ? html`${tileCell(pair[0]!, false)}<td class="tile-gap" width="4%" style="width:4%;font-size:1px;line-height:1px">&nbsp;</td>${tileCell(pair[1]!, false)}`
        : tileCell(pair[0]!, true);
    rows.push(
      html`<tr><td style="padding:${i === 0 ? 0 : 12}px 0 0">${table(html`<tr>${cells}</tr>`, { separate: true })}</td></tr>`,
    );
  }
  return table(rows);
}

/** Numbered demands of a letter: hanging numerals in the monospace face, muted, never coloured. */
export function numberedList(items: ReadonlyArray<{ marker: string; text: string }>): SafeHtml {
  const rows = items.map(
    (item, index) =>
      html`<tr><td class="m dm-muted" width="30" valign="top" style="width:30px;padding:0 0 ${index === items.length - 1 ? 0 : 10}px;font-family:${raw(MONO)};font-size:15px;line-height:26px;font-weight:600;color:${color.mutedForeground};${exact}">${item.marker}</td><td class="f dm-text" valign="top" style="padding:0 0 ${index === items.length - 1 ? 0 : 10}px;${raw(text.body)}">${typeset(item.text, { legal: true })}</td></tr>`,
  );
  return table(rows);
}

/**
 * Key value rows with booktabs rules: a strong rule above and below, hairlines between rows, labels in the
 * monospace face. Values may wrap after "@" and before dots; below 480 px labels sit above their values.
 */
export function keyValueTable(rows: ReadonlyArray<{ label: string; value: string }>): SafeHtml {
  const body = rows.map((row, index) => {
    const hair = index === 0 ? '' : `border-top:1px solid ${color.border};`;
    return html`<tr><td class="kv-l m dm-muted dm-hair" width="32%" valign="top" style="width:32%;${raw(hair)}padding:11px 12px 11px 0;font-family:${raw(MONO)};font-size:13px;line-height:24px;color:${color.mutedForeground};overflow-wrap:break-word;word-wrap:break-word;word-break:break-word;${exact}">${row.label}</td><td class="kv-v f dm-text dm-hair" valign="top" style="${raw(hair)}padding:11px 0;font-family:${raw(SANS)};font-size:16px;line-height:24px;color:${color.foreground};overflow-wrap:break-word;word-wrap:break-word;word-break:break-word;${exact}">${typeset(row.value)}</td></tr>`;
  });
  return table(body, {
    className: 'dm-book',
    style: `border-top:1px solid ${color.ink900};border-bottom:1px solid ${color.ink900}`,
  });
}

/** The closing of a letter: greeting, signer, and contact lines with working links. */
export function signature(input: { closing: string; lines: readonly string[]; contact: readonly string[] }): SafeHtml {
  const [name, ...rest] = input.lines;
  const contact = input.contact.map((line) => {
    const value = line.trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return link(typeset(value), `mailto:${value}`);
    if (/^https?:\/\/\S+$/.test(value)) return link(typeset(value), value);
    return typeset(value);
  });
  return html`${paragraph(typeset(input.closing))}<p class="f dm-strong" style="margin:18px 0 0;font-family:${raw(SANS)};font-size:16px;line-height:24px;font-weight:700;color:${color.foreground};${exact}">${typeset(name ?? '')}</p>${rest.map((line) => html`<p class="f dm-text" style="margin:0;${raw(text.body)}">${typeset(line, { legal: true })}</p>`)}${
    contact.length
      ? html`<p class="f dm-muted" style="margin:10px 0 0;font-family:${raw(SANS)};font-size:15px;line-height:23px;color:${color.mutedForeground};${exact}">${contact.map((line, i) => html`${i ? raw('<br>') : ''}${line}`)}</p>`
      : ''
  }`;
}

/** The quoted original under a reminder, as in the plain text, set off by a rule. */
export function quote(subject: string, body: string): SafeHtml {
  const paragraphs = body
    .trim()
    .split(/\n{2,}/)
    .map(
      (part) =>
        html`<p class="f dm-muted" style="margin:12px 0 0;font-family:${raw(SANS)};font-size:15px;line-height:23px;color:${color.mutedForeground};${exact}">${typeset(part, { legal: true })}</p>`,
    );
  return table(
    html`<tr><td class="dm-quote" style="border-left:3px solid ${color.border};padding:2px 0 2px 16px;overflow-wrap:break-word;word-wrap:break-word;word-break:break-word"><p class="f dm-muted" style="margin:0;font-family:${raw(SANS)};font-size:15px;line-height:23px;font-weight:700;color:${color.mutedForeground};${exact}">${typeset(subject, { legal: true })}</p>${paragraphs}</td></tr>`,
  );
}
