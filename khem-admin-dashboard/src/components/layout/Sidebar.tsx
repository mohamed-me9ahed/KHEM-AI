import { useCallback, useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  ChefHat,
  ChevronUp,
  Clock3,
  Flame,
  LogOut,
  ReceiptText,
  Send,
  Settings,
  X,
  Zap,
} from 'lucide-react';
import { KhemLogo } from '../ui/KhemLogo';
import { SidebarToggleIcon } from '../ui/SidebarToggleIcon';
import { NAV_ITEMS } from './navigation';
import { useDataMode } from '../../context/DataModeContext';
import { useAuth } from '../../context/AuthContext';
import { useOrderDrawer } from '../../context/OrderDrawerContext';
import { useKitchenSla } from '../../context/KitchenSlaContext';
import { useToast } from '../ui/Toast';
import { khemApi, getErrorMessage, type DataMode } from '../../services/khemApi';
import { formatCurrency } from '../../lib/format';
import { ACTIVE_ORDER_STATUSES, type BotConversation, type OrderWithCustomer } from '../../types/database';
import type { SettingsTabId } from '../settings/SettingsModal';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onOpenSettings: (tab?: SettingsTabId) => void;
}

const ORDER_BADGE_STYLES: Record<string, { bg: string; icon: typeof Flame }> = {
  pending: { bg: 'bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/25', icon: Clock3 },
  confirmed: { bg: 'bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/25', icon: ReceiptText },
  preparing: { bg: 'bg-violet-500/15 text-violet-400 ring-1 ring-violet-500/25', icon: ChefHat },
  ready: { bg: 'bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/25', icon: Flame },
  out_for_delivery: { bg: 'bg-teal-500/15 text-teal-400 ring-1 ring-teal-500/25', icon: Send },
};

