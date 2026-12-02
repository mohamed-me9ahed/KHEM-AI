import { useRef, useState, type ReactNode } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { useDataMode } from '../../context/DataModeContext';
import { useClickOutside } from '../../hooks/useClickOutside';
import { formatRelativeTime } from '../../lib/format';
import { SUPABASE_URL } from '../../lib/supabase';
import type { ConnectionState } from '../../services/khemApi';
import { useToast } from '../ui/Toast';

const STATE_UI: Record<ConnectionState, { label: string; dot: string; text: string }> = {
  connected: { label: 'Connected', dot: 'bg-emerald-400 text-emerald-400', text: 'text-emerald-300' },
  connecting: { label: 'Connecting', dot: 'bg-sky-400 text-sky-400', text: 'text-sky-300' },
  disconnected: { label: 'Offline', dot: 'bg-rose-400 text-rose-400', text: 'text-rose-300' },
  unconfigured: { label: 'Not configured', dot: 'bg-slate-500 text-slate-500', text: 'text-slate-400' },
  demo: { label: 'Demo data', dot: 'bg-amber-400 text-amber-400', text: 'text-amber-300' },
};

/** Header pill showing data-source health; opens a panel with details and demo controls. */
export function ConnectionStatus() {
  const { mode, connection, refreshConnection, demo, updateDemo, resetDemoData } = useDataMode();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);

  const ui = (connection?.state && STATE_UI[connection.state]) ? STATE_UI[connection.state] : STATE_UI.connecting;
  const live = connection?.state === 'connected' || connection?.state === 'demo';

  const recheck = async () => {
    setChecking(true);
    await refreshConnection();
    setChecking(false);
  };

  let host = '—';
  try {
    host = SUPABASE_URL ? new URL(SUPABASE_URL).host : '—';
  } catch {
    /* invalid URL in env */
  }

  return (
    <div ref={ref} className="relative">
      <button
        id="connection-status-button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium transition hover:border-slate-700"
      >
        <span className={`size-2 rounded-full ${ui?.dot ?? ''} ${live ? 'animate-pulse-ring' : ''}`} />
        <span className={`hidden sm:inline ${ui?.text ?? ''}`}>{ui?.label ?? 'Connecting'}</span>
        {connection?.latencyMs !== null && connection?.latencyMs !== undefined && (
          <span className="hidden font-mono text-[11px] text-slate-500 md:inline">{connection.latencyMs}ms</span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Connection details"
          className="animate-fade-up absolute right-0 z-50 mt-2 w-80 rounded-2xl border border-slate-800 bg-slate-900/95 p-4 shadow-2xl shadow-black/50 backdrop-blur-xl"
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-100">Data source</p>
            <button id="connection-recheck" onClick={recheck} className="btn-ghost px-2 py-1 text-xs" disabled={checking}>
              <RefreshCw className={`size-3.5 ${checking ? 'animate-spin' : ''}`} />
              Re-check
            </button>
          </div>

          <dl className="mt-3 space-y-2 text-xs">
            <Row label="Mode" value={mode === 'live' ? 'Live (Supabase)' : 'Demo (mock data)'} />
            <Row label="Status" value={<span className={ui.text}>{ui.label}</span>} />
            {mode === 'live' && <Row label="Project" value={<span className="font-mono">{host}</span>} />}
            {connection.latencyMs !== null && <Row label="Latency" value={`${connection.latencyMs} ms`} />}
            <Row label="Last check" value={formatRelativeTime(connection.checkedAt)} />
            {connection.message && <p className="rounded-lg bg-slate-950/60 px-2.5 py-2 text-slate-400">{connection.message}</p>}
          </dl>

          {mode === 'demo' && (
            <div className="mt-4 space-y-3 border-t border-slate-800 pt-4">
              <p className="text-[11px] font-medium tracking-wider text-slate-500 uppercase">Demo controls</p>

              <label className="block text-xs text-slate-400">
                <span className="flex justify-between">
                  Simulated latency <span className="font-mono text-slate-300">{demo.latencyMs}ms</span>
                </span>
                <input
                  id="demo-latency-slider"
                  type="range"
                  min={0}
                  max={3000}
                  step={50}
                  value={demo.latencyMs}
                  onChange={(e) => updateDemo({ latencyMs: Number(e.target.value) })}
                  className="mt-2 w-full accent-amber-400"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between text-xs text-slate-400">
                Simulate API errors
                <button
                  id="demo-simulate-errors"
                  role="switch"
                  aria-checked={demo.simulateErrors}
                  onClick={() => updateDemo({ simulateErrors: !demo.simulateErrors })}
                  className={`relative h-5 w-9 rounded-full transition-colors ${demo.simulateErrors ? 'bg-rose-500/80' : 'bg-slate-700'}`}
                >
                  <span
                    className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${demo.simulateErrors ? 'left-[18px]' : 'left-0.5'}`}
                  />
                </button>
              </label>

              <button
                id="demo-reset-data"
                onClick={() => {
                  resetDemoData();
                  toast.success('Demo data reset', 'Reload a page to see the original dataset.');
                }}
                className="btn-secondary w-full py-2 text-xs"
              >
                <RotateCcw className="size-3.5" />
                Reset demo data
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className="truncate text-right text-slate-300">{value}</dd>
    </div>
  );
}
