import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Expand,
  Flame,
  Layers,
  Minimize2,
  Package,
  RefreshCw,
  RotateCcw,
  Send,
  Timer,
  Truck,
  UtensilsCrossed,
  ExternalLink,
  MessageSquareQuote,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { khemApi, getErrorMessage, resetDemoData } from '../services/khemApi';
import type { Ingredient, OrderVerificationFix, RecipeWithIngredient, UUID } from '../types/database';
import { applyOrderFixesAndPrep, extractSuggestedFixes } from '../lib/agentActions';
import { OrderAutomationToggles } from '../components/orders/OrderAutomationToggles';
import {
  aggregateKitchenIngredients,
  formatMmSs,
  type OrderSlaSnapshot,
} from '../lib/kitchenSla';
import { OrderSourceBadge } from '../components/ui/StatusBadge';
import { useKitchenSla } from '../context/KitchenSlaContext';
import { useOrderDrawer } from '../context/OrderDrawerContext';
import { useDataMode } from '../context/DataModeContext';
import { useToast } from '../components/ui/Toast';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

type AggregatorScope = 'cooking' | 'cooking_and_confirmed' | 'all_kitchen';

function formatQty(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return Number(n.toFixed(2)).toString();
}

export function KitchenPage() {
  const { mode } = useDataMode();
  const {
    queue,
    overdueCount,
    dueSoonCount,
    preparingCount,
    nowMs,
    loading: slaLoading,
    refreshQueue,
    extendOrderPrep,
  } = useKitchenSla();
  const { openOrder } = useOrderDrawer();
  const toast = useToast();

  // Recipes & ingredients for real-time batch Ingredient Aggregator Banner
  const [recipes, setRecipes] = useState<RecipeWithIngredient[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [loadingRecipes, setLoadingRecipes] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // KDS Controls
  const [isFullscreenMode, setIsFullscreenMode] = useState(false);
  const [aggScope, setAggScope] = useState<AggregatorScope>('cooking');
  const [busyTicketId, setBusyTicketId] = useState<UUID | null>(null);
  const [simulating, setSimulating] = useState(false);

  const loadKitchenCatalog = useCallback(async (silent = false) => {
    if (!silent) setLoadingRecipes(true);
    try {
      const [recList, ingList] = await Promise.all([
        khemApi.listRecipes(),
        khemApi.listIngredients(),
      ]);
      setRecipes(recList);
      setIngredients(ingList);
    } catch {
      /* non-fatal */
    } finally {
      setLoadingRecipes(false);
    }
  }, []);

  useEffect(() => {
    void loadKitchenCatalog(false);
  }, [loadKitchenCatalog, mode]);

  useRealtimeSync(['recipes', 'ingredients', 'menu_items'], () => {
    void loadKitchenCatalog(true);
  });

  // Escape exits fullscreen KDS mode cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreenMode) {
        setIsFullscreenMode(false);
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        }
      }
    };
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreenMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [isFullscreenMode]);

  const toggleFullscreen = () => {
    if (!isFullscreenMode) {
      setIsFullscreenMode(true);
      if (document.documentElement.requestFullscreen) {
        void document.documentElement.requestFullscreen().catch(() => {});
      }
    } else {
      setIsFullscreenMode(false);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshQueue(), loadKitchenCatalog(true)]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSimulateOrder = async () => {
    setSimulating(true);
    try {
      const created = await khemApi.simulateIncomingOrder();
      toast.success(`Incoming Ticket #${created.order_number}`, 'New Telegram order added to Pending column.');
      await refreshQueue();
    } catch (err) {
      toast.error('Simulation failed', getErrorMessage(err));
    } finally {
      setSimulating(false);
    }
  };

  /* ---------------- 1-Tap KDS Bump Actions ---------------- */

  const handleConfirm = async (snap: OrderSlaSnapshot) => {
    setBusyTicketId(snap.order.id);
    try {
      await khemApi.confirmOrder(snap.order.id);
      toast.success(`Ticket #${snap.order.order_number} Confirmed`, 'Moved to Confirmed kitchen queue.');
      await refreshQueue();
    } catch (err) {
      toast.error('Could not confirm ticket', getErrorMessage(err));
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleApplyFixesAndPrep = async (snap: OrderSlaSnapshot, fixes: OrderVerificationFix[]) => {
    setBusyTicketId(snap.order.id);
    try {
      const res = await applyOrderFixesAndPrep(snap.order.id, fixes);
      toast.success(
        `Ticket #${res.orderNumber} Fixed & Confirmed`,
        `Applied ${res.appliedCount} AI fix${res.appliedCount === 1 ? '' : 'es'} and moved to Confirmed queue.`,
      );
      await Promise.all([refreshQueue(), loadKitchenCatalog(true)]);
    } catch (err) {
      toast.error('Could not apply AI fixes', getErrorMessage(err));
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleStartCooking = async (snap: OrderSlaSnapshot) => {
    setBusyTicketId(snap.order.id);
    try {
      await khemApi.prepareOrder(snap.order.id);
      toast.success(
        `Ticket #${snap.order.order_number} Firing on Grill!`,
        `Recipe stock deducted · ${snap.estimate.expectedPrepMinutes}m prep SLA timer started.`,
      );
      await Promise.all([refreshQueue(), loadKitchenCatalog(true)]);
    } catch (err) {
      toast.error('Cannot Start Cooking (Stock / Recipe)', getErrorMessage(err));
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleBumpReady = async (snap: OrderSlaSnapshot) => {
    setBusyTicketId(snap.order.id);
    try {
      await khemApi.updateOrderStatus(snap.order.id, 'ready');
      toast.success(`Ticket #${snap.order.order_number} Ready!`, 'Bumped to Ready for Pickup / Dispatch.');
      await refreshQueue();
    } catch (err) {
      toast.error('Could not bump ticket to Ready', getErrorMessage(err));
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleDispatchOrComplete = async (snap: OrderSlaSnapshot, target: 'out_for_delivery' | 'delivered') => {
    setBusyTicketId(snap.order.id);
    try {
      await khemApi.updateOrderStatus(snap.order.id, target);
      if (target === 'out_for_delivery') {
        const notify = await khemApi.notifyCustomerDispatch(snap.order.id);
        const customerName = snap.order.customer?.full_name || 'Customer';
        if (notify.notified) {
          toast.success(
            `Order #${snap.order.order_number} Out for Delivery`,
            `Rider dispatched · Telegram notification sent to ${customerName}.`,
          );
        } else if (notify.reason === 'walk_in_order' || notify.reason === 'no_telegram_chat') {
          toast.success(
            `Order #${snap.order.order_number} Out for Delivery`,
            'Handed off to courier (no Telegram chat linked).',
          );
        } else if (notify.reason === 'already_notified') {
          toast.success(
            `Order #${snap.order.order_number} Out for Delivery`,
            `${customerName} was already notified on Telegram.`,
          );
        } else {
          toast.warning(
            `Order #${snap.order.order_number} Out for Delivery`,
            `Rider dispatched, but Telegram alert could not be delivered (${notify.reason.replace(/_/g, ' ')}).`,
          );
        }
      } else {
        toast.success(
          `Order #${snap.order.order_number} Completed!`,
          'Cleared from Kitchen Display Board.',
        );
      }
      await refreshQueue();
    } catch (err) {
      toast.error('Failed to update ticket', getErrorMessage(err));
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleExtendPrep = async (snap: OrderSlaSnapshot) => {
    setBusyTicketId(snap.order.id);
    try {
      await extendOrderPrep(snap.order.id, 5);
    } catch (err) {
      toast.error('Could not add +5m buffer', getErrorMessage(err));
    } finally {
      setBusyTicketId(null);
    }
  };

  /* ---------------- Split Active Queue Into 4 KDS Columns ---------------- */

  const columns = useMemo(() => {
    const pending = queue.filter((s) => s.order.status === 'pending');
    const confirmed = queue.filter((s) => s.order.status === 'confirmed');
    const preparing = queue.filter((s) => s.order.status === 'preparing');
    const ready = queue.filter((s) => s.order.status === 'ready');
    return { pending, confirmed, preparing, ready };
  }, [queue]);

  /* ---------------- Live Batch Ingredient & Dish Aggregator ---------------- */

  const aggregatorSnapshots = useMemo(() => {
    if (aggScope === 'cooking') return columns.preparing;
    if (aggScope === 'cooking_and_confirmed') return [...columns.preparing, ...columns.confirmed];
    return [...columns.preparing, ...columns.confirmed, ...columns.pending];
  }, [aggScope, columns]);

  const batchLoad = useMemo(
    () => aggregateKitchenIngredients(aggregatorSnapshots, recipes, ingredients),
    [aggregatorSnapshots, recipes, ingredients],
  );

  const liveClockStr = useMemo(
    () =>
      new Date(nowMs).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    [nowMs],
  );

  const totalKdsTickets =
    columns.pending.length + columns.confirmed.length + columns.preparing.length + columns.ready.length;

  const handleResetDemoTickets = async () => {
    resetDemoData();
    await Promise.all([refreshQueue(), loadKitchenCatalog(true)]);
    toast.success('Demo kitchen rush restored', 'Active Pending, Confirmed, Cooking, and Ready tickets loaded.');
  };

  const kdsBoardContent = (
    <div
      className={
        isFullscreenMode
          ? 'fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-slate-950 p-4 sm:p-6 space-y-4 animate-fade-in'
          : 'space-y-5'
      }
    >
      {/* =================================================================== */}
      {/* TOP KDS COMMAND BAR                                                 */}
      {/* =================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 px-4 py-3.5 shadow-lg">
        <div className="flex flex-wrap items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/30">
            <Flame className="size-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-100">
                Kitchen Display System (KDS)
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  mode === 'live'
                    ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/12 text-amber-300'
                }`}
              >
                <span
                  className={`size-1.5 rounded-full animate-pulse ${
                    mode === 'live' ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                {mode === 'live' ? 'Live DB' : 'Demo Mode'}
              </span>
              {overdueCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-300 animate-pulse">
                  <AlertTriangle className="size-3 text-rose-400" />
                  {overdueCount} Overdue
                </span>
              )}
              {dueSoonCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                  <Timer className="size-3" />
                  {dueSoonCount} Due Soon
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              {totalKdsTickets} active ticket{totalKdsTickets === 1 ? '' : 's'} · {preparingCount} cooking on line · Real-time SLA timers & 1-tap bump board
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* AI Automation Controls: Auto-Confirm & Auto-Prep (>95%) */}
          <OrderAutomationToggles compact />

          {/* Live Kitchen Wall Clock */}
          <div className="hidden sm:flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs font-bold text-slate-200 tabular-nums">
            <Clock className="size-3.5 text-brand-400" />
            <span>{liveClockStr}</span>
          </div>

          {mode === 'demo' && totalKdsTickets === 0 && (
            <button
              type="button"
              onClick={handleResetDemoTickets}
              className="btn-secondary px-3 py-2 text-xs font-semibold text-amber-300 border-amber-500/30 hover:border-amber-400/60"
              title="Reload sample Demo kitchen tickets across all 4 columns"
            >
              <RotateCcw className="size-3.5" />
              <span>Load Demo Rush</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSimulateOrder}
            disabled={simulating}
            className="btn-secondary px-3 py-2 text-xs font-semibold"
            title="Inject a test Telegram order straight onto the KDS board"
          >
            <Send className={`size-3.5 text-brand-400 ${simulating ? 'animate-pulse' : ''}`} />
            <span>{simulating ? 'Sending...' : 'Test Order'}</span>
          </button>

          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={refreshing}
            className="btn-secondary p-2"
            title="Sync tickets & recipes"
          >
            <RefreshCw className={`size-4 ${refreshing ? 'animate-spin text-brand-400' : ''}`} />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              isFullscreenMode
                ? 'bg-rose-500/15 border border-rose-500/35 text-rose-300 hover:bg-rose-500/25'
                : 'btn-primary'
            }`}
            title={isFullscreenMode ? 'Exit tablet fullscreen mode (Esc)' : 'Expand into distraction-free tablet KDS'}
          >
            {isFullscreenMode ? <Minimize2 className="size-3.5" /> : <Expand className="size-3.5" />}
            <span>{isFullscreenMode ? 'Exit Fullscreen' : 'Tablet Fullscreen'}</span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* BATCH INGREDIENT & DISH AGGREGATOR BANNER                           */}
      {/* =================================================================== */}
      <div className="rounded-2xl border border-brand-500/25 bg-gradient-to-r from-slate-900 via-slate-900/95 to-brand-950/25 p-4 space-y-3 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/25">
              <Layers className="size-4" />
            </span>
            <div>
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-100">
                Grill & Prep Station Batch Aggregator
              </h2>
              <p className="text-[11px] text-slate-400">
                Live totals calculated from active tickets × recipe BOM so chefs cook batches efficiently
              </p>
            </div>
          </div>

          {/* Scope Selector */}
          <div className="flex items-center rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-[11px] font-semibold">
            {(
              [
                { id: 'cooking', label: `Cooking Now (${columns.preparing.length})` },
                { id: 'cooking_and_confirmed', label: `Cooking + Queue (${columns.preparing.length + columns.confirmed.length})` },
                { id: 'all_kitchen', label: `All Active (${columns.preparing.length + columns.confirmed.length + columns.pending.length})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAggScope(opt.id)}
                className={`rounded-lg px-2.5 py-1 transition ${
                  aggScope === opt.id
                    ? 'keep-white bg-brand-500 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {loadingRecipes && slaLoading ? (
          <div className="h-10 rounded-xl bg-slate-800/50 animate-pulse" />
        ) : batchLoad.ticketCount === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 px-3.5 py-2.5 text-xs text-slate-400">
            No tickets in this scope right now. Switch to <strong className="text-slate-200">Cooking + Queue</strong> or start cooking a Confirmed ticket to see batch totals.
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Row 1: Raw Ingredients Batch Totals (from recipes!) */}
            {batchLoad.ingredients.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-amber-400 mr-1">
                  <Package className="size-3.5" /> Ingredients:
                </span>
                {batchLoad.ingredients.map((ing) => (
                  <div
                    key={ing.ingredientId}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold ${
                      ing.isLowStock
                        ? 'border-rose-500/40 bg-rose-500/12 text-rose-200'
                        : 'border-slate-700/80 bg-slate-950/80 text-slate-100'
                    }`}
                    title={`Stock on hand: ${formatQty(ing.currentStock)} ${ing.unit} · Across ${ing.ticketCount} ticket(s)`}
                  >
                    <span className="font-mono font-extrabold text-brand-400">
                      {formatQty(ing.totalRequired)}
                      {ing.unit === 'pcs' ? '×' : ` ${ing.unit}`}
                    </span>
                    <span>{ing.name}</span>
                    {ing.isLowStock && (
                      <span className="rounded bg-rose-500/25 px-1 py-0.2 text-[9px] font-bold uppercase text-rose-300">
                        Low
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Row 2: Dishes Batch Totals */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-sky-400 mr-1">
                <UtensilsCrossed className="size-3.5" /> Dishes ({batchLoad.totalDishesQty}):
              </span>
              {batchLoad.dishes.map((dish) => (
                <div
                  key={dish.menuItemId}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-100"
                >
                  <span className="font-mono font-extrabold text-sky-300">{dish.quantity}×</span>
                  <span>{dish.name}</span>
                  <span className="font-mono text-[10px] text-sky-300/70">({dish.prepMinutes}m)</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* 4-COLUMN KANBAN TICKET BOARD                                        */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4 flex-1 items-start">
        <KdsColumn
          title="New / Pending"
          subtitle="Verify & confirm incoming"
          count={columns.pending.length}
          accent="amber"
          emptyText="No pending orders awaiting confirmation."
          snapshots={columns.pending}
          busyTicketId={busyTicketId}
          onInspect={(id) => openOrder(id)}
          renderAction={(snap, isBusy) => {
            const fixes = extractSuggestedFixes(snap.order.ai_verification_notes);
            return (
              <div className="space-y-2">
                {fixes.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.08] p-2 space-y-1.5">
                    <div className="flex flex-wrap gap-1">
                      {fixes.map((fix, idx) => (
                        <span
                          key={`${fix.fix_type}-${idx}`}
                          className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-200"
                        >
                          <Zap className="size-2.5 text-amber-400 shrink-0" />
                          <span>{fix.label}</span>
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleApplyFixesAndPrep(snap, fixes)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-extrabold text-slate-950 shadow-sm shadow-amber-500/20 transition hover:bg-amber-400 active:scale-[0.98] disabled:opacity-50"
                      title={fixes.map((f) => f.label).join(' · ')}
                    >
                      <Check className="size-3.5 stroke-[2.5] shrink-0" />
                      <span>
                        {isBusy
                          ? 'Fixing & Confirming...'
                          : `1-Click Apply ${fixes.length} Fix${fixes.length === 1 ? '' : 'es'} & Confirm`}
                      </span>
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleConfirm(snap)}
                  className={
                    fixes.length > 0
                      ? 'flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-amber-500/40 hover:text-amber-300 active:scale-[0.98] disabled:opacity-50'
                      : 'flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-extrabold text-slate-950 shadow-md shadow-amber-500/20 transition hover:bg-amber-400 active:scale-[0.98] disabled:opacity-50'
                  }
                >
                  <Check className="size-4 stroke-[2.5]" />
                  <span>{isBusy ? 'Confirming...' : fixes.length > 0 ? 'Confirm As-Is' : 'Confirm Order'}</span>
                </button>
              </div>
            );
          }}
        />

        <KdsColumn
          title="Confirmed"
          subtitle="Queued to fire on line"
          count={columns.confirmed.length}
          accent="sky"
          emptyText="No confirmed orders waiting to start."
          snapshots={columns.confirmed}
          busyTicketId={busyTicketId}
          onInspect={(id) => openOrder(id)}
          renderAction={(snap, isBusy) => (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleStartCooking(snap)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-3 text-sm font-extrabold text-slate-950 shadow-md shadow-sky-500/20 transition hover:bg-sky-400 active:scale-[0.98] disabled:opacity-50"
            >
              <ChefHat className="size-4.5" />
              <span>{isBusy ? 'Deducting Stock...' : 'Start Cooking'}</span>
            </button>
          )}
        />

        <KdsColumn
          title="Preparing (Cooking)"
          subtitle="Live prep SLA countdown"
          count={columns.preparing.length}
          accent="violet"
          emptyText="Kitchen line is clear — nothing cooking right now."
          snapshots={columns.preparing}
          busyTicketId={busyTicketId}
          onInspect={(id) => openOrder(id)}
          renderAction={(snap, isBusy) => (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleExtendPrep(snap)}
                className="shrink-0 rounded-xl border border-slate-700 bg-slate-900 px-3 py-3 text-xs font-bold text-slate-200 transition hover:border-amber-500/50 hover:text-amber-300 active:scale-[0.98] disabled:opacity-50"
                title="Add +5 min rush-hour prep buffer"
              >
                +5m
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleBumpReady(snap)}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-extrabold text-slate-950 shadow-md shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-50"
              >
                <CheckCircle2 className="size-4.5 stroke-[2.5]" />
                <span>{isBusy ? 'Bumping...' : 'Bump to Ready'}</span>
              </button>
            </div>
          )}
        />

        <KdsColumn
          title="Ready for Pickup"
          subtitle="Pass & courier handoff"
          count={columns.ready.length}
          accent="emerald"
          emptyText="No completed orders waiting at the pass."
          snapshots={columns.ready}
          busyTicketId={busyTicketId}
          onInspect={(id) => openOrder(id)}
          renderAction={(snap, isBusy) =>
            snap.order.source === 'walk_in' ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleDispatchOrComplete(snap, 'delivered')}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 py-3 text-sm font-extrabold text-white shadow-md shadow-brand-500/20 transition hover:bg-brand-400 active:scale-[0.98] disabled:opacity-50"
              >
                <CheckCircle2 className="size-4.5" />
                <span>{isBusy ? 'Completing...' : 'Handed to Walk-in'}</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleDispatchOrComplete(snap, 'out_for_delivery')}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-500 px-3 py-3 text-xs font-extrabold text-slate-950 transition hover:bg-teal-400 active:scale-[0.98] disabled:opacity-50"
                >
                  <Truck className="size-4" />
                  <span>{isBusy ? '...' : 'Dispatch Rider'}</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleDispatchOrComplete(snap, 'delivered')}
                  className="shrink-0 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3 py-3 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/25 active:scale-[0.98] disabled:opacity-50"
                  title="Mark order as Delivered immediately"
                >
                  Done
                </button>
              </div>
            )
          }
        />
      </div>
    </div>
  );

  if (isFullscreenMode && typeof document !== 'undefined') {
    return createPortal(kdsBoardContent, document.body);
  }

  return kdsBoardContent;
}

/* ================================================================== */
/* KDS Column & Touch-Friendly Ticket Card                             */
/* ================================================================== */

const COLUMN_ACCENTS = {
  amber: {
    header: 'border-amber-500/30 bg-amber-500/10',
    dot: 'bg-amber-400',
    badge: 'bg-amber-500/20 text-amber-300 border-amber-500/35',
  },
  sky: {
    header: 'border-sky-500/30 bg-sky-500/10',
    dot: 'bg-sky-400',
    badge: 'bg-sky-500/20 text-sky-300 border-sky-500/35',
  },
  violet: {
    header: 'border-violet-500/30 bg-violet-500/10',
    dot: 'bg-violet-400',
    badge: 'bg-violet-500/20 text-violet-300 border-violet-500/35',
  },
  emerald: {
    header: 'border-emerald-500/30 bg-emerald-500/10',
    dot: 'bg-emerald-400',
    badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
  },
} as const;

interface KdsColumnProps {
  title: string;
  subtitle: string;
  count: number;
  accent: keyof typeof COLUMN_ACCENTS;
  emptyText: string;
  snapshots: OrderSlaSnapshot[];
  busyTicketId: UUID | null;
  onInspect: (orderId: UUID) => void;
  renderAction: (snap: OrderSlaSnapshot, isBusy: boolean) => React.ReactNode;
}

function KdsColumn({
  title,
  subtitle,
  count,
  accent,
  emptyText,
  snapshots,
  busyTicketId,
  onInspect,
  renderAction,
}: KdsColumnProps) {
  const style = COLUMN_ACCENTS[accent];

  return (
    <section className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/75 overflow-hidden shadow-lg">
      {/* Column Header */}
      <header className={`flex items-center justify-between border-b px-4 py-3 ${style.header}`}>
        <div className="flex items-center gap-2.5">
          <span className={`size-2.5 rounded-full ${style.dot}`} />
          <div>
            <h3 className="text-sm font-extrabold tracking-tight text-slate-100">{title}</h3>
            <p className="text-[11px] text-slate-400">{subtitle}</p>
          </div>
        </div>
        <span
          className={`min-w-[28px] rounded-xl border px-2 py-0.5 text-center font-mono text-xs font-extrabold tabular-nums ${style.badge}`}
        >
          {count}
        </span>
      </header>

      {/* Tickets List */}
      <div className="space-y-3 p-3 min-h-[260px]">
        {snapshots.length === 0 ? (
          <div className="flex h-44 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 text-center">
            <p className="text-xs font-medium text-slate-500">{emptyText}</p>
          </div>
        ) : (
          snapshots.map((snap) => {
            const ord = snap.order;
            const isBusy = busyTicketId === ord.id;
            const isOverdue = snap.urgency === 'overdue';
            const isDueSoon = snap.urgency === 'due_soon';
            const custName = ord.customer?.full_name ?? 'Walk-in Guest';

            return (
              <article
                key={ord.id}
                className={`rounded-2xl border overflow-hidden transition-all ${
                  isOverdue
                    ? 'border-rose-500/60 bg-slate-950 shadow-lg shadow-rose-500/15'
                    : isDueSoon
                      ? 'border-amber-500/50 bg-slate-950 shadow-md shadow-amber-500/10'
                      : 'border-slate-800 bg-slate-950/90'
                }`}
              >
                {/* Ticket SLA Top Strip (Count-Up + Target ETA) */}
                <button
                  type="button"
                  onClick={() => onInspect(ord.id)}
                  className={`flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left border-b transition ${
                    isOverdue
                      ? 'border-rose-500/35 bg-rose-500/15 hover:bg-rose-500/20'
                      : isDueSoon
                        ? 'border-amber-500/30 bg-amber-500/12 hover:bg-amber-500/18'
                        : 'border-slate-800/80 bg-slate-900/90 hover:bg-slate-800/80'
                  }`}
                  title="Tap to open full Order Details Drawer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {snap.queuePosition !== null && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-300">
                          Q#{snap.queuePosition}
                        </span>
                      )}
                      <span className="font-mono text-base font-extrabold text-white">
                        #{ord.order_number}
                      </span>
                      <ExternalLink className="size-3 text-slate-500" />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-300 max-w-[115px]">
                        {custName}
                      </span>
                      <OrderSourceBadge source={ord.source} />
                      {ord.ai_confidence_score !== null && ord.ai_confidence_score !== undefined && (() => {
                        const s = Math.round(Number(ord.ai_confidence_score));
                        const hasWarn = Array.isArray(ord.ai_verification_notes) && ord.ai_verification_notes.some((n) => n.type !== 'verified');
                        return (
                          <span
                            className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ring-1 ${
                              s > 95 && !hasWarn
                                ? 'bg-emerald-500/15 text-emerald-400 ring-emerald-500/30'
                                : s >= 80 && !hasWarn
                                  ? 'bg-sky-500/15 text-sky-400 ring-sky-500/30'
                                  : 'bg-rose-500/15 text-rose-400 ring-rose-500/35'
                            }`}
                            title={`AI Order Verification Confidence: ${s}%`}
                          >
                            {s > 95 && !hasWarn ? <ShieldCheck className="size-2.5" /> : <AlertTriangle className="size-2.5" />}
                            {s}%
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Live Count-Up Timer & SLA Status */}
                  <div className="text-right shrink-0">
                    <div
                      className={`inline-flex items-center gap-1 font-mono text-base font-extrabold tabular-nums ${
                        isOverdue
                          ? 'text-rose-400 animate-pulse'
                          : isDueSoon
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                      }`}
                    >
                      {isOverdue ? <AlertTriangle className="size-3.5" /> : <Timer className="size-3.5" />}
                      <span>{formatMmSs(snap.elapsedSec)}</span>
                    </div>
                    <p
                      className={`text-[10px] font-bold uppercase tracking-wide ${
                        isOverdue ? 'text-rose-300' : isDueSoon ? 'text-amber-300' : 'text-slate-400'
                      }`}
                    >
                      {isOverdue
                        ? `+${snap.overdueMinutes}m OVERDUE`
                        : ord.status === 'preparing'
                          ? `Target ${snap.estimate.expectedPrepMinutes}m`
                          : `Est ${snap.estimate.expectedPrepMinutes}m prep`}
                    </p>
                  </div>
                </button>

                {/* Thin Progress Bar */}
                <div className="h-1 w-full bg-slate-900">
                  <div
                    className={`h-full transition-all duration-500 ${
                      isOverdue ? 'bg-rose-500' : isDueSoon ? 'bg-amber-400' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.max(4, snap.progressPct)}%` }}
                  />
                </div>

                {/* Dish Line Items (High-Contrast Kitchen Readability) */}
                <div className="p-3.5 space-y-2.5">
                  <ul className="space-y-2">
                    {(ord.items ?? []).map((item) => {
                      const prepMin = item.menu_item?.prep_time_minutes ?? 12;
                      const isBottleneck =
                        snap.estimate.bottleneckMinutes > 0 && prepMin === snap.estimate.bottleneckMinutes;
                      return (
                        <li key={item.id} className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="mt-0.5 grid min-w-[26px] place-items-center rounded-lg bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-extrabold text-white">
                                {item.quantity}×
                              </span>
                              <span className="text-[13.5px] font-bold leading-snug text-slate-100">
                                {item.menu_item?.name ?? 'Menu Item'}
                              </span>
                            </div>
                            <span
                              className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                isBottleneck
                                  ? 'bg-amber-500/15 text-amber-300'
                                  : 'bg-slate-900 text-slate-500'
                              }`}
                            >
                              {isBottleneck && <Flame className="size-2.5 text-amber-400" />}
                              {prepMin}m
                            </span>
                          </div>

                          {item.notes && (
                            <p className="ml-8 rounded-lg border border-amber-500/30 bg-amber-500/12 px-2 py-1 text-[11.5px] font-bold text-amber-200">
                              ★ {item.notes}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  {/* Order-level Kitchen Notes */}
                  {ord.customer_notes && (
                    <div className="rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-2 text-[11.5px] text-slate-300">
                      <span className="font-bold text-amber-400">Note: </span>
                      <span className="italic">{ord.customer_notes}</span>
                    </div>
                  )}

                  {/* Raw Telegram snippet on Pending tickets so kitchen/admin can verify before confirming */}
                  {ord.status === 'pending' && ord.telegram_raw_message && (
                    <div className="flex items-start gap-1.5 rounded-xl border border-sky-500/20 bg-sky-500/[0.06] px-2.5 py-2 text-[11px] text-sky-200/90">
                      <MessageSquareQuote className="size-3.5 shrink-0 mt-0.5 text-sky-400" />
                      <p className="line-clamp-2 italic">“{ord.telegram_raw_message}”</p>
                    </div>
                  )}

                  {/* Big 1-Tap Action Button */}
                  <div className="pt-1">{renderAction(snap, isBusy)}</div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
