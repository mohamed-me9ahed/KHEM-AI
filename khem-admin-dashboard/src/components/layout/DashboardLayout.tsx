import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Menu, Search } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { KhemLogo } from '../ui/KhemLogo';
import { CommandPalette } from './CommandPalette';
import { NotificationBell } from './NotificationBell';
import { UserMenu } from './UserMenu';
import { AskKhemDrawer } from '../copilot/AskKhemDrawer';
import { SettingsModal, type SettingsTabId } from '../settings/SettingsModal';
import { findNavItem } from './navigation';
import { useDataMode } from '../../context/DataModeContext';
import { OrderDrawerProvider, useOrderDrawer } from '../../context/OrderDrawerContext';
import { KitchenSlaProvider, useKitchenSla } from '../../context/KitchenSlaContext';
import { OrderDetailsDrawer } from '../orders/OrderDetailsDrawer';
import { useToast } from '../ui/Toast';
import { khemApi } from '../../services/khemApi';
import { formatCurrency } from '../../lib/format';
import { playOrderChime } from '../../lib/sound';

export function DashboardLayout() {
  return (
    <OrderDrawerProvider>
      <KitchenSlaProvider>
        <DashboardShell />
      </KitchenSlaProvider>
    </OrderDrawerProvider>
  );
}

const SIDEBAR_COLLAPSED_KEY = 'khem.sidebarCollapsed';

