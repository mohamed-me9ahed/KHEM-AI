import type { LucideIcon } from 'lucide-react';
import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: LucideIcon;
  /** Optional CTA (e.g. a button). */
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({ title, description, icon: Icon = Inbox, action, compact = false, className = '' }: EmptyStateProps) {
  return (
    <div
      className={`animate-fade-up flex flex-col items-center justify-center text-center ${compact ? 'gap-2 py-8' : 'gap-3 py-14'} ${className}`}
    >
      <div className="relative">
        <div className="absolute inset-0 rounded-2xl bg-brand-500/10 blur-xl" />
        <div className="relative grid size-12 place-items-center rounded-2xl border border-slate-800 bg-slate-900 text-slate-400">
          <Icon className="size-5" />
        </div>
      </div>
      <div className="max-w-sm space-y-1">
        <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
        {description && <p className="text-[13px] leading-relaxed text-slate-500">{description}</p>}
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
