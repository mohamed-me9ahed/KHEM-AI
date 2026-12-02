import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  BellRing,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  Copy,
  Crown,
  Eraser,
  Flame,
  Hand,
  History,
  Package,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { khemApi, getErrorMessage, type DashboardStats } from '../services/khemApi';
import type { BotConversation, BotMessage } from '../types/database';
import { formatCurrency, formatDateTime, formatRelativeTime } from '../lib/format';
import { useDataMode } from '../context/DataModeContext';
import { useToast } from '../components/ui/Toast';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

const QUICK_REPLIES = [
  'On it right now — updating you in 5 mins.',
  'Kitchen rush is under control, all tickets on track.',
  'Supplier shipment just arrived and stock is updated.',
  'Calling you now to discuss directly.',
];

const DEMO_OWNER_SIMULATIONS = [
  {
    text: 'Hey Admin, can you take over this chat for a minute? I want to confirm today’s supplier delivery before sending the email.',
    requestTakeover: true,
    urgent: true,
  },
  {
    text: 'Please keep an eye on Burger Buns and Cheddar Cheese during tonight’s rush — let me know if we need an emergency top-up.',
    requestTakeover: false,
    urgent: false,
  },
  {
    text: 'Just checked the live overview — great job on today’s margins! Ping me when the evening shift closes.',
    requestTakeover: false,
    urgent: false,
  },
];

const OWNER_ACTIVE_WINDOW_MS = 3 * 60 * 1000;

function isOwnerRecentlyActive(messages: BotMessage[], nowMs: number): boolean {
  const lastOwnerMsg = [...messages].reverse().find((m) => m.sender === 'customer');
  const ts = lastOwnerMsg?.created_at;
  if (!ts) return false;
  const ageMs = nowMs - new Date(ts).getTime();
  return Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= OWNER_ACTIVE_WINDOW_MS;
}

function getDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDayDivider(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const todayKey = getDayKey(now.toISOString());
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = getDayKey(yest.toISOString());
  const key = getDayKey(iso);
  if (key === todayKey) return 'Today';
  if (key === yestKey) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function isScheduledBriefMessage(msg: BotMessage): boolean {
  if (msg.sender !== 'bot') return false;
  const meta = (msg.metadata ?? {}) as Record<string, unknown>;
  const evt = String(meta.event ?? '').toLowerCase();
  if (['morning_brief', 'lunch_brief', 'eod_brief', 'scheduled', 'scheduled_brief'].includes(evt)) {
    return true;
  }
  return /^(📊|☀️|🌙|📦)\s*KHEM AI\s*[—-].*Brief/i.test(msg.body.trim());
}

function summarizeBrief(msg: BotMessage): { title: string; summary: string } {
  const meta = (msg.metadata ?? {}) as Record<string, unknown>;
  const evt = String(meta.event ?? '').toLowerCase();
  const firstLine = msg.body.split('\n')[0]?.replace(/^[📊☀️🌙📦\s]+/, '').trim() || 'Stock Brief';
  const title =
    evt === 'morning_brief'
      ? 'Morning Stock Brief'
      : evt === 'lunch_brief'
        ? 'Midday Lunch Stock Brief'
        : evt === 'eod_brief'
          ? 'End-of-Day Stock Brief'
          : firstLine.slice(0, 48);

  const flaggedLines = msg.body
    .split('\n')
    .filter((l) => l.trim().startsWith('🔴') || l.trim().startsWith('🟡'));
  const summary =
    flaggedLines.length > 0
      ? `${flaggedLines.length} item${flaggedLines.length === 1 ? '' : 's'} flagged`
      : 'All stock healthy';

  return { title, summary };
}

export function OwnerBridgePage() {
  const { mode } = useDataMode();
  const toast = useToast();

  const [conversation, setConversation] = useState<BotConversation | null>(null);
  const [messages, setMessages] = useState<BotMessage[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [simIndex, setSimIndex] = useState(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Smart Chat Cleanup states (Session Reset, Past Sessions drawer, Collapsible 3x daily briefs)
  const [showClearModal, setShowClearModal] = useState(false);
  const [resettingMode, setResettingMode] = useState<'soft' | 'hard' | null>(null);
  const [confirmHardClear, setConfirmHardClear] = useState(false);
  const [showPastHistory, setShowPastHistory] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [expandedBriefIds, setExpandedBriefIds] = useState<Set<string>>(() => new Set());

  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Re-evaluate "Owner Active Now" every 15 seconds so it expires automatically after 3 mins idle
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const loadBridge = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const [ownerThread, dashStats] = await Promise.all([
          khemApi.getOwnerConversation(),
          khemApi.getDashboardStats().catch(() => null),
        ]);
        setConversation(ownerThread.conversation);
        setMessages(ownerThread.messages);
        if (dashStats) setStats(dashStats);
        if (ownerThread.conversation && ownerThread.conversation.unread_count > 0) {
          void khemApi.markOwnerConversationRead(ownerThread.conversation.id).catch(() => {});
        }
      } catch (err) {
        if (!silent) toast.error('Failed to load Owner Bridge', getErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void loadBridge(false);
  }, [loadBridge, mode]);

  useRealtimeSync(['bot_conversations', 'bot_messages', 'orders', 'ingredients'], () => {
    void loadBridge(true);
  });

  // Partition messages by `cleared_before` into Past Sessions (archived view) vs Active Session
  const { pastMessages, activeMessages } = useMemo(() => {
    const cutoff = conversation?.cleared_before ? new Date(conversation.cleared_before).getTime() : null;
    if (!cutoff || !Number.isFinite(cutoff)) {
      return { pastMessages: [] as BotMessage[], activeMessages: messages };
    }
    const past: BotMessage[] = [];
    const active: BotMessage[] = [];
    for (const m of messages) {
      if (new Date(m.created_at).getTime() <= cutoff) past.push(m);
      else active.push(m);
    }
    return { pastMessages: past, activeMessages: active };
  }, [messages, conversation?.cleared_before]);

  const filteredPastMessages = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return pastMessages;
    return pastMessages.filter((m) => m.body.toLowerCase().includes(q));
  }, [pastMessages, historySearch]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length]);

  const isTakeover = conversation?.status === 'human_takeover';
  const ownerActiveNow = useMemo(() => isOwnerRecentlyActive(messages, nowTick), [messages, nowTick]);
  const ownerChatId = useMemo(
    () => (conversation?.telegram_chat_id || 'owner:5196454450').replace(/^owner:/i, ''),
    [conversation],
  );

  const lastOwnerMessageTime = useMemo(() => {
    const last = [...messages].reverse().find((m) => m.sender === 'customer');
    return last?.created_at ?? null;
  }, [messages]);

  const toggleBriefExpand = (id: string) => {
    setExpandedBriefIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleResetSession = async (resetMode: 'soft' | 'hard') => {
    setResettingMode(resetMode);
    try {
      const res = await khemApi.resetOwnerSession(resetMode);
      await loadBridge(true);
      setShowClearModal(false);
      setConfirmHardClear(false);
      if (resetMode === 'soft') {
        toast.success(
          'Fresh Owner AI Session Started',
          `View cleared & AI context rotated to Session #${res.sessionEpoch}. Past messages are safely tucked in History.`,
        );
      } else {
        toast.success(
          'Owner Chat Permanently Cleared',
          `Removed ${res.deletedCount} message(s) and rotated AI context to Session #${res.sessionEpoch}.`,
        );
      }
    } catch (err) {
      toast.error('Could not reset Owner session', getErrorMessage(err));
    } finally {
      setResettingMode(null);
    }
  };

  const handleToggleTakeover = async () => {
    if (!conversation) return;
    setSwitchingMode(true);
    try {
      const nextEvent = isTakeover ? 'takeover_ended' : 'takeover_started';
      const res = await khemApi.sendAdminToOwnerMessage({
        conversationId: conversation.id,
        event: nextEvent,
      });
      await loadBridge(true);
      if (nextEvent === 'takeover_started') {
        toast.success(
          'Admin Takeover Active',
          res.delivered
            ? 'Executive AI paused — Owner notified on Telegram. Your replies now go straight to the Owner.'
            : 'Executive AI paused in DB (Telegram bridge delivery pending — publish Owner workflow in n8n).',
        );
      } else {
        toast.info(
          'Handed Back to Executive AI',
          res.delivered
            ? 'KHEM Executive AI is back online and Owner was notified on Telegram.'
            : 'Status returned to AI Active.',
        );
      }
    } catch (err) {
      toast.error('Could not switch takeover mode', getErrorMessage(err));
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleSend = async (customText?: string, opts?: { handBackAfterSend?: boolean }) => {
    const text = (customText ?? draft).trim();
    if (!text || !conversation || sending) return;
    setSending(true);
    try {
      const shouldReturnToAi = !isTakeover || Boolean(opts?.handBackAfterSend);
      const res = await khemApi.sendAdminToOwnerMessage({
        conversationId: conversation.id,
        body: text,
        event: opts?.handBackAfterSend ? 'takeover_ended' : 'admin_reply',
        switchToTakeover: false,
        returnToAi: shouldReturnToAi,
      });
      if (!customText) setDraft('');
      await loadBridge(true);
      if (res.delivered) {
        toast.success(
          opts?.handBackAfterSend
            ? 'Sent & Handed Back to AI'
            : !isTakeover
              ? 'Quick Message Sent — AI Remains Active'
              : 'Sent to Owner Telegram',
          !isTakeover || opts?.handBackAfterSend
            ? `Delivered to Owner #${ownerChatId}. KHEM Executive AI will handle the Owner's next message automatically.`
            : `Delivered directly to chat ${ownerChatId} (Admin Takeover active).`,
        );
      } else {
        toast.warning(
          'Saved in Bridge (Telegram Pending)',
          res.reason ? `Reason: ${res.reason}` : 'Ensure the Owner Executive n8n workflow is published.',
        );
      }
    } catch (err) {
      toast.error('Failed to send message', getErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleSimulateOwner = async () => {
    const sample = DEMO_OWNER_SIMULATIONS[simIndex % DEMO_OWNER_SIMULATIONS.length];
    setSimIndex((i) => i + 1);
    try {
      await khemApi.simulateOwnerMessage(sample.text, {
        requestTakeover: sample.requestTakeover,
        urgent: sample.urgent,
      });
      await loadBridge(true);
    } catch (err) {
      toast.error('Simulation failed', getErrorMessage(err));
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success('Copied message to clipboard');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      /* ignore */
    }
  };

  const renderMessageBubble = (msg: BotMessage, isLatestInThread: boolean) => {
    const meta = (msg.metadata ?? {}) as Record<string, unknown>;
    const isSystemBanner = meta.role === 'system';
    const isOwner = msg.sender === 'customer';
    const isAdmin = msg.sender === 'admin' && !isSystemBanner;
    const isAi = msg.sender === 'bot';
    const isEscalated = Boolean(meta.escalated_to_admin);
    const isTakeoverReq = Boolean(meta.takeover_requested);

    if (isSystemBanner) {
      return (
        <div className="flex items-center justify-center py-1">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-950/80 px-3 py-1 text-[11px] font-medium text-slate-400">
            <Clock className="size-3 text-slate-500" />
            <span>{msg.body}</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-500">{formatDateTime(msg.created_at)}</span>
          </span>
        </div>
      );
    }

    // Auto-collapse older 3× Daily Stock Briefs into neat 1-line expandable cards
    const isBrief = isScheduledBriefMessage(msg);
    const isExpanded = isLatestInThread || expandedBriefIds.has(msg.id);
    if (isBrief && !isExpanded) {
      const { title, summary } = summarizeBrief(msg);
      return (
        <div className="flex items-start">
          <button
            type="button"
            onClick={() => toggleBriefExpand(msg.id)}
            className="group flex w-full max-w-[92%] items-center justify-between gap-3 rounded-xl border border-indigo-500/25 bg-slate-950/70 px-3.5 py-2.5 text-left text-xs transition hover:border-indigo-500/45 hover:bg-slate-900"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30">
                <ClipboardList className="size-3.5" />
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-200">{title}</p>
                <p className="truncate text-[11px] text-slate-400">
                  {summary} · {formatDateTime(msg.created_at)}
                </p>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-indigo-300 group-hover:text-indigo-200">
              <span>Expand</span>
              <ChevronRight className="size-3.5" />
            </span>
          </button>
        </div>
      );
    }

    return (
      <div className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
        <div
          className={`group relative max-w-[88%] rounded-2xl border px-4 py-3 text-xs leading-relaxed shadow-sm ${
            isAdmin
              ? 'border-brand-500/35 bg-brand-500/15 text-slate-100 rounded-br-md'
              : isOwner
                ? isEscalated
                  ? 'border-amber-500/45 bg-amber-500/[0.12] text-slate-100 rounded-bl-md ring-1 ring-amber-500/20'
                  : 'border-slate-700/90 bg-slate-800/85 text-slate-100 rounded-bl-md'
                : 'border-indigo-500/25 bg-slate-950/85 text-slate-200 rounded-bl-md'
          }`}
        >
          {/* Sender Header */}
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {isOwner && (
                <>
                  <Crown className="size-3.5 text-amber-400" />
                  <span className="font-bold text-amber-300">Restaurant Owner</span>
                </>
              )}
              {isAi && (
                <>
                  <Bot className="size-3.5 text-indigo-400" />
                  <span className="font-bold text-indigo-300">
                    {isBrief ? 'KHEM Scheduled Brief' : 'KHEM Executive AI'}
                  </span>
                </>
              )}
              {isAdmin && (
                <>
                  <UserCheck className="size-3.5 text-brand-400" />
                  <span className="font-bold text-brand-300">You (Admin)</span>
                </>
              )}

              {isEscalated && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-500/40">
                  <BellRing className="size-2.5" />
                  {isTakeoverReq ? 'Takeover Requested' : 'Message for Admin'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {isBrief && !isLatestInThread && (
                <button
                  type="button"
                  onClick={() => toggleBriefExpand(msg.id)}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-indigo-300 hover:bg-indigo-500/15"
                >
                  <ChevronDown className="size-3" />
                  Collapse
                </button>
              )}
              <span className="text-[10px] text-slate-500">{formatDateTime(msg.created_at)}</span>
              <button
                type="button"
                onClick={() => void handleCopy(msg.id, msg.body)}
                className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-slate-400 hover:text-slate-200 transition-opacity"
                title="Copy text"
              >
                {copiedId === msg.id ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
              </button>
            </div>
          </div>

          {/* Body */}
          <p className="whitespace-pre-wrap break-words">{msg.body}</p>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg">
        <div className="flex items-start gap-3.5">
          <div className="relative grid size-11 shrink-0 place-items-center rounded-2xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/35">
            <Crown className="size-5" />
            {ownerActiveNow && (
              <span className="absolute -top-1 -right-1 flex size-3">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-3 rounded-full bg-emerald-500 ring-2 ring-slate-950" />
              </span>
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-100">Owner Executive Bridge</h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                  ownerActiveNow
                    ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/35'
                    : 'bg-slate-800 text-slate-400 ring-slate-700'
                }`}
              >
                <Radio className={`size-3 ${ownerActiveNow ? 'text-emerald-400 animate-pulse' : 'text-slate-500'}`} />
                {ownerActiveNow
                  ? 'Owner Active Now'
                  : lastOwnerMessageTime
                    ? `Owner seen ${formatRelativeTime(lastOwnerMessageTime)}`
                    : 'Standby'}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${
                  isTakeover
                    ? 'bg-amber-500/15 text-amber-300 ring-amber-500/40'
                    : 'bg-brand-500/15 text-brand-300 ring-brand-500/35'
                }`}
              >
                {isTakeover ? <UserCheck className="size-3" /> : <Bot className="size-3" />}
                {isTakeover ? 'Admin Takeover Active (AI Paused)' : 'Executive AI Active'}
              </span>
              {(conversation?.session_epoch ?? 1) > 1 && (
                <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-400">
                  Session #{conversation?.session_epoch}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Live monitor &amp; direct Telegram takeover for Owner Chat{' '}
              <code className="font-mono text-slate-300">#{ownerChatId}</code> — watch Owner ↔ Executive AI conversations in real time or step in directly.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'demo' && (
            <button
              type="button"
              onClick={() => void handleSimulateOwner()}
              className="btn-secondary px-3 py-2 text-xs font-semibold border-amber-500/30 text-amber-300 hover:bg-amber-500/10"
            >
              <Zap className="size-3.5" />
              <span>Simulate Owner Ping</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setConfirmHardClear(false);
              setShowClearModal(true);
            }}
            disabled={!conversation || messages.length === 0}
            className="btn-secondary px-3 py-2 text-xs font-semibold"
            title="Start a fresh view / reset Owner AI session or clear messages"
          >
            <Eraser className="size-3.5 text-slate-300" />
            <span>Clear / New Session</span>
          </button>

          <button
            type="button"
            onClick={() => void loadBridge(true)}
            disabled={refreshing}
            className="btn-secondary px-3 py-2 text-xs"
            title="Refresh live thread"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            disabled={switchingMode || !conversation}
            onClick={() => void handleToggleTakeover()}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all shadow-sm disabled:opacity-50 ${
              isTakeover
                ? 'border border-brand-500/40 bg-brand-500/15 text-brand-300 hover:bg-brand-500/25'
                : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
            }`}
          >
            {isTakeover ? <Bot className="size-4" /> : <Hand className="size-4" />}
            <span>
              {switchingMode ? 'Updating...' : isTakeover ? 'Hand Back to AI Agent' : 'Take Over Chat'}
            </span>
          </button>
        </div>
      </div>

      {/* Main Grid: Live Chat + Executive Context Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left 2 Columns: Live Owner ↔ AI ↔ Admin Thread */}
        <div className="lg:col-span-2 flex flex-col rounded-2xl border border-slate-800 bg-slate-900/75 shadow-xl overflow-hidden min-h-[460px] sm:min-h-[560px] max-h-[76dvh] lg:max-h-[72vh]">
          {/* Mode Banner inside Chat */}
          <div
            className={`flex items-center justify-between gap-2 px-4 py-2.5 text-xs border-b ${
              isTakeover
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-slate-800 bg-slate-950/60 text-slate-400'
            }`}
          >
            <div className="flex items-center gap-2">
              {isTakeover ? (
                <>
                  <Hand className="size-3.5 text-amber-400" />
                  <span>
                    <strong className="text-amber-200">Direct Admin Mode:</strong> The Executive AI is paused. Owner Telegram messages arrive right here for you.
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="size-3.5 text-brand-400" />
                  <span>
                    <strong className="text-slate-200">AI Autopilot:</strong> Executive AI is handling Owner queries. Send a quick note anytime or click <strong>Take Over Chat</strong>.
                  </span>
                </>
              )}
            </div>
            <span className="shrink-0 font-mono text-[11px] text-slate-500">
              {activeMessages.length} active
              {pastMessages.length > 0 ? ` · ${pastMessages.length} archived` : ''}
            </span>
          </div>

          {/* Collapsible Past Sessions / History Drawer */}
          {pastMessages.length > 0 && (
            <div className="border-b border-slate-800 bg-slate-950/75">
              <button
                type="button"
                onClick={() => setShowPastHistory((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-900/70 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <History className="size-3.5 text-brand-400" />
                  <span>Past Sessions / History ({pastMessages.length} archived messages)</span>
                </span>
                <ChevronDown
                  className={`size-4 text-slate-400 transition-transform ${showPastHistory ? 'rotate-180' : ''}`}
                />
              </button>

              {showPastHistory && (
                <div className="border-t border-slate-800/80 px-4 py-3 space-y-3 max-h-64 overflow-y-auto scrollbar-thin">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Search past procurement drafts, briefs, or Owner notes..."
                      className="w-full rounded-xl border border-slate-800 bg-slate-900 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                  {filteredPastMessages.length === 0 ? (
                    <p className="py-3 text-center text-xs text-slate-500">No archived messages match your search.</p>
                  ) : (
                    <div className="space-y-2.5 opacity-90">
                      {filteredPastMessages.map((m) => (
                        <div key={m.id}>{renderMessageBubble(m, false)}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Scrolling Active Session Feed with Date Dividers & Auto-Collapsed Briefs */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 scrollbar-thin">
            {loading ? (
              <div className="space-y-3">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="h-16 rounded-xl bg-slate-800/40 animate-pulse" />
                ))}
              </div>
            ) : activeMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-3">
                <div className="grid size-12 place-items-center rounded-2xl bg-slate-800 text-amber-400 ring-1 ring-slate-700">
                  <Crown className="size-6" />
                </div>
                <div className="space-y-1 max-w-sm">
                  <p className="text-sm font-semibold text-slate-200">
                    {pastMessages.length > 0 ? 'Fresh Owner Session Ready' : 'No messages in the Owner channel yet'}
                  </p>
                  <p className="text-xs text-slate-400">
                    {pastMessages.length > 0
                      ? 'Your view is clean and the Executive AI has a fresh context window. Earlier messages & procurement drafts remain searchable in Past Sessions above.'
                      : 'As soon as the Owner messages the Executive Telegram Bot or receives a 3× daily stock brief, every turn appears here live — or send a message below to ping the Owner now.'}
                  </p>
                </div>
              </div>
            ) : (
              activeMessages.map((msg, idx) => {
                const prev = idx > 0 ? activeMessages[idx - 1] : null;
                const showDateDivider = !prev || getDayKey(prev.created_at) !== getDayKey(msg.created_at);
                const isLatest = idx === activeMessages.length - 1;

                return (
                  <div key={msg.id} className="space-y-3">
                    {showDateDivider && (
                      <div className="flex items-center gap-3 py-1">
                        <div className="h-px flex-1 bg-slate-800/80" />
                        <span className="rounded-full border border-slate-800 bg-slate-950/90 px-3 py-0.5 text-[10.5px] font-semibold tracking-wide text-slate-400">
                          {formatDayDivider(msg.created_at)}
                        </span>
                        <div className="h-px flex-1 bg-slate-800/80" />
                      </div>
                    )}
                    {renderMessageBubble(msg, isLatest)}
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Quick Reply Chips + Direct Telegram Composer */}
          <div className="border-t border-slate-800 bg-slate-950/75 p-3.5 space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REPLIES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDraft(preset)}
                  className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:border-brand-500/40 hover:text-brand-300 transition-colors"
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  isTakeover
                    ? 'Reply directly to the Owner on Telegram...'
                    : 'Send a direct message to the Owner on Telegram...'
                }
                className="flex-1 resize-none rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={sending || !draft.trim() || !conversation}
                onClick={() => void handleSend()}
                className="btn-primary h-10 px-4 text-xs font-bold shrink-0"
              >
                <Send className={`size-3.5 ${sending ? 'animate-pulse' : ''}`} />
                <span>{sending ? 'Sending...' : isTakeover ? 'Send Reply' : 'Send Quick Note'}</span>
              </button>
              {isTakeover && (
                <button
                  type="button"
                  disabled={sending || !draft.trim() || !conversation}
                  onClick={() => void handleSend(undefined, { handBackAfterSend: true })}
                  className="btn-secondary h-10 px-3 text-xs font-semibold shrink-0 border-brand-500/35 text-brand-300 hover:bg-brand-500/15"
                  title="Send this final message and immediately return control to KHEM Executive AI"
                >
                  <Bot className="size-3.5" />
                  <span className="hidden sm:inline">Send &amp; Return to AI</span>
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-500">
              {isTakeover
                ? 'Takeover active: AI stays paused while you chat. Click "Hand Back to AI Agent" (or "Send & Return to AI") when finished.'
                : 'Quick note mode: Sending a quick message delivers straight to Telegram and automatically keeps KHEM Executive AI active for the Owner’s next reply. Click "Take Over Chat" above only if you want to pause the AI.'}
            </p>
          </div>
        </div>

        {/* Right Column: Live Restaurant Pulse & Capabilities */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Live Restaurant Pulse</h2>
              <span className="rounded-md bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold text-brand-300">
                {mode === 'live' ? 'Live DB' : 'Demo Mode'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <p className="text-[11px] text-slate-500">Today Revenue</p>
                <p className="mt-0.5 font-mono text-base font-bold text-brand-400">
                  {formatCurrency(stats?.revenueToday ?? 0)}
                </p>
                <p className="text-[10px] text-slate-500">{stats?.ordersToday ?? 0} orders today</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <p className="text-[11px] text-slate-500">Active Kitchen</p>
                <p className="mt-0.5 font-mono text-base font-bold text-slate-100 flex items-center gap-1.5">
                  <Flame className="size-4 text-amber-400" />
                  <span>{stats?.activeOrders ?? 0}</span>
                </p>
                <p className="text-[10px] text-slate-500">{stats?.pendingOrders ?? 0} pending confirm</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 col-span-2 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Package className="size-4 text-amber-400" />
                  <div>
                    <p className="text-xs font-semibold text-slate-200">Stock Alerts</p>
                    <p className="text-[11px] text-slate-400">
                      {stats?.outOfStockCount ?? 0} depleted · {stats?.lowStockCount ?? 0} low stock
                    </p>
                  </div>
                </div>
                {(stats?.outOfStockCount ?? 0) > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300 ring-1 ring-rose-500/35">
                    <AlertTriangle className="size-3" />
                    Auto-86 Active
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <ShieldCheck className="size-3" />
                    Protected
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Bot className="size-4 text-indigo-400" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Owner Executive AI Capabilities
              </h2>
            </div>

            <ul className="space-y-2.5 text-xs text-slate-300">
              <li className="flex items-start gap-2">
                <Clock className="size-3.5 text-brand-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-100">3× Daily Cairo Briefs:</strong> 09:00 AM, 02:00 PM &amp; 11:00 PM alerts — older briefs auto-collapse neatly for clean scanning.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="size-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-100">Silent Instant Auto-86:</strong> Pauses depleted dishes in the Customer Bot immediately and restores them when restocked.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Sparkles className="size-3.5 text-indigo-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-100">Live Web Market Prices + Email Drafts:</strong> Fetches current Egypt goods prices and drafts formal procurement emails with <code className="font-mono text-[11px] text-amber-300">[Company / Supplier Name]</code> placeholders.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Archive className="size-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-100">Smart Session Reset:</strong> Use <strong>Clear / New Session</strong> anytime to start a spotless view &amp; rotate AI context without losing searchable procurement history.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Clear / New Session Modal */}
      {showClearModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm animate-fade-in"
          onClick={() => setShowClearModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="owner-clear-modal-title"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/50 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-xl bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/30">
                  <Eraser className="size-5" />
                </div>
                <div>
                  <h3 id="owner-clear-modal-title" className="text-base font-bold text-slate-100">
                    Clear / New Owner Session
                  </h3>
                  <p className="text-xs text-slate-400">Choose how to clean up the Owner Executive Bridge</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Option 1: Start Fresh View (Recommended) */}
            <div className="rounded-2xl border border-brand-500/35 bg-brand-500/[0.06] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-300">
                  <RotateCcw className="size-3.5" />
                  Option 1: Start Fresh View
                </span>
                <span className="rounded-full bg-brand-500/20 px-2 py-0.5 text-[10px] font-bold text-brand-300">
                  Recommended
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                Instantly clears your active chat view and rotates the Owner AI’s memory to a clean new session, while tucking older messages &amp; procurement drafts into the collapsible <strong>Past Sessions / History</strong> drawer.
              </p>
              <button
                type="button"
                disabled={resettingMode !== null}
                onClick={() => void handleResetSession('soft')}
                className="btn-primary w-full py-2 text-xs font-bold"
              >
                <RotateCcw className="size-3.5" />
                <span>{resettingMode === 'soft' ? 'Starting Fresh Session...' : 'Start Fresh View'}</span>
              </button>
            </div>

            {/* Option 2: Permanently Clear Messages */}
            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.04] p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-rose-300">
                <Trash2 className="size-3.5" />
                <span>Option 2: Permanently Clear Messages</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                Permanently deletes all <strong className="text-slate-200">{messages.length}</strong> saved message(s) in this Owner thread (ideal for wiping test chats). Keeps the Owner Telegram channel intact.
              </p>
              {!confirmHardClear ? (
                <button
                  type="button"
                  disabled={resettingMode !== null}
                  onClick={() => setConfirmHardClear(true)}
                  className="btn-secondary w-full py-2 text-xs font-semibold border-rose-500/30 text-rose-300 hover:bg-rose-500/10"
                >
                  <Trash2 className="size-3.5" />
                  <span>Permanently Wipe All Messages...</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={resettingMode !== null}
                    onClick={() => void handleResetSession('hard')}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" />
                    <span>{resettingMode === 'hard' ? 'Wiping...' : 'Yes, Wipe Permanently'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmHardClear(false)}
                    className="btn-secondary px-3 py-2 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
