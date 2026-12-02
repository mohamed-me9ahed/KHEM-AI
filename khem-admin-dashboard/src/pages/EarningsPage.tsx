import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Download,
  Flame,
  Gift,
  Layers,
  Printer,
  RefreshCw,
  ShieldCheck,
  Tag,
  Target,
  TrendingDown,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import { useDataMode } from '../context/DataModeContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getErrorMessage, khemApi } from '../services/khemApi';
import { formatCurrency } from '../lib/format';
import {
  computePeriodDelta,
  computePeriodFinancials,
  downloadEarningsCsv,
  getExpenseDailyRate,
  printEarningsPeriodReport,
  resolveDateWindow,
  toLocalDateKey,
  type EarningsPeriodPreset,
} from '../lib/earningsEngine';
import { OperatingExpensesPanel } from '../components/earnings/OperatingExpensesPanel';
import { ShiftClosingPanel } from '../components/earnings/ShiftClosingPanel';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { ErrorState } from '../components/ui/ErrorState';
import { useToast } from '../components/ui/Toast';
import type {
  BotSettings,
  Ingredient,
  InventoryMovementWithIngredient,
  MenuItem,
  OperatingExpense,
  OrderDetails,
  RecipeWithIngredient,
  ShiftReport,
} from '../types/database';

const PRESET_OPTIONS: Array<{ id: EarningsPeriodPreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: 'custom', label: 'Custom' },
];

