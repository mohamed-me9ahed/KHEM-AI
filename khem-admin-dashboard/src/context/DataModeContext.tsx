import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  dataMode,
  demoSettings,
  khemApi,
  resetDemoData,
  type ConnectionCheck,
  type DataMode,
  type DemoSettings,
} from '../services/khemApi';

interface DataModeContextValue {
  mode: DataMode;
  setMode: (mode: DataMode) => void;
  isLiveConfigured: boolean;
  demo: DemoSettings;
  updateDemo: (patch: Partial<DemoSettings>) => void;
  resetDemoData: () => void;
  connection: ConnectionCheck;
  refreshConnection: () => Promise<void>;
}

const DataModeContext = createContext<DataModeContextValue | null>(null);

const POLL_MS = 30_000;

export function DataModeProvider({ children }: { children: ReactNode }) {
  const mode = useSyncExternalStore(dataMode.subscribe, dataMode.get);
  const demo = useSyncExternalStore(demoSettings.subscribe, demoSettings.get);
  const [connection, setConnection] = useState<ConnectionCheck>(() => ({
    state: mode === 'demo' ? 'demo' : 'connecting',
    latencyMs: null,
    checkedAt: new Date().toISOString(),
  }));

  const refreshConnection = useCallback(async () => {
    const result = await khemApi.checkConnection();
    setConnection(result);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      const result = await khemApi.checkConnection();
      if (!cancelled) setConnection(result);
    };
    void tick();
    const id = mode === 'live' ? setInterval(tick, POLL_MS) : undefined;
    const onOnline = () => void tick();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOnline);
    return () => {
      cancelled = true;
      if (id) clearInterval(id);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOnline);
    };
  }, [mode]);

  const value = useMemo<DataModeContextValue>(
    () => ({
      mode,
      setMode: dataMode.set,
      isLiveConfigured: isSupabaseConfigured,
      demo,
      updateDemo: (patch) => demoSettings.set({ ...demoSettings.get(), ...patch }),
      resetDemoData,
      connection,
      refreshConnection,
    }),
    [mode, demo, connection, refreshConnection],
  );

  return <DataModeContext.Provider value={value}>{children}</DataModeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useDataMode(): DataModeContextValue {
  const ctx = useContext(DataModeContext);
  if (!ctx) throw new Error('useDataMode must be used inside <DataModeProvider>');
  return ctx;
}