function readInitialSidebarCollapsed(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function DashboardShell() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readInitialSidebarCollapsed);
  const [commandOpen, setCommandOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('account');
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { mode, connection } = useDataMode();
  const { activeOrderId, isOpen: isOrderDrawerOpen, openOrder, closeOrder } = useOrderDrawer();
  const openOrderRef = useRef<{ id: string | null; open: boolean }>({ id: activeOrderId, open: isOrderDrawerOpen });
  useEffect(() => {
    openOrderRef.current = { id: activeOrderId, open: isOrderDrawerOpen };
  }, [activeOrderId, isOrderDrawerOpen]);
  const { overdueCount, queue: slaQueue } = useKitchenSla();
  const toast = useToast();
  const current = findNavItem(pathname);
  const mostUrgentLate = slaQueue.find((s) => s.isLate) ?? null;

  const openSettings = useCallback((tab: SettingsTabId = 'account') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        /* non-fatal */
      }
      return next;
    });
  };

  /* Global shortcuts: Ctrl/Cmd+K (Command Palette), Alt+K (Ask KHEM Copilot), Ctrl/Cmd+B (Toggle Sidebar), Ctrl/Cmd+, (Settings) */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCopilotOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarCollapsed((prev) => {
          const next = !prev;
          try {
            localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
          } catch {
            /* non-fatal */
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* Global Realtime Push Alert + Automatic AI Verification for every new incoming pending order */
  const autoVerifiedOrderIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    autoVerifiedOrderIdsRef.current.clear();
    const pendingTimers: number[] = [];

    const unsubscribe = khemApi.subscribeToOrders((event) => {
      if (event.eventType === 'INSERT' && event.order) {
        const o = event.order;

        // Automatically run AI verification in the background if the order arrives unscored (e.g., manual/bot/simulated)
        if (
          o.id &&
          o.status === 'pending' &&
          (o.ai_confidence_score === null || o.ai_confidence_score === undefined) &&
          !autoVerifiedOrderIdsRef.current.has(o.id)
        ) {
          autoVerifiedOrderIdsRef.current.add(o.id);
          const timerId = window.setTimeout(() => {
            void khemApi
              .getOrderDetails(o.id)
              .then((fresh) => {
                if (
                  fresh &&
                  fresh.status === 'pending' &&
                  (fresh.ai_confidence_score === null || fresh.ai_confidence_score === undefined) &&
                  fresh.items.length > 0
                ) {
                  return khemApi.verifyOrderWithAi(o.id, { tryAutoConfirm: true });
                }
                return null;
              })
              .catch(() => {
                /* non-fatal background check */
              });
          }, 3000);
          pendingTimers.push(timerId);
        }

        if (openOrderRef.current.open && openOrderRef.current.id === o.id) return;
        playOrderChime('order');
        const orderLabel = o.order_number ? `#${o.order_number}` : '';
        const sourceLabel = o.is_complimentary
          ? '🎁 Complimentary Gift'
          : o.source === 'telegram'
            ? 'Telegram AI Bot'
            : (o.source ?? 'New Order');
        toast.show({
          variant: o.is_complimentary ? 'warning' : 'info',
          duration: 6000,
          title: o.is_complimentary
            ? `Free Gift Order ${orderLabel} Pending Confirmation`.replace('  ', ' ')
            : `New Order ${orderLabel} Received!`.replace('  ', ' '),
          description: `${sourceLabel} · Total: ${formatCurrency(Number(o.total_amount ?? 0))}`,
          action: o.id
            ? {
                label: 'Inspect Order →',
                onClick: () => openOrder(o.id),
              }
            : undefined,
        });
      }
    });
    return () => {
      for (const id of pendingTimers) window.clearTimeout(id);
      unsubscribe();
    };
  }, [mode, toast, openOrder]);

  /* Global Realtime Push Alert: quiet during normal AI conversations; ONLY chimes when Human Takeover is required or Owner contacts Admin */
  useEffect(() => {
    const unsubscribe = khemApi.subscribeToTables(['bot_messages'], (event) => {
      if (event.eventType !== 'INSERT' || !event.record) return;
      const rec = event.record as {
        sender?: string;
        body?: string;
        metadata?: Record<string, unknown> | null;
      };
      const meta = rec.metadata ?? {};
      const bodyPreview = String(rec.body ?? '').trim().slice(0, 140);

      // 1. Private AI Escalation / Human Handoff Whisper Note (Customer AI explicitly asked for a human!)
      if (meta.role === 'internal_note' && (meta.takeover_requested || meta.escalated_to_admin)) {
        const customerLabel = String(meta.customer_name || 'Customer');
        const urgency = String(meta.urgency || 'high');
        playOrderChime('escalation');
        toast.show({
          variant: urgency === 'critical' ? 'error' : 'warning',
          duration: 10000,
          title: `Human Takeover Required — ${customerLabel}`,
          description: bodyPreview || 'KHEM AI escalated this chat and left you a private briefing note.',
          action:
            pathname !== '/bot-conversations'
              ? {
                  label: 'Open Bot Monitor →',
                  onClick: () => navigate('/bot-conversations'),
                }
              : undefined,
        });
        return;
      }

      if (rec.sender !== 'customer') return;

      // 2. Restaurant Owner channel: ONLY chime when Owner explicitly contacts Admin, requests takeover, or replies during active takeover
      if (meta.role === 'owner') {
        const isEscalated = Boolean(meta.escalated_to_admin);
        const isTakeoverReq = Boolean(meta.takeover_requested);
        const isActiveTakeoverReply = Boolean(meta.is_human_takeover) && pathname !== '/owner-chat';

        if (!isEscalated && !isTakeoverReq && !isActiveTakeoverReply) return;

        playOrderChime('escalation');
        toast.show({
          variant: isTakeoverReq || Boolean(meta.urgent) ? 'warning' : 'info',
          duration: 9000,
          title: isTakeoverReq
            ? 'Owner Requested Live Chat Takeover!'
            : isEscalated
              ? 'Direct Message From Restaurant Owner'
              : 'Owner Replied in Takeover Chat',
          description: bodyPreview || 'Open Owner Bridge to reply directly on Telegram.',
          action:
            pathname !== '/owner-chat'
              ? {
                  label: 'Open Owner Bridge →',
                  onClick: () => navigate('/owner-chat'),
                }
              : undefined,
        });
        return;
      }

      // 3. Customer Telegram Bot: ZERO chime on normal customer ↔ AI chat; ONLY chime if customer replies inside an already active Human Takeover
      if (Boolean(meta.is_human_takeover) && pathname !== '/bot-conversations') {
        playOrderChime('escalation');
        toast.show({
          variant: 'info',
          duration: 7500,
          title: 'Customer Replied in Human Takeover Chat',
          description: bodyPreview || 'Open Bot Monitor to reply directly on Telegram.',
          action: {
            label: 'Open Bot Monitor →',
            onClick: () => navigate('/bot-conversations'),
          },
        });
      }
    });
    return () => {
      unsubscribe();
    };
  }, [mode, pathname, toast, navigate]);

  const statusDotClass =
    connection.state === 'connected'
      ? 'bg-emerald-400 text-emerald-400 animate-pulse-ring'
      : connection.state === 'demo'
        ? 'bg-amber-400 text-amber-400'
        : connection.state === 'disconnected'
          ? 'bg-rose-400 text-rose-400'
          : 'bg-sky-400 text-sky-400';

  const statusTextClass =
    connection.state === 'connected'
      ? 'text-emerald-400'
      : connection.state === 'demo'
        ? 'text-amber-400'
        : connection.state === 'disconnected'
          ? 'text-rose-400'
          : 'text-sky-400';

  const statusLabel =
    connection.state === 'connected'
      ? 'Live'
      : connection.state === 'demo'
        ? 'Demo'
        : connection.state === 'disconnected'
          ? 'Offline'
          : 'Connecting';

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-950 transition-colors">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
        onOpenSettings={openSettings}
      />

      <div
        className={`transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarCollapsed ? 'lg:pl-0' : 'lg:pl-64'
        }`}
      >
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-900/85 backdrop-blur-xl transition-colors">
          {mode === 'demo' && (
            <div className="h-0.5 bg-gradient-to-r from-transparent via-amber-400/70 to-transparent" aria-hidden />
          )}

          {/* Upper-Left Corner KHEM Logo Re-Open Toggle (Desktop, only when sidebar is hidden) */}
          <button
            type="button"
            id="sidebar-expand-btn"
            onClick={toggleSidebarCollapsed}
            title="Show sidebar (Ctrl+B)"
            aria-label="Expand sidebar"
            aria-hidden={!sidebarCollapsed}
            tabIndex={sidebarCollapsed ? 0 : -1}
            className={`group hidden lg:inline-flex items-center justify-center absolute left-4 top-1/2 -translate-y-1/2 z-20 h-10 rounded-xl px-2.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-slate-800/70 active:scale-95 ${
              sidebarCollapsed
                ? 'opacity-100 translate-x-0 scale-100 pointer-events-auto'
                : 'opacity-0 -translate-x-3 scale-90 pointer-events-none'
            }`}
          >
            <KhemLogo className="h-[22px] w-auto transition-transform duration-200 group-hover:scale-105" />
            {overdueCount > 0 && (
              <span className="absolute top-1.5 right-1.5 flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-rose-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-rose-500" />
              </span>
            )}
          </button>

          <div
            className={`mx-auto flex h-16 sm:h-20 max-w-7xl items-center justify-between gap-2 sm:gap-3 px-3 sm:px-6 transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              sidebarCollapsed ? 'lg:pl-20 lg:pr-8' : 'lg:px-8'
            }`}
          >
            <div className="flex flex-1 items-center gap-3">
              {/* Mobile Sidebar Drawer Button */}
              <button
                id="sidebar-open"
                onClick={() => setSidebarOpen(true)}
                className="btn-ghost -ml-1 p-2 lg:hidden"
                aria-label="Open menu"
              >
                <Menu className="size-5" />
              </button>

              {/* Global Command Palette Trigger (⌘K / Ctrl+K) */}
              <button
                type="button"
                id="topbar-command-palette-btn"
                onClick={() => setCommandOpen(true)}
                className="group relative hidden w-full max-w-sm items-center justify-between gap-3 rounded-full border border-slate-800 bg-slate-950 py-2.5 pr-3.5 pl-4 text-left text-xs font-medium text-slate-400 transition hover:border-brand-500/45 hover:text-slate-200 sm:flex"
                title="Open Global Command Palette (Ctrl+K)"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Search className="size-4 shrink-0 text-slate-500 transition-colors group-hover:text-brand-400" />
                  <span className="truncate">Search #1045, Milk, Classic Burger, Mariam...</span>
                </span>
                <kbd className="shrink-0 rounded-md border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 group-hover:border-brand-500/30 group-hover:text-brand-400">
                  ⌘K
                </kbd>
              </button>

              <div className="flex min-w-0 items-center gap-2 sm:hidden">
                <h1 className="truncate text-base font-bold tracking-tight text-slate-100">
                  {current?.label ?? 'Dashboard'}
                </h1>
                <button
                  type="button"
                  onClick={() => setCommandOpen(true)}
                  className="grid size-8 shrink-0 place-items-center rounded-full border border-slate-800 bg-slate-950/70 text-slate-400 transition hover:text-brand-400"
                  aria-label="Open global search"
                >
                  <Search className="size-3.5" />
                </button>
              </div>
            </div>

            {/* Right Controls: Clean Executive Header — Late Order Pill, Ask KHEM, Compact Status Pill, User Profile */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
              {overdueCount > 0 && mostUrgentLate && (
                <button
                  type="button"
                  onClick={() => openOrder(mostUrgentLate.order.id)}
                  className="inline-flex items-center gap-1 sm:gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold text-rose-300 shadow-sm shadow-rose-500/10 transition hover:bg-rose-500/25 animate-pulse"
                  title={`Order #${mostUrgentLate.order.order_number} is past its prep ETA — click to inspect`}
                >
                  <AlertTriangle className="size-3.5 shrink-0 text-rose-400" />
                  <span className="sm:hidden tabular-nums">{overdueCount} Late</span>
                  <span className="hidden sm:inline">
                    {overdueCount} Late {overdueCount === 1 ? 'Order' : 'Orders'}
                  </span>
                </button>
              )}
              <button
                type="button"
                id="topbar-ask-khem-btn"
                onClick={() => setCopilotOpen(true)}
                className="ask-khem-square grid size-9 shrink-0 place-items-center rounded-[7px] active:scale-95"
                title="Ask KHEM AI Business Copilot (Alt+K)"
                aria-label="Open Ask KHEM AI Business Copilot"
              >
                <KhemLogo variant="ask-button" className="h-[15px]" />
              </button>
              <button
                type="button"
                id="topbar-system-status"
                onClick={() => openSettings('data')}
                className="hidden items-center gap-2 rounded-full border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs font-semibold transition hover:border-slate-700 hover:bg-slate-900 sm:inline-flex"
                title="System status & Data settings (click to open Settings)"
              >
                <span className={`size-2 rounded-full ${statusDotClass}`} />
                <span className={statusTextClass}>{statusLabel}</span>
                {connection.latencyMs !== null && connection.latencyMs !== undefined && (
                  <span className="hidden font-mono text-[11px] font-medium text-slate-500 md:inline">
                    {connection.latencyMs}ms
                  </span>
                )}
              </button>
              <NotificationBell />
              <div className="mx-0.5 hidden h-6 w-px bg-slate-800 sm:block" />
              <UserMenu onOpenSettings={openSettings} />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>

      {/* Global Right Order Info Drawer (triggered from Sidebar Active Orders or any page) */}
      <OrderDetailsDrawer
        orderId={activeOrderId}
        isOpen={isOrderDrawerOpen}
        onClose={closeOrder}
      />

      {/* Global "Ask KHEM" Natural Language Business Copilot Drawer */}
      <AskKhemDrawer
        isOpen={copilotOpen}
        onClose={() => setCopilotOpen(false)}
      />

      {/* Global Command Palette (⌘K / Ctrl+K) */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onOpenCopilot={() => setCopilotOpen(true)}
        onOpenSettings={openSettings}
      />

      {/* Unified Workspace Settings Modal (Account, Appearance, Notifications, Shortcuts, AI Engine, Data & Demo, Integrations) */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebarCollapsed={toggleSidebarCollapsed}
      />
    </div>
  );
}
