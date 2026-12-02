import { Database, FlaskConical } from 'lucide-react';
import { useDataMode } from '../../context/DataModeContext';
import { useToast } from '../ui/Toast';
import type { DataMode } from '../../services/khemApi';

/** Segmented Demo/Live switch. Switching mode re-bootstraps auth, so the user may be asked to sign in. */
export function ModeToggle({ className = '' }: { className?: string }) {
  const { mode, setMode, isLiveConfigured } = useDataMode();
  const toast = useToast();

  const choose = (next: DataMode) => {
    if (next === mode) return;
    if (next === 'live' && !isLiveConfigured) {
      toast.warning('Live mode unavailable', 'Set VITE_SUPABASE_URL in .env to your project URL, then restart the dev server.');
      return;
    }
    setMode(next);
    toast.info(
      next === 'live' ? 'Switched to Live mode' : 'Switched to Demo mode',
      next === 'live' ? 'Sign in with your Supabase admin account.' : 'Using local mock data — nothing is written to the database.',
    );
  };

  const opt = (value: DataMode, label: string, Icon: typeof Database) => {
    const active = mode === value;
    return (
      <button
        id={`mode-toggle-${value}`}
        type="button"
        role="radio"
        aria-checked={active}
        onClick={() => choose(value)}
        className={`relative z-10 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
          active ? (value === 'demo' ? 'text-amber-200' : 'text-brand-300') : 'text-slate-500 hover:text-slate-300'
        }`}
        title={value === 'live' && !isLiveConfigured ? 'Supabase URL not configured' : undefined}
      >
        <Icon className="size-3.5" />
        {label}
      </button>
    );
  };

  return (
    <div
      role="radiogroup"
      aria-label="Data source"
      className={`relative inline-flex rounded-xl border border-slate-800 bg-slate-900 p-0.5 ${className}`}
    >
      <span
        aria-hidden
        className={`absolute top-0.5 bottom-0.5 w-[calc(50%-2px)] rounded-lg transition-all duration-300 ease-out ${
          mode === 'demo'
            ? 'left-0.5 bg-amber-500/10 ring-1 ring-amber-500/25'
            : 'left-1/2 bg-brand-500/10 ring-1 ring-brand-500/25'
        }`}
      />
      {opt('demo', 'Demo', FlaskConical)}
      {opt('live', 'Live', Database)}
    </div>
  );
}
