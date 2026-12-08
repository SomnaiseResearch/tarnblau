import { describe, expect, it } from 'vitest';
import { isThemeMode, nextTheme, resolveSystemTheme, themeDocumentState, themes } from '../src/lib/theme.ts';

describe('theme helpers', () => {
  it('lists light, dark and pixel modes in cycle order', () => {
    expect(themes).toEqual(['light', 'dark', 'pixel']);
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('pixel');
    expect(nextTheme('pixel')).toBe('light');
  });

  it('validates known theme names only', () => {
    expect(isThemeMode('light')).toBe(true);
    expect(isThemeMode('dark')).toBe(true);
    expect(isThemeMode('pixel')).toBe(true);
    expect(isThemeMode('retro')).toBe(false);
    expect(isThemeMode(null)).toBe(false);
    expect(isThemeMode(undefined)).toBe(false);
  });

  it('maps OS prefers-color-scheme to light or dark', () => {
    expect(resolveSystemTheme(false)).toBe('light');
    expect(resolveSystemTheme(true)).toBe('dark');
  });

  it('derives document classes, color-scheme and theme-color metadata per mode', () => {
    expect(themeDocumentState('light')).toEqual({
      dark: false,
      pixel: false,
      colorScheme: 'light',
      metaColor: '#0b1a33',
    });
    expect(themeDocumentState('dark')).toEqual({
      dark: true,
      pixel: false,
      colorScheme: 'dark',
      metaColor: '#081224',
    });
    expect(themeDocumentState('pixel')).toEqual({
      dark: true,
      pixel: true,
      colorScheme: 'dark',
      metaColor: '#0b1026',
    });
  });
});
