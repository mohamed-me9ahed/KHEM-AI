import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertOctagon, RotateCcw, Home, Sparkles } from 'lucide-react';
import { dataMode } from '../../services/khemApi';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public override state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[KHEM AI] Uncaught UI error:', error, errorInfo);
  }

  private handleSwitchToDemo = () => {
    dataMode.set('demo');
    window.location.href = '/';
  };

  public override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6 text-slate-100">
          <div className="max-w-md w-full rounded-2xl border border-rose-500/30 bg-slate-900/95 p-8 shadow-2xl backdrop-blur-xl text-center space-y-6">
            <div className="inline-flex size-14 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-400 ring-1 ring-rose-500/25">
              <AlertOctagon className="size-7" />
            </div>

            <div className="space-y-2">
              <h2 className="text-xl font-bold text-slate-100">Application Error</h2>
              <p className="text-xs text-slate-400">
                An unexpected error occurred while rendering the dashboard.
              </p>
            </div>

            {this.state.error && (
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-left font-mono text-xs text-rose-300 break-all max-h-40 overflow-y-auto">
                <p className="font-semibold text-rose-200 mb-1">Details:</p>
                <p>{this.state.error.message || String(this.state.error)}</p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
              <button
                onClick={() => window.location.reload()}
                className="btn-primary w-full sm:w-auto py-2 px-4 text-xs font-semibold"
              >
                <RotateCcw className="size-3.5" /> Reload Page
              </button>
              <button
                onClick={this.handleSwitchToDemo}
                className="btn-secondary w-full sm:w-auto py-2 px-4 text-xs font-medium text-amber-300 border-amber-500/30 hover:bg-amber-500/10"
              >
                <Sparkles className="size-3.5 text-amber-400" /> Switch to Demo
              </button>
              <button
                onClick={() => {
                  window.location.href = '/login';
                }}
                className="btn-ghost w-full sm:w-auto py-2 px-3 text-xs"
              >
                <Home className="size-3.5" /> Login
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