export function EarningsPage() {
  const { mode } = useDataMode();
  const toast = useToast();

  const [preset, setPreset] = useState<EarningsPeriodPreset>('30d');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 13);
    return toLocalDateKey(d);
  });
  const [customEnd, setCustomEnd] = useState(() => toLocalDateKey(new Date()));
  const [treatDeliveryAsPassThrough, setTreatDeliveryAsPassThrough] = useState(true);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [orders, setOrders] = useState<OrderDetails[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [recipes, setRecipes] = useState<RecipeWithIngredient[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [movements, setMovements] = useState<InventoryMovementWithIngredient[]>([]);
  const [expenses, setExpenses] = useState<OperatingExpense[]>([]);
  const [shiftReports, setShiftReports] = useState<ShiftReport[]>([]);
  const [botSettings, setBotSettings] = useState<BotSettings | null>(null);

  const loadData = useCallback(async (opts?: { silent?: boolean }) => {
    if (opts?.silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [ords, mItems, recs, ings, movs, exps, shifts, settings] = await Promise.all([
        khemApi.listOrdersWithItems({ limit: 2000 }),
        khemApi.listMenuItems(),
        khemApi.listRecipes(),
        khemApi.listIngredients(),
        khemApi.listInventoryMovements(600),
        khemApi.listOperatingExpenses(),
        khemApi.listShiftReports(),
        khemApi.getBotSettings(),
      ]);
      setOrders(ords);
      setMenuItems(mItems);
      setRecipes(recs);
      setIngredients(ings);
      setMovements(movs);
      setExpenses(exps);
      setShiftReports(shifts);
      setBotSettings(settings);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, mode]);

  useRealtimeSync(
    [
      'orders',
      'order_items',
      'ingredients',
      'inventory_movements',
      'recipes',
      'bot_settings',
      'operating_expenses',
      'shift_reports',
    ],
    () => void loadData({ silent: true }),
  );

  const { current: currentWindow, previous: previousWindow } = useMemo(
    () => resolveDateWindow(preset, customStart, customEnd),
    [preset, customStart, customEnd],
  );

  const currentSummary = useMemo(
    () =>
      computePeriodFinancials({
        window: currentWindow,
        orders,
        menuItems,
        recipes,
        ingredients,
        movements,
        expenses,
        goalsConfig: botSettings?.daily_sales_goals,
        treatDeliveryAsPassThrough,
      }),
    [currentWindow, orders, menuItems, recipes, ingredients, movements, expenses, botSettings, treatDeliveryAsPassThrough],
  );

  const previousSummary = useMemo(
    () =>
      computePeriodFinancials({
        window: previousWindow,
        orders,
        menuItems,
        recipes,
        ingredients,
        movements,
        expenses,
        goalsConfig: botSettings?.daily_sales_goals,
        treatDeliveryAsPassThrough,
      }),
    [previousWindow, orders, menuItems, recipes, ingredients, movements, expenses, botSettings, treatDeliveryAsPassThrough],
  );

  const delta = useMemo(
    () => computePeriodDelta(currentSummary, previousSummary),
    [currentSummary, previousSummary],
  );

  const activeExpenses = useMemo(() => expenses.filter((e) => e.is_active), [expenses]);
  const dailyRecurringBurn = useMemo(
    () => activeExpenses.reduce((sum, e) => sum + getExpenseDailyRate(e), 0),
    [activeExpenses],
  );

  const handlePrintRangeReport = () => {
    const ok = printEarningsPeriodReport(currentSummary, previousSummary);
    if (!ok) {
      toast.warning('Pop-up blocked', 'Allow pop-ups in your browser to print the Financial P&L Report.');
    }
  };

  const handleExportCsv = () => {
    downloadEarningsCsv(currentSummary);
    toast.success(
      'P&L CSV Exported',
      `Downloaded KHEM-PnL-${currentWindow.startDate}_to_${currentWindow.endDate}.csv`,
    );
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <LoadingSkeleton variant="cards" count={4} label="Loading Financial P&L…" />
        <LoadingSkeleton variant="table" count={6} label="Calculating profit waterfall & shift ledger…" />
      </div>
    );
  }
  if (error) return <ErrorState error={error} onRetry={() => void loadData()} />;

  const maxWaterfallBase = Math.max(
    1,
    currentSummary.grossMenuValue,
    currentSummary.netCollectedRevenue,
    currentSummary.totalFoodCost + currentSummary.wasteCost,
    Math.abs(currentSummary.netProfit),
  );

  const revenueBuildSteps = [
    {
      key: 'gross',
      label: 'Gross Menu Value',
      sub: 'Catalog value of non-cancelled items before promos & gifts',
      amount: currentSummary.grossMenuValue,
      kind: 'base' as const,
    },
    {
      key: 'discounts',
      label: 'Offer Discounts',
      sub: `${currentSummary.promoRoi.promoOrderCount} promo order(s) (% off, fixed & promo codes)`,
      amount: -currentSummary.offerDiscounts,
      kind: 'deduct' as const,
    },
    {
      key: 'comp_val',
      label: 'Complimentary Gifts Waived',
      sub: `${currentSummary.promoRoi.complimentaryOrderCount} order(s) with EGP 0 apology/gift dishes`,
      amount: -currentSummary.complimentaryMenuValue,
      kind: 'deduct' as const,
    },
    {
      key: 'del_in',
      label: 'Delivery Fees Collected',
      sub: 'Delivery fees billed to customers',
      amount: currentSummary.deliveryFeesCollected,
      kind: 'add' as const,
    },
  ];

  const costDeductionSteps = [
    {
      key: 'cogs_paid',
      label: 'Food Cost — Paid Items (COGS)',
      sub: 'Recipe BOM × ingredient unit costs',
      amount: -currentSummary.paidItemsFoodCost,
      kind: 'deduct' as const,
    },
    {
      key: 'cogs_gift',
      label: 'Food Cost — Complimentary Gifts',
      sub: 'Real ingredient cost consumed by EGP 0 free gifts',
      amount: -currentSummary.complimentaryFoodCost,
      kind: 'deduct' as const,
    },
    {
      key: 'waste',
      label: 'Logged Kitchen Waste Cost',
      sub: `${currentSummary.wasteEventsCount} spoilage/waste movement(s) logged in inventory`,
      amount: -currentSummary.wasteCost,
      kind: 'deduct' as const,
    },
    {
      key: 'del_out',
      label: 'Delivery Fee Pass-Through',
      sub: treatDeliveryAsPassThrough
        ? 'Paid out to delivery riders / logistics'
        : 'Retained by restaurant (pass-through OFF)',
      amount: -currentSummary.deliveryPassThroughCost,
      kind: 'deduct' as const,
    },
    {
      key: 'opex',
      label: 'Fixed & Operating Expenses',
      sub: `${currentSummary.expenseBreakdown.length} active overhead item(s) prorated for ${currentWindow.days}d`,
      amount: -currentSummary.operatingExpensesAllocated,
      kind: 'deduct' as const,
    },
  ];

  const visiblePoints = currentSummary.dailyPoints.slice(-30);
  const maxGoalBar = Math.max(
    1,
    ...visiblePoints.map((p) => Math.max(p.actual, p.goal)),
  );
  const avgGoalLinePct =
    visiblePoints.length > 0
      ? Math.min(
          100,
          Math.max(
            6,
            (visiblePoints.reduce((s, p) => s + p.goal, 0) / visiblePoints.length / maxGoalBar) * 100,
          ),
        )
      : 80;
  const periodGoalProgressPct =
    currentSummary.goalTotal > 0
      ? Math.min(100, Math.round((currentSummary.goalActualTotal / currentSummary.goalTotal) * 1000) / 10)
      : 0;

  return (
    <div className="animate-fade-up space-y-5">
      {/* =================================================================== */}
      {/* 1. CLEAN PAGE HEADER + EXPORT ACTIONS (NEVER WRAPS AWKWARDLY)       */}
      {/* =================================================================== */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-slate-100">
              <Wallet className="size-6 shrink-0 text-brand-400" />
              <span>Earnings &amp; Financial P&amp;L</span>
            </h1>
            <span className="inline-flex items-center rounded-full border border-slate-800 bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-brand-400 whitespace-nowrap">
              {mode === 'demo' ? 'Demo Ledger' : 'Live Financial Ledger'}
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-400">
            True net profit statement after recipe COGS, kitchen waste, promos, free gifts &amp; overhead.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handlePrintRangeReport}
            className="btn-primary py-2 px-3.5 text-xs whitespace-nowrap"
            title="Print formatted A4 Financial P&L Report for the selected date range"
          >
            <Printer className="size-3.5" />
            <span>Print P&amp;L Report</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="btn-secondary py-2 px-3 text-xs whitespace-nowrap"
            title="Download accounting-ready CSV for the selected period"
          >
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => void loadData({ silent: true })}
            disabled={refreshing}
            className="btn-secondary p-2"
            title="Refresh live financials"
          >
            <RefreshCw className={`size-4 ${refreshing ? 'animate-spin text-brand-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 2. UNIFIED PERIOD FILTER & ACCOUNTING MODE BAR                      */}
      {/* =================================================================== */}
      <div className="card flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {/* Date Preset Switcher */}
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/90 p-0.5">
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPreset(opt.id)}
                style={
                  preset === opt.id
                    ? { background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-fg)' }
                    : undefined
                }
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                  preset === opt.id ? 'shadow-xs' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {preset === 'custom' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Calendar className="size-3.5 text-brand-400" />
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="input py-1 px-2.5 font-mono text-xs tabular-nums"
              />
              <span className="text-xs text-slate-500">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="input py-1 px-2.5 font-mono text-xs tabular-nums"
              />
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                ({currentWindow.days}d)
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Calendar className="size-3.5 text-slate-500" />
              <span>Comparing</span>
              <strong className="font-mono text-slate-200">{currentWindow.label}</strong>
              <span>vs.</span>
              <span className="font-mono text-slate-400">{previousWindow.label}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentSummary.cancelledOrders > 0 && (
            <span
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-[11px] text-slate-400 whitespace-nowrap"
              title="Cancelled orders are strictly excluded from revenue, COGS, customer spend, and sales goals"
            >
              <ShieldCheck className="size-3.5 text-emerald-400" />
              <span>
                Excluded <strong className="font-mono text-slate-200">{currentSummary.cancelledOrders}</strong> cancelled (
                <span className="font-mono text-rose-400">{formatCurrency(currentSummary.cancelledValueExcluded)}</span>)
              </span>
            </span>
          )}

          <button
            type="button"
            onClick={() => setTreatDeliveryAsPassThrough((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
              treatDeliveryAsPassThrough
                ? 'border-slate-800 bg-slate-950 text-slate-200 hover:border-brand-500/40'
                : 'border-emerald-500/40 bg-emerald-500/12 text-emerald-400'
            }`}
            title="Toggle whether collected delivery fees are paid out to riders (Pass-Through) or kept as restaurant revenue (Retained)"
          >
            <Truck className="size-3.5 shrink-0" />
            <span>Delivery: {treatDeliveryAsPassThrough ? 'Pass-Through' : 'Retained'}</span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 3. 4 UNIFORM EXECUTIVE KPI CARDS (MATCHED HEIGHT & SINGLE-LINE ROWS)*/}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Real Net Profit */}
        <div className="card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Real Net Profit
              </span>
              <DeltaBadge
                pct={delta.netProfitPct}
                positiveIsGood
                fallback={
                  delta.netProfitDiff !== 0
                    ? `${delta.netProfitDiff > 0 ? '+' : ''}${formatCurrency(delta.netProfitDiff)}`
                    : undefined
                }
              />
            </div>
            <p
              className={`mt-2.5 font-mono text-2xl font-extrabold tracking-tight tabular-nums ${
                currentSummary.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formatCurrency(currentSummary.netProfit)}
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2.5 font-mono text-[11px] text-slate-400 tabular-nums">
            <span className="whitespace-nowrap">
              Margin <strong className="text-slate-200">{currentSummary.netMarginPct}%</strong>
            </span>
            <span className="truncate text-slate-500">
              Prior {formatCurrency(previousSummary.netProfit)}
            </span>
          </div>
        </div>

        {/* Card 2: Net Collected Revenue */}
        <div className="card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Collected Revenue
              </span>
              <DeltaBadge pct={delta.revenuePct} positiveIsGood />
            </div>
            <p className="mt-2.5 font-mono text-2xl font-extrabold tracking-tight text-slate-100 tabular-nums">
              {formatCurrency(currentSummary.netCollectedRevenue)}
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2.5 font-mono text-[11px] text-slate-400 tabular-nums">
            <span className="whitespace-nowrap">
              <strong className="text-slate-200">{currentSummary.billableOrders}</strong> orders
            </span>
            <span className="whitespace-nowrap text-slate-500">
              AOV {formatCurrency(currentSummary.avgOrderValue)}
            </span>
          </div>
        </div>

        {/* Card 3: Food Cost & Waste */}
        <div className="card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Food Cost &amp; Waste
              </span>
              <span
                className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold tabular-nums whitespace-nowrap ${
                  delta.foodCostPctDiff <= 0
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-rose-500/15 text-rose-400'
                }`}
                title="Food cost % change vs prior period (lower is better)"
              >
                {delta.foodCostPctDiff > 0 ? '+' : ''}
                {delta.foodCostPctDiff}pp COGS
              </span>
            </div>
            <p className="mt-2.5 font-mono text-2xl font-extrabold tracking-tight text-rose-400 tabular-nums">
              -{formatCurrency(currentSummary.totalFoodCost + currentSummary.wasteCost)}
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2.5 font-mono text-[11px] text-slate-400 tabular-nums">
            <span className="whitespace-nowrap">
              COGS {formatCurrency(currentSummary.totalFoodCost)} ({currentSummary.foodCostPct}%)
            </span>
            <span className="whitespace-nowrap text-slate-500">
              Waste {formatCurrency(currentSummary.wasteCost)}
            </span>
          </div>
        </div>

        {/* Card 4: Operating Overhead */}
        <div className="card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Operating Overhead
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[10.5px] font-bold text-slate-300 tabular-nums whitespace-nowrap">
                {formatCurrency(dailyRecurringBurn)}/day
              </span>
            </div>
            <p className="mt-2.5 font-mono text-2xl font-extrabold tracking-tight text-slate-100 tabular-nums">
              -{formatCurrency(currentSummary.operatingExpensesAllocated)}
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2.5 font-mono text-[11px] text-slate-400 tabular-nums">
            <span className="whitespace-nowrap">
              <strong className="text-slate-200">{activeExpenses.length}</strong> active item{activeExpenses.length === 1 ? '' : 's'}
            </span>
            <span className="whitespace-nowrap text-slate-500">
              Prorated ({currentWindow.days}d)
            </span>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 4. BALANCED 2-COLUMN CORE: WATERFALL (7) vs GOAL + PROMO ROI (5)    */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-stretch">
        {/* LEFT COLUMN (7 cols): True Profit Waterfall Statement */}
        <section className="card p-5 xl:col-span-7 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">
                True Profit Waterfall
              </h2>
              <p className="text-xs text-slate-400">
                Every EGP traced from gross menu value down to take-home net profit.
              </p>
            </div>
            <span className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-300 tabular-nums whitespace-nowrap">
              Gross {currentSummary.grossMarginPct}% → Net {currentSummary.netMarginPct}%
            </span>
          </div>

          <div className="space-y-3">
            {/* Group A: Top-Line Revenue Build */}
            <div className="rounded-2xl border border-slate-800/80 bg-slate-950/40 divide-y divide-slate-800/60">
              {revenueBuildSteps.map((step) => (
                <WaterfallRow
                  key={step.key}
                  label={step.label}
                  sub={step.sub}
                  amount={step.amount}
                  kind={step.kind}
                  maxBase={maxWaterfallBase}
                  netRevenue={currentSummary.netCollectedRevenue}
                />
              ))}

              {/* Highlighted Subtotal: Net Collected Revenue */}
              <div className="bg-slate-900/90 px-3.5 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-100">
                      = Net Collected Revenue
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      Exact cash/card expected ({currentSummary.billableOrders} valid orders · {currentSummary.cancelledOrders} cancelled excluded)
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <p className="text-sm font-extrabold text-slate-100">
                      {formatCurrency(currentSummary.netCollectedRevenue)}
                    </p>
                    <p className="text-[10px] font-semibold text-brand-400">100% of collected</p>
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-brand-500 transition-all duration-500"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(
                          currentSummary.netCollectedRevenue > 0 ? 4 : 0,
                          (currentSummary.netCollectedRevenue / maxWaterfallBase) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Group B: Cost & Overhead Deductions */}
            <div className="rounded-2xl border border-slate-800/80 bg-slate-950/40 divide-y divide-slate-800/60">
              {costDeductionSteps.map((step) => (
                <WaterfallRow
                  key={step.key}
                  label={step.label}
                  sub={step.sub}
                  amount={step.amount}
                  kind={step.kind}
                  maxBase={maxWaterfallBase}
                  netRevenue={currentSummary.netCollectedRevenue}
                />
              ))}
            </div>
          </div>

          {/* Final Bottom Line: REAL NET PROFIT */}
          <div
            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 ${
              currentSummary.netProfit >= 0
                ? 'border-emerald-500/35 bg-emerald-500/[0.08]'
                : 'border-rose-500/35 bg-rose-500/[0.08]'
            }`}
          >
            <div className="min-w-0">
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-100">
                Real Net Profit (Keep-Home Earnings)
              </p>
              <p className="truncate text-[11px] text-slate-400">
                After recipe COGS, free gifts, waste, delivery pass-through &amp; overhead
              </p>
            </div>
            <div className="shrink-0 text-right font-mono tabular-nums whitespace-nowrap">
              <p
                className={`text-xl font-extrabold ${
                  currentSummary.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatCurrency(currentSummary.netProfit)}
              </p>
              <p className="text-[11px] font-bold text-slate-300">
                {currentSummary.netMarginPct}% Net Margin
              </p>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN (5 cols): Stacked Goal Tracker + Promo & Gift ROI (ZERO DEAD SPACE) */}
        <div className="xl:col-span-5 flex flex-col gap-5">
          {/* Card R1: Daily Sales Goal Tracker */}
          <section className="card p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-100">Daily Sales Goal Tracker</h2>
                <p className="text-xs text-slate-400">
                  Actual collected revenue vs. daily targets from Overview.
                </p>
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums whitespace-nowrap ${
                  currentSummary.goalHitRatePct >= 60
                    ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-400'
                    : 'border-slate-800 bg-slate-950 text-brand-400'
                }`}
              >
                <Target className="size-3" />
                <span>
                  {currentSummary.goalHitDays}/{currentSummary.goalTrackedDays} Hit ({currentSummary.goalHitRatePct}%)
                </span>
              </span>
            </div>

            {/* 4 Compact Scorecard Tiles */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-slate-800/90 bg-slate-950/70 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Hit Rate &amp; Streak</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-slate-100 tabular-nums">
                  {currentSummary.goalHitRatePct}%
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  Current streak: {currentSummary.currentStreak}d
                </p>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-950/70 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Avg Daily Gap</p>
                <p
                  className={`mt-0.5 font-mono text-base font-extrabold tabular-nums ${
                    currentSummary.avgDailyGap >= 0 ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {currentSummary.avgDailyGap >= 0 ? '+' : ''}
                  {formatCurrency(currentSummary.avgDailyGap)}
                </p>
                <p className="truncate text-[11px] text-slate-500 font-mono tabular-nums">
                  Target {formatCurrency(currentSummary.goalTotal / Math.max(1, currentSummary.goalTrackedDays))}/d
                </p>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-950/70 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Best Day</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-400 tabular-nums">
                  {currentSummary.bestDay ? formatCurrency(currentSummary.bestDay.actual) : '—'}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {currentSummary.bestDay ? `${currentSummary.bestDay.weekday}, ${currentSummary.bestDay.label}` : 'No sales yet'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-950/70 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Weakest Weekday</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-amber-300 tabular-nums">
                  {currentSummary.weakestWeekday
                    ? `${currentSummary.weakestWeekday.weekday} · ${formatCurrency(currentSummary.weakestWeekday.avgRevenue)}`
                    : 'Need ≥5 days'}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {currentSummary.weakestWeekday ? 'Best day to run an Offer' : 'Switch to 7d or 30d'}
                </p>
              </div>
            </div>

            {/* Daily Revenue vs. Goal Chart */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-950/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="font-semibold text-slate-200">
                  Daily Revenue vs. Goal ({visiblePoints.length}d)
                </span>
                <div className="flex items-center gap-3 text-[10.5px]">
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2 rounded-full bg-emerald-400" /> Hit
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2 rounded-full bg-brand-400/80" /> Below
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <span className="w-3 border-t border-dashed border-slate-400" /> Goal
                  </span>
                </div>
              </div>

              <div className="relative flex h-36 items-end gap-1 pt-3">
                {/* Global average goal reference line */}
                <div
                  className="pointer-events-none absolute inset-x-0 border-t border-dashed border-slate-600/70"
                  style={{ bottom: `${avgGoalLinePct}%` }}
                />
                {visiblePoints.map((pt) => {
                  const actualH = Math.max(pt.actual > 0 ? 8 : 3, (pt.actual / maxGoalBar) * 100);
                  return (
                    <div
                      key={pt.dateKey}
                      className="group relative z-10 flex h-full flex-1 flex-col items-center justify-end"
                      title={`${pt.weekday} ${pt.label}: ${formatCurrency(pt.actual)} / Goal ${formatCurrency(pt.goal)} (${pt.pct}%) · ${pt.orders} orders`}
                    >
                      <div
                        className={`w-full max-w-[20px] rounded-t-md transition-all duration-300 group-hover:brightness-125 ${
                          pt.hit
                            ? 'bg-emerald-500'
                            : pt.actual > 0
                              ? 'bg-brand-500/80'
                              : 'bg-slate-800/75'
                        }`}
                        style={{ height: `${actualH}%` }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Cumulative Period Goal Progress */}
              <div className="space-y-1 pt-1 border-t border-slate-800/70">
                <div className="flex items-center justify-between font-mono text-[10.5px] text-slate-400 tabular-nums">
                  <span>{visiblePoints[0]?.label ?? ''}</span>
                  <span>
                    Cumulative: <strong className="text-slate-200">{formatCurrency(currentSummary.goalActualTotal)}</strong> /{' '}
                    {formatCurrency(currentSummary.goalTotal)} ({periodGoalProgressPct}%)
                  </span>
                  <span>{visiblePoints[visiblePoints.length - 1]?.label ?? ''}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      periodGoalProgressPct >= 100 ? 'bg-emerald-500' : 'bg-brand-500'
                    }`}
                    style={{ width: `${Math.max(periodGoalProgressPct > 0 ? 3 : 0, periodGoalProgressPct)}%` }}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Card R2: Promo & Complimentary Gift ROI (Fills the Right Column Proportionately!) */}
          <section className="card flex-1 p-5 flex flex-col justify-between gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-100">Promo &amp; Complimentary Gift ROI</h2>
                <p className="text-xs text-slate-400">
                  Discounted order revenue vs. real kitchen cost of free gifts.
                </p>
              </div>
              <Tag className="size-4 shrink-0 text-brand-400" />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-800/90 bg-slate-950/70 p-3.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-semibold">Promo Orders</span>
                  <span className="rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-200 tabular-nums">
                    {currentSummary.promoRoi.promoOrderCount}
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-lg font-extrabold text-slate-100 tabular-nums">
                  {formatCurrency(currentSummary.promoRoi.promoOrderRevenue)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-rose-400 tabular-nums">
                  Discounts: -{formatCurrency(currentSummary.promoRoi.totalDiscountsGiven)}
                </p>
              </div>

              <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3.5">
                <div className="flex items-center justify-between text-[11px] text-amber-300">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Gift className="size-3.5 shrink-0" /> Free Gifts
                  </span>
                  <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-amber-200 tabular-nums">
                    {currentSummary.promoRoi.complimentaryOrderCount}
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-lg font-extrabold text-amber-200 tabular-nums">
                  -{formatCurrency(currentSummary.promoRoi.complimentaryFoodCost)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                  Real COGS (Waived {formatCurrency(currentSummary.promoRoi.complimentaryMenuValue)})
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-400">
              <strong className="text-slate-200">Revenue Guard:</strong>{' '}
              <span className="font-mono text-slate-200 tabular-nums">{currentSummary.cancelledOrders}</span> cancelled order(s) (
              <span className="font-mono text-rose-400 tabular-nums">
                {formatCurrency(currentSummary.cancelledValueExcluded)}
              </span>
              ) were automatically excluded from revenue, COGS &amp; goal hit-rates.
            </div>
          </section>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 5. SYMMETRICAL 50/50 BREAKDOWN: BY CHANNEL & BY MENU CATEGORY       */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Channel Financial Breakdown */}
        <section className="card p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">Revenue &amp; Margin by Channel</h2>
              <p className="text-xs text-slate-400">Compare Telegram AI Bot vs. direct &amp; counter intake</p>
            </div>
            <Flame className="size-4 shrink-0 text-brand-400" />
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {currentSummary.channels.map((ch) => (
              <div
                key={ch.source}
                className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-xs font-bold text-slate-100">{ch.label}</p>
                      <span className="rounded-md border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-400 tabular-nums">
                        {ch.sharePct}%
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                      {ch.orders} order{ch.orders === 1 ? '' : 's'} · AOV {formatCurrency(ch.avgOrderValue)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums whitespace-nowrap">
                    <p className="text-xs font-extrabold text-slate-100">{formatCurrency(ch.revenue)}</p>
                    <p className="text-[11px] text-emerald-400">
                      GP {formatCurrency(ch.grossProfit)} ({ch.marginPct}%)
                    </p>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-brand-500 transition-all duration-500"
                    style={{ width: `${Math.max(ch.revenue > 0 ? 4 : 0, ch.sharePct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Category Revenue & Margin */}
        <section className="card p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">Margin by Menu Category</h2>
              <p className="text-xs text-slate-400">Category dish revenue minus exact recipe COGS</p>
            </div>
            <Layers className="size-4 shrink-0 text-brand-400" />
          </div>

          {currentSummary.categories.length === 0 ? (
            <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-800 px-4 text-center text-xs text-slate-500">
              No category sales recorded in the selected date range.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5">
              {currentSummary.categories.slice(0, 6).map((cat) => (
                <div
                  key={cat.category}
                  className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-xs font-bold text-slate-100">{cat.category}</p>
                        <span className="rounded-md border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-400 tabular-nums">
                          {cat.sharePct}%
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        {cat.units} sold · COGS {formatCurrency(cat.foodCost)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums whitespace-nowrap">
                      <p className="text-xs font-extrabold text-slate-100">{formatCurrency(cat.revenue)}</p>
                      <p className="text-[11px] font-semibold text-emerald-400">
                        GP {formatCurrency(cat.grossProfit)} ({cat.marginPct}%)
                      </p>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-500/80 transition-all duration-500"
                      style={{ width: `${Math.max(4, cat.sharePct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* =================================================================== */}
      {/* 6. FIXED & OPERATING EXPENSES MANAGER                               */}
      {/* =================================================================== */}
      <OperatingExpensesPanel
        expenses={expenses}
        periodDays={currentWindow.days}
        startDate={currentWindow.startDate}
        endDate={currentWindow.endDate}
        onChanged={() => void loadData({ silent: true })}
      />

      {/* =================================================================== */}
      {/* 7. SHIFT CLOSING & CASH RECONCILIATION LEDGER (PRINTABLE)           */}
      {/* =================================================================== */}
      <ShiftClosingPanel
        shiftReports={shiftReports}
        orders={orders}
        menuItems={menuItems}
        recipes={recipes}
        ingredients={ingredients}
        movements={movements}
        expenses={expenses}
        goalsConfig={botSettings?.daily_sales_goals}
        treatDeliveryAsPassThrough={treatDeliveryAsPassThrough}
        onChanged={() => void loadData({ silent: true })}
      />
    </div>
  );
}

function WaterfallRow({
  label,
  sub,
  amount,
  kind,
  maxBase,
  netRevenue,
}: {
  label: string;
  sub: string;
  amount: number;
  kind: 'base' | 'add' | 'deduct';
  maxBase: number;
  netRevenue: number;
}) {
  const absVal = Math.abs(amount);
  const barWidth = Math.min(100, Math.max(absVal > 0 ? 2.5 : 0, (absVal / maxBase) * 100));
  const pctOfRev = netRevenue > 0 ? Math.round((absVal / netRevenue) * 1000) / 10 : 0;
  const isDeduct = kind === 'deduct';

  return (
    <div className="px-3.5 py-2.5 transition hover:bg-slate-900/45">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-200">{label}</p>
          <p className="truncate text-[11px] text-slate-500">{sub}</p>
        </div>
        <div className="shrink-0 text-right font-mono tabular-nums whitespace-nowrap">
          <p
            className={`text-xs font-bold ${
              isDeduct && absVal > 0
                ? 'text-rose-400'
                : kind === 'add' && absVal > 0
                  ? 'text-emerald-400'
                  : 'text-slate-300'
            }`}
          >
            {amount < 0 ? '-' : kind === 'add' && amount > 0 ? '+' : ''}
            {formatCurrency(absVal)}
          </p>
          <p className="text-[10px] text-slate-500">{netRevenue > 0 ? `${pctOfRev}%` : '—'}</p>
        </div>
      </div>
      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800/70">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            isDeduct ? 'bg-rose-500/80' : kind === 'add' ? 'bg-emerald-500/80' : 'bg-slate-400'
          }`}
          style={{ width: `${barWidth}%` }}
        />
      </div>
    </div>
  );
}

function DeltaBadge({
  pct,
  positiveIsGood = true,
  fallback,
}: {
  pct: number | null;
  positiveIsGood?: boolean;
  fallback?: string;
}) {
  if (pct === null) {
    if (!fallback) {
      return (
        <span className="shrink-0 rounded-full border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-slate-500 whitespace-nowrap">
          —
        </span>
      );
    }
    const isPos = !fallback.startsWith('-');
    const good = positiveIsGood ? isPos : !isPos;
    return (
      <span
        className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold tabular-nums whitespace-nowrap ${
          good ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
        }`}
      >
        {isPos ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
        {fallback}
      </span>
    );
  }

  const isUp = pct >= 0;
  const good = positiveIsGood ? isUp : !isUp;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold tabular-nums whitespace-nowrap ${
        good ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
      }`}
    >
      {isUp ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
      {isUp ? '+' : ''}
      {pct}%
    </span>
  );
}
