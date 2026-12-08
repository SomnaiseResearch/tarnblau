export const themes = ['light', 'dark', 'pixel'] as const;

export type ThemeMode = (typeof themes)[number];

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (themes as readonly string[]).includes(value);
}

export function nextTheme(current: ThemeMode): ThemeMode {
  const index = themes.indexOf(current);
  return themes[(index + 1) % themes.length] ?? 'light';
}

export function resolveSystemTheme(prefersDark: boolean): ThemeMode {
  return prefersDark ? 'dark' : 'light';
}

export function themeDocumentState(theme: ThemeMode): {
  dark: boolean;
  pixel: boolean;
  colorScheme: 'light' | 'dark';
  metaColor: string;
} {
  switch (theme) {
    case 'dark':
      return { dark: true, pixel: false, colorScheme: 'dark', metaColor: '#081224' };
    case 'pixel':
      return { dark: true, pixel: true, colorScheme: 'dark', metaColor: '#0b1026' };
    default:
      return { dark: false, pixel: false, colorScheme: 'light', metaColor: '#0b1a33' };
  }
}
