import { AlertOctagon, RefreshCw } from 'lucide-react';
import { useState } from 'react';

interface ErrorStateProps {
  title?: string;
  /** Error object or message. */
  error?: unknown;
  /** Retry handler — may be async; the button shows a spinner until it settles. */
  onRetry?: () => void | Promise<unknown>;
  compact?: boolean;
  className?: string;
}

function messageOf(error: unknown): string {
  if (!error) return 'An unexpected error occurred.';
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'An unexpected error occurred.';
}

export function ErrorState({ title = 'Couldn’t load data', error, onRetry, compact = false, className = '' }: ErrorStateProps) {
  const [retrying, setRetrying] = useState(false);
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';

  const handleRetry = async () => {
    if (!onRetry) return;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      role="alert"
      className={`animate-fade-up flex flex-col items-center justify-center text-center ${compact ? 'gap-2 py-8' : 'gap-3 py-14'} ${className}`}
    >
      <div className="relative">
        <div className="absolute inset-0 rounded-2xl bg-rose-500/15 blur-xl" />
        <div className="relative grid size-12 place-items-center rounded-2xl border border-rose-500/20 bg-rose-500/10 text-rose-400">
          <AlertOctagon className="size-5" />
        </div>
      </div>
      <div className="max-w-md space-y-1">
        <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
        <p className="text-[13px] leading-relaxed text-slate-400">{messageOf(error)}</p>
        {code && code !== 'undefined' && (
          <p className="font-mono text-[11px] tracking-wide text-slate-600">code: {code}</p>
        )}
      </div>
      {onRetry && (
        <button id="error-retry-button" onClick={handleRetry} disabled={retrying} className="btn-secondary mt-2 py-2">
          <RefreshCw className={`size-4 ${retrying ? 'animate-spin' : ''}`} />
          {retrying ? 'Retrying…' : 'Try again'}
        </button>
      )}
    </div>
  );
}
