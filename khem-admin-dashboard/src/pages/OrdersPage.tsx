import { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  Filter,
  Plus,
  RefreshCw,
  Send,
  Receipt,
  Clock,
  ChevronRight,
  AlertCircle,
  RotateCcw,
  Sparkles,
  Timer,
  AlertTriangle,
  Flame,
  ArrowUpDown,
  ShieldCheck,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../services/khemApi';
import type { OrderWithCustomer, UUID } from '../types/database';
import { formatCurrency, formatRelativeTime, initials } from '../lib/format';
import { OrderStatusBadge, OrderSourceBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';
import { CustomSelect } from '../components/ui/CustomSelect';
import { CreateOrderModal } from '../components/orders/CreateOrderModal';
import { OrderAutomationToggles } from '../components/orders/OrderAutomationToggles';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { useKitchenSla } from '../context/KitchenSlaContext';
import { useOrderDrawer } from '../context/OrderDrawerContext';

type FilterTab = 'all' | 'pending' | 'confirmed' | 'preparing' | 'completed' | 'cancelled';

export function OrdersPage() {
  const toast = useToast();
  const { openOrder } = useOrderDrawer();
  const { queue: slaQueue, byOrderId: slaByOrderId, overdueCount, preparingCount, refreshQueue } = useKitchenSla();

  // Orders list state
  const [orders, setOrders] = useState<OrderWithCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters, Sort & Search
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<'newest' | 'urgent'>('urgent');

  // Create Modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // Row action busy states
  const [busyOrderId, setBusyOrderId] = useState<UUID | null>(null);

  // Simulated order loading
  const [simulating, setSimulating] = useState(false);

  // Set of newly arrived order IDs for glowing animation
  const [newOrderIds, setNewOrderIds] = useState<Set<string>>(new Set());

  /* ---------------- Fetch Orders ---------------- */

  const loadOrders = useCallback(async (isSilent = false) => {
    if (!isSilent) setRefreshing(true);
    setError(null);
    try {
      const data = await khemApi.listOrders();
      setOrders(data);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadOrders(false);
    });
    return () => {
      cancelled = true;
    };
  }, [loadOrders]);

  /* ---------------- Realtime Auto-Sync ---------------- */

  useRealtimeSync(['orders', 'order_items', 'customers'], (evt) => {
    if (evt?.table === 'orders' && evt.eventType === 'INSERT' && evt.record?.id) {
      const id = String(evt.record.id);
      setNewOrderIds((prev) => new Set(prev).add(id));
      setTimeout(() => {
        setNewOrderIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, 12000);
    }
    void loadOrders(true);
  });

  /* ---------------- Actions ---------------- */

  const handleSimulateTelegramOrder = async () => {
    setSimulating(true);
    try {
      const created = await khemApi.simulateIncomingOrder();
      toast.success(
        `Telegram Order #${created.order_number} Simulated!`,
        'New order injected from Telegram Bot assistant with items.',
      );
      await loadOrders(true);
    } catch (err) {
      toast.error('Simulation failed', getErrorMessage(err));
    } finally {
      setSimulating(false);
    }
  };

  const handleConfirmOrder = async (order: OrderWithCustomer, e: React.MouseEvent) => {
    e.stopPropagation();
    setBusyOrderId(order.id);
    try {
      await khemApi.confirmOrder(order.id);
      toast.success(`Order #${order.order_number} Confirmed`, 'Status changed to confirmed.');
      await Promise.all([loadOrders(true), refreshQueue()]);
    } catch (err) {
      toast.error('Confirmation failed', getErrorMessage(err));
    } finally {
      setBusyOrderId(null);
    }
  };

  const handlePrepareOrder = async (order: OrderWithCustomer, e: React.MouseEvent) => {
    e.stopPropagation();
    setBusyOrderId(order.id);
    try {
      await khemApi.prepareOrder(order.id);
      toast.success(
        `Order #${order.order_number} Preparing`,
        'Stock deducted atomically & live kitchen prep timer started!',
      );
      await Promise.all([loadOrders(true), refreshQueue()]);
    } catch (err) {
      toast.error('Stock Shortage Warning', getErrorMessage(err));
    } finally {
      setBusyOrderId(null);
    }
  };

  const openOrderDrawer = (orderId: UUID) => {
    openOrder(orderId);
  };

  /* ---------------- Filtering ---------------- */

  const tabCounts = useMemo(() => {
    const counts: Record<FilterTab, number> = {
      all: orders.length,
      pending: 0,
      confirmed: 0,
      preparing: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const o of orders) {
      if (o.status === 'pending') counts.pending++;
      else if (o.status === 'confirmed') counts.confirmed++;
      else if (o.status === 'preparing') counts.preparing++;
      else if (o.status === 'ready' || o.status === 'out_for_delivery' || o.status === 'delivered') counts.completed++;
      else if (o.status === 'cancelled') counts.cancelled++;
    }
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const filtered = orders.filter((o) => {
      // Tab filter
      if (activeTab === 'pending' && o.status !== 'pending') return false;
      if (activeTab === 'confirmed' && o.status !== 'confirmed') return false;
      if (activeTab === 'preparing' && o.status !== 'preparing') return false;
      if (activeTab === 'completed' && o.status !== 'ready' && o.status !== 'out_for_delivery' && o.status !== 'delivered') return false;
      if (activeTab === 'cancelled' && o.status !== 'cancelled') return false;

      // Source filter
      if (sourceFilter !== 'all' && o.source !== sourceFilter) return false;

      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        const matchesNum = String(o.order_number).includes(query);
        const matchesCust = o.customer?.full_name?.toLowerCase().includes(query) ?? false;
        const matchesPhone = o.customer?.phone?.toLowerCase().includes(query) ?? false;
        const matchesAddr = o.delivery_address?.toLowerCase().includes(query) ?? false;
        if (!matchesNum && !matchesCust && !matchesPhone && !matchesAddr) return false;
      }

      return true;
    });

    if (sortMode === 'urgent') {
      const rankUrgency = (id: UUID) => {
        const s = slaByOrderId.get(id);
        if (!s) return 4;
        if (s.urgency === 'overdue') return 0;
        if (s.urgency === 'due_soon') return 1;
        if (s.order.status === 'preparing') return 2;
        return 3;
      };
      return [...filtered].sort((a, b) => {
        const rDiff = rankUrgency(a.id) - rankUrgency(b.id);
        if (rDiff !== 0) return rDiff;
        const sa = slaByOrderId.get(a.id);
        const sb = slaByOrderId.get(b.id);
        if (sa && sb) return sa.remainingSec - sb.remainingSec;
        return b.created_at.localeCompare(a.created_at);
      });
    }

    return filtered;
  }, [orders, activeTab, sourceFilter, searchQuery, sortMode, slaByOrderId]);

  const kitchenStripTickets = useMemo(
    () => slaQueue.filter((s) => s.order.status === 'preparing' || s.order.status === 'confirmed' || s.order.status === 'pending'),
    [slaQueue],
  );

  return (
    <div className="space-y-6">
      {/* Top Header & Page Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2.5">
            <Receipt className="size-6 text-brand-400" />
            Orders Management
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Real-time Telegram order stream, PostgreSQL RPC transitions & inventory synchronization
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* AI Automation Controls: Auto-Confirm & Auto-Prep (>95%) */}
          <OrderAutomationToggles />

          {/* Open Dedicated Kitchen KDS Board */}
          <Link
            to="/kitchen"
            className="btn-secondary py-2 px-3.5 text-xs font-semibold"
            title="Open full-screen Kitchen Display System (KDS)"
          >
            <Flame className="size-3.5 text-amber-400" />
            <span>Kitchen KDS</span>
          </Link>

          {/* Simulate Telegram Order Button */}
          <button
            id="simulate-telegram-order-btn"
            onClick={handleSimulateTelegramOrder}
            disabled={simulating}
            className="btn-secondary py-2 px-3.5 text-xs"
            title="Simulate incoming order from Telegram assistant"
          >
            <Send className={`size-3.5 text-brand-400 ${simulating ? 'animate-pulse' : ''}`} />
            {simulating ? 'Simulating Telegram...' : 'Simulate Telegram Order'}
          </button>

          {/* Create Manual Order Modal Button */}
          <button
            id="open-create-order-btn"
            onClick={() => setIsCreateModalOpen(true)}
            className="btn-primary py-2 px-3.5 text-xs"
          >
            <Plus className="size-4" />
            Create Manual Order
          </button>

          {/* Refresh Button */}
          <button
            id="refresh-orders-btn"
            onClick={() => loadOrders(false)}
            disabled={refreshing}
            className="btn-secondary py-2 px-3 text-xs"
            title="Refresh order table"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Live Kitchen Prep Queue Strip (KDS Priority Rail) */}
      {kitchenStripTickets.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-xl bg-brand-500/12 text-brand-400 ring-1 ring-brand-500/20">
                <Timer className="size-4" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-100">Live Kitchen Prep Queue</h2>
                  <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300 tabular-nums">
                    {preparingCount} cooking · {kitchenStripTickets.length} in queue
                  </span>
                  {overdueCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold text-rose-300 animate-pulse">
                      <AlertTriangle className="size-3 text-rose-400" />
                      {overdueCount} Late
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  Sorted automatically by kitchen urgency (overdue tickets pinned first) · click any ticket to open its live prep timer
                </p>
              </div>
            </div>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-thin">
            {kitchenStripTickets.slice(0, 8).map((snap) => {
              const custName = (snap.order.customer?.full_name ?? 'Guest').split(' ')[0];
              const isOverdue = snap.urgency === 'overdue';
              const isDueSoon = snap.urgency === 'due_soon';

              return (
                <button
                  key={snap.order.id}
                  type="button"
                  onClick={() => openOrderDrawer(snap.order.id)}
                  className={`min-w-[235px] shrink-0 rounded-xl border p-3 text-left transition-all hover:scale-[1.01] ${
                    isOverdue
                      ? 'border-rose-500/45 bg-rose-500/[0.08] shadow-md shadow-rose-500/10'
                      : isDueSoon
                        ? 'border-amber-500/35 bg-amber-500/[0.06]'
                        : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {snap.queuePosition !== null && (
                        <span className="rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-300">
                          #{snap.queuePosition}
                        </span>
                      )}
                      <span className="font-mono text-xs font-bold text-slate-100">
                        Order #{snap.order.order_number}
                      </span>
                    </div>
                    <OrderStatusBadge status={snap.order.status} />
                  </div>

                  <p
                    className={`mt-2 font-mono text-base font-extrabold tabular-nums ${
                      isOverdue ? 'text-rose-400' : isDueSoon ? 'text-amber-300' : 'text-emerald-400'
                    }`}
                  >
                    {snap.headline}
                  </p>

                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isOverdue ? 'bg-rose-500 animate-pulse' : isDueSoon ? 'bg-amber-400' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.max(5, snap.progressPct)}%` }}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="truncate font-medium text-slate-300">{custName}</span>
                    {snap.estimate.bottleneckDishName && (
                      <span className="inline-flex items-center gap-1 truncate text-[10px] text-slate-400">
                        <Flame className="size-2.5 shrink-0 text-amber-400" />
                        <span className="truncate max-w-[110px]">{snap.estimate.bottleneckDishName}</span>
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        {(
          [
            { id: 'all', label: 'All Orders', count: tabCounts.all },
            { id: 'pending', label: 'Pending', count: tabCounts.pending, pulse: tabCounts.pending > 0 },
            { id: 'confirmed', label: 'Confirmed', count: tabCounts.confirmed },
            { id: 'preparing', label: 'Preparing', count: tabCounts.preparing },
            { id: 'completed', label: 'Completed', count: tabCounts.completed },
            { id: 'cancelled', label: 'Cancelled', count: tabCounts.cancelled },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`relative inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-all ${
                isActive
                  ? 'bg-slate-800 text-slate-100 shadow-sm ring-1 ring-slate-700'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                  isActive
                    ? 'bg-brand-500/20 text-brand-300 ring-1 ring-brand-500/30'
                    : 'bg-slate-800/80 text-slate-400'
                }`}
              >
                {tab.count}
              </span>
              {'pulse' in tab && tab.pulse && (
                <span className="absolute -top-1 -right-1 flex size-2">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-400 opacity-75" />
                  <span className="relative inline-flex size-2 rounded-full bg-amber-500" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Search and Channel Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/50 p-3 rounded-xl border border-slate-800">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="absolute left-3 top-2.5 size-4 text-slate-500" />
          <input
            type="text"
            placeholder="Search by order #, customer name, phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-slate-800 bg-slate-950 pl-9 pr-4 py-2 text-xs text-slate-200 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSortMode((prev) => (prev === 'urgent' ? 'newest' : 'urgent'))}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              sortMode === 'urgent'
                ? 'border-brand-500/40 bg-brand-500/12 text-brand-300'
                : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
            }`}
            title="Toggle between Kitchen SLA Urgency Queue and Chronological order"
          >
            <ArrowUpDown className="size-3.5" />
            <span>Sort: {sortMode === 'urgent' ? 'Urgent Queue' : 'Newest First'}</span>
          </button>

          <div className="w-44">
            <CustomSelect
              variant="sm"
              searchable={false}
              value={sourceFilter}
              onChange={setSourceFilter}
              icon={<Filter className="size-3.5" />}
              options={[
                { value: 'all', label: 'All Channels' },
                { value: 'telegram', label: 'Telegram Bot' },
                { value: 'admin', label: 'Admin Manual' },
                { value: 'phone', label: 'Phone Order' },
                { value: 'walk_in', label: 'Walk-in' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Table & Explicit States */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 shadow-xl overflow-hidden">
        {loading ? (
          /* Loading State: Table Skeleton */
          <div className="p-6 space-y-4">
            <div className="h-6 w-48 bg-slate-800/80 rounded animate-pulse" />
            <div className="space-y-3">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="h-14 rounded-xl bg-slate-800/40 animate-pulse" />
              ))}
            </div>
          </div>
        ) : error ? (
          /* Error State */
          <div className="p-10 text-center space-y-4">
            <div className="inline-flex size-12 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-400 ring-1 ring-rose-500/20">
              <AlertCircle className="size-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-100">Failed to load orders</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">{error}</p>
            </div>
            <button
              onClick={() => loadOrders(false)}
              className="btn-secondary py-2 px-4 text-xs font-semibold mx-auto"
            >
              <RotateCcw className="size-3.5" /> Try Again
            </button>
          </div>
        ) : filteredOrders.length === 0 ? (
          /* Empty State */
          <div className="p-12 text-center space-y-4">
            <div className="inline-flex size-12 items-center justify-center rounded-2xl bg-slate-800 text-slate-400 ring-1 ring-slate-700">
              <Receipt className="size-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-100">No orders found</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                {searchQuery || sourceFilter !== 'all' || activeTab !== 'all'
                  ? 'No orders match your active filter criteria. Try clearing search or switching tabs.'
                  : 'There are currently no active orders in the database. New Telegram orders will appear automatically.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setIsCreateModalOpen(true)}
                className="btn-primary py-2 px-4 text-xs font-semibold"
              >
                <Plus className="size-3.5" /> Create First Order
              </button>
              <button
                onClick={handleSimulateTelegramOrder}
                className="btn-secondary py-2 px-4 text-xs"
              >
                <Send className="size-3.5 text-sky-400" /> Simulate Telegram Order
              </button>
            </div>
          </div>
        ) : (
          /* Orders Table */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">Order</th>
                  <th className="py-3.5 px-4 font-semibold">Customer</th>
                  <th className="py-3.5 px-4 font-semibold">Channel</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                  <th className="py-3.5 px-4 font-semibold">Prep ETA / SLA</th>
                  <th className="py-3.5 px-4 font-semibold">Total Amount</th>
                  <th className="py-3.5 px-4 font-semibold">Placed</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Quick Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredOrders.map((order) => {
                  const isNew = newOrderIds.has(order.id);
                  const isBusy = busyOrderId === order.id;
                  const name = order.customer?.full_name ?? 'Guest Customer';
                  const sla = slaByOrderId.get(order.id);
                  const isLateRow = Boolean(sla?.isLate);

                  return (
                    <tr
                      key={order.id}
                      onClick={() => openOrderDrawer(order.id)}
                      className={`group cursor-pointer transition-all hover:bg-slate-800/35 ${
                        isLateRow
                          ? 'bg-rose-500/[0.06] ring-1 ring-inset ring-rose-500/25'
                          : isNew
                            ? 'bg-brand-500/10 ring-1 ring-inset ring-brand-500/30'
                            : ''
                      }`}
                    >
                      {/* Order Number & New Beacon */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-100 text-sm">
                            #{order.order_number}
                          </span>
                          {isNew && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-brand-500/20 px-2 py-0.5 text-[10px] font-bold text-brand-300 ring-1 ring-brand-500/40 animate-pulse">
                              <Sparkles className="size-2.5" /> NEW
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Customer Info */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-800 text-[11px] font-bold text-slate-300">
                            {initials(name)}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-200 truncate">{name}</p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {order.customer?.phone || order.delivery_address || 'No contact specified'}
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* Channel Badge */}
                      <td className="py-3.5 px-4">
                        <OrderSourceBadge source={order.source} />
                      </td>

                      {/* Status Badge + AI Confidence Score */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col gap-1">
                          <OrderStatusBadge status={order.status} />
                          {order.ai_confidence_score !== null && order.ai_confidence_score !== undefined && (
                            <span
                              className={`inline-flex w-fit items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                                order.ai_confidence_score >= 90
                                  ? 'bg-emerald-500/12 text-emerald-400'
                                  : order.ai_confidence_score >= 75
                                    ? 'bg-amber-500/15 text-amber-400'
                                    : 'bg-rose-500/15 text-rose-400'
                              }`}
                              title="AI Semantic Order Verification Confidence Score"
                            >
                              {order.ai_confidence_score >= 90 ? (
                                <ShieldCheck className="size-2.5" />
                              ) : (
                                <AlertTriangle className="size-2.5" />
                              )}
                              <span>AI {Math.round(order.ai_confidence_score)}%</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Live Prep ETA / SLA Countdown */}
                      <td className="py-3.5 px-4">
                        {sla ? (
                          <div className="flex flex-col gap-0.5">
                            <span
                              className={`inline-flex w-fit items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                                sla.urgency === 'overdue'
                                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-300 animate-pulse'
                                  : sla.urgency === 'due_soon'
                                    ? 'border-amber-500/35 bg-amber-500/12 text-amber-300'
                                    : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                              }`}
                            >
                              {sla.urgency === 'overdue' ? (
                                <AlertTriangle className="size-3 text-rose-400" />
                              ) : (
                                <Timer className="size-3" />
                              )}
                              <span>{sla.order.status === 'preparing' ? sla.headline : sla.compactLabel}</span>
                            </span>
                            {sla.queuePosition !== null && (
                              <span className="text-[10px] text-slate-500">
                                Queue #{sla.queuePosition} · Est {sla.estimate.expectedPrepMinutes}m
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500">—</span>
                        )}
                      </td>

                      {/* Total Amount */}
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-slate-100 tabular-nums">
                          {formatCurrency(order.total_amount)}
                        </span>
                      </td>

                      {/* Placed At */}
                      <td className="py-3.5 px-4 text-slate-400">
                        <div className="flex items-center gap-1 text-[11px]">
                          <Clock className="size-3 text-slate-500" />
                          <span>{formatRelativeTime(order.created_at)}</span>
                        </div>
                      </td>

                      {/* Quick Actions (RPC triggers) */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                          {order.status === 'pending' && (
                            <button
                              id={`confirm-order-${order.id}`}
                              onClick={(e) => handleConfirmOrder(order, e)}
                              disabled={isBusy}
                              className="btn-primary py-1 px-2.5 text-[11px] font-semibold"
                              title="Call confirm_order RPC"
                            >
                              {isBusy ? <RefreshCw className="size-3 animate-spin" /> : 'Confirm'}
                            </button>
                          )}

                          {order.status === 'confirmed' && (
                            <button
                              id={`prepare-order-${order.id}`}
                              onClick={(e) => handlePrepareOrder(order, e)}
                              disabled={isBusy}
                              className="btn-primary py-1 px-2.5 text-[11px]"
                              title="Call prepare_order RPC (Atomic stock deduction)"
                            >
                              {isBusy ? <RefreshCw className="size-3 animate-spin" /> : 'Prepare'}
                            </button>
                          )}

                          <button
                            onClick={() => openOrderDrawer(order.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors"
                            title="View details drawer"
                          >
                            <ChevronRight className="size-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Manual Order Modal */}
      <CreateOrderModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onOrderCreated={(newOrder) => {
          void loadOrders(true);
          openOrderDrawer(newOrder.id);
        }}
      />
    </div>
  );
}
