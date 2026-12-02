interface LoadingSkeletonProps {
  /** Layout preset. */
  variant?: 'table' | 'cards' | 'list' | 'text';
  /** Number of rows / cards / lines. */
  count?: number;
  className?: string;
  /** Accessible label announced to screen readers. */
  label?: string;
}

const widths = ['w-11/12', 'w-4/5', 'w-2/3', 'w-3/4', 'w-1/2'];

export function LoadingSkeleton({ variant = 'list', count = 5, className = '', label = 'Loading…' }: LoadingSkeletonProps) {
  const items = Array.from({ length: count }, (_, i) => i);

  return (
    <div role="status" aria-busy="true" aria-label={label} className={`animate-fade-in ${className}`}>
      <span className="sr-only">{label}</span>

      {variant === 'cards' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((i) => (
            <div key={i} className="card space-y-4 p-5">
              <div className="flex items-center justify-between">
                <div className="skeleton h-3.5 w-24" />
                <div className="skeleton size-9 rounded-xl" />
              </div>
              <div className="skeleton h-7 w-28" />
              <div className="skeleton h-3 w-20" />
            </div>
          ))}
        </div>
      )}

      {variant === 'table' && (
        <div className="overflow-hidden rounded-xl border border-slate-800">
          <div className="flex gap-4 border-b border-slate-800 bg-slate-900/80 px-4 py-3">
            {[16, 32, 20, 24].map((w, i) => (
              <div key={i} className="skeleton h-3" style={{ width: `${w}%` }} />
            ))}
          </div>
          {items.map((i) => (
            <div key={i} className="flex items-center gap-4 border-b border-slate-800/60 px-4 py-4 last:border-0">
              <div className="skeleton h-3.5 w-[16%]" />
              <div className="flex w-[32%] items-center gap-3">
                <div className="skeleton size-8 shrink-0 rounded-full" />
                <div className="skeleton h-3.5 flex-1" />
              </div>
              <div className="skeleton h-6 w-[20%] rounded-full" />
              <div className="skeleton h-3.5 w-[24%]" />
            </div>
          ))}
        </div>
      )}

      {variant === 'list' && (
        <ul className="space-y-3">
          {items.map((i) => (
            <li key={i} className="flex items-center gap-3">
              <div className="skeleton size-10 shrink-0 rounded-xl" />
              <div className="flex-1 space-y-2">
                <div className={`skeleton h-3.5 ${widths[i % widths.length]}`} />
                <div className="skeleton h-2.5 w-1/3" />
              </div>
            </li>
          ))}
        </ul>
      )}

      {variant === 'text' && (
        <div className="space-y-2.5">
          {items.map((i) => (
            <div key={i} className={`skeleton h-3.5 ${widths[i % widths.length]}`} />
          ))}
        </div>
      )}
    </div>
  );
}
