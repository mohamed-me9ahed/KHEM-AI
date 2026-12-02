import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
  AlertTriangle,
} from 'lucide-react';
import {
  AI_MODEL_OPTIONS,
  aiModelPrefs,
  aiService,
  SUPABASE_SECRETS_URL,
  type AiModelId,
  type AiPingResult,
  type AiStatusResult,
} from '../../services/aiService';
import { getErrorMessage } from '../../services/khemApi';
import { CustomSelect } from '../ui/CustomSelect';

export function AiStatusButton() {
  const [open, setOpen] = useState(false);
  const [selectedModel, setSelectedModel] = useState<AiModelId>(() => aiModelPrefs.getModel());
  const [autoFallback, setAutoFallback] = useState<boolean>(() => aiModelPrefs.getAutoFallback());
  const [status, setStatus] = useState<AiStatusResult | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [testing, setTesting] = useState(false);
  const [pingResult, setPingResult] = useState<AiPingResult | null>(null);
  const [pingError, setPingError] = useState<string | null>(null);

  const handleModelChange = (next: AiModelId) => {
    setSelectedModel(next);
    aiModelPrefs.setModel(next);
    setPingResult(null);
    setPingError(null);
  };

  const handleFallbackToggle = (checked: boolean) => {
    setAutoFallback(checked);
    aiModelPrefs.setAutoFallback(checked);
  };

  const refreshStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await aiService.checkStatus();
      setStatus(res);
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (open) {
      refreshStatus();
      setPingError(null);
    }
  }, [open, refreshStatus]);

  const handleTestPing = async () => {
    setTesting(true);
    setPingError(null);
    setPingResult(null);
    try {
      const res = await aiService.ping(selectedModel);
      setPingResult(res);
      setStatus((prev) => ({
        ...(prev ?? { ok: true, hasLiveSession: true }),
        ok: true,
        configured: true,
        model: res.model ?? selectedModel,
      }));
    } catch (err) {
      setPingError(getErrorMessage(err));
    } finally {
      setTesting(false);
    }
  };

  const currentModelMeta = AI_MODEL_OPTIONS.find((m) => m.id === selectedModel) ?? AI_MODEL_OPTIONS[0];
  const isReady = Boolean(status?.ok && status?.configured);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`hidden items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition sm:inline-flex ${
          isReady
            ? 'border-brand-500/35 bg-brand-500/10 text-brand-400 hover:bg-brand-500/15'
            : 'border-slate-700 bg-slate-900/90 text-slate-300 hover:border-brand-500/40 hover:text-brand-400'
        }`}
        title="KHEM AI Gateway Status & Connection Test"
      >
        <Sparkles className="size-3.5 text-brand-400" />
        <span>KHEM AI</span>
        <span
          className={`size-1.5 rounded-full ${
            loadingStatus ? 'animate-pulse bg-amber-400' : isReady ? 'bg-brand-400' : 'bg-amber-400'
          }`}
        />
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          >
            <div
              className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-6 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500/20 to-emerald-400/10 ring-1 ring-brand-500/30">
                    <Sparkles className="size-5 text-brand-400" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-100">KHEM AI Engine Gateway</h3>
                    <p className="text-xs text-slate-400">
                      Secured via Supabase Edge Function · <span className="font-mono text-brand-400">{selectedModel}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                  aria-label="Close"
                >
                  <X className="size-4" />
                </button>
              </div>

              {/* Body */}
              <div className="space-y-4 overflow-y-auto px-6 py-5">
                {/* Status Card */}
                <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      {loadingStatus ? (
                        <Loader2 className="size-4 animate-spin text-brand-400" />
                      ) : isReady ? (
                        <CheckCircle2 className="size-4 text-brand-400" />
                      ) : (
                        <AlertTriangle className="size-4 text-amber-400" />
                      )}
                      <span className="text-sm font-semibold text-slate-100">
                        {loadingStatus
                          ? 'Checking Edge Function...'
                          : isReady
                            ? 'Gemini API Key Configured & Ready'
                            : !status?.hasLiveSession
                              ? 'Live Admin Session Required'
                              : 'Waiting for GEMINI_API_KEY Secret'}
                      </span>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        isReady
                          ? 'bg-brand-500/15 text-brand-400'
                          : 'bg-amber-500/15 text-amber-400'
                      }`}
                    >
                      {isReady ? 'Online' : 'Action Needed'}
                    </span>
                  </div>

                  {!loadingStatus && !status?.hasLiveSession && (
                    <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
                      Sign in once with your Live admin account so your browser holds a verified Supabase JWT. After that, live Gemini AI works in both <strong className="text-slate-200">Live</strong> and <strong className="text-slate-200">35-Day Demo</strong> modes.
                    </p>
                  )}

                  {!loadingStatus && status?.hasLiveSession && !status.configured && (
                    <div className="mt-3 space-y-2.5 text-xs text-slate-400">
                      <p className="leading-relaxed">
                        Add your Google AI Studio key as a server-side secret so it is <strong className="text-slate-200">never exposed in frontend code</strong>:
                      </p>
                      <ol className="list-decimal space-y-1 pl-4 text-slate-300">
                        <li>Open Supabase Edge Functions Secrets below.</li>
                        <li>
                          Add secret name <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-brand-400">GEMINI_API_KEY</code> and paste your Google AI Studio key.
                        </li>
                        <li>Return here and click <strong className="text-slate-100">Test Gemini Connection</strong>.</li>
                      </ol>
                      <a
                        href={SUPABASE_SECRETS_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-brand-500/35 bg-brand-500/10 px-3 py-1.5 text-xs font-semibold text-brand-400 transition hover:bg-brand-500/20"
                      >
                        <KeyRound className="size-3.5" />
                        Open Supabase Secrets Dashboard
                        <ExternalLink className="size-3" />
                      </a>
                    </div>
                  )}
                </div>

                {/* Model Switcher (Same Supabase Context & Prompts Across All Models) */}
                <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="khem-ai-model-select" className="text-xs font-bold tracking-wide text-slate-200 uppercase">
                      Active Gemini Model
                    </label>
                    <span className="rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] font-semibold text-brand-400">
                      {currentModelMeta.badge}
                    </span>
                  </div>
                  <div className="mt-2">
                    <CustomSelect
                      id="khem-ai-model-select"
                      variant="sm"
                      searchable={false}
                      value={selectedModel}
                      onChange={(v) => handleModelChange(v as AiModelId)}
                      options={AI_MODEL_OPTIONS.map((opt) => ({
                        value: opt.id,
                        label: `${opt.label} (${opt.badge})`,
                        description: opt.id,
                        badge: opt.badge,
                      }))}
                    />
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                    {currentModelMeta.description} All models receive the exact same live Supabase data, schemas, and prompts.
                  </p>
                  <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 border-t border-slate-800/80 pt-3">
                    <div>
                      <p className="text-xs font-medium text-slate-200">Auto-fallback on high demand (503 / 429)</p>
                      <p className="text-[11px] text-slate-400">
                        Automatically switches to backup model if the selected one is overloaded.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={autoFallback}
                      onChange={(e) => handleFallbackToggle(e.target.checked)}
                      className="size-4 accent-emerald-500"
                    />
                  </label>
                </div>

                {/* Live Ping Result */}
                {pingResult && (
                  <div className="rounded-2xl border border-brand-500/30 bg-brand-500/10 p-4">
                    <div className="flex items-center justify-between text-xs font-semibold text-brand-400">
                      <span className="flex items-center gap-1.5">
                        <Zap className="size-3.5" />
                        {pingResult.fallbackUsed ? 'Live Response (Auto-Fallback)' : 'Live Gemini Response'}
                      </span>
                      <span className="font-mono">{pingResult.latencyMs}ms · {pingResult.model}</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-200">{pingResult.reply}</p>
                  </div>
                )}

                {pingError && (
                  <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
                    <p className="font-semibold text-rose-200">Connection Test Failed</p>
                    <p className="mt-1 leading-relaxed">{pingError}</p>
                  </div>
                )}

                {/* Capabilities Overview */}
                <div className="rounded-2xl border border-slate-800/80 bg-slate-950/40 p-3.5">
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    <ShieldCheck className="size-3.5 text-brand-400" />
                    Unlocked Gateway Endpoints (Admin-Only RLS)
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                    <div className="rounded-lg bg-slate-900/90 px-2.5 py-1.5">• Order Discrepancy Audit</div>
                    <div className="rounded-lg bg-slate-900/90 px-2.5 py-1.5">• Ask KHEM Copilot (EN/AR)</div>
                    <div className="rounded-lg bg-slate-900/90 px-2.5 py-1.5">• Vision Invoice OCR</div>
                    <div className="rounded-lg bg-slate-900/90 px-2.5 py-1.5">• Stock-Out Forecaster</div>
                    <div className="rounded-lg bg-slate-900/90 px-2.5 py-1.5">• VIP Churn Win-Back</div>
                    <div className="rounded-lg bg-slate-900/90 px-2.5 py-1.5">• Menu Profit Strategy</div>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-800 px-6 py-4">
                <button
                  type="button"
                  onClick={refreshStatus}
                  disabled={loadingStatus}
                  className="btn-secondary rounded-full px-4 py-2 text-xs"
                >
                  Refresh Status
                </button>
                <button
                  type="button"
                  onClick={handleTestPing}
                  disabled={testing || !status?.hasLiveSession}
                  className="btn-primary rounded-full px-4 py-2 text-xs"
                >
                  {testing ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Testing Gemini...
                    </>
                  ) : (
                    <>
                      <Zap className="size-3.5" />
                      Test Gemini Connection
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
