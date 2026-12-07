import { html, raw, type SafeHtml } from './escape.ts';
import { color, EXACT, markColor } from './theme.ts';

/**
 * Pixel art from table cells. Mails must not contain images (they would work as tracking pixels), so the mark,
 * the stars and the small icons are tables of empty cells with a background colour. The shapes are rasterised
 * from the website's own SVG paths, so they match the site exactly.
 */

type Point = [number, number];

/** Parses the rectilinear path data the site uses (M, L, H, V, Z, absolute and relative) into closed polygons. */
function polygons(d: string): Point[][] {
  const tokens = d.match(/[MmLlHhVvZz]|-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const result: Point[][] = [];
  let current: Point[] = [];
  let x = 0;
  let y = 0;
  let start: Point = [0, 0];
  let command = '';
  let i = 0;
  const number = () => Number(tokens[i++]);
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (/^[A-Za-z]$/.test(token)) {
      command = token;
      i++;
      if (command === 'Z' || command === 'z') {
        if (current.length) result.push(current);
        current = [];
        [x, y] = start;
      }
      continue;
    }
    switch (command) {
      case 'M':
      case 'm': {
        if (current.length) result.push(current);
        const nx = number();
        const ny = number();
        x = command === 'm' ? x + nx : nx;
        y = command === 'm' ? y + ny : ny;
        start = [x, y];
        current = [[x, y]];
        command = command === 'm' ? 'l' : 'L';
        break;
      }
      case 'L':
        x = number();
        y = number();
        current.push([x, y]);
        break;
      case 'l':
        x += number();
        y += number();
        current.push([x, y]);
        break;
      case 'H':
        x = number();
        current.push([x, y]);
        break;
      case 'h':
        x += number();
        current.push([x, y]);
        break;
      case 'V':
        y = number();
        current.push([x, y]);
        break;
      case 'v':
        y += number();
        current.push([x, y]);
        break;
      default:
        throw new Error(`unsupported path command "${command}"`);
    }
  }
  if (current.length) result.push(current);
  return result;
}

/** Winding number of a ray from (px, py) to the right. */
function winding(shapes: Point[][], px: number, py: number): number {
  let total = 0;
  for (const shape of shapes) {
    for (let k = 0; k < shape.length; k++) {
      const [x1, y1] = shape[k]!;
      const [x2, y2] = shape[(k + 1) % shape.length]!;
      const up = y1 <= py && py < y2;
      const down = y2 <= py && py < y1;
      if (!up && !down) continue;
      const crossing = x1 + ((py - y1) * (x2 - x1)) / (y2 - y1);
      if (crossing > px) total += up ? 1 : -1;
    }
  }
  return total;
}

export interface Layer {
  key: string;
  d: string;
  rule?: 'nonzero' | 'evenodd';
}

/** Rasterises layers onto a grid, sampling each pixel at its centre. Returns rows of palette keys, '.' is empty. */
export function rasterize(layers: readonly Layer[], box: { x: number; y: number; width: number; height: number }) {
  const grid = Array.from({ length: box.height }, () => Array<string>(box.width).fill('.'));
  for (const layer of layers) {
    const shapes = polygons(layer.d);
    for (let row = 0; row < box.height; row++) {
      for (let col = 0; col < box.width; col++) {
        const w = winding(shapes, box.x + col + 0.5, box.y + row + 0.5);
        if (layer.rule === 'evenodd' ? w % 2 !== 0 : w !== 0) grid[row]![col] = layer.key;
      }
    }
  }
  return grid.map((cells) => cells.join(''));
}

/** Removes empty rows and columns around a drawing. */
export function crop(rows: readonly string[]): string[] {
  const filled = (line: string) => /[^.]/.test(line);
  const top = rows.findIndex(filled);
  const bottom = rows.length - [...rows].reverse().findIndex(filled);
  if (top < 0) return [];
  const used = rows.slice(top, bottom);
  const width = used[0]!.length;
  let left = width;
  let right = 0;
  for (const line of used) {
    const first = line.search(/[^.]/);
    if (first >= 0) left = Math.min(left, first);
    for (let i = width - 1; i >= 0; i--) {
      if (line[i] !== '.') {
        right = Math.max(right, i + 1);
        break;
      }
    }
  }
  return used.map((line) => line.slice(left, right));
}

