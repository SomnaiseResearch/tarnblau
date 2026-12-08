'use client';

import { MoonIcon, SunIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { PixelIcon } from '@/components/pixel/pixel-icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { type ThemeMode, themes } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { useTheme } from './theme-provider';

const labelKeys: Record<ThemeMode, 'themeLight' | 'themeDark' | 'themePixel'> = {
  light: 'themeLight',
  dark: 'themeDark',
  pixel: 'themePixel',
};

function ModeIcon({ mode }: { mode: ThemeMode }) {
  switch (mode) {
    case 'light':
      return <SunIcon className="size-3.5" aria-hidden="true" />;
    case 'dark':
      return <MoonIcon className="size-3.5" aria-hidden="true" />;
    case 'pixel':
      return <PixelIcon name="gamepad" size={14} />;
  }
}

/** Switches between light, dark and pixel modes without touching browser storage or cookies. */
export function ThemeSwitch({ tone = 'dark', className }: { tone?: 'dark' | 'light'; className?: string }) {
  const { theme, setTheme } = useTheme();
  const t = useTranslations('nav');

  return (
    <fieldset
      className={cn(
        'inline-flex items-center rounded-md border p-0.5',
        tone === 'light' ? 'border-white/20' : 'border-border',
        className,
      )}
    >
      <legend className="sr-only">{t('theme')}</legend>
      {themes.map((option) => {
        const active = option === theme;
        const label = t(labelKeys[option]);
        return (
          <Tooltip key={option}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={label}
                aria-pressed={active}
                data-theme-option={option}
                onClick={() => setTheme(option)}
                className={cn(
                  'grid size-7 place-items-center rounded transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? tone === 'light'
                      ? 'bg-white/15 text-white'
                      : 'bg-secondary text-secondary-foreground'
                    : tone === 'light'
                      ? 'text-white/60 hover:text-white'
                      : 'text-muted-foreground hover:text-foreground',
                  active && option === 'pixel' && 'text-sun-400',
                )}
              >
                <ModeIcon mode={option} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {label}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </fieldset>
  );
}
