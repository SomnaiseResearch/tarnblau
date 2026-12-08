'use client';

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { nextTheme, resolveSystemTheme, type ThemeMode, themeDocumentState } from '@/lib/theme';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  cycleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => undefined,
  cycleTheme: () => undefined,
});

function applyThemeToDocument(theme: ThemeMode) {
  const root = document.documentElement;
  const state = themeDocumentState(theme);
  root.classList.toggle('dark', state.dark);
  root.classList.toggle('pixel', state.pixel);
  root.dataset.theme = theme;
  root.style.colorScheme = state.colorScheme;

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = state.metaColor;
}

/**
 * Holds the active appearance mode (light, dark, or pixel) in memory with zero browser storage and zero cookies,
 * keeping Tarnblau's privacy promise intact. Starts from the visitor's OS colour-scheme preference until they pick
 * a mode manually.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>('light');
  const [manual, setManual] = useState(false);

  useEffect(() => {
    if (manual || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    setThemeState(resolveSystemTheme(media.matches));
    const onChange = (event: MediaQueryListEvent) => {
      setThemeState(resolveSystemTheme(event.matches));
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [manual]);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setManual(true);
    setThemeState(next);
  }, []);

  const cycleTheme = useCallback(() => {
    setManual(true);
    setThemeState((current) => nextTheme(current));
  }, []);

  const value = useMemo(() => ({ theme, setTheme, cycleTheme }), [theme, setTheme, cycleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
