import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  BookmarkPlus,
  CheckCircle2,
  Database,
  Loader2,
  Megaphone,
  PackagePlus,
  Power,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import { KhemLogo } from '../ui/KhemLogo';
import { useDataMode } from '../../context/DataModeContext';
import { useToast } from '../ui/Toast';
import {
  aiModelPrefs,
  aiService,
  type CopilotChart,
  type CopilotExecutableAction,
  type CopilotResult,
} from '../../services/aiService';
import { getErrorMessage } from '../../services/khemApi';
import {
  buildLiveCopilotContext,
  executeCopilotAction,
  type BuiltCopilotContext,
  type CopilotSnapshotMeta,
} from '../../lib/copilotContext';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

type ActionExecutionState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; summary: string }
  | { status: 'dismissed' }
  | { status: 'error'; message: string };

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  result?: CopilotResult;
  model?: string;
  latencyMs?: number;
  snapshotMeta?: CopilotSnapshotMeta;
  error?: string;
  createdAt: string;
}

const STARTER_PROMPTS = [
  {
    label: 'Highest margin dish this week',
    prompt: 'Which dish made the highest profit margin this week, and what should we do with our Puzzles and Plowhorses?',
  },
  {
    label: '+15 EGP Classic Burger projection',
    prompt: 'If we increase Classic Burger price by 15 EGP, what is the projected monthly revenue and profit lift? Give me a 1-click action if recommended.',
  },
  {
    label: 'Waste & low-stock audit',
    prompt: 'Audit our recent inventory waste and low-stock items right now. What caused losses and what should we restock immediately?',
  },
  {
    label: 'At-Risk VIPs retention',
    prompt: 'Who are our At-Risk VIP customers who stopped ordering recently, and what promo announcement should we publish to the Telegram bot?',
  },
  {
    label: 'تحليل الربحية بالعربي 🇪🇬',
    prompt: 'إيه أكتر أطباق بتكسبنا وأقل أطباق في هامش الربح؟ واقترح عليا تعديلات أسعار أو عروض للبوت بضغطة واحدة.',
  },
];

function isArabicText(text: string): boolean {
  const arabicChars = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  return arabicChars >= 8;
}

const TONE_CHIP: Record<string, string> = {
  positive: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  danger: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  neutral: 'border-slate-700 bg-slate-900 text-slate-300',
};

const TONE_BAR: Record<string, string> = {
  positive: 'from-brand-600 to-brand-400',
  warning: 'from-amber-500 to-amber-300',
  danger: 'from-rose-600 to-rose-400',
  neutral: 'from-slate-600 to-slate-400',
};

function actionIcon(type: CopilotExecutableAction['action_type']) {
  switch (type) {
    case 'update_menu_price':
      return Tag;
    case 'toggle_menu_availability':
      return Power;
    case 'restock_ingredient':
      return PackagePlus;
    case 'update_min_threshold':
      return SlidersHorizontal;
    case 'update_bot_announcement':
      return Megaphone;
    case 'save_ai_insight':
    default:
      return BookmarkPlus;
  }
}

function actionParamPreview(a: CopilotExecutableAction): string {
  switch (a.action_type) {
    case 'update_menu_price':
      return `${a.target_name} → EGP ${a.numeric_value}`;
    case 'toggle_menu_availability':
      return `${a.target_name} → ${a.boolean_value ? 'Available' : 'Sold Out (86)'}`;
    case 'restock_ingredient':
      return `Add +${a.numeric_value} to ${a.target_name}`;
    case 'update_min_threshold':
      return `${a.target_name} min threshold → ${a.numeric_value}`;
    case 'update_bot_announcement':
      return `Bot banner: "${a.text_value || a.description}"`;
    case 'save_ai_insight':
      return 'Save to ai_insights_log';
  }
}

