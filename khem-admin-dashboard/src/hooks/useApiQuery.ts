import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import { useDataMode } from '../context/DataModeContext';

export interface ApiQueryState<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
  /** True while re-fetching with existing data on screen. */
  refreshing: boolean;
  refetch: () => Promise<void>;
}

/**
 * Minimal data-fetching hook for khemApi calls.
 * Automatically re-runs when deps change or when the Live/Demo mode flips,
 * and ignores responses from superseded requests.
 */
export function useApiQuery<T>(fetcher: () => Promise<T>, deps: DependencyList = []): ApiQueryState<T> {
  const { mode } = useDataMode();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const requestId = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const execute = useCallback(async (isRefresh: boolean) => {
    const id = ++requestId.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const result = await fetcherRef.current();
      if (id === requestId.current) setData(result);
    } catch (err) {
      if (id === requestId.current) setError(err);
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    setData(null);
    void execute(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, execute, ...deps]);

  const dataRef = useRef<T | null>(null);
  dataRef.current = data;

  const refetch = useCallback(() => execute(dataRef.current !== null), [execute]);

  return { data, error, loading, refreshing, refetch };
}
