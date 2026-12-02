import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type ThemeMode = 'light' | 'dark';
export type ThemePalette = 'monochrome' | 'emerald' | 'cobalt' | 'terracotta' | 'crimson';

const VALID_PALETTES: readonly ThemePalette[] = ['monochrome', 'emerald', 'cobalt', 'terracotta', 'crimson'];

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  isDark: boolean;
  /** Visual theme palette persisted in localStorage. Defaults to flat 'monochrome'. */
  palette: ThemePalette;
  setPalette: (palette: ThemePalette) => void;
}

const THEME_STORAGE_KEY = 'khem.theme';
const PALETTE_STORAGE_KEY = 'khem.palette';

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* ignore storage error */
  }
  return 'dark';
}

function getInitialPalette(): ThemePalette {
  if (typeof window === 'undefined') return 'monochrome';
  try {
    const saved = localStorage.getItem(PALETTE_STORAGE_KEY) as ThemePalette | null;
    if (saved && VALID_PALETTES.includes(saved)) return saved;
  } catch {
    /* ignore storage error */
  }
  return 'monochrome';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(getInitialTheme);
  const [palette, setPaletteState] = useState<ThemePalette>(getInitialPalette);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.palette = palette;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
      localStorage.setItem(PALETTE_STORAGE_KEY, palette);
    } catch {
      /* ignore storage error */
    }
  }, [theme, palette]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setPalette = useCallback((next: ThemePalette) => {
    setPaletteState(next);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      isDark: theme === 'dark',
      palette,
      setPalette,
    }),
    [theme, setTheme, toggleTheme, palette, setPalette],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