export interface PixelOptions {
  /** Size of one pixel in CSS pixels. */
  unit: number;
  palette: Readonly<Record<string, string>>;
  /**
   * Outlook on Windows (Word) gives every empty cell a line of the default font unless the cell itself sets a 1 px
   * font. Art that Outlook shows carries that style on every cell; decoration is hidden from Outlook instead.
   */
  outlook: boolean;
}

/**
 * Renders a drawing as a table. The first row defines every column width; later rows merge runs of one colour
 * with colspan to keep the markup small.
 */
export function pixelTable(rows: readonly string[], options: PixelOptions): SafeHtml {
  const { unit, palette, outlook } = options;
  const columns = rows[0]?.length ?? 0;
  const cellStyle = outlook ? ' style="font-size:1px;line-height:1px"' : '';
  let body = '';
  rows.forEach((line, r) => {
    body += '<tr>';
    let i = 0;
    while (i < columns) {
      let j = i + 1;
      if (r > 0) while (j < columns && line[j] === line[i]) j++;
      const fill = palette[line[i]!];
      const span = j - i > 1 ? ` colspan="${j - i}"` : '';
      const width = r === 0 ? ` width="${unit}"` : '';
      const height = i === 0 ? ` height="${unit}"` : '';
      const bg = fill ? ` bgcolor="${fill}"` : '';
      body += `<td${span}${width}${height}${bg}${cellStyle}></td>`;
      i = j;
    }
    body += '</tr>';
  });
  const width = columns * unit;
  // Only Outlook needs the spacing attributes and the exact line height; browsers get the short form.
  const table = outlook
    ? `<table role="presentation" aria-hidden="true" cellpadding="0" cellspacing="0" border="0" width="${width}" style="border-collapse:collapse;table-layout:fixed;width:${width}px;font-size:1px;line-height:1px;${EXACT}">${body}</table>`
    : `<table role="presentation" aria-hidden="true" cellpadding="0" width="${width}" style="border-collapse:collapse;table-layout:fixed;width:${width}px">${body}</table>`;
  return raw(outlook ? table : `<!--[if !mso]><!-->${table}<!--<![endif]-->`);
}

// The mark, docs/assets/mark.svg: a navy tile with the pixel flower on a 24 x 24 grid.
const MARK_FLOWER: Layer[] = [
  {
    key: 'b',
    d: 'M10 4h4v1h1v5h1V8h4v1h1v4h-1v1h-4v1h2v4h-1v1h-4v-1h-1v-3h-1v3h-1v1H6v-1H5v-4h2v-1H4v-1H3V9h1V8h4v2h1V5h1z',
  },
  { key: 'l', d: 'M10 4h4v1h-3v2H9V5h1zM4 8h4v1H5v2H3V9h1zM17 8h3v1h-3zM6 15h2v1H7v2H5v-2h1z' },
  { key: 'd', d: 'M14 6h1v4h-1zM19 11h2v2h-1v1h-4v-1h3zM15 18h3v1h-1v1h-4v-1h2zM9 17h2v2h-1v1H7v-1h2z' },
  { key: 'y', d: 'M11 10h2v1h1v2h-1v1h-2v-1h-1v-2h1z' },
  { key: 'w', d: 'M11 11h1v1h-1z' },
];

const MARK_PALETTE = {
  b: markColor.petal,
  l: markColor.light,
  d: markColor.shade,
  y: markColor.centre,
  w: markColor.glint,
};

/** The flower's pixels within the 24 x 24 mark: columns 3 to 20, rows 4 to 19. */
export const markFlowerRows = rasterize(MARK_FLOWER, { x: 3, y: 4, width: 18, height: 16 });

