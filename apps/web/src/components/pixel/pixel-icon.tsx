import type { SVGProps } from 'react';

/**
 * The pixel icon family: every glyph sits on the same 16 x 16 grid and is drawn with crisp edges. The optional
 * second layer marks details in a lighter tone.
 */
const glyphs = {
  grid: {
    shape: 'M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2z',
    detail: 'M9 9h5v5H9z',
  },
  inbox: {
    shape: 'M4 3h8v2h1v3h1v5H2V8h1V5h1zM5 5v3h2v2h2V8h2V5zM4 10v1h8v-1h-2v1H6v-1z',
    detail: 'M6 6h4v1H6z',
  },
  db: {
    shape: 'M4 2h8v1h2v3h-2v1H4V6H2V3h2zM4 4v1h8V4zM2 7h2v1h8V7h2v3h-2v1H4v-1H2zM2 11h2v1h8v-1h2v2h-2v1H4v-1H2z',
    detail: 'M4 4h8v1H4z',
  },
  activity: {
    shape: 'M2 8h3V6h1V3h2v2h1v3h1v3h1V9h1V7h2v2h-1v2h-1v2H9v-2H8V8H7V6H6v3H5v1H2z',
  },
  user: {
    shape: 'M6 2h4v1h1v4h-1v1H6V7H5V3h1zM4 9h8v1h2v4H2v-4h2zM4 12h8v-1H4z',
    detail: 'M4 12h8v2H4z',
  },
  book: {
    shape: 'M2 3h5v1h2V3h5v10H9v1H7v-1H2zM4 5v6h3V6H6V5zM10 5v1H9v5h3V5z',
    detail: 'M5 7h1v1H5zM10 7h1v1h-1z',
  },
  shield: {
    shape:
      'M6 1h4v1h4v8h-1v2h-2v1h-1v1H9v1H7v-1H6v-1H5v-1H3v-2H2V2h4zM10 5v1H9v1H8v1H7V7H6V6H4v2h1v1h1v1h2V9h1V8h1V7h1V5z',
    detail: 'M4 3h2v2H4zM10 11h2v1h-2z',
  },
  bell: {
    shape: 'M7 2h2v1h2v2h1v5h1v2H3v-2h1V5h1V3h2zM7 4v1H6v5h4V5H9V4zM7 13h2v2H7z',
  },
  search: {
    shape: 'M4 2h6v1h2v2h1v4h-1v2h1v1h1v1h1v2h-2v-1h-1v-1h-1v-2h-1v1H4v-1H2V9H1V5h1V3h2zM4 4v1H3v4h1v1h6V9h1V5h-1V4z',
    detail: 'M5 5h3v1H5zM4 6h1v2H4z',
  },
  calendar: {
    shape: 'M4 2h2v2h4V2h2v2h2v10H2V4h2zM4 8v4h8V8z',
    detail: 'M5 9h2v2H5zM9 9h2v2H9z',
  },
  chevron: { shape: 'M5 3h2v2h2v2h2v2H9v2H7v2H5v-2h2V9h2V7H7V5H5z' },
  down: { shape: 'M3 5h2v2h2v2h2V7h2V5h2v2h-2v2H9v2H7V9H5V7H3z' },
  clock: {
    shape:
      'M5 1h6v1h2v2h1v2h1v4h-1v2h-1v2h-2v1H5v-1H3v-2H2v-2H1V6h1V4h1V2h2zM5 3v1H4v2H3v4h1v2h1v1h6v-1h1v-2h1V6h-1V4h-1V3zM7 4h2v3h2v2H7z',
  },
  send: {
    shape: 'M5 3h9v2h1v7h-2V7h-1v1h-1v1h-1v1H9v1H8v1H6v-2h1V9h1V8h1V7h1V6h1V5H5z',
    detail: 'M3 7h2v2H3zM1 11h2v2H1zM4 12h2v2H4z',
  },
  alert: {
    shape: 'M6 1h4v2h2v2h2v2h1v3h-1v2h-2v2H4v-2H2v-2H1V7h1V5h2V3h2zM7 4v5h2V4zM7 10v2h2v-2z',
    detail: 'M4 12h3v1H4zM12 10h1v2h-1z',
  },
  file: {
    shape: 'M3 2h6v1h2v2h2v9H3zM5 4v8h6V7H8V4z',
    detail: 'M6 8h4v1H6zM6 10h3v1H6z',
  },
  lock: {
    shape: 'M6 2h4v1h2v4h2v7H2V7h2V3h2zM6 4v3h4V4zM7 9v3h2V9z',
  },
  plus: { shape: 'M7 2h2v5h5v2H9v5H7V9H2V7h5z' },
  close: { shape: 'M3 3h2v2h2v2h2V5h2V3h2v2h-2v2H9v2h2v2h2v2h-2v-2H9V9H7v2H5v2H3v-2h2V9h2V7H5V5H3z' },
  menu: { shape: 'M2 3h12v2H2zM2 7h12v2H2zM2 11h12v2H2z' },
  download: {
    shape: 'M7 1h2v6h2V5h2v2h-2v2H9v2H7V9H5V7H3V5h2v2h2zM2 11h2v2h8v-2h2v4H2z',
  },
  flask: {
    shape: 'M5 2h6v2h-1v3h1v2h1v2h1v3H3v-3h1V9h1V7h1V4H5zM7 4v4H6v2h4V8H9V4z',
    detail: 'M5 11h6v1H5z',
  },
  stamp: {
    shape: 'M6 2h4v1h1v4h1v1h1v3H3V8h1V7h1V3h1zM5 9v1h6V9h-1V8H6v1zM3 12h10v2H3z',
  },
  undo: { shape: 'M6 2h2v2H6v2h5v1h2v2h1v3h-2v-2h-1V8H6v2h2v2H6v-2H4V8H2V6h2V4h2z' },
  link: {
    shape: 'M9 2h4v1h1v4h-1v2h-3V7h2V4H9V2zM6 5v2H4v5h3v-2h2v3H7v1H3v-1H2V7h1V5zM8 6h2v2H8v2H6V8h2z',
  },
  eye: {
    shape: 'M5 4h6v1h2v1h1v1h1v2h-1v1h-1v1h-2v1H5v-1H3v-1H2V9H1V7h1V6h1V5h2zM5 6v1H3v2h2v1h6V9h2V7h-2V6zM7 7h2v2H7z',
  },
  cog: {
    shape:
      'M7 1h2v3H7zM3 3h2v2H3zM11 3h2v2h-2zM5 4h6v2H5zM1 7h3v2H1zM4 6h2v4H4zM10 6h2v4h-2zM12 7h3v2h-3zM5 10h6v2H5zM3 11h2v2H3zM11 11h2v2h-2zM7 12h2v3H7z',
    detail: 'M7 7h2v2H7z',
  },
  gamepad: {
    shape: 'M3 4h10v1h1v1h1v5h-1v2h-3v-2H5v2H2v-2H1V6h1V5h1zM4 7h1v1h1v1H5v1H4V9H3V8h1zM11 6h2v2h-2zM9 8h2v2H9z',
    detail: 'M7 2h2v2H7z',
  },
} as const satisfies Record<string, { shape: string; detail?: string }>;

export type PixelIconName = keyof typeof glyphs;
export const pixelIconNames = Object.keys(glyphs) as PixelIconName[];

export function PixelIcon({
  name,
  size = 18,
  ...props
}: { name: PixelIconName; size?: number } & SVGProps<SVGSVGElement>) {
  const glyph = glyphs[name] as { shape: string; detail?: string };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      fill="currentColor"
      fillRule="evenodd"
      aria-hidden="true"
      {...props}
    >
      <path d={glyph.shape} />
      {glyph.detail ? <path d={glyph.detail} opacity={0.55} /> : null}
    </svg>
  );
}
