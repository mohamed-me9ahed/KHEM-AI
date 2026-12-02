import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  EyeOff,
  Hand,
  Megaphone,
  MessageSquareText,
  Mic,
  MoreVertical,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  TrendingUp,
  User,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../services/khemApi';
import type { BotConversation, BotMessage, BotSettings, OrderWithCustomer, UpsellMode } from '../types/database';
import { formatCurrency, formatDateTime, formatRelativeTime } from '../lib/format';
import { useDataMode } from '../context/DataModeContext';
import { useOrderDrawer } from '../context/OrderDrawerContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui/Toast';
import { CustomSelect } from '../components/ui/CustomSelect';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { useClickOutside } from '../hooks/useClickOutside';

type PageTab = 'chats' | 'guardrails';
type StatusFilter = 'active' | 'human_takeover' | 'resolved' | 'all';

const MESSAGE_PAGE_SIZE = 40;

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

const INTENT_META: Record<string, { label: string; cls: string }> = {
  human_handoff: {
    label: 'Human Requested',
    cls: 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40 animate-pulse',
  },
  resolved_by_human: {
    label: 'Handled by Team',
    cls: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
  },
  order_placed: {
    label: 'Order Placed',
    cls: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
  },
  ordering: {
    label: 'Ordering',
    cls: 'bg-brand-500/15 text-brand-300 ring-1 ring-brand-500/30',
  },
  complaint_support: {
    label: 'Needs Attention',
    cls: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/35',
  },
  cancellation: {
    label: 'Cancellation',
    cls: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/35',
  },
  order_status: {
    label: 'Tracking Order',
    cls: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30',
  },
  menu_inquiry: {
    label: 'Menu Inquiry',
    cls: 'bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/30',
  },
  general_inquiry: {
    label: 'General Chat',
    cls: 'bg-slate-800 text-slate-300 ring-1 ring-slate-700',
  },
};

const CUSTOMER_QUICK_REPLIES = [
  'Apologies for the wait! Your order is being prioritized right now.',
  'Let me check directly with the kitchen and update you in 2 minutes.',
  'Happy to adjust that for you — consider it done!',
  'Your order is packed fresh and heading out with our rider shortly.',
];

const ANNOUNCEMENT_PRESETS = [
  '🌧️ Delivery delayed +15 mins due to rain — thank you for your patience!',
  '🔥 High evening rush right now — please expect +10 mins extra prep time.',
  '🎉 Tonight’s Promo: Free Fresh Mint Lemonade on orders over EGP 350!',
  '⏰ Last delivery orders accepted 30 mins before closing time.',
];

const DEMO_CUSTOMER_SIMULATIONS = [
  {
    customerName: 'Nadia Hassan',
    body: 'I want to contact a human manager urgently please — my delivery order has been delayed over 25 mins!',
    intent: 'human_handoff',
    escalateNote:
      'Customer Nadia Hassan is asking urgently for a human manager regarding a ~25 min delivery delay. AI paused so you can step in directly, check rider ETA, and offer a goodwill apology/update.',
    botReassurance:
      'I’ve alerted our Restaurant Manager right now and shared your situation with them — a human team member is joining this chat shortly to help you directly!',
  },
  {
    customerName: 'Karim Adel',
    body: 'Salam! Are you open right now and do you deliver to Maadi? How much is delivery?',
    intent: 'menu_inquiry',
  },
  {
    customerName: 'Salma Tarek',
    body: 'Can I speak to someone? My order arrived missing the Fresh Mint Lemonade.',
    intent: 'human_handoff',
    escalateNote:
      'Customer Salma Tarek reports a missing Fresh Mint Lemonade from her delivered order and requested a human. Suggested action: verify packing slip and arrange either a quick replacement dispatch or EGP 45 credit.',
    botReassurance:
      'So sorry about the missing Fresh Mint Lemonade! I’ve notified our Restaurant Manager right away with the details — they will reply here in a moment to make this right for you.',
  },
];

function isOwnerChannel(c: BotConversation): boolean {
  return c.telegram_chat_id.startsWith('owner:') || c.detected_intent === 'owner_executive';
}

function getIntentBadge(intent: string | null) {
  const key = (intent || 'general_inquiry').toLowerCase();
  if (INTENT_META[key]) return INTENT_META[key];
  return {
    label: key.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
    cls: 'bg-slate-800 text-slate-300 ring-1 ring-slate-700',
  };
}