/** Lightweight safe Markdown block renderer (headings, bullets, bold, inline code). */
function MarkdownText({ text, rtl }: { text: string; rtl: boolean }) {
  const lines = text.split('\n');

  const renderInline = (line: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={idx} className="font-bold text-slate-100">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code key={idx} className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[11px] text-brand-400">
            {part.slice(1, -1)}
          </code>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  };

  return (
    <div dir={rtl ? 'rtl' : 'ltr'} className="space-y-1.5 text-[13px] leading-relaxed text-slate-200">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="h-1" />;
        if (line.startsWith('### ')) {
          return (
            <h4 key={i} className="pt-1 text-xs font-bold tracking-wide text-brand-400 uppercase">
              {renderInline(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={i} className="pt-1 text-sm font-bold text-slate-100">
              {renderInline(line.slice(3))}
            </h3>
          );
        }
        if (/^[-*•]\s+/.test(line)) {
          return (
            <div key={i} className="flex items-start gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-400" />
              <p className="flex-1">{renderInline(line.replace(/^[-*•]\s+/, ''))}</p>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

function InlineCopilotChart({ chart }: { chart: CopilotChart }) {
  if (!chart || chart.type === 'none' || !Array.isArray(chart.points) || chart.points.length === 0) {
    return null;
  }
  const maxVal = Math.max(1, ...chart.points.map((p) => Math.abs(Number(p.value) || 0)));

  return (
    <div className="mt-3 rounded-2xl border border-slate-800 bg-slate-950/75 p-3.5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
          <BarChart3 className="size-3.5 text-brand-400" />
          {chart.title}
        </p>
        {chart.unit && (
          <span className="rounded-full bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-400">
            {chart.unit}
          </span>
        )}
      </div>

      <div className="space-y-2.5">
        {chart.points.slice(0, 8).map((pt, idx) => {
          const val = Number(pt.value) || 0;
          const pct = Math.max(4, Math.min(100, (Math.abs(val) / maxVal) * 100));
          const barGrad = TONE_BAR[pt.tone] ?? TONE_BAR.positive;
          return (
            <div key={`${pt.label}-${idx}`} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-medium text-slate-300">{pt.label}</span>
                <span className="shrink-0 font-mono font-bold text-slate-100">
                  {val.toLocaleString(undefined, { maximumFractionDigits: 1 })}
                  {chart.unit ? ` ${chart.unit}` : ''}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/90">
                <div
                  className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${barGrad}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AskKhemDrawer({ isOpen, onClose }: Props) {
  const { mode } = useDataMode();
  const toast = useToast();

  // Animated mount/unmount matching OrderDetailsDrawer
  const [rendered, setRendered] = useState(isOpen);
  const [visible, setVisible] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [statusPhase, setStatusPhase] = useState<string>('');
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [actionStates, setActionStates] = useState<Record<string, ActionExecutionState>>({});

  const latestContextRef = useRef<BuiltCopilotContext | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => setVisible(true));
      });
      return () => cancelAnimationFrame(raf);
    }
    setVisible(false);
    const t = setTimeout(() => setRendered(false), 240);
    return () => clearTimeout(t);
  }, [isOpen]);

  // Reset conversation thread cleanly when switching between Live DB and Demo Mode
  useEffect(() => {
    setMessages([]);
    setInteractionId(null);
    setActionStates({});
    latestContextRef.current = null;
  }, [mode]);

  useEffect(() => {
    if (isOpen) {
      const t = setTimeout(() => inputRef.current?.focus(), 260);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const handleResetChat = () => {
    setMessages([]);
    setInteractionId(null);
    setActionStates({});
  };

  const askQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || sending) return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text: question,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      setStatusPhase(
        mode === 'live' ? 'Reading live Supabase database...' : 'Reading 35-day Demo analytics...',
      );
      const ctx = await buildLiveCopilotContext(mode);
      latestContextRef.current = ctx;

      setStatusPhase(`Reasoning with ${aiModelPrefs.getModel()}...`);
      const history = messages
        .filter((m) => (m.role === 'user' && m.text) || (m.role === 'assistant' && m.result?.answer_markdown))
        .slice(-6)
        .map((m) => ({
          role: (m.role === 'user' ? 'user' : 'model') as 'user' | 'model',
          text: m.role === 'user' ? m.text! : m.result!.answer_markdown,
        }));
      const res = await aiService.askCopilot({
        question,
        context: ctx.payload,
        previousInteractionId: interactionId,
        history,
      });

      if (res.interactionId) {
        setInteractionId(res.interactionId);
      }

      const aiMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        result: res.data,
        model: res.model,
        latencyMs: res.latencyMs,
        snapshotMeta: ctx.meta,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      const errMsg = getErrorMessage(err);
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          error: errMsg,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
      setStatusPhase('');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void askQuestion(input);
    }
  };

  const handleApproveAction = async (msgId: string, action: CopilotExecutableAction) => {
    const key = `${msgId}:${action.id}`;
    setActionStates((prev) => ({ ...prev, [key]: { status: 'running' } }));
    try {
      const ctx = latestContextRef.current ?? (await buildLiveCopilotContext(mode));
      latestContextRef.current = ctx;
      const summary = await executeCopilotAction(action, ctx.menuIndex, ctx.ingredientIndex);
      setActionStates((prev) => ({ ...prev, [key]: { status: 'done', summary } }));
      toast.success('Action Executed!', summary);
    } catch (err) {
      const message = getErrorMessage(err);
      setActionStates((prev) => ({ ...prev, [key]: { status: 'error', message } }));
      toast.error('Action Failed', message);
    }
  };

  const handleDismissAction = (msgId: string, actionId: string) => {
    const key = `${msgId}:${actionId}`;
    setActionStates((prev) => ({ ...prev, [key]: { status: 'dismissed' } }));
  };

  if (!rendered) return null;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex justify-end">
      {/* Backdrop Scrim */}
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-slate-950/70 backdrop-blur-sm transition-opacity duration-200 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Drawer Panel */}
      <aside
        aria-label="Ask KHEM AI Copilot"
        className={`relative z-10 flex h-full w-full max-w-xl flex-col border-l border-slate-800 bg-slate-900 shadow-2xl transition-transform duration-240 ease-out ${
          visible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="ask-khem-square grid size-10 shrink-0 place-items-center rounded-[8px]">
              <KhemLogo variant="ask-button" className="h-[17px]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-100">Ask KHEM</h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    mode === 'live'
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'bg-amber-500/15 text-amber-400'
                  }`}
                >
                  {mode === 'live' ? 'Live DB' : '35-Day Demo'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Bilingual (EN / AR) Operations Copilot · 1-Click Approved Actions
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleResetChat}
                className="rounded-full p-2 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                title="Start new conversation"
              >
                <RotateCcw className="size-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-2 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
              aria-label="Close Ask KHEM"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Conversation Feed */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {messages.length === 0 && (
            <div className="space-y-5 pt-2">
              <div className="rounded-2xl border border-brand-500/25 bg-brand-500/[0.07] p-4">
                <p className="flex items-center gap-1.5 text-xs font-bold text-brand-400">
                  <Database className="size-3.5" />
                  Connected to {mode === 'live' ? 'Live Supabase Production Data' : '35-Day Demo Dataset'}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  Ask any business, profit, inventory, waste, or pricing question in <strong className="text-slate-100">English or Arabic</strong>.
                  KHEM reads your real orders, recipes, ingredient costs, and stock movements—and generates live charts plus{' '}
                  <strong className="text-slate-100">1-click actions</strong> you can approve and apply immediately.
                </p>
              </div>

              <div>
                <p className="mb-2.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  Try Asking KHEM
                </p>
                <div className="grid gap-2">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => void askQuestion(item.prompt)}
                      className="group flex items-start justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 text-left transition hover:border-brand-500/40 hover:bg-slate-950"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-100 group-hover:text-brand-400">
                          {item.label}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">{item.prompt}</p>
                      </div>
                      <Zap className="mt-0.5 size-3.5 shrink-0 text-slate-600 transition group-hover:text-brand-400" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg) => {
            if (msg.role === 'user') {
              const rtl = isArabicText(msg.text ?? '');
              return (
                <div key={msg.id} className="flex justify-end">
                  <div
                    dir={rtl ? 'rtl' : 'ltr'}
                    className="max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-br from-brand-500 to-emerald-600 px-4 py-2.5 text-[13px] font-medium text-white shadow-sm keep-white"
                  >
                    {msg.text}
                  </div>
                </div>
              );
            }

            if (msg.error) {
              return (
                <div
                  key={msg.id}
                  className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300"
                >
                  <p className="font-bold text-rose-200">Could not complete request</p>
                  <p className="mt-1 leading-relaxed">{msg.error}</p>
                </div>
              );
            }

            const res = msg.result!;
            const rtl = isArabicText(res.answer_markdown);
            const execActions = res.executable_actions ?? [];

            return (
              <div key={msg.id} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
                {/* KPI Highlight Chips */}
                {res.highlights && res.highlights.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {res.highlights.map((h, i) => (
                      <div
                        key={i}
                        className={`rounded-xl border px-3 py-1.5 ${TONE_CHIP[h.tone] ?? TONE_CHIP.neutral}`}
                      >
                        <p className="text-[10px] font-semibold opacity-80">{h.label}</p>
                        <p className="font-mono text-xs font-bold">{h.value}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Answer Narrative */}
                <MarkdownText text={res.answer_markdown} rtl={rtl} />

                {/* Live Inline Chart */}
                {res.chart && <InlineCopilotChart chart={res.chart} />}

                {/* Recommended Next Steps */}
                {res.recommended_actions && res.recommended_actions.length > 0 && (
                  <div
                    dir={rtl ? 'rtl' : 'ltr'}
                    className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3"
                  >
                    <p className="mb-1.5 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                      {rtl ? 'التوصيات المقترحة' : 'Recommended Next Steps'}
                    </p>
                    <ul className="space-y-1 text-xs text-slate-300">
                      {res.recommended_actions.map((rec, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-400" />
                          <span>{rec}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* 1-Click Approved Executable Actions */}
                {execActions.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <p className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-brand-400 uppercase">
                      <Zap className="size-3" />
                      1-Click Actions (Requires Your Approval)
                    </p>
                    {execActions.map((act) => {
                      const stateKey = `${msg.id}:${act.id}`;
                      const st = actionStates[stateKey] ?? { status: 'idle' };
                      const Icon = actionIcon(act.action_type);

                      if (st.status === 'dismissed') return null;

                      return (
                        <div
                          key={stateKey}
                          className={`rounded-xl border p-3.5 transition ${
                            st.status === 'done'
                              ? 'border-emerald-500/35 bg-emerald-500/10'
                              : 'border-brand-500/25 bg-slate-900/90'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-start gap-2.5">
                              <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-500/15 text-brand-400">
                                <Icon className="size-3.5" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-100">{act.title}</p>
                                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                                  {act.description}
                                </p>
                                <p className="mt-1 font-mono text-[10px] text-brand-400">
                                  {actionParamPreview(act)}
                                </p>
                              </div>
                            </div>
                            {act.impact_badge && (
                              <span className="shrink-0 rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] font-bold text-brand-400">
                                {act.impact_badge}
                              </span>
                            )}
                          </div>

                          {st.status === 'done' ? (
                            <div className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                              <CheckCircle2 className="size-3.5 shrink-0" />
                              <span>{st.summary}</span>
                            </div>
                          ) : (
                            <div className="mt-3 flex items-center justify-end gap-2">
                              {st.status === 'error' && (
                                <span className="mr-auto text-[11px] text-rose-400">{st.message}</span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDismissAction(msg.id, act.id)}
                                disabled={st.status === 'running'}
                                className="rounded-full px-3 py-1 text-[11px] font-semibold text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                              >
                                Dismiss
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleApproveAction(msg.id, act)}
                                disabled={st.status === 'running'}
                                className="btn-primary rounded-full px-3.5 py-1.5 text-[11px]"
                              >
                                {st.status === 'running' ? (
                                  <>
                                    <Loader2 className="size-3 animate-spin" />
                                    Applying...
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="size-3" />
                                    Approve &amp; Apply
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Grounding Metadata Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 font-mono text-[10px] text-slate-500">
                  <span>
                    {msg.snapshotMeta
                      ? `${msg.snapshotMeta.mode === 'live' ? 'Live DB' : 'Demo DB'} · ${msg.snapshotMeta.orderCount30d} orders · ${msg.snapshotMeta.dishCount} dishes · ${msg.snapshotMeta.ingredientCount} ingredients`
                      : 'Grounded in KHEM DB'}
                  </span>
                  {msg.model && (
                    <span>
                      {msg.model} · {msg.latencyMs}ms
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex items-center gap-2.5 rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-xs text-slate-300">
              <Loader2 className="size-4 animate-spin text-brand-400" />
              <span>{statusPhase || 'Analyzing restaurant data...'}</span>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Input Composer */}
        <form onSubmit={handleSubmit} className="shrink-0 border-t border-slate-800 bg-slate-900/95 p-4">
          <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-950/80 p-2 focus-within:border-brand-500/60 focus-within:ring-2 focus-within:ring-brand-500/15">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              aria-label="Ask KHEM a question"
              className="max-h-28 flex-1 resize-none bg-transparent px-2.5 py-2 text-xs text-slate-100 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="btn-primary size-9 shrink-0 rounded-xl p-0"
              aria-label="Send question"
            >
              {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between px-1 text-[10px] text-slate-500">
            <span>Enter to send · Shift+Enter for new line · Alt+K to toggle</span>
            <span className="font-mono text-brand-400">{aiModelPrefs.getModel()}</span>
          </div>
        </form>
      </aside>
    </div>,
    document.body,
  );
}
