import { useEffect, useRef } from 'react';
import { useDataMode } from '../context/DataModeContext';
import { khemApi, type RealtimeTableEvent, type RealtimeTableName } from '../services/khemApi';

/**
 * Automatically refreshes a screen whenever any of the watched Supabase tables change
 * in real time, and silently revalidates when the user returns to the browser tab.
 */
export function useRealtimeSync(
  tables: RealtimeTableName[],
  onChange: (event?: RealtimeTableEvent) => void,
  debounceMs = 220,
): void {
  const { mode } = useDataMode();
  const callbackRef = useRef(onChange);
  const tablesKey = tables.join(',');

  useEffect(() => {
    callbackRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tableList = tablesKey.split(',').filter(Boolean) as RealtimeTableName[];

    const schedule = (evt?: RealtimeTableEvent) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        callbackRef.current(evt);
      }, debounceMs);
    };

    const unsub = khemApi.subscribeToTables(tableList, (evt) => {
      schedule(evt);
    });

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        schedule();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [mode, tablesKey, debounceMs]);
}