export function BotConversationsPage() {
  const { mode } = useDataMode();
  const { openOrder } = useOrderDrawer();
  const { admin } = useAuth();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<PageTab>('chats');
  const [conversations, setConversations] = useState<BotConversation[]>([]);
  const [ordersById, setOrdersById] = useState<Map<string, OrderWithCustomer>>(new Map());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [messages, setMessages] = useState<BotMessage[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [totalMessagesCount, setTotalMessagesCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [cleaningQuiet, setCleaningQuiet] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [simIndex, setSimIndex] = useState(0);

  // Thread overflow menu + safe delete confirmation modal
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [deleteTargetConvo, setDeleteTargetConvo] = useState<BotConversation | null>(null);
  const [deletingConvo, setDeletingConvo] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  useClickOutside(moreMenuRef, () => setMoreMenuOpen(false), moreMenuOpen);
  const skipNextAutoScrollRef = useRef(false);

  // Bot Knowledge & Guardrails form state
  const [settings, setSettings] = useState<BotSettings | null>(null);
  const [openingHours, setOpeningHours] = useState('Daily 11:00 AM – 1:00 AM (Cairo)');
  const [deliveryZones, setDeliveryZones] = useState('Cairo & Giza (Maadi, Downtown, Zamalek, Heliopolis, Nasr City)');
  const [deliveryFeeDefault, setDeliveryFeeDefault] = useState('25');
  const [activeAnnouncement, setActiveAnnouncement] = useState('');
  const [upsellMode, setUpsellMode] = useState<UpsellMode>('balanced');
  const [autoConfirmEnabled, setAutoConfirmEnabled] = useState(false);
  const [autoConfirmThreshold, setAutoConfirmThreshold] = useState('95');
  const [guardrailNotes, setGuardrailNotes] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const hydrateSettingsForm = useCallback((s: BotSettings | null) => {
    setSettings(s);
    if (!s) return;
    setOpeningHours(s.opening_hours || 'Daily 11:00 AM – 1:00 AM (Cairo)');
    setDeliveryZones(s.delivery_zones || 'Cairo & Giza');
    setDeliveryFeeDefault(String(s.delivery_fee_default ?? 25));
    setActiveAnnouncement(s.active_announcement ?? '');
    setUpsellMode(s.upsell_mode ?? 'balanced');
    setAutoConfirmEnabled(Boolean(s.auto_confirm_enabled));
    setAutoConfirmThreshold(String(s.auto_confirm_threshold ?? 95));
    setGuardrailNotes(s.guardrail_notes ?? '');
    setSettingsDirty(false);
  }, []);

  const loadAll = useCallback(
    async (silent = false, refreshSettingsForm = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const [allConvos, orders, botSettings] = await Promise.all([
          khemApi.listBotConversations(),
          khemApi.listOrders({ limit: 200 }).catch(() => [] as OrderWithCustomer[]),
          khemApi.getBotSettings().catch(() => null),
        ]);
        const customerConvos = allConvos.filter((c) => !isOwnerChannel(c));
        setConversations(customerConvos);
        setOrdersById(new Map(orders.map((o) => [o.id, o])));
        if (refreshSettingsForm || !settingsDirty) {
          hydrateSettingsForm(botSettings);
        }
        setSelectedId((prev) => {
          if (prev && customerConvos.some((c) => c.id === prev)) return prev;
          const firstActive = customerConvos.find((c) => c.status !== 'resolved');
          return firstActive?.id ?? customerConvos[0]?.id ?? null;
        });
      } catch (err) {
        if (!silent) toast.error('Failed to load Telegram Bot Monitor', getErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [hydrateSettingsForm, settingsDirty, toast],
  );

  const loadSelectedMessages = useCallback(
    async (conversationId: string, silent = false) => {
      if (!silent) setLoadingMessages(true);
      try {
        const page = await khemApi.getBotMessagesPage(conversationId, { limit: MESSAGE_PAGE_SIZE });
        setMessages((prev) => {
          // On silent refresh, keep any older messages the user already loaded and merge latest page cleanly
          if (silent && prev.length > MESSAGE_PAGE_SIZE && prev[0]?.conversation_id === conversationId) {
            const byId = new Map(prev.map((m) => [m.id, m]));
            for (const m of page.messages) byId.set(m.id, m);
            return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
          }
          return page.messages;
        });
        setHasMoreMessages((prevHas) => (silent && prevHas ? prevHas : page.hasMore));
        setTotalMessagesCount(page.totalCount);

        const target = conversations.find((c) => c.id === conversationId);
        if (target && target.unread_count > 0) {
          void khemApi.markCustomerConversationRead(conversationId).catch(() => {});
          setConversations((prev) =>
            prev.map((c) => (c.id === conversationId ? { ...c, unread_count: 0 } : c)),
          );
        }
      } catch (err) {
        if (!silent) toast.error('Could not load conversation messages', getErrorMessage(err));
      } finally {
        setLoadingMessages(false);
      }
    },
    [conversations, toast],
  );

  const handleLoadOlderMessages = async () => {
    if (!selectedId || loadingOlder || !hasMoreMessages || messages.length === 0) return;
    setLoadingOlder(true);
    skipNextAutoScrollRef.current = true;
    try {
      const oldestTs = messages[0].created_at;
      const older = await khemApi.getBotMessagesPage(selectedId, {
        limit: MESSAGE_PAGE_SIZE,
        before: oldestTs,
      });
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const prepended = older.messages.filter((m) => !seen.has(m.id));
        return [...prepended, ...prev];
      });
      setHasMoreMessages(older.hasMore);
      setTotalMessagesCount(older.totalCount);
    } catch (err) {
      toast.error('Failed to load older messages', getErrorMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const archived = await khemApi.autoArchiveQuietConversations(24);
        if (active && archived.archivedCount > 0) {
          toast.info(
            `Auto-Archived ${archived.archivedCount} Quiet Chat${archived.archivedCount === 1 ? '' : 's'}`,
            'Moved 24h+ inactive or delivered chats to Archived while keeping analytics & order history intact.',
          );
        }
      } catch {
        /* non-fatal */
      }
      if (active) void loadAll(false, true);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    setMoreMenuOpen(false);
    if (!selectedId) {
      setMessages([]);
      setHasMoreMessages(false);
      setTotalMessagesCount(0);
      return;
    }
    void loadSelectedMessages(selectedId, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, mode]);

  useRealtimeSync(['bot_conversations', 'bot_messages', 'bot_settings', 'orders'], () => {
    void loadAll(true, false);
    if (selectedId) void loadSelectedMessages(selectedId, true);
  });

  useEffect(() => {
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedId]);

  const selectedConvo = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? null,
    [conversations, selectedId],
  );

  const selectedLinkedOrder = useMemo(
    () => (selectedConvo?.order_id ? ordersById.get(selectedConvo.order_id) ?? null : null),
    [selectedConvo, ordersById],
  );

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (statusFilter === 'active' && c.status === 'resolved') return false;
      if (statusFilter === 'human_takeover' && c.status !== 'human_takeover') return false;
      if (statusFilter === 'resolved' && c.status !== 'resolved') return false;
      if (!q) return true;
      return (
        c.customer_name.toLowerCase().includes(q) ||
        c.telegram_chat_id.toLowerCase().includes(q) ||
        (c.detected_intent ?? '').toLowerCase().includes(q) ||
        (c.last_message_preview ?? '').toLowerCase().includes(q)
      );
    });
  }, [conversations, search, statusFilter]);

  /* KPI Metrics: Active Chats, Human Takeovers, Order Conversion Rate (Chats → Completed Orders %) */
  const metrics = useMemo(() => {
    const totalChats = conversations.length;
    const activeChats = conversations.filter((c) => c.status !== 'resolved').length;
    const takeoverCount = conversations.filter((c) => c.status === 'human_takeover').length;
    const unreadTotal = conversations.reduce((sum, c) => sum + (c.unread_count ?? 0), 0);

    // Count chats that converted into a non-cancelled order (completed/delivered or active order placed)
    let convertedOrders = 0;
    let completedOrders = 0;
    for (const c of conversations) {
      const ord = c.order_id ? ordersById.get(c.order_id) : undefined;
      if (ord && ord.status !== 'cancelled') {
        convertedOrders += 1;
        if (ord.status === 'delivered') completedOrders += 1;
      } else if (c.order_id || c.detected_intent === 'order_placed') {
        convertedOrders += 1;
        completedOrders += 1;
      }
    }
    const conversionPct = totalChats > 0 ? Math.round((completedOrders / totalChats) * 100) : 0;
    const placedPct = totalChats > 0 ? Math.round((convertedOrders / totalChats) * 100) : 0;

    return {
      totalChats,
      activeChats,
      takeoverCount,
      unreadTotal,
      convertedOrders,
      completedOrders,
      conversionPct,
      placedPct,
    };
  }, [conversations, ordersById]);

  const isTakeover = selectedConvo?.status === 'human_takeover';
  const adminSenderLabel = admin?.full_name?.trim() || 'KHEM Manager';

  const handleToggleTakeover = async () => {
    if (!selectedConvo) return;
    setSwitchingMode(true);
    try {
      const nextEvent = isTakeover ? 'takeover_ended' : 'takeover_started';
      const res = await khemApi.sendAdminToCustomerMessage({
        conversationId: selectedConvo.id,
        event: nextEvent,
      });
      await Promise.all([loadAll(true, false), loadSelectedMessages(selectedConvo.id, true)]);
      if (nextEvent === 'takeover_started') {
        toast.success(
          'Human Takeover Active',
          res.delivered
            ? `Customer AI paused for ${selectedConvo.customer_name}. Customer notified on Telegram as "${adminSenderLabel}".`
            : 'Customer AI paused in DB (Telegram delivery pending — verify Customer Bridge workflow).',
        );
      } else {
        toast.info(
          'Handed Back to KHEM AI',
          res.delivered
            ? `KHEM AI Assistant resumed for ${selectedConvo.customer_name}.`
            : 'Conversation returned to AI Active.',
        );
      }
    } catch (err) {
      toast.error('Could not switch takeover mode', getErrorMessage(err));
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleMarkResolved = async () => {
    if (!selectedConvo) return;
    setSwitchingMode(true);
    setMoreMenuOpen(false);
    try {
      await khemApi.setConversationMode(selectedConvo.id, 'resolved');
      await loadAll(true, false);
      toast.success(
        'Chat Archived',
        `${selectedConvo.customer_name} moved to Archived (conversion metrics & order history preserved).`,
      );
    } catch (err) {
      toast.error('Failed to archive conversation', getErrorMessage(err));
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleReopenConversation = async () => {
    if (!selectedConvo) return;
    setSwitchingMode(true);
    setMoreMenuOpen(false);
    try {
      await khemApi.setConversationMode(selectedConvo.id, 'bot_active');
      await loadAll(true, false);
      toast.info('Chat Reopened', `${selectedConvo.customer_name} moved back to Active inbox.`);
    } catch (err) {
      toast.error('Failed to reopen conversation', getErrorMessage(err));
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleManualCleanQuiet = async () => {
    setCleaningQuiet(true);
    try {
      const res = await khemApi.autoArchiveQuietConversations(24);
      await loadAll(true, false);
      if (res.archivedCount > 0) {
        toast.success(
          `Archived ${res.archivedCount} Quiet Chat${res.archivedCount === 1 ? '' : 's'}`,
          'Moved 24h+ inactive and completed-order chats into Archived.',
        );
      } else {
        toast.info('Inbox Already Clean', 'No 24h+ quiet or completed chats needed archiving.');
      }
    } catch (err) {
      toast.error('Auto-archive failed', getErrorMessage(err));
    } finally {
      setCleaningQuiet(false);
    }
  };

  const handleConfirmDeleteConversation = async () => {
    if (!deleteTargetConvo) return;
    setDeletingConvo(true);
    try {
      const targetId = deleteTargetConvo.id;
      const targetName = deleteTargetConvo.customer_name;
      await khemApi.deleteBotConversation(targetId);
      setDeleteTargetConvo(null);
      if (selectedId === targetId) setSelectedId(null);
      await loadAll(true, false);
      toast.success('Chat Deleted', `Removed conversation transcript for ${targetName} (orders & profile preserved).`);
    } catch (err) {
      toast.error('Failed to delete chat', getErrorMessage(err));
    } finally {
      setDeletingConvo(false);
    }
  };

  const handleSend = async (customText?: string, opts?: { handBackAfterSend?: boolean }) => {
    const text = (customText ?? draft).trim();
    if (!text || !selectedConvo || sending) return;
    setSending(true);
    try {
      const shouldReturnToAi = !isTakeover || Boolean(opts?.handBackAfterSend);
      const res = await khemApi.sendAdminToCustomerMessage({
        conversationId: selectedConvo.id,
        body: text,
        event: opts?.handBackAfterSend ? 'takeover_ended' : 'admin_reply',
        switchToTakeover: false,
        returnToAi: shouldReturnToAi,
      });
      if (!customText) setDraft('');
      await Promise.all([loadAll(true, false), loadSelectedMessages(selectedConvo.id, true)]);
      if (res.delivered) {
        toast.success(
          opts?.handBackAfterSend
            ? 'Sent & Returned to AI'
            : !isTakeover
              ? 'Quick Note Sent — AI Stays Active'
              : 'Reply Sent to Customer',
          `Delivered to ${selectedConvo.customer_name} on Telegram as "${adminSenderLabel}".`,
        );
      } else {
        toast.warning(
          'Saved in Monitor (Telegram Pending)',
          res.reason ? `Reason: ${res.reason}` : 'Check Customer Reply Bridge workflow in n8n.',
        );
      }
    } catch (err) {
      toast.error('Failed to send reply', getErrorMessage(err));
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

  const handleSimulateCustomer = async () => {
    const sample = DEMO_CUSTOMER_SIMULATIONS[simIndex % DEMO_CUSTOMER_SIMULATIONS.length];
    setSimIndex((i) => i + 1);
    try {
      const { conversation } = await khemApi.simulateCustomerMessage({
        customerName: sample.customerName,
        body: sample.body,
        intent: sample.intent,
        escalateNote: 'escalateNote' in sample ? sample.escalateNote : undefined,
        botReassurance: 'botReassurance' in sample ? sample.botReassurance : undefined,
      });
      await loadAll(true, false);
      setSelectedId(conversation.id);
      await loadSelectedMessages(conversation.id, true);
    } catch (err) {
      toast.error('Simulation failed', getErrorMessage(err));
    }
  };

  const handleSaveGuardrails = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const feeNum = Math.max(0, Number(deliveryFeeDefault) || 0);
      const threshNum = Math.min(100, Math.max(50, Number(autoConfirmThreshold) || 95));
      const updated = await khemApi.updateBotSettings({
        opening_hours: openingHours.trim() || 'Daily 11:00 AM – 1:00 AM (Cairo)',
        delivery_zones: deliveryZones.trim() || 'Cairo & Giza',
        delivery_fee_default: feeNum,
        active_announcement: activeAnnouncement.trim() || null,
        upsell_mode: upsellMode,
        auto_confirm_enabled: autoConfirmEnabled,
        auto_confirm_threshold: threshNum,
        guardrail_notes: guardrailNotes.trim() || null,
      });
      hydrateSettingsForm(updated);
      toast.success(
        'Pushed Live to Telegram AI Bot!',
        activeAnnouncement.trim()
          ? 'Updated hours, zones, guardrails & active notice — live on the very next customer message.'
          : 'Updated bot hours, delivery zones & guardrails — live on the very next customer message.',
      );
    } catch (err) {
      toast.error('Failed to save Bot Knowledge & Guardrails', getErrorMessage(err));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success('Copied message');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner + Tab Switcher */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg">
        <div className="flex items-start gap-3.5">
          <div className="relative grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/35">
            <MessageSquareText className="size-5" />
            {metrics.takeoverCount > 0 && (
              <span className="absolute -top-1 -right-1 flex size-3">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex size-3 rounded-full bg-amber-500 ring-2 ring-slate-950" />
              </span>
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-100">
                Telegram AI Monitor &amp; Live Takeover
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-brand-300 ring-1 ring-brand-500/30">
                <Radio className="size-3 animate-pulse text-brand-400" />
                {mode === 'live' ? 'Live Telegram Bot' : 'Demo Mode'}
              </span>
              {settings?.active_announcement && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 ring-1 ring-amber-500/35">
                  <Megaphone className="size-3" />
                  Live Notice Active
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Monitor live customer AI conversations, step in with 1-click Human Takeover (replying as{' '}
              <strong className="text-slate-200">{adminSenderLabel}</strong>), and push live knowledge &amp; guardrails to the Telegram bot.
            </p>
          </div>
        </div>

        {/* Tab Pills + Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/90 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('chats')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'chats'
                  ? 'bg-slate-800 text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MessageSquareText className="size-3.5 text-brand-400" />
              <span>Live Chats</span>
              <span className="rounded-md bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-300">
                {metrics.activeChats}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('guardrails')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'guardrails'
                  ? 'bg-slate-800 text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sliders className="size-3.5 text-amber-400" />
              <span>Knowledge &amp; Guardrails</span>
              {settings?.active_announcement && (
                <span className="size-2 rounded-full bg-amber-400 animate-pulse" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadAll(true, activeTab === 'guardrails' && !settingsDirty)}
            disabled={refreshing}
            className="btn-secondary px-3 py-2 text-xs"
            title="Refresh conversations and bot settings"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Strip: Active Chats, Human Takeovers, Order Conversion Rate, Unread Alerts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Active Customer Chats</span>
            <Bot className="size-4 text-brand-400" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-100 tabular-nums">{metrics.activeChats}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">{metrics.totalChats} total logged threads</p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Human Takeovers</span>
            <Hand className={`size-4 ${metrics.takeoverCount > 0 ? 'text-amber-400 animate-pulse' : 'text-slate-500'}`} />
          </div>
          <p
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
              metrics.takeoverCount > 0 ? 'text-amber-400' : 'text-slate-100'
            }`}
          >
            {metrics.takeoverCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {metrics.takeoverCount > 0 ? 'Admin replying live right now' : 'All chats handled by AI'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Order Conversion Rate</span>
            <TrendingUp className="size-4 text-emerald-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <p className="font-mono text-2xl font-bold text-emerald-400 tabular-nums">{metrics.conversionPct}%</p>
            {metrics.placedPct !== metrics.conversionPct && (
              <span className="text-[11px] font-medium text-slate-400">({metrics.placedPct}% placed)</span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {metrics.completedOrders} completed / {metrics.totalChats} chats
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Unread Customer Pings</span>
            <AlertTriangle className={`size-4 ${metrics.unreadTotal > 0 ? 'text-rose-400' : 'text-slate-500'}`} />
          </div>
          <p
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
              metrics.unreadTotal > 0 ? 'text-rose-400' : 'text-slate-100'
            }`}
          >
            {metrics.unreadTotal}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {settings?.active_announcement ? 'Live notice pushed to bot' : 'Bot guardrails synced'}
          </p>
        </div>
      </div>

      {/* TAB 1: LIVE CHATS & HUMAN TAKEOVER */}
      {activeTab === 'chats' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Rail: Live Conversation Feed (on mobile/tablet, swaps cleanly with chat thread) */}
          <div
            className={`${
              mobileShowThread && selectedConvo ? 'hidden lg:flex' : 'flex'
            } lg:col-span-4 flex-col rounded-2xl border border-slate-800 bg-slate-900/75 shadow-lg overflow-hidden min-h-[460px] sm:min-h-[560px] max-h-[76dvh] lg:max-h-[72vh]`}
          >
            <div className="border-b border-slate-800 p-3.5 space-y-2.5 bg-slate-950/50">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search customer, intent, chat ID..."
                    className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                  />
                </div>
                {mode === 'demo' && (
                  <button
                    type="button"
                    onClick={() => void handleSimulateCustomer()}
                    className="btn-secondary shrink-0 px-2.5 py-2 text-[11px] font-semibold border-amber-500/30 text-amber-300 hover:bg-amber-500/10"
                    title="Simulate a live incoming customer chat"
                  >
                    <Zap className="size-3.5" />
                    <span className="hidden xl:inline">Simulate</span>
                  </button>
                )}
              </div>

              {/* Filter Pills (Default = Active Inbox like Intercom/Zendesk) + Clean Quiet Button */}
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['active', `Active (${metrics.activeChats})`],
                      ['human_takeover', `Takeover (${metrics.takeoverCount})`],
                      ['resolved', `Archived (${Math.max(0, metrics.totalChats - metrics.activeChats)})`],
                      ['all', 'All'],
                    ] as Array<[StatusFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStatusFilter(key)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                        statusFilter === key
                          ? 'bg-brand-500/20 text-brand-300 ring-1 ring-brand-500/35'
                          : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={cleaningQuiet}
                  onClick={() => void handleManualCleanQuiet()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-slate-400 hover:border-brand-500/30 hover:text-brand-300 transition-colors disabled:opacity-50"
                  title="Auto-archive chats inactive for 24h+ or whose order was delivered"
                >
                  <Archive className={`size-3 ${cleaningQuiet ? 'animate-pulse' : ''}`} />
                  <span>Clean Quiet</span>
                </button>
              </div>
            </div>

            {/* Thread List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70 scrollbar-thin">
              {loading ? (
                <div className="p-3.5 space-y-2.5">
                  {[...Array(4)].map((_, i) => (
                    <div key={i} className="h-20 rounded-xl bg-slate-800/40 animate-pulse" />
                  ))}
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center p-6 text-center space-y-2">
                  <Bot className="size-8 text-slate-600" />
                  <p className="text-xs font-semibold text-slate-300">No customer conversations match</p>
                  <p className="text-[11px] text-slate-500">
                    When customers message your Telegram ordering bot, every live chat appears here automatically.
                  </p>
                </div>
              ) : (
                filteredConversations.map((c) => {
                  const active = c.id === selectedId;
                  const intent = getIntentBadge(c.detected_intent);
                  const linkedOrd = c.order_id ? ordersById.get(c.order_id) : null;

                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(c.id);
                        setMobileShowThread(true);
                      }}
                      className={`w-full p-3.5 text-left transition-colors ${
                        active
                          ? 'bg-brand-500/[0.08] border-l-2 border-l-brand-400'
                          : 'hover:bg-slate-800/40 border-l-2 border-l-transparent'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2">
                          <span
                            className={`grid size-8 shrink-0 place-items-center rounded-xl text-xs font-bold ${
                              c.status === 'human_takeover'
                                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/35'
                                : c.status === 'resolved'
                                  ? 'bg-slate-800 text-slate-400'
                                  : 'bg-brand-500/15 text-brand-300 ring-1 ring-brand-500/25'
                            }`}
                          >
                            {c.customer_name.slice(0, 1).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-100">{c.customer_name}</p>
                            <p className="truncate font-mono text-[10px] text-slate-500">#{c.telegram_chat_id}</p>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="text-[10px] text-slate-500">{formatRelativeTime(c.updated_at)}</span>
                          {c.unread_count > 0 && (
                            <span className="rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300 ring-1 ring-rose-500/35 tabular-nums">
                              {c.unread_count}
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="mt-2 line-clamp-2 text-[11.5px] leading-snug text-slate-400">
                        {c.last_message_preview || 'Active conversation'}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${intent.cls}`}>
                          {intent.label}
                        </span>
                        {c.status === 'human_takeover' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-500/35">
                            <Hand className="size-2.5" />
                            Takeover
                          </span>
                        )}
                        {c.status === 'resolved' && (
                          <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                            Resolved
                          </span>
                        )}
                        {linkedOrd && (
                          <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                            #{linkedOrd.order_number} · {formatCurrency(linkedOrd.total_amount)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Panel: Selected Customer Live Chat & Takeover Controls */}
          <div
            className={`${
              mobileShowThread && selectedConvo ? 'flex' : 'hidden lg:flex'
            } lg:col-span-8 flex-col rounded-2xl border border-slate-800 bg-slate-900/75 shadow-xl overflow-hidden min-h-[480px] sm:min-h-[560px] max-h-[78dvh] lg:max-h-[72vh]`}
          >
            {!selectedConvo ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center space-y-3">
                <div className="grid size-12 place-items-center rounded-2xl bg-slate-800 text-brand-400 ring-1 ring-slate-700">
                  <MessageSquareText className="size-6" />
                </div>
                <p className="text-sm font-semibold text-slate-200">Select a customer chat to inspect or take over</p>
                <p className="max-w-sm text-xs text-slate-400">
                  Watch live Telegram AI replies in real time, inspect linked orders, or click{' '}
                  <strong>Take Over Chat</strong> whenever a customer needs a human touch.
                </p>
              </div>
            ) : (
              <>
                {/* Selected Thread Header */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 border-b border-slate-800 bg-slate-950/60 px-3.5 sm:px-4 py-3 sm:py-3.5">
                  <div className="flex items-start gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMobileShowThread(false)}
                      className="mt-0.5 inline-flex lg:hidden items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-slate-100 shrink-0"
                      aria-label="Back to conversations list"
                    >
                      <ArrowLeft className="size-3.5" />
                      <span>Chats</span>
                    </button>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-sm font-bold text-slate-100">{selectedConvo.customer_name}</h2>
                        <span className="font-mono text-[11px] text-slate-500">Chat #{selectedConvo.telegram_chat_id}</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                          getIntentBadge(selectedConvo.detected_intent).cls
                        }`}
                      >
                        {getIntentBadge(selectedConvo.detected_intent).label}
                      </span>
                    </div>
                    {selectedLinkedOrder && (
                      <button
                        type="button"
                        onClick={() => openOrder(selectedLinkedOrder.id)}
                        className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand-400 hover:text-brand-300 transition-colors"
                      >
                        <span>
                          Linked Order #{selectedLinkedOrder.order_number} · {formatCurrency(selectedLinkedOrder.total_amount)} (
                          {selectedLinkedOrder.status.replace(/_/g, ' ')})
                        </span>
                        <ExternalLink className="size-3" />
                      </button>
                    )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedConvo.status !== 'resolved' ? (
                      <button
                        type="button"
                        disabled={switchingMode}
                        onClick={() => void handleMarkResolved()}
                        className="btn-secondary px-3 py-1.5 text-xs"
                        title="Archive / resolve chat (keeps conversion analytics & order history)"
                      >
                        <CheckCircle2 className="size-3.5 text-emerald-400" />
                        <span>Archive</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={switchingMode}
                        onClick={() => void handleReopenConversation()}
                        className="btn-secondary px-3 py-1.5 text-xs"
                        title="Move chat back to Active inbox"
                      >
                        <RotateCcw className="size-3.5 text-brand-400" />
                        <span>Reopen</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={switchingMode}
                      onClick={() => void handleToggleTakeover()}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all shadow-sm disabled:opacity-50 ${
                        isTakeover
                          ? 'border border-brand-500/40 bg-brand-500/15 text-brand-300 hover:bg-brand-500/25'
                          : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                      }`}
                    >
                      {isTakeover ? <Bot className="size-3.5" /> : <Hand className="size-3.5" />}
                      <span>
                        {switchingMode
                          ? 'Updating...'
                          : isTakeover
                            ? 'Hand Back to AI Agent'
                            : 'Take Over Chat'}
                      </span>
                    </button>

                    {/* Overflow ⋮ Menu for Secondary / Destructive Actions (Safe Delete) */}
                    <div ref={moreMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setMoreMenuOpen((o) => !o)}
                        className="btn-secondary p-1.5 text-slate-400 hover:text-slate-100"
                        aria-label="More chat actions"
                        title="More actions"
                      >
                        <MoreVertical className="size-4" />
                      </button>

                      {moreMenuOpen && (
                        <div className="animate-fade-up absolute right-0 z-40 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-800 bg-slate-900/98 p-1 shadow-2xl shadow-black/50 backdrop-blur-xl">
                          {selectedConvo.status !== 'resolved' ? (
                            <button
                              type="button"
                              onClick={() => void handleMarkResolved()}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                            >
                              <Archive className="size-3.5 text-emerald-400" />
                              <span>Archive / Resolve Chat</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleReopenConversation()}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                            >
                              <RotateCcw className="size-3.5 text-brand-400" />
                              <span>Reopen to Active</span>
                            </button>
                          )}
                          <div className="my-1 h-px bg-slate-800" />
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              setDeleteTargetConvo(selectedConvo);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-rose-300 hover:bg-rose-500/15"
                          >
                            <Trash2 className="size-3.5" />
                            <span>Delete Chat (Spam/Test)</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Takeover Status Ribbon */}
                <div
                  className={`flex items-center justify-between gap-2 px-4 py-2 text-xs border-b ${
                    isTakeover
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                      : 'border-slate-800/80 bg-slate-950/40 text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {isTakeover ? (
                      <>
                        <Hand className="size-3.5 text-amber-400 shrink-0" />
                        <span>
                          <strong className="text-amber-200">Human Takeover Live:</strong> Customer AI is paused for this chat. Replies go to Telegram as{' '}
                          <strong className="text-amber-100">{adminSenderLabel}</strong>.
                        </span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="size-3.5 text-brand-400 shrink-0" />
                        <span>
                          <strong className="text-slate-200">AI Autopilot:</strong> KHEM AI is handling this customer. Send a quick note anytime (AI stays active) or click{' '}
                          <strong>Take Over Chat</strong>.
                        </span>
                      </>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-slate-500">
                    {messages.length}
                    {totalMessagesCount > messages.length ? ` / ${totalMessagesCount}` : ''} msgs
                  </span>
                </div>

                {/* Message Feed (Windowed 40-msg pagination + Date Dividers) */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 scrollbar-thin">
                  {hasMoreMessages && !loadingMessages && (
                    <div className="flex justify-center pb-1">
                      <button
                        type="button"
                        disabled={loadingOlder}
                        onClick={() => void handleLoadOlderMessages()}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-950/90 px-3.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-brand-500/40 hover:text-brand-300 disabled:opacity-50"
                      >
                        <ChevronUp className="size-3.5" />
                        <span>
                          {loadingOlder
                            ? 'Loading earlier messages...'
                            : `Load older messages (${Math.max(1, totalMessagesCount - messages.length)} earlier)`}
                        </span>
                      </button>
                    </div>
                  )}

                  {loadingMessages ? (
                    <div className="space-y-3">
                      {[...Array(4)].map((_, i) => (
                        <div key={i} className="h-14 rounded-xl bg-slate-800/40 animate-pulse" />
                      ))}
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center py-10 text-center text-xs text-slate-500">
                      No messages recorded in this thread yet.
                    </div>
                  ) : (
                    messages.map((msg, idx) => {
                      const prevMsg = idx > 0 ? messages[idx - 1] : null;
                      const showDateDivider =
                        !prevMsg || getDayKey(prevMsg.created_at) !== getDayKey(msg.created_at);
                      const dateHeader = showDateDivider ? (
                        <div className="flex items-center gap-3 py-1">
                          <div className="h-px flex-1 bg-slate-800/80" />
                          <span className="rounded-full border border-slate-800 bg-slate-950/90 px-3 py-0.5 text-[10.5px] font-semibold tracking-wide text-slate-400">
                            {formatDayDivider(msg.created_at)}
                          </span>
                          <div className="h-px flex-1 bg-slate-800/80" />
                        </div>
                      ) : null;

                      const meta = (msg.metadata ?? {}) as Record<string, unknown>;
                      const isSystemBanner = meta.role === 'system';
                      const isInternalNote = meta.role === 'internal_note' || Boolean(meta.hidden_from_customer);
                      const isCustomer = msg.sender === 'customer';
                      const isAdmin = msg.sender === 'admin' && !isSystemBanner;
                      const isAi = msg.sender === 'bot' && !isInternalNote;
                      const isVoiceNote = isCustomer && msg.body.startsWith('🎤 [Voice Note]');
                      const displayBody = isVoiceNote
                        ? msg.body.replace(/^🎤 \[Voice Note\]\s*/, '')
                        : msg.body;

                      if (isInternalNote) {
                        const urgency = String(meta.urgency || 'high').toUpperCase();
                        const issueCat = String(meta.issue_category || 'human_request').replace(/_/g, ' ');
                        return (
                          <div key={msg.id} className="space-y-2.5">
                            {dateHeader}
                            <div className="flex justify-center py-1">
                            <div className="w-full max-w-[92%] rounded-2xl border border-amber-500/40 bg-amber-500/[0.09] px-4 py-3 text-xs shadow-sm ring-1 ring-amber-500/15">
                              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-500/35">
                                    <EyeOff className="size-3" />
                                    Private AI Note to Admin (Hidden from Customer)
                                  </span>
                                  <span
                                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                      urgency === 'CRITICAL'
                                        ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/40'
                                        : 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/30'
                                    }`}
                                  >
                                    {urgency}
                                  </span>
                                  <span className="rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-medium capitalize text-slate-300">
                                    {issueCat}
                                  </span>
                                </div>
                                <span className="text-[10px] text-slate-400">{formatDateTime(msg.created_at)}</span>
                              </div>
                              <p className="whitespace-pre-wrap break-words leading-relaxed text-amber-100/95">
                                {msg.body}
                              </p>
                            </div>
                            </div>
                          </div>
                        );
                      }

                      if (isSystemBanner) {
                        return (
                          <div key={msg.id} className="space-y-2.5">
                            {dateHeader}
                            <div className="flex items-center justify-center py-1">
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-950/80 px-3 py-1 text-[11px] font-medium text-slate-400">
                                <Clock className="size-3 text-slate-500" />
                                <span>{msg.body}</span>
                                <span className="text-slate-600">·</span>
                                <span className="text-slate-500">{formatDateTime(msg.created_at)}</span>
                              </span>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div key={msg.id} className="space-y-2.5">
                          {dateHeader}
                          <div className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
                          <div
                            className={`group relative max-w-[85%] rounded-2xl border px-4 py-3 text-xs leading-relaxed shadow-sm ${
                              isAdmin
                                ? 'border-brand-500/35 bg-brand-500/15 text-slate-100 rounded-br-md'
                                : isCustomer
                                  ? 'border-slate-700/90 bg-slate-800/85 text-slate-100 rounded-bl-md'
                                  : 'border-indigo-500/25 bg-slate-950/85 text-slate-200 rounded-bl-md'
                            }`}
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-1.5">
                                {isCustomer && (
                                  <>
                                    <User className="size-3.5 text-sky-400" />
                                    <span className="font-bold text-sky-300">{selectedConvo.customer_name}</span>
                                    {isVoiceNote && (
                                      <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 ring-1 ring-sky-500/30">
                                        <Mic className="size-2.5" />
                                        Voice Note
                                      </span>
                                    )}
                                  </>
                                )}
                                {isAi && (
                                  <>
                                    <Bot className="size-3.5 text-indigo-400" />
                                    <span className="font-bold text-indigo-300">KHEM AI Bot</span>
                                  </>
                                )}
                                {isAdmin && (
                                  <>
                                    <UserCheck className="size-3.5 text-brand-400" />
                                    <span className="font-bold text-brand-300">{adminSenderLabel}</span>
                                  </>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] text-slate-500">{formatDateTime(msg.created_at)}</span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(msg.id, msg.body)}
                                  className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-slate-400 hover:text-slate-200 transition-opacity"
                                  title="Copy message"
                                >
                                  {copiedId === msg.id ? (
                                    <Check className="size-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="size-3" />
                                  )}
                                </button>
                              </div>
                            </div>
                            <p className="whitespace-pre-wrap break-words">{displayBody}</p>
                          </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={bottomRef} />
                </div>

                {/* Quick Support Chips + Composer */}
                <div className="border-t border-slate-800 bg-slate-950/75 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {CUSTOMER_QUICK_REPLIES.map((preset) => (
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
                          ? `Reply directly to ${selectedConvo.customer_name} on Telegram as ${adminSenderLabel}...`
                          : `Send a quick note to ${selectedConvo.customer_name} (AI stays active afterwards)...`
                      }
                      className="flex-1 resize-none rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={sending || !draft.trim()}
                      onClick={() => void handleSend()}
                      className="btn-primary h-10 px-4 text-xs font-bold shrink-0"
                    >
                      <Send className={`size-3.5 ${sending ? 'animate-pulse' : ''}`} />
                      <span>{sending ? 'Sending...' : isTakeover ? 'Send Reply' : 'Send Quick Note'}</span>
                    </button>
                    {isTakeover && (
                      <button
                        type="button"
                        disabled={sending || !draft.trim()}
                        onClick={() => void handleSend(undefined, { handBackAfterSend: true })}
                        className="btn-secondary h-10 px-3 text-xs font-semibold shrink-0 border-brand-500/35 text-brand-300 hover:bg-brand-500/15"
                        title="Send this reply and immediately hand the chat back to KHEM AI"
                      >
                        <Bot className="size-3.5" />
                        <span className="hidden sm:inline">Send &amp; Return to AI</span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        /* TAB 2: BOT KNOWLEDGE & GUARDRAILS (INSTANT LIVE PUSH) */
        <form onSubmit={handleSaveGuardrails} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 space-y-5">
            {/* Live Announcement / Temporary Notice Card */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-3.5 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Megaphone className="size-4 text-amber-400" />
                  <h2 className="text-sm font-bold text-slate-100">Live Promo Announcement / Temporary Notice</h2>
                </div>
                {activeAnnouncement.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveAnnouncement('');
                      setSettingsDirty(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/10"
                  >
                    <X className="size-3" />
                    Clear Notice
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Pushed directly into the Telegram AI Bot’s live context — customers are proactively informed on their very next message.
              </p>

              <textarea
                rows={2}
                value={activeAnnouncement}
                onChange={(e) => {
                  setActiveAnnouncement(e.target.value);
                  setSettingsDirty(true);
                }}
                placeholder='e.g. "Delivery delayed +15 mins due to rain" or "Free Mint Lemonade on orders over EGP 350!"'
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />

              <div className="flex flex-wrap gap-1.5">
                {ANNOUNCEMENT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setActiveAnnouncement(preset);
                      setSettingsDirty(true);
                    }}
                    className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 hover:border-amber-500/40 hover:text-amber-300 transition-colors"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Hours, Delivery Zones & Fee */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4 shadow-lg">
              <div className="flex items-center gap-2">
                <Clock className="size-4 text-brand-400" />
                <h2 className="text-sm font-bold text-slate-100">Store Hours, Delivery Zones &amp; Ordering Rules</h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300">Opening Hours</label>
                  <input
                    type="text"
                    value={openingHours}
                    onChange={(e) => {
                      setOpeningHours(e.target.value);
                      setSettingsDirty(true);
                    }}
                    placeholder="Daily 11:00 AM – 1:00 AM (Cairo)"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs text-slate-100 focus:border-brand-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300">Default Delivery Fee (EGP)</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={deliveryFeeDefault}
                    onChange={(e) => {
                      setDeliveryFeeDefault(e.target.value);
                      setSettingsDirty(true);
                    }}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs font-mono text-slate-100 focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">Delivery Zones Covered</label>
                <textarea
                  rows={2}
                  value={deliveryZones}
                  onChange={(e) => {
                    setDeliveryZones(e.target.value);
                    setSettingsDirty(true);
                  }}
                  placeholder="Cairo & Giza (Maadi, Downtown, Zamalek, Heliopolis, Nasr City, Mohandessin, Sheikh Zayed)"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs text-slate-100 focus:border-brand-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300">AI Upsell Style</label>
                  <CustomSelect
                    variant="sm"
                    searchable={false}
                    value={upsellMode}
                    onChange={(v) => {
                      setUpsellMode(v as UpsellMode);
                      setSettingsDirty(true);
                    }}
                    options={[
                      { value: 'off', label: 'Off', description: 'Take orders directly without upsells' },
                      { value: 'balanced', label: 'Balanced', description: 'Suggest 1 drink or side naturally' },
                      { value: 'high_margin', label: 'High Margin', description: 'Promote highest-profit dishes & drinks' },
                      { value: 'clear_surplus', label: 'Clear Surplus', description: 'Push high-stock items first' },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300">Auto-Confirm High-Confidence Orders</label>
                  <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoConfirmEnabled}
                        onChange={(e) => {
                          setAutoConfirmEnabled(e.target.checked);
                          setSettingsDirty(true);
                        }}
                        className="size-4 rounded border-slate-700 bg-slate-900 text-brand-500"
                      />
                      <span>Enabled at</span>
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={100}
                      value={autoConfirmThreshold}
                      onChange={(e) => {
                        setAutoConfirmThreshold(e.target.value);
                        setSettingsDirty(true);
                      }}
                      className="w-16 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-center font-mono text-xs text-slate-100"
                    />
                    <span className="text-xs text-slate-400">% confidence</span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">Custom AI Guardrails &amp; Brand Rules</label>
                <textarea
                  rows={3}
                  value={guardrailNotes}
                  onChange={(e) => {
                    setGuardrailNotes(e.target.value);
                    setSettingsDirty(true);
                  }}
                  placeholder="e.g. Always double-check spice level on Hawawshi. Never promise delivery under 30 mins during weekends."
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
                <p className="text-[11px] text-slate-500">
                  {settings?.updated_at
                    ? `Last synced live: ${formatDateTime(settings.updated_at)}`
                    : 'Not saved yet'}
                </p>
                <button type="submit" disabled={savingSettings} className="btn-primary px-5 py-2.5 text-xs font-bold">
                  <Save className="size-3.5" />
                  <span>{savingSettings ? 'Pushing Live...' : 'Push Live to Telegram AI Bot'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Preview Rail: What the Telegram AI Sees Right Now */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-3.5 shadow-lg">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-emerald-400" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">Live Bot Context Preview</h2>
                </div>
                {settingsDirty && (
                  <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    Unsaved edits
                  </span>
                )}
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Active Notice</p>
                  <p className={`mt-1 ${activeAnnouncement.trim() ? 'text-amber-300 font-medium' : 'text-slate-500 italic'}`}>
                    {activeAnnouncement.trim() || 'None — normal service'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Hours &amp; Delivery</p>
                  <p className="text-slate-200">{openingHours || '—'}</p>
                  <p className="text-slate-400">{deliveryZones || '—'}</p>
                  <p className="font-mono text-brand-400 font-semibold">
                    Default Delivery Fee: EGP {Number(deliveryFeeDefault) || 0}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Guardrails Injected Into AI</p>
                  <p className="whitespace-pre-wrap text-slate-300">
                    {guardrailNotes.trim() || 'Default KHEM ordering rules active.'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-brand-500/20 bg-brand-500/[0.06] p-3 text-[11px] leading-relaxed text-slate-300">
                <strong className="text-brand-300">Instant Sync:</strong> Every time a customer messages your Telegram bot,{' '}
                <code className="font-mono text-[10.5px] text-slate-200">telegram_get_live_context</code> loads these exact settings live from Supabase — zero n8n restart required!
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Safe Delete Customer Chat Confirmation Modal */}
      {deleteTargetConvo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm animate-fade-in"
          onClick={() => !deletingConvo && setDeleteTargetConvo(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-chat-modal-title"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/50 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30">
                <Trash2 className="size-5" />
              </div>
              <div>
                <h3 id="delete-chat-modal-title" className="text-base font-bold text-slate-100">
                  Delete Chat for {deleteTargetConvo.customer_name}?
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  This permanently deletes only the Telegram chat transcript (<code className="font-mono text-slate-300">#{deleteTargetConvo.telegram_chat_id}</code>). The customer’s profile and any placed orders stay <strong className="text-slate-200">100% untouched</strong>.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[11.5px] text-slate-400">
              <strong className="text-slate-200">Tip:</strong> Want to keep order conversion metrics &amp; audit evidence? Use <strong className="text-emerald-300">Archive</strong> instead — use Delete only for spam or test chats.
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingConvo}
                onClick={() => setDeleteTargetConvo(null)}
                className="btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingConvo}
                onClick={() => void handleConfirmDeleteConversation()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
              >
                <Trash2 className="size-3.5" />
                <span>{deletingConvo ? 'Deleting...' : 'Delete Chat'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
