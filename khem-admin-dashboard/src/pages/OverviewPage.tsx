import { useState, useCallback, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  CheckCheck,
  ChefHat,
  Clock3,
  PackageCheck,
  Plus,
  ReceiptText,
  RefreshCw,
  Send,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useApiQuery } from '../hooks/useApiQuery';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { khemApi, getErrorMessage } from '../services/khemApi';
import { formatCurrency, formatNumber, formatRelativeTime, initials } from '../lib/format';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { OrderStatusBadge, StockStatusBadge, OrderSourceBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';
import { useAuth } from '../context/AuthContext';
import { useDataMode } from '../context/DataModeContext';
import { useOrderDrawer } from '../context/OrderDrawerContext';
import { DailySalesGoalCard } from '../components/overview/DailySalesGoalCard';
import { ACTIVE_ORDER_STATUSES, type DailySalesGoalsConfig, type OrderWithCustomer, type UUID } from '../types/database';

function getStartOfLocalTodayMs(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function OverviewPage() {
  const toast = useToast();
  const { admin } = useAuth();
  const { mode } = useDataMode();
  const { openOrder } = useOrderDrawer();
  const todayStartIso = useMemo(() => new Date(getStartOfLocalTodayMs()).toISOString(), []);
  const stats = useApiQuery(() => khemApi.getDashboardStats());
  const orders = useApiQuery(() => khemApi.listOrders({ status: [...ACTIVE_ORDER_STATUSES], limit: 7 }));
  const todayOrdersQuery = useApiQuery(() => khemApi.listOrders({ since: todayStartIso, limit: 250 }));
  const botSettingsQuery = useApiQuery(() => khemApi.getBotSettings());
  const stock = useApiQuery(() => khemApi.getInventoryStatus(['out_of_stock', 'low_stock']));
  const allStock = useApiQuery(() => khemApi.getInventoryStatus());
  const menuItems = useApiQuery(() => khemApi.listMenuItems());

  const [simulating, setSimulating] = useState(false);
  const [chartMetric, setChartMetric] = useState<'revenue' | 'orders'>('orders');
  const [rightPanelTab, setRightPanelTab] = useState<'stock' | 'menu'>('stock');

  const [formattedToday] = useState(() =>
    new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  );

  const statsRefetch = stats.refetch;
  const ordersRefetch = orders.refetch;
  const todayOrdersRefetch = todayOrdersQuery.refetch;
  const botSettingsRefetch = botSettingsQuery.refetch;
  const stockRefetch = stock.refetch;
  const allStockRefetch = allStock.refetch;
  const menuRefetch = menuItems.refetch;

  const refreshAll = useCallback(
    () =>
      Promise.all([
        statsRefetch(),
        ordersRefetch(),
        todayOrdersRefetch(),
        botSettingsRefetch(),
        stockRefetch(),
        allStockRefetch(),
        menuRefetch(),
      ]),
    [statsRefetch, ordersRefetch, todayOrdersRefetch, botSettingsRefetch, stockRefetch, allStockRefetch, menuRefetch],
  );
  const anyRefreshing = stats.refreshing || orders.refreshing || stock.refreshing;

  /* Auto-refresh whenever ANY operational table changes in Supabase */
  useRealtimeSync(
    ['orders', 'order_items', 'ingredients', 'inventory_status', 'inventory_movements', 'menu_items', 'bot_settings'],
    () => {
      void refreshAll();
    },
  );

  const handleSaveDailySalesGoal = useCallback(
    async (nextConfig: DailySalesGoalsConfig, todayGoal: number) => {
      try {
        await khemApi.updateBotSettings({ daily_sales_goals: nextConfig });
        await botSettingsRefetch();
        toast.success('Daily Sales Goal Updated', `Today's target is now ${formatCurrency(todayGoal)}.`);
      } catch (err) {
        toast.warning(
          'Saved Locally',
          `Goal set to ${formatCurrency(todayGoal)} in this browser (${getErrorMessage(err)}).`,
        );
      }
    },
    [botSettingsRefetch, toast],
  );

  const handleSimulateTelegram = async () => {
    setSimulating(true);
    try {
      const created = await khemApi.simulateIncomingOrder();
      toast.success(
        `Telegram Order #${created.order_number} Injected!`,
        'Received order from Telegram AI Bot assistant with items.',
      );
      await refreshAll();
    } catch (err) {
      toast.error('Simulation failed', getErrorMessage(err));
    } finally {
      setSimulating(false);
    }
  };

  const openDrawer = (id: UUID) => {
    openOrder(id);
  };

  /* Strictly TODAY's orders (local calendar day) so daily analytics never get crammed over time */
  const todayOrdersOnly = useMemo(() => {
    const startMs = getStartOfLocalTodayMs();
    return (todayOrdersQuery.data ?? []).filter((o) => {
      const ms = new Date(o.created_at).getTime();
      return Number.isFinite(ms) && ms >= startMs;
    });
  }, [todayOrdersQuery.data]);

  /* Compute 100% REAL Order Pipeline Breakdown — TODAY ONLY (excludes cancelled money) */
  const pipelineBreakdown = useMemo(() => {
    const list = todayOrdersOnly;
    const nonCancelled = list.filter((o) => o.status !== 'cancelled');
    const cancelledCount = list.length - nonCancelled.length;

    const groups = [
      {
        key: 'pending',
        label: 'Pending',
        sub: 'Needs confirm',
        statuses: ['pending'],
        fillCls: 'bg-amber-400',
        textCls: 'text-slate-950',
      },
      {
        key: 'kitchen',
        label: 'In Kitchen',
        sub: 'Conf. & prep',
        statuses: ['confirmed', 'preparing'],
        fillCls: 'bg-sky-500',
        textCls: 'text-white',
      },
      {
        key: 'dispatch',
        label: 'Dispatch',
        sub: 'Ready / on way',
        statuses: ['ready', 'out_for_delivery'],
        fillCls: 'bg-brand-400',
        textCls: 'text-slate-950',
      },
      {
        key: 'delivered',
        label: 'Delivered',
        sub: 'Completed',
        statuses: ['delivered'],
        fillCls: 'bg-brand-500',
        textCls: 'text-white',
      },
    ];

    const totalCount = nonCancelled.length;
    const totalRevenue = nonCancelled.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

    const stages = groups.map((g) => {
      const matched = nonCancelled.filter((o) => g.statuses.includes(o.status));
      const count = matched.length;
      const revenue = matched.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
      const pct =
        chartMetric === 'orders'
          ? totalCount > 0
            ? Math.round((count / totalCount) * 100)
            : 0
          : totalRevenue > 0
            ? Math.round((revenue / totalRevenue) * 100)
            : 0;
      return { ...g, count, revenue, pct };
    });

    const deliveredCount = stages.find((s) => s.key === 'delivered')?.count ?? 0;
    const fulfillmentRate = totalCount > 0 ? Math.round((deliveredCount / totalCount) * 100) : 0;

    return { stages, totalCount, totalRevenue, cancelledCount, fulfillmentRate };
  }, [todayOrdersOnly, chartMetric]);

  /* Compute 100% Real Channel Breakdown — TODAY ONLY (excludes cancelled orders) */
  const channelBreakdown = useMemo(() => {
    const list = todayOrdersOnly.filter((o) => o.status !== 'cancelled');
    const total = list.length;
    const telegramCount = list.filter((o) => o.source === 'telegram').length;
    const adminCount = list.filter((o) => o.source === 'admin').length;
    const otherCount = list.filter((o) => o.source !== 'telegram' && o.source !== 'admin').length;

    return {
      total,
      channels: [
        {
          label: 'Telegram AI Bot',
          count: telegramCount,
          pct: total > 0 ? Math.round((telegramCount / total) * 100) : 0,
          barCls: 'bg-brand-500',
          dotCls: 'text-brand-400',
        },
        {
          label: 'Admin Dashboard',
          count: adminCount,
          pct: total > 0 ? Math.round((adminCount / total) * 100) : 0,
          barCls: 'bg-sky-500',
          dotCls: 'text-sky-400',
        },
        {
          label: 'Phone & Walk-In',
          count: otherCount,
          pct: total > 0 ? Math.round((otherCount / total) * 100) : 0,
          barCls: 'bg-amber-400',
          dotCls: 'text-amber-400',
        },
      ],
    };
  }, [todayOrdersOnly]);

  /* Compute 100% Real Stock Health Gauge % + 26-segment semi-circle geometry */
  const healthMetrics = useMemo(() => {
    const items = allStock.data ?? [];
    const total = items.length;
    const healthy = items.filter((i) => i.stock_status === 'in_stock').length;
    const low = items.filter((i) => i.stock_status === 'low_stock').length;
    const critical = items.filter((i) => i.stock_status === 'out_of_stock').length;
    const pct = total > 0 ? Math.round((healthy / total) * 100) : 0;
    const filledSegments =
      total === 0 || pct <= 0 ? 0 : Math.max(1, Math.min(26, Math.round((pct / 100) * 26)));
    return { total, healthy, low, critical, pct, filledSegments };
  }, [allStock.data]);

  const readinessSegments = useMemo(() => {
    const totalSegs = 26;
    const cx = 160;
    const cy = 152;
    const radius = 114;
    return Array.from({ length: totalSegs }, (_, idx) => {
      const angleDeg = 180 - (idx / (totalSegs - 1)) * 180;
      const rad = (angleDeg * Math.PI) / 180;
      const x = cx + radius * Math.cos(rad);
      const y = cy - radius * Math.sin(rad);
      return { idx, x, y, rotDeg: -angleDeg };
    });
  }, []);

  const firstName = (admin?.full_name ?? 'Admin').split(' ')[0];

  return (
    <div className="space-y-6">
      {/* =================================================================== */}
      {/* TOP HEADER & GREETING (Donezo + Mondays Inspired)                   */}
      {/* =================================================================== */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{formattedToday}</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-100">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Welcome back, <span className="font-semibold text-slate-200">{firstName}</span> — plan, prioritize, and run your smart kitchen with ease.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            id="overview-simulate-telegram-btn"
            onClick={handleSimulateTelegram}
            disabled={simulating}
            className="btn-primary px-4 py-2.5 text-xs"
            title="Simulate incoming order from Telegram"
          >
            <Plus className="size-4" />
            <span>{simulating ? 'Simulating Bot Order...' : 'Simulate Telegram Order'}</span>
          </button>

          <Link to="/orders" className="btn-secondary px-4 py-2.5 text-xs">
            <Send className="size-3.5 text-brand-400" />
            <span>Manage Orders</span>
          </Link>

          <button
            id="overview-refresh"
            onClick={refreshAll}
            className="btn-secondary px-3.5 py-2.5 text-xs"
            disabled={anyRefreshing}
          >
            <RefreshCw className={`size-3.5 ${anyRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* FinPoint-Inspired Operational Pulse & Health Score Strip */}
      {stats.data && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3 text-xs shadow-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-1.5 font-medium text-slate-300">
              <Sparkles className="size-3.5 text-brand-400" />
              <strong className="font-bold text-slate-100">Telegram AI</strong> Active
            </span>
            <span className="h-3.5 w-px bg-slate-800" />
            <span className="flex items-center gap-1.5 font-medium text-slate-300">
              <ReceiptText className="size-3.5 text-brand-400" />
              <strong className="font-mono font-bold text-slate-100 tabular-nums">{stats.data.ordersToday}</strong> Orders Today
            </span>
            <span className="h-3.5 w-px bg-slate-800" />
            <span className="flex items-center gap-1.5 font-medium text-slate-300">
              <BookOpen className="size-3.5 text-brand-400" />
              <strong className="font-mono font-bold text-slate-100 tabular-nums">
                {stats.data.availableMenuItems}/{stats.data.totalMenuItems}
              </strong>{' '}
              Dishes Live
            </span>
            <span className="h-3.5 w-px bg-slate-800" />
            <span className="flex items-center gap-1.5 font-medium text-slate-300">
              <ChefHat className="size-3.5 text-brand-400" />
              Avg. <strong className="font-mono font-bold text-slate-100 tabular-nums">{formatCurrency(stats.data.avgOrderValue)}</strong>
            </span>
          </div>

          {/* FinPoint Segmented Kitchen Health Score Ticks */}
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-0.5" aria-label={`Kitchen health score ${healthMetrics.pct}%`}>
              {Array.from({ length: 14 }, (_, i) => {
                const filled = (i + 1) / 14 <= healthMetrics.pct / 100;
                return (
                  <span
                    key={i}
                    className={`h-3.5 w-1 rounded-full transition-colors ${
                      filled ? 'bg-brand-400' : 'bg-slate-800'
                    }`}
                  />
                );
              })}
            </div>
            <span className="font-mono text-xs font-bold text-slate-100">{healthMetrics.pct}</span>
            <span className="text-[11px] font-medium text-slate-500">Health Score</span>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 4-COLUMN BENTO KPI STRIP (Donezo Hero Gradient + Shopeers Cards)    */}
      {/* =================================================================== */}
      {stats.loading ? (
        <LoadingSkeleton variant="cards" count={4} label="Loading key metrics" />
      ) : stats.error ? (
        <div className="card">
          <ErrorState title="Couldn’t load metrics" error={stats.error} onRetry={stats.refetch} compact />
        </div>
      ) : stats.data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* Card 1: Vibrant Mint-Emerald Hero Card */}
          <div className="hero-card-emerald keep-white animate-fade-up relative overflow-hidden p-5">
            <div className="pointer-events-none absolute -right-8 -bottom-8 size-32 rounded-full bg-white/15 blur-2xl" />
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-emerald-50">Total Revenue Today</p>
              <Link
                to="/orders"
                className="grid size-8 place-items-center rounded-xl bg-white/95 text-[var(--hero-icon-fg)] shadow-sm transition-transform hover:scale-105"
                title="View orders"
              >
                <ArrowUpRight className="size-4" />
              </Link>
            </div>
            <p className="mt-3 font-mono text-3xl font-extrabold tracking-tight text-white tabular-nums">
              {formatCurrency(stats.data.revenueToday)}
            </p>
            <div className="mt-3 flex items-center gap-2 text-xs text-emerald-50/90">
              {(() => {
                const pct = stats.data.revenueChangePct;
                const yest = stats.data.revenueYesterday;
                const isDown = pct !== null && pct < 0;
                const label =
                  pct !== null
                    ? `${pct > 0 ? '+' : ''}${pct}%`
                    : stats.data.revenueToday > 0
                      ? 'New today'
                      : '0%';
                return (
                  <span
                    className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums ${
                      isDown ? 'bg-rose-500/40' : 'bg-white/20'
                    }`}
                    title={`Today: ${formatCurrency(stats.data.revenueToday)} vs. Yesterday: ${formatCurrency(yest)}`}
                  >
                    {isDown ? <TrendingDown className="size-3" /> : <TrendingUp className="size-3" />}
                    {label}
                  </span>
                );
              })()}
              <span>
                Avg. <span className="font-mono font-semibold">{formatCurrency(stats.data.avgOrderValue)}</span> / order
              </span>
            </div>
          </div>

          {/* Card 2: Orders Today */}
          {(() => {
            const pct = stats.data.ordersChangePct;
            const yest = stats.data.ordersYesterday;
            const badge =
              pct !== null
                ? `${pct > 0 ? '+' : ''}${pct}% vs. yest.`
                : stats.data.ordersToday > 0
                  ? `+${stats.data.ordersToday} vs. 0 yest.`
                  : '0 vs. yest.';
            const tone: 'emerald' | 'rose' | 'sky' =
              pct !== null ? (pct < 0 ? 'rose' : 'emerald') : stats.data.ordersToday > 0 ? 'emerald' : 'sky';
            return (
              <BentoKpiCard
                label="Orders Today"
                value={formatNumber(stats.data.ordersToday)}
                badge={badge}
                badgeTone={tone}
                hint={`${stats.data.pendingOrders} awaiting · ${yest} yesterday`}
                to="/orders"
                delay={60}
              />
            );
          })()}

          {/* Card 3: Active Pipeline */}
          <BentoKpiCard
            label="Active Orders"
            value={formatNumber(stats.data.activeOrders)}
            badge="Live Kitchen"
            badgeTone="sky"
            hint="In the kitchen or out for delivery"
            to="/orders"
            delay={120}
          />

          {/* Card 4: Stock Alerts */}
          <BentoKpiCard
            label="Stock Alerts"
            value={formatNumber(stats.data.lowStockCount + stats.data.outOfStockCount)}
            badge={stats.data.outOfStockCount > 0 ? `${stats.data.outOfStockCount} Critical` : 'Monitored'}
            badgeTone={stats.data.outOfStockCount > 0 ? 'rose' : stats.data.lowStockCount > 0 ? 'amber' : 'emerald'}
            hint={`${stats.data.outOfStockCount} out of stock · ${stats.data.lowStockCount} low`}
            to="/inventory"
            delay={180}
          />
        </div>
      ) : null}

      {/* =================================================================== */}
      {/* MIDDLE ANALYTICS BENTO ROW (Donezo Bar Chart + Shopeers + Gauge)    */}
      {/* =================================================================== */}
      {/* =================================================================== */}
      {/* BENTO ANALYTICS ROW 1: DAILY SALES GOAL + STOCK READINESS           */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Daily Sales Goal Card (7 cols) — Theme-Adaptive Segmented Arc Gauge */}
        <div className="lg:col-span-7">
          {stats.data ? (
            <DailySalesGoalCard
              stats={stats.data}
              goalsConfig={botSettingsQuery.data?.daily_sales_goals}
              onSaveGoal={handleSaveDailySalesGoal}
            />
          ) : (
            <div className="card h-full p-6">
              <LoadingSkeleton variant="cards" count={2} label="Loading daily sales goal" />
            </div>
          )}
        </div>

        {/* Stock Readiness Segmented Semi-Circle Gauge (5 cols — matches Sales Overview) */}
        <div className="card animate-fade-up flex flex-col justify-between p-5 sm:p-6 lg:col-span-5">
          {/* Header Row */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <PackageCheck className="size-4 shrink-0 text-slate-200" />
              <h3 className="truncate text-base font-bold text-slate-100">Stock Readiness</h3>
              <span className="hidden rounded-full border border-slate-800 bg-slate-950/70 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-400 sm:inline-flex">
                {healthMetrics.total} items
              </span>
            </div>
            <Link
              to="/inventory"
              className="grid size-8 shrink-0 place-items-center rounded-full border border-slate-800 bg-slate-950/60 text-slate-400 transition hover:border-slate-700 hover:text-slate-100"
              title="Open Inventory"
            >
              <ArrowUpRight className="size-4" />
            </Link>
          </div>

          {/* 26-Segment Semi-Circle Radial Arc Gauge (Matched to Sales Overview) */}
          <div className="my-3 flex flex-col items-center">
            <div className="relative flex w-full max-w-[300px] flex-col items-center">
              <svg
                viewBox="0 0 320 170"
                className="w-full overflow-visible"
                role="img"
                aria-label={`Stock readiness ${healthMetrics.pct}%`}
              >
                {readinessSegments.map((seg) => {
                  const isFilled = seg.idx < healthMetrics.filledSegments;
                  return (
                    <rect
                      key={seg.idx}
                      x={-13}
                      y={-4.2}
                      width={26}
                      height={8.4}
                      rx={4.2}
                      transform={`translate(${seg.x.toFixed(2)}, ${seg.y.toFixed(2)}) rotate(${seg.rotDeg.toFixed(2)})`}
                      fill={isFilled ? 'var(--color-brand-400)' : 'var(--color-slate-800)'}
                      className="transition-colors duration-300"
                    />
                  );
                })}
              </svg>

              {/* Centered Big Monospace Percentage */}
              <div className="-mt-[64px] flex flex-col items-center text-center sm:-mt-[70px]">
                <p className="font-mono text-4xl font-extrabold leading-none tracking-tight text-slate-100 tabular-nums sm:text-[42px]">
                  {healthMetrics.pct}%
                </p>
                <p className="mt-1.5 text-xs font-medium text-slate-400">
                  Healthy Stock ·{' '}
                  <span className="font-mono font-semibold text-slate-300">
                    {healthMetrics.healthy}/{healthMetrics.total}
                  </span>
                </p>
              </div>
            </div>
          </div>

          {/* Bottom Breakdown Tiles (Matched to Sales Overview Elevated Sub-Cards) */}
          <div className="mt-2 grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-slate-800/80 bg-[var(--app-surface-elevated)] px-3 py-2.5 text-center">
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-400">
                <span className="size-2 rounded-full bg-brand-400" />
                <span>In Stock</span>
              </div>
              <p className="mt-1 font-mono text-base font-extrabold text-slate-100 tabular-nums">
                {formatNumber(healthMetrics.healthy)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800/80 bg-[var(--app-surface-elevated)] px-3 py-2.5 text-center">
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-400">
                <span className="size-2 rounded-full bg-amber-400" />
                <span>Low</span>
              </div>
              <p className="mt-1 font-mono text-base font-extrabold text-amber-400 tabular-nums">
                {formatNumber(healthMetrics.low)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800/80 bg-[var(--app-surface-elevated)] px-3 py-2.5 text-center">
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-400">
                <span className="size-2 rounded-full bg-rose-500" />
                <span>Out</span>
              </div>
              <p className="mt-1 font-mono text-base font-extrabold text-rose-400 tabular-nums">
                {formatNumber(healthMetrics.critical)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* BENTO ANALYTICS ROW 2: TODAY'S PIPELINE + TODAY'S ORDER CHANNELS    */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Widget 1 (7 cols): Today's Order Pipeline Breakdown */}
        <div className="card animate-fade-up flex flex-col justify-between p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-100">Order Pipeline Breakdown</h3>
                <span className="rounded-full border border-slate-800 bg-slate-950/70 px-2 py-0.5 text-[10.5px] font-semibold text-slate-400">
                  Today
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Today&rsquo;s live distribution across {pipelineBreakdown.totalCount}{' '}
                {pipelineBreakdown.totalCount === 1 ? 'active & completed order' : 'active & completed orders'}
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setChartMetric('orders')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  chartMetric === 'orders' ? 'keep-white bg-brand-500 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Count
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('revenue')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  chartMetric === 'revenue' ? 'keep-white bg-brand-500 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Revenue
              </button>
            </div>
          </div>

          {/* FinPoint-Style Allocation Columns (Today Only) */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-2.5">
            {pipelineBreakdown.stages.map((stage) => {
              const barHeight = stage.pct > 0 ? Math.max(22, stage.pct) : 0;
              return (
                <div key={stage.key} className="flex flex-col items-center gap-2">
                  <div
                    className="pattern-hatched relative flex h-36 w-full flex-col justify-end overflow-hidden rounded-2xl border border-slate-800/80 bg-slate-950/60"
                    title={`${stage.label} (Today): ${stage.count} orders (${formatCurrency(stage.revenue)})`}
                  >
                    {barHeight > 0 ? (
                      <div
                        className={`flex w-full flex-col justify-between rounded-t-xl p-2 transition-all duration-500 ${stage.fillCls} ${stage.textCls}`}
                        style={{ height: `${barHeight}%` }}
                      >
                        <span className="font-mono text-xs font-extrabold leading-none">{stage.pct}%</span>
                        <span className="truncate font-mono text-[10px] font-bold opacity-90">
                          {chartMetric === 'orders' ? `${stage.count} ord` : formatCurrency(stage.revenue)}
                        </span>
                      </div>
                    ) : (
                      <div className="p-2 text-center font-mono text-[10px] font-semibold text-slate-500">0%</div>
                    )}
                  </div>
                  <div className="text-center leading-tight">
                    <p className="text-xs font-bold text-slate-200">{stage.label}</p>
                    <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {stage.count} · {formatCurrency(stage.revenue)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Real Live Summary Footer (Today Only) */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-[11px] text-slate-400">
            <span>
              Fulfillment rate: <strong className="font-mono font-bold text-brand-400 tabular-nums">{pipelineBreakdown.fulfillmentRate}%</strong>
            </span>
            <span>
              Today&rsquo;s value:{' '}
              <strong className="font-mono font-bold text-slate-100 tabular-nums">{formatCurrency(pipelineBreakdown.totalRevenue)}</strong>
            </span>
            <span>
              Cancelled today: <strong className="font-mono font-semibold text-slate-300 tabular-nums">{pipelineBreakdown.cancelledCount}</strong>
            </span>
          </div>
        </div>

        {/* Widget 2 (5 cols): Today's Orders by Channel */}
        <div className="card animate-fade-up flex flex-col justify-between p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-100">Orders by Channel</h3>
                <span className="rounded-full border border-slate-800 bg-slate-950/70 px-2 py-0.5 text-[10.5px] font-semibold text-slate-400">
                  Today
                </span>
              </div>
              <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-400">
                Real-Time Sync
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Today&rsquo;s distribution across Telegram AI &amp; manual intake ({channelBreakdown.total} valid{' '}
              {channelBreakdown.total === 1 ? 'order' : 'orders'})
            </p>

            {/* 3-column channel bars (Today Only, non-cancelled) */}
            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
              {channelBreakdown.channels.map((ch) => (
                <div key={ch.label} className="rounded-2xl border border-slate-800/80 bg-slate-950/50 p-3.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className={`text-xs font-extrabold ${ch.dotCls}`}>●</span>
                      <span className="font-mono text-xl font-extrabold text-slate-100 tabular-nums">{ch.count}</span>
                    </div>
                    <span className="font-mono text-[10.5px] font-semibold text-slate-500">{ch.pct}%</span>
                  </div>
                  <p className="mt-1 truncate text-[11px] font-medium text-slate-400">{ch.label}</p>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div className={`h-full rounded-full ${ch.barCls}`} style={{ width: `${ch.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Demo-Only Telegram AI Order Simulator (keeps Live DB view clean) */}
          {mode === 'demo' ? (
            <div className="mt-4 flex flex-col items-stretch justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3 min-w-0">
                <span className="keep-white grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-teal-500 text-white shadow-sm">
                  <Sparkles className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-100">Telegram AI Order Simulator</p>
                  <p className="truncate text-[11px] text-slate-500">Inject a multi-item demo order now</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSimulateTelegram}
                disabled={simulating}
                className="btn-primary shrink-0 px-3 py-1.5 text-[11px]"
              >
                {simulating ? 'Sending...' : 'Trigger'}
              </button>
            </div>
          ) : (
            <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-[11px] text-slate-400">
              <span>Cancelled orders excluded from channel &amp; revenue totals</span>
              <Link to="/bot-conversations" className="shrink-0 font-semibold text-brand-400 hover:underline">
                Bot Monitor →
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* =================================================================== */}
      {/* BOTTOM BENTO ROW: LIVE ORDERS PIPELINE & STOCK / MENU CATALOG       */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.55fr_1fr]">
        {/* Active orders pipeline */}
        <Panel
          title="Live Orders Pipeline"
          subtitle="Real-time Telegram & kitchen queue — click any order for line items"
          action={
            <Link to="/orders" className="btn-secondary px-3 py-1.5 text-xs">
              <span>See All</span>
              <ArrowUpRight className="size-3.5" />
            </Link>
          }
        >
          {orders.loading ? (
            <div className="p-5">
              <LoadingSkeleton variant="list" count={5} label="Loading orders" />
            </div>
          ) : orders.error ? (
            <ErrorState error={orders.error} onRetry={orders.refetch} compact />
          ) : !orders.data?.length ? (
            <EmptyState
              icon={CheckCheck}
              title="All caught up"
              description="No active orders right now. New Telegram orders will appear here."
              compact
            />
          ) : (
            <ul className="divide-y divide-slate-800/70">
              {orders.data.map((o) => (
                <OrderRow
                  key={o.id}
                  order={o}
                  onOpen={openDrawer}
                  onChanged={refreshAll}
                />
              ))}
            </ul>
          )}
        </Panel>

        {/* Tabbed Right Panel: Low-Stock Alerts & Top Menu Dishes */}
        <Panel
          title={rightPanelTab === 'stock' ? 'Low-Stock Ingredients' : 'Featured Menu Catalog'}
          subtitle={
            rightPanelTab === 'stock'
              ? 'Ingredients at or below reorder threshold'
              : 'Quick snapshot of dishes & preparation times'
          }
          action={
            <div className="flex items-center gap-1.5">
              <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setRightPanelTab('stock')}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    rightPanelTab === 'stock'
                      ? 'keep-white bg-brand-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Stock Alerts
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanelTab('menu')}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    rightPanelTab === 'menu'
                      ? 'keep-white bg-brand-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Top Dishes
                </button>
              </div>
              <Link
                to={rightPanelTab === 'stock' ? '/inventory' : '/menu'}
                className="grid size-7 place-items-center rounded-xl border border-slate-800 text-slate-400 hover:border-brand-500/40 hover:text-brand-400"
                title="View full page"
              >
                <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          }
        >
          {rightPanelTab === 'stock' ? (
            stock.loading ? (
              <div className="p-5">
                <LoadingSkeleton variant="list" count={4} label="Loading stock alerts" />
              </div>
            ) : stock.error ? (
              <ErrorState error={stock.error} onRetry={stock.refetch} compact />
            ) : !stock.data?.length ? (
              <EmptyState
                icon={PackageCheck}
                title="Stock looks healthy"
                description="Every ingredient is above its reorder level."
                compact
              />
            ) : (
              <ul className="divide-y divide-slate-800/70">
                {stock.data.map((s) => {
                  const pct = s.reorder_level > 0 ? Math.min(100, (s.current_stock / s.reorder_level) * 100) : 0;
                  return (
                    <li key={s.ingredient_id} className="px-5 py-3.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-100">{s.name}</p>
                          <p className="font-mono text-xs text-slate-500 tabular-nums">
                            {formatNumber(s.current_stock)} / {formatNumber(s.reorder_level)} {s.unit}
                          </p>
                        </div>
                        <StockStatusBadge status={s.stock_status} />
                      </div>
                      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full transition-all duration-700 ${
                            s.stock_status === 'out_of_stock' ? 'bg-rose-500' : 'bg-amber-400'
                          }`}
                          style={{ width: `${Math.max(pct, 4)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          ) : menuItems.loading ? (
            <div className="p-5">
              <LoadingSkeleton variant="list" count={4} label="Loading menu dishes" />
            </div>
          ) : (
            <ul className="divide-y divide-slate-800/70">
              {(menuItems.data ?? []).slice(0, 6).map((dish) => (
                <li key={dish.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-100">{dish.name}</p>
                    <p className="text-xs text-slate-500">
                      {dish.category} · {dish.prep_time_minutes ?? 15}m prep
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono text-sm font-bold text-slate-100">{formatCurrency(dish.price)}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        dish.is_available
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {dish.is_available ? 'Live' : 'Sold Out'}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

    </div>
  );
}

/* ------------------------------------------------------------------ */

function BentoKpiCard({
  label,
  value,
  badge,
  badgeTone = 'emerald',
  hint,
  to,
  delay = 0,
}: {
  label: string;
  value: string;
  badge: string;
  badgeTone?: 'emerald' | 'amber' | 'rose' | 'sky';
  hint: string;
  to: string;
  delay?: number;
}) {
  const badgeCls = {
    emerald: 'bg-brand-500/15 text-brand-400',
    amber: 'bg-amber-500/15 text-amber-400',
    rose: 'bg-rose-500/15 text-rose-400',
    sky: 'bg-sky-500/15 text-sky-400',
  }[badgeTone];

  return (
    <div
      className="card animate-fade-up group p-5 transition-all hover:-translate-y-0.5 hover:border-slate-700"
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-300">{label}</p>
        <Link
          to={to}
          className="grid size-8 place-items-center rounded-xl border border-slate-800 bg-slate-950 text-slate-300 transition group-hover:border-brand-500 group-hover:bg-brand-500 group-hover:text-white"
          title={`Go to ${label}`}
        >
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
      <p className="mt-3 font-mono text-3xl font-extrabold tracking-tight text-slate-100 tabular-nums">{value}</p>
      <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
        <span className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${badgeCls}`}>{badge}</span>
        <span className="truncate">{hint}</span>
      </div>
    </div>
  );
}

function Panel({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="card animate-fade-up overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
        <div>
          <h3 className="text-base font-bold text-slate-100">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function OrderRow({
  order,
  onOpen,
  onChanged,
}: {
  order: OrderWithCustomer;
  onOpen: (id: UUID) => void;
  onChanged: () => Promise<unknown>;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const action =
    order.status === 'pending'
      ? { label: 'Confirm', run: () => khemApi.confirmOrder(order.id), done: 'Order confirmed' }
      : order.status === 'confirmed'
        ? { label: 'Start prep', run: () => khemApi.prepareOrder(order.id), done: 'Preparation started — stock deducted' }
        : null;

  const handle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!action) return;
    setBusy(true);
    try {
      await action.run();
      toast.success(action.done, `Order #${order.order_number}`);
      await onChanged();
    } catch (err) {
      toast.error('Action Failed', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const name = order.customer?.full_name ?? 'Walk-in customer';

  return (
    <li
      onClick={() => onOpen(order.id)}
      className="flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-slate-950/60 cursor-pointer"
      title="Click to view full order details & line items"
    >
      <span className="keep-white grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-teal-500 text-xs font-bold text-white shadow-xs">
        {initials(name)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-bold text-slate-100">{name}</p>
          <span className="font-mono text-xs font-semibold text-slate-500">#{order.order_number}</span>
          <OrderSourceBadge source={order.source} />
        </div>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
          <Clock3 className="size-3" />
          {formatRelativeTime(order.created_at)}
        </p>
      </div>
      <div className="hidden text-right sm:block">
        <p className="font-mono text-sm font-bold text-slate-100 tabular-nums">{formatCurrency(order.total_amount)}</p>
      </div>
      <OrderStatusBadge status={order.status} />
      {action ? (
        <button
          id={`order-action-${order.id}`}
          onClick={handle}
          disabled={busy}
          className="btn-primary w-[96px] shrink-0 px-3 py-1.5 text-xs"
        >
          {busy ? <RefreshCw className="size-3.5 animate-spin" /> : action.label}
        </button>
      ) : (
        <span className="hidden w-[96px] shrink-0 md:block" />
      )}
    </li>
  );
}
