import { useSyncExternalStore } from 'react';

export type FontScale = 'compact' | 'default' | 'comfortable';

export interface AppPreferences {
  fontSize: FontScale;
  reduceMotion: boolean;
  soundEnabled: boolean;
  soundNewOrders: boolean;
  soundLateSla: boolean;
  soundEscalations: boolean;
  soundSystemErrors: boolean;
}

const STORAGE_KEY = 'khem.preferences.v1';

const DEFAULT_PREFERENCES: AppPreferences = {
  fontSize: 'default',
  reduceMotion: false,
  soundEnabled: true,
  soundNewOrders: true,
  soundLateSla: true,
  soundEscalations: true,
  soundSystemErrors: true,
};

let current: AppPreferences = loadPreferences();
const listeners = new Set<() => void>();

function loadPreferences(): AppPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      fontSize:
        parsed.fontSize === 'compact' || parsed.fontSize === 'default' || parsed.fontSize === 'comfortable'
          ? parsed.fontSize
          : DEFAULT_PREFERENCES.fontSize,
      reduceMotion: typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : DEFAULT_PREFERENCES.reduceMotion,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : DEFAULT_PREFERENCES.soundEnabled,
      soundNewOrders:
        typeof parsed.soundNewOrders === 'boolean' ? parsed.soundNewOrders : DEFAULT_PREFERENCES.soundNewOrders,
      soundLateSla: typeof parsed.soundLateSla === 'boolean' ? parsed.soundLateSla : DEFAULT_PREFERENCES.soundLateSla,
      soundEscalations:
        typeof parsed.soundEscalations === 'boolean' ? parsed.soundEscalations : DEFAULT_PREFERENCES.soundEscalations,
      soundSystemErrors:
        typeof parsed.soundSystemErrors === 'boolean'
          ? parsed.soundSystemErrors
          : DEFAULT_PREFERENCES.soundSystemErrors,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function applyPreferencesToDom(prefs: AppPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.fontScale = prefs.fontSize;
  root.dataset.reduceMotion = prefs.reduceMotion ? 'true' : 'false';
}

// Apply immediately on module load
applyPreferencesToDom(current);

export const appPreferences = {
  get(): AppPreferences {
    return current;
  },
  update(patch: Partial<AppPreferences>): void {
    current = { ...current, ...patch };
    applyPreferencesToDom(current);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch {
      /* ignore storage errors */
    }
    listeners.forEach((fn) => fn());
  },
  reset(): void {
    current = { ...DEFAULT_PREFERENCES };
    applyPreferencesToDom(current);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore storage errors */
    }
    listeners.forEach((fn) => fn());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useAppPreferences(): [AppPreferences, (patch: Partial<AppPreferences>) => void] {
  const prefs = useSyncExternalStore(appPreferences.subscribe, appPreferences.get);
  return [prefs, appPreferences.update];
}