/**
 * The mark: the tile is one cell with a border and rounded corners (square in Outlook, like a stamp), the flower
 * is pixel art placed exactly where the SVG puts it. Unit 2 gives 48 px, unit 1 gives 24 px.
 */
export function mark(unit: 1 | 2 = 2): SafeHtml {
  const size = 24 * unit;
  const radius = Math.round(5.5 * unit);
  const flower = pixelTable(markFlowerRows, { unit, palette: MARK_PALETTE, outlook: true });
  return html`<table role="presentation" aria-hidden="true" class="px" cellpadding="0" cellspacing="0" border="0" width="${size}" style="border-collapse:separate;width:${size}px"><tr><td bgcolor="${markColor.tile}" style="background-color:${markColor.tile};border:${unit}px solid ${markColor.stroke};border-radius:${radius}px;padding:${3 * unit}px ${2 * unit}px;font-size:1px;line-height:1px;${raw(EXACT)}">${flower}</td></tr></table>`;
}

// The small flower of the night scene (apps/web/public/assets/pixel-postlicht.svg, #flower).
const SCENE_FLOWER: Layer[] = [
  { key: 'a', d: 'M-1-5h3v1h1v3h3v1h1v3H4v1H2v3h-3V5h-2V4h-3V1h1v-1h3v-4h1z' },
  { key: 'b', d: 'M-1-5h3v3h-1v2h-2zM3 0h3v2H3zM-5 0h3v2h-3zM2 3h2v3H2zM-2 3h2v3h-2z' },
  { key: 'c', d: 'M-1-5h2v1h-2zM-5 0h2v1h-2zM4 0h2v1H4z' },
  { key: 'y', d: 'M-1 0h3v3h-3z' },
];

const sceneFlowerRows = crop(rasterize(SCENE_FLOWER, { x: -8, y: -7, width: 16, height: 16 }));

/** The small flower from the night scene, used in the footer. Decoration only, hidden from Outlook. */
export function sceneFlower(): SafeHtml {
  return pixelTable(sceneFlowerRows, {
    unit: 2,
    palette: { a: '#416dca', b: '#78a8f4', c: '#adc8fc', y: '#f3ce88' },
    outlook: false,
  });
}

// The courier swallow of the hero (apps/web/public/assets/pixel-kurier.svg), carrying its letter.
const SWALLOW: Array<[string, string, string]> = [
  ['a', '#799acf', 'M1 12h3v1H1zM4 15h4v1H4zM1 18h2v1H1z'],
  ['b', '#d0e4ff', 'M7 3h4v1h3v1h3v1h3v1h2v2h2v2h2v2h1v2h-4v-1h-3v-2h-3v-1h-2V9h-3V7h-2V5H7z'],
  ['c', '#8bb4ff', 'M8 4h3v1h3v1h3v1h3v2h2v2h2v2h-3v-1h-3v-1h-2V9h-3V7h-3V6H8z'],
  ['d', '#5884d7', 'M14 8h3v1h3v2h3v2h3v2h-5v-2h-3v-2h-3z'],
  [
    'e',
    '#a9caff',
    'M6 10h3v1h3v1h4v1h6v-1h4v-2h2V8h5v1h2v3h-2v2h-3v2h-3v2h-4v1h-5v1h-5v2H9v2H6v-2h2v-3h3v-2h2v-1h-2v-1H9v-2H7z',
  ],
  [
    'f',
    '#6593e4',
    'M8 12h3v1h3v1h6v1h4v1h-4v1h-4v-1h-4v-1h-2v-1H8zM9 19h4v-2h4v1h-2v2h-3v2H9v1H7v-2h2zM26 11h2V9h5v1h-3v2h-4z',
  ],
  ['g', '#e1edff', 'M23 15h4v-2h2v-1h5v1h-2v2h-2v1h-2v1h-5z'],
  ['h', '#233e69', 'M31 10h1v1h-1z'],
  ['i', '#f3ce88', 'M34 10h2v1h2v1h-4zM36 12h1v3h-1z'],
  ['j', '#5073b0', 'M32 15h9v7h-9z'],
  ['k', '#dfebff', 'M33 16h7v5h-7z'],
  ['l', '#8aa7d9', 'M33 16h1v1h1v1h-1v-1h-1zM35 18h3v1h-3zM38 17h1v1h-1zM39 16h1v1h-1z'],
];

