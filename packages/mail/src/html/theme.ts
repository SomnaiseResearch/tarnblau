/**
 * Design tokens of the mails, taken from the website (apps/web/src/app/globals.css). Mail clients cannot load web
 * fonts reliably, so system stacks stand in for DM Sans and Pixelify Sans.
 */
export const color = {
  ink950: '#071326',
  ink900: '#0b1a33',
  ink800: '#132545',
  ink700: '#1e3460',
  ink600: '#2b4675',
  ink300: '#9fb0cc',
  primary: '#2f5fdb',
  primaryShadow: '#1c3f9f',
  accent: '#e4ecff',
  background: '#fbfcff',
  card: '#ffffff',
  muted: '#f1f4fa',
  mutedForeground: '#55667f',
  border: '#e1e7f2',
  input: '#d3dcec',
  foreground: '#0e1f3a',
  sun400: '#f2c14e',
  sun300: '#f7d77f',
  petal300: '#9db8fa',
  petal500: '#4a78ea',
  petal50: '#f4f7ff',
  leaf600: '#2f6b57',
  leaf400: '#4f9a7d',
  successSoft: '#e3f1ea',
  successBorder: '#cde5d8',
  successShadow: '#b3d6c4',
  // Stars of the pixel night sky (apps/web/public/assets/pixel-postlicht.svg) on the ink-950 band.
  starDim: '#3f5a82',
  starMid: '#6686b0',
  starBright: '#a9c8ff',
  pillBackground: '#0f1d36',
  pillBorder: '#26375a',
  // Dark mode surfaces.
  darkSuccess: '#10302a',
  darkSuccessBorder: '#1f4a40',
  darkSuccessText: '#86d0b0',
} as const;

/** Colours of the forget-me-not mark (docs/assets/mark.svg). */
export const markColor = {
  tile: '#192f50',
  stroke: '#3b557a',
  petal: '#6194fa',
  light: '#a9c8ff',
  shade: '#416cce',
  centre: '#f3d288',
  glint: '#ffe5ab',
} as const;

export const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
/** Outlook on Windows reads px line heights as a minimum unless told otherwise. */
export const EXACT = 'mso-line-height-rule:exactly';

/** Inline text styles. Sizes are the phone sizes; the style block raises them on wider screens. */
export const text = {
  body: `font-family:${SANS};font-size:16px;line-height:26px;color:${color.foreground};${EXACT}`,
  muted: `font-family:${SANS};font-size:16px;line-height:26px;color:${color.mutedForeground};${EXACT}`,
  small: `font-family:${SANS};font-size:13px;line-height:20px;color:${color.mutedForeground};${EXACT}`,
  label: `font-family:${MONO};font-size:12px;line-height:16px;letter-spacing:1.6px;text-transform:uppercase;${EXACT}`,
} as const;