export function Sidebar({ open, onClose, collapsed = false, onToggleCollapse, onOpenSettings }: SidebarProps) {
  const { mode, setMode, isLiveConfigured } = useDataMode();
  const { signOut } = useAuth();
  const { openOrder, activeOrderId, isOpen: isDrawerOpen } = useOrderDrawer();
  const { queue: slaQueue, byOrderId: slaByOrderId, overdueCount, preparingCount } = useKitchenSla();
  const toast = useToast();
  const navigate = useNavigate();

  const [simulating, setSimulating] = useState(false);
  const [activeOpen, setActiveOpen] = useState(true);
  const [activeOrders, setActiveOrders] = useState<OrderWithCustomer[]>([]);
  const [ownerConvo, setOwnerConvo] = useState<BotConversation | null>(null);
  const [ownerLastMsgAt, setOwnerLastMsgAt] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [customerTakeoverCount, setCustomerTakeoverCount] = useState(0);
  const [customerUnreadCount, setCustomerUnreadCount] = useState(0);

  // Live 15s clock tick so "Owner Active" badge expires automatically once idle > 3 mins
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const ownerRecentlyActive = (() => {
    if (!ownerLastMsgAt) return false;
    const ageMs = nowTick - new Date(ownerLastMsgAt).getTime();
    return Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= 3 * 60 * 1000;
  })();

  const loadActiveOrders = useCallback(async () => {
    try {
      const list = await khemApi.listOrders({ status: [...ACTIVE_ORDER_STATUSES], limit: 5 });
      setActiveOrders(list);
    } catch {
      /* non-fatal for sidebar widget */
    }
  }, []);

  const loadOwnerPresence = useCallback(async () => {
    try {
      const [{ conversation, messages }, allConvos] = await Promise.all([
        khemApi.getOwnerConversation(),
        khemApi.listBotConversations().catch(() => [] as BotConversation[]),
      ]);
      setOwnerConvo(conversation);
      const lastOwner = [...messages].reverse().find((m) => m.sender === 'customer');
      setOwnerLastMsgAt(lastOwner?.created_at ?? null);
      setNowTick(Date.now());

      const custConvos = allConvos.filter(
        (c) => !c.telegram_chat_id.startsWith('owner:') && c.detected_intent !== 'owner_executive',
      );
      setCustomerTakeoverCount(custConvos.filter((c) => c.status === 'human_takeover').length);
      setCustomerUnreadCount(custConvos.reduce((s, c) => s + (c.unread_count ?? 0), 0));
    } catch {
      /* non-fatal for sidebar badge */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadActiveOrders();
        void loadOwnerPresence();
      }
    });
    const unsubOrders = khemApi.subscribeToOrders(() => {
      void loadActiveOrders();
    });
    const unsubOwner = khemApi.subscribeToTables(['bot_conversations', 'bot_messages'], () => {
      void loadOwnerPresence();
    });
    return () => {
      cancelled = true;
      unsubOrders();
      unsubOwner();
    };
  }, [loadActiveOrders, loadOwnerPresence, mode]);

  const handleModeSwitch = (next: DataMode) => {
    if (next === mode) return;
    if (next === 'live' && !isLiveConfigured) {
      toast.warning('Live mode unavailable', 'Set VITE_SUPABASE_URL in .env, then restart the dev server.');
      return;
    }
    setMode(next);
    toast.info(
      next === 'live' ? 'Switched to Live DB' : 'Switched to Demo Mode',
      next === 'live' ? 'Connected to live Supabase database.' : 'Using local mock dataset.',
    );
  };

  const handleQuickSimulate = async () => {
    setSimulating(true);
    try {
      const created = await khemApi.simulateIncomingOrder();
      toast.success(
        `Telegram Order #${created.order_number} Received!`,
        'Opening order drawer so you can verify against the Telegram message.',
      );
      await loadActiveOrders();
      onClose();
      openOrder(created.id);
    } catch (err) {
      toast.error('Simulation failed', getErrorMessage(err));
    } finally {
      setSimulating(false);
    }
  };

  const handleSignOut = async () => {
    onClose();
    await signOut();
    toast.success('Signed out');
    navigate('/login', { replace: true });
  };

  return (
    <>
      {/* Mobile backdrop */}
      <div
        onClick={onClose}
        className={`fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-sm transition-opacity lg:hidden ${
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />

      <aside
        className={`stakent-sidebar fixed inset-y-0 left-0 z-50 flex w-64 flex-col transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          open ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'lg:-translate-x-full' : 'lg:translate-x-0'}`}
        aria-label="Main navigation"
      >
        {/* Top Brand Row + Clean Collapse Toggle */}
        <div className="flex h-[72px] items-center justify-between gap-2 border-b border-slate-800/70 px-4">
          <NavLink to="/" className="group flex flex-1 items-center justify-center gap-3 min-w-0 pr-1" onClick={onClose}>
            <KhemLogo className="h-[22px] shrink-0 transition-transform duration-200 group-hover:scale-[1.03]" />
            <span
              className="inline-block whitespace-nowrap text-[18px] font-normal tracking-[0.09em] uppercase leading-none transition-colors duration-200"
              style={{
                fontFamily: 'var(--font-display)',
                color: 'var(--logo-fg)',
                transform: 'scaleX(1.16) skewX(7deg)',
                transformOrigin: 'center',
              }}
            >
              KHEM
            </span>
          </NavLink>

          {onToggleCollapse && (
            <button
              type="button"
              id="sidebar-collapse-btn"
              onClick={onToggleCollapse}
              title="Hide sidebar (Ctrl+B)"
              className="group hidden size-9 items-center justify-center rounded-xl text-slate-400 transition-all duration-200 hover:bg-slate-800/60 hover:text-slate-100 active:scale-95 lg:inline-flex"
              aria-label="Collapse sidebar"
            >
              <SidebarToggleIcon
                direction="collapse"
                className="size-[22px] transition-transform duration-200 group-hover:-translate-x-0.5 group-hover:text-brand-400"
              />
            </button>
          )}

          <button id="sidebar-close" onClick={onClose} className="btn-ghost p-1.5 lg:hidden" aria-label="Close menu">
            <X className="size-5" />
          </button>
        </div>

        {/* Recessed Segmented Pill Switcher (Stakent [Staking | Stablecoin] style) */}
        <div className="px-4 pt-4">
          <div className="stakent-pill-track grid grid-cols-2 rounded-2xl p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => handleModeSwitch('live')}
              className={`rounded-xl py-2 transition-all ${
                mode === 'live'
                  ? 'stakent-pill-active text-slate-100'
                  : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              Live DB
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('demo')}
              className={`rounded-xl py-2 transition-all ${
                mode === 'demo'
                  ? 'stakent-pill-active text-slate-100'
                  : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              Demo
            </button>
          </div>
        </div>

        {/* Main Navigation + Collapsible Active Orders Feed */}
        <nav className="flex-1 overflow-y-auto px-4 pt-4 pb-2">
          <div className="space-y-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                id={`nav-${label.toLowerCase()}`}
                to={to}
                end={to === '/'}
                onClick={onClose}
                className={({ isActive }) =>
                  `group relative flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-[13.5px] transition-all ${
                    isActive
                      ? 'stakent-nav-active font-semibold text-slate-100'
                      : 'border border-transparent font-medium text-slate-400 hover:bg-slate-800/35 hover:text-slate-100'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-3">
                      <Icon
                        strokeWidth={isActive ? 2 : 1.75}
                        className={`size-[18px] transition-colors ${
                          isActive ? 'text-brand-400' : 'text-slate-400 group-hover:text-slate-200'
                        }`}
                      />
                      <span>{label}</span>
                      {label === 'Inventory' && (
                        <ArrowUpRight className="size-3.5 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      )}
                    </span>

                    {label === 'Orders' && (
                      <span className="stakent-badge rounded-lg px-2 py-0.5 text-[10px] font-bold tracking-wide">
                        Live
                      </span>
                    )}

                    {label === 'Kitchen KDS' && (overdueCount > 0 || preparingCount > 0) && (
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                          overdueCount > 0
                            ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/35 animate-pulse'
                            : 'bg-brand-500/15 text-brand-300 ring-1 ring-brand-500/25'
                        }`}
                      >
                        {overdueCount > 0 ? `${overdueCount} late` : `${preparingCount} hot`}
                      </span>
                    )}

                    {label === 'Bot Monitor' && (
                      customerTakeoverCount > 0 ? (
                        <span className="rounded-lg bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-500/35 animate-pulse tabular-nums">
                          {customerTakeoverCount} live
                        </span>
                      ) : customerUnreadCount > 0 ? (
                        <span className="rounded-lg bg-brand-500/15 px-2 py-0.5 text-[10px] font-bold text-brand-300 ring-1 ring-brand-500/30 tabular-nums">
                          {customerUnreadCount} new
                        </span>
                      ) : null
                    )}

                    {label === 'Owner Bridge' && (
                      ownerConvo?.status === 'human_takeover' ? (
                        <span className="rounded-lg bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-500/35 animate-pulse">
                          Live
                        </span>
                      ) : (ownerConvo?.unread_count ?? 0) > 0 ? (
                        <span className="rounded-lg bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300 ring-1 ring-rose-500/35 animate-pulse tabular-nums">
                          {ownerConvo?.unread_count} new
                        </span>
                      ) : ownerRecentlyActive ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/25">
                          <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          Active
                        </span>
                      ) : null
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </div>

          {/* Collapsible Active Orders Section (Stakent "Active Staking [6] ^" style) */}
          <div className="mt-5">
            <button
              type="button"
              onClick={() => setActiveOpen((o) => !o)}
              className="flex w-full items-center justify-between rounded-xl px-3.5 py-2 text-[13.5px] font-semibold text-slate-100 transition hover:bg-slate-800/30"
            >
              <span className="flex items-center gap-2">
                <Flame className="size-4 text-slate-200" />
                <span>Active Orders</span>
                <span className="stakent-badge min-w-[22px] rounded-lg px-1.5 py-0.5 text-center text-[11px] font-bold tabular-nums">
                  {Math.max(activeOrders.length, slaQueue.length)}
                </span>
                {overdueCount > 0 && (
                  <span className="rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-400 ring-1 ring-rose-500/35 animate-pulse">
                    {overdueCount} late
                  </span>
                )}
              </span>
              <ChevronUp
                className={`size-4 text-slate-500 transition-transform duration-200 ${activeOpen ? '' : 'rotate-180'}`}
              />
            </button>

            {activeOpen && (
              <div className="relative mt-2 space-y-1.5 pl-1">
                {activeOrders.length === 0 ? (
                  <p className="px-3 py-3 text-xs text-slate-500">No active orders right now.</p>
                ) : (
                  <>
                    {(slaQueue.length > 0 ? slaQueue.map((s) => s.order) : activeOrders).slice(0, 4).map((order, idx, arr) => {
                      const badge = ORDER_BADGE_STYLES[order.status] ?? ORDER_BADGE_STYLES.pending;
                      const BadgeIcon = badge.icon;
                      const customerFirst = (order.customer?.full_name ?? 'Guest').split(' ')[0];
                      const isFadedLast = idx === 3 && arr.length >= 4;
                      const isSelected = isDrawerOpen && activeOrderId === order.id;
                      const sla = slaByOrderId.get(order.id);
                      const isLate = Boolean(sla?.isLate);

                      return (
                        <button
                          key={order.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            openOrder(order.id);
                          }}
                          className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-all ${
                            isSelected
                              ? 'stakent-nav-active opacity-100'
                              : isLate
                                ? 'bg-rose-500/[0.08] ring-1 ring-inset ring-rose-500/30 opacity-100 hover:bg-rose-500/15'
                                : isFadedLast
                                  ? 'opacity-55 hover:bg-slate-800/35 hover:opacity-100'
                                  : 'hover:bg-slate-800/35'
                          }`}
                          title="Click to inspect & verify order details"
                        >
                          <span
                            className={`grid size-8 shrink-0 place-items-center rounded-lg ${
                              isLate ? 'bg-rose-500/20 text-rose-400 ring-1 ring-rose-500/35' : badge.bg
                            }`}
                          >
                            <BadgeIcon className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1 leading-snug">
                            <p className="truncate text-[11.5px] font-medium text-slate-500">
                              #{order.order_number} · {customerFirst}
                            </p>
                            <div className="flex items-center justify-between gap-1.5">
                              <p className="truncate text-[13px] font-semibold text-slate-100 tabular-nums">
                                {formatCurrency(order.total_amount)}
                              </p>
                              {sla && (
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                                    sla.urgency === 'overdue'
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : sla.urgency === 'due_soon'
                                        ? 'bg-amber-500/15 text-amber-300'
                                        : 'bg-slate-800/80 text-slate-400'
                                  }`}
                                >
                                  {sla.compactLabel}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </div>
        </nav>

        {/* Bottom Sidebar Footer: Demo-Only Simulate Order + Settings & Logout */}
        <div className="border-t border-slate-800/70 p-4 space-y-2.5">
          {mode === 'demo' && (
            <button
              type="button"
              onClick={handleQuickSimulate}
              disabled={simulating}
              className="stakent-cta-card group flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left transition hover:border-slate-700 disabled:opacity-50"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-amber-500/15 text-amber-400 transition group-hover:scale-105">
                <Zap className={`size-4 fill-current ${simulating ? 'animate-pulse' : ''}`} />
              </span>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[13px] font-bold text-slate-100">
                  {simulating ? 'Simulating Order...' : 'Simulate Bot Order'}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-slate-500">
                  Demo sandbox order test
                </p>
              </div>
            </button>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              id="sidebar-settings-btn"
              onClick={() => {
                onClose();
                onOpenSettings('account');
              }}
              className="group flex flex-1 items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-brand-500/35 hover:bg-slate-800/70 hover:text-slate-100"
              title="Open Workspace Settings (Ctrl+,)"
            >
              <span className="flex items-center gap-2">
                <Settings className="size-4 text-slate-400 transition-transform duration-300 group-hover:rotate-45 group-hover:text-brand-400" />
                <span>Settings</span>
              </span>
              <kbd className="rounded border border-slate-800 bg-slate-950/70 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500">
                Ctrl+,
              </kbd>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-slate-800/80 bg-slate-900/60 text-slate-400 transition hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-400"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