const swallowRows = crop(
  rasterize(
    SWALLOW.map(([key, , d]) => ({ key, d })),
    { x: 0, y: 0, width: 42, height: 27 },
  ),
);

/** The courier swallow with its letter. Decoration only, hidden from Outlook. */
export function swallow(): SafeHtml {
  return pixelTable(swallowRows, {
    unit: 2,
    palette: Object.fromEntries(SWALLOW.map(([key, fill]) => [key, fill])),
    outlook: false,
  });
}

export const swallowWidth = (swallowRows[0]?.length ?? 0) * 2;

const STARS = {
  // The site's star: a plus of five pixels.
  plus: ['.a.', 'aaa', '.a.'],
  spark: ['.a.', 'aba', '.a.'],
  dot: ['a'],
} as const;

/** A star of the night sky. Decoration only, hidden from Outlook. */
export function star(kind: keyof typeof STARS, unit: number, fill: string, core: string = fill): SafeHtml {
  return pixelTable(STARS[kind], { unit, palette: { a: fill, b: core }, outlook: false });
}

/**
 * Small icons on a 10 x 10 grid, drawn at 2 px per pixel so they share the pixel size of the mark. Keys: 'a' is
 * the main tone, 'b' a lighter detail.
 */
const ICONS = {
  reply: [
    'aaaaaaaaaa',
    'aa......aa',
    'a.a....a.a',
    'a..a..a..a',
    'a...aa...a',
    'a........a',
    'a........a',
    'aaaaaaaaaa',
  ],
  check: [
    '........aa',
    '.......aaa',
    '......aaa.',
    'aa...aaa..',
    'aaa.aaa...',
    '.aaaaa....',
    '..aaa.....',
    '...a......',
  ],
  send: ['.....a....', '.....aa...', 'aaaaaaaa..', 'aaaaaaaaa.', 'aaaaaaaa..', '.....aa...', '.....a....'],
  clock: [
    '...aaaa...',
    '.aa....aa.',
    '.a..a...a.',
    'a...a....a',
    'a...a....a',
    'a...aaa..a',
    'a........a',
    '.a......a.',
    '.aa....aa.',
    '...aaaa...',
  ],
  team: [
    '...aaaa...',
    '..aaaaaa..',
    '..aaaaaa..',
    '..aaaaaa..',
    '...aaaa...',
    '..........',
    '.aaaaaaaa.',
    'aaaaaaaaaa',
    'aaaaaaaaaa',
  ],
  none: [
    '..aaaa....',
    '.a....a...',
    'a......a..',
    'a......a..',
    'a......a..',
    '.a....a...',
    '..aaaaaa..',
    '......aaa.',
    '.......aaa',
    '........aa',
  ],
  form: [
    'aaaaaaa...',
    'a.....aa..',
    'a.aaa.a.a.',
    'a.....aaaa',
    'a.aaaaa..a',
    'a........a',
    'a.aaaaa..a',
    'a........a',
    'aaaaaaaaaa',
  ],
  lock: [
    '..aaaa..',
    '.a....a.',
    '.a....a.',
    '.a....a.',
    'aaaaaaaa',
    'aaaaaaaa',
    'aaabbaaa',
    'aaabbaaa',
    'aaaaaaaa',
    'aaaaaaaa',
  ],
} as const;

export type IconName = keyof typeof ICONS;

/** A small pixel icon. Decoration only, hidden from Outlook. */
export function icon(name: IconName, fill: string, detail: string = color.card): SafeHtml {
  return pixelTable(ICONS[name], { unit: 2, palette: { a: fill, b: detail }, outlook: false });
}
