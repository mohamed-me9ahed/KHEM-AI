import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: ToastVariant;
  /** ms before auto-dismiss. 0 = sticky. */
  duration?: number;
  action?: ToastAction;
}

interface ToastItem extends Required<Omit<ToastOptions, 'description' | 'action'>> {
  id: number;
  description?: string;
  action?: ToastAction;
}

interface ToastApi {
  show: (opts: ToastOptions) => number;
  success: (title: string, description?: string) => number;
  error: (title: string, description?: string) => number;
  warning: (title: string, description?: string) => number;
  info: (title: string, description?: string) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const VARIANTS: Record<ToastVariant, { icon: typeof Info; accent: string; bar: string }> = {
  success: { icon: CheckCircle2, accent: 'text-emerald-400', bar: 'bg-emerald-400' },
  error: { icon: XCircle, accent: 'text-rose-400', bar: 'bg-rose-400' },
  warning: { icon: AlertTriangle, accent: 'text-amber-400', bar: 'bg-amber-400' },
  info: { icon: Info, accent: 'text-sky-400', bar: 'bg-sky-400' },
};

const MAX_TOASTS = 5;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const show = useCallback(
    ({ title, description, variant = 'info', duration = variant === 'error' ? 6500 : 4000, action }: ToastOptions) => {
      const id = ++seq.current;
      setToasts((list) => [...list.slice(-(MAX_TOASTS - 1)), { id, title, description, variant, duration, action }]);
      if (duration > 0) timers.current.set(id, setTimeout(() => dismiss(id), duration));
      return id;
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      dismiss,
      success: (title, description) => show({ title, description, variant: 'success' }),
      error: (title, description) => show({ title, description, variant: 'error' }),
      warning: (title, description) => show({ title, description, variant: 'warning' }),
      info: (title, description) => show({ title, description, variant: 'info' }),
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 bottom-4 z-[100] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2.5"
      >
        {toasts.map((t) => {
          const { icon: Icon, accent, bar } = VARIANTS[t.variant];
          return (
            <div
              key={t.id}
              role={t.variant === 'error' ? 'alert' : 'status'}
              className="animate-toast-in pointer-events-auto relative overflow-hidden rounded-xl border border-slate-800 bg-slate-900/95 shadow-2xl shadow-black/40 backdrop-blur-xl"
            >
              <div className="flex items-start gap-3 p-4 pr-10">
                <Icon className={`mt-0.5 size-5 shrink-0 ${accent}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-100">{t.title}</p>
                  {t.description && <p className="mt-0.5 text-[13px] leading-relaxed text-slate-400">{t.description}</p>}
                  {t.action && (
                    <button
                      type="button"
                      onClick={() => {
                        t.action?.onClick();
                        dismiss(t.id);
                      }}
                      className="mt-2 inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-brand-400 transition hover:bg-slate-700 hover:text-brand-300"
                    >
                      {t.action.label}
                    </button>
                  )}
                </div>
              </div>
              <button
                id={`toast-dismiss-${t.id}`}
                onClick={() => dismiss(t.id)}
                className="absolute top-3 right-3 rounded-md p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                aria-label="Dismiss notification"
              >
                <X className="size-4" />
              </button>
              {t.duration > 0 && (
                <span
                  className={`animate-toast-progress absolute bottom-0 left-0 h-0.5 w-full origin-left opacity-60 ${bar}`}
                  style={{ animationDuration: `${t.duration}ms` }}
                />
              )}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
