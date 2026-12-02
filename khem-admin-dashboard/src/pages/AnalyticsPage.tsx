import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Flame,
  Info,
  Loader2,
  Percent,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  UtensilsCrossed,
} from 'lucide-react';
import { useDataMode } from '../context/DataModeContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getErrorMessage, khemApi } from '../services/khemApi';
import { aiService, type MenuStrategyResult } from '../services/aiService';
import {
  computeMenuAnalytics,
  getRangeStartIso,
  type AnalyticsRange,
  type DishProfitRow,
  type MenuQuadrant,
} from '../lib/menuAnalytics';
import { formatCurrency } from '../lib/format';
import { MenuEngineeringMatrix, QUADRANT_META } from '../components/analytics/MenuEngineeringMatrix';
import { PeakHoursHeatmap } from '../components/analytics/PeakHoursHeatmap';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { ErrorState } from '../components/ui/ErrorState';
import { useToast } from '../components/ui/Toast';
import { CustomSelect } from '../components/ui/CustomSelect';
import type { Ingredient, MenuItem, OrderDetails, RecipeWithIngredient } from '../types/database';

type SortKey = 'totalGrossProfit' | 'marginPct' | 'unitsSold' | 'foodCost' | 'price';

const RANGE_OPTIONS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: '7d', label: '7 Days' },
  { id: '14d', label: '14 Days' },
  { id: '30d', label: '30 Days' },
  { id: 'all', label: 'All Time' },
];

export function AnalyticsPage() {
  const { mode, setMode } = useDataMode();
  const toast = useToast();

  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [recipes, setRecipes] = useState<RecipeWithIngredient[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [orders, setOrders] = useState<OrderDetails[]>([]);

  // Interactive table & matrix controls
  const [selectedQuadrant, setSelectedQuadrant] = useState<MenuQuadrant | 'all'>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('totalGrossProfit');
  const [expandedDishId, setExpandedDishId] = useState<string | null>(null);

  // Live Gemini AI Menu Strategy state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStrategy, setAiStrategy] = useState<{
    model: string;
    latencyMs: number;
    data: MenuStrategyResult;
  } | null>(null);
  const [savingInsight, setSavingInsight] = useState(false);

  const load = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (opts?.silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const since = getRangeStartIso(range);
        const [mItems, recs, ings, ords] = await Promise.all([
          khemApi.listMenuItems(),
          khemApi.listRecipes(),
          khemApi.listIngredients(),
          khemApi.listOrdersWithItems({ since, limit: 1500 }),
        ]);
        setMenuItems(mItems);
        setRecipes(recs);
        setIngredients(ings);
        setOrders(ords);
      } catch (err) {
        setError(getErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range],
  );

  useEffect(() => {
    void load();
  }, [load, mode]);

  // Clear stale AI strategy when switching mode or range
  useEffect(() => {
    setAiStrategy(null);
  }, [mode, range]);

  // Live real-time auto-sync whenever orders, recipes, menu items, or ingredient costs change!
  useRealtimeSync(
    ['orders', 'order_items', 'menu_items', 'recipes', 'ingredients'],
    () => void load({ silent: true }),
  );

  const report = useMemo(
    () =>
      computeMenuAnalytics({
        range,
        menuItems,
        recipes,
        ingredients,
        orders,
      }),
    [range, menuItems, recipes, ingredients, orders],
  );

  const filteredTableDishes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.dishes
      .filter((d) => (selectedQuadrant === 'all' ? true : d.quadrant === selectedQuadrant))
      .filter(
        (d) =>
          !q ||
          d.name.toLowerCase().includes(q) ||
          d.category.toLowerCase().includes(q) ||
          d.quadrant.includes(q),
      )
      .sort((a, b) => b[sortBy] - a[sortBy]);
  }, [report.dishes, selectedQuadrant, search, sortBy]);

  const handleGenerateAiStrategy = async () => {
    if (report.dishes.length === 0) {
      toast.warning('No menu items to analyze', 'Add dishes and recipes first.');
      return;
    }
    setAiLoading(true);
    try {
      const res = await aiService.generateMenuStrategy({
        dishes: report.dishes.map((d) => ({
          name: d.name,
          category: d.category,
          price: d.price,
          food_cost: d.foodCost,
          margin_pct: d.marginPct,
          units_sold: d.unitsSold,
          quadrant: d.quadrant,
        })),
        highStockIngredients: report.highStockIngredients,
      });
      setAiStrategy({ model: res.model, latencyMs: res.latencyMs, data: res.data });
      toast.success('AI Menu Strategy Ready', `Generated by ${res.model} in ${res.latencyMs}ms`);
    } catch (err) {
      toast.error('AI Strategy Failed', getErrorMessage(err));
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveAiInsight = async () => {
    if (!aiStrategy) return;
    setSavingInsight(true);
    try {
      await khemApi.createAiInsight({
        insight_type: 'margin_tip',
        severity: 'opportunity',
        title: `Menu Strategy (${RANGE_OPTIONS.find((r) => r.id === range)?.label}) — ${report.quadrantCounts.puzzle} Puzzles & ${report.quadrantCounts.plowhorse} Plowhorses`,
        summary: aiStrategy.data.executive_summary,
        payload: {
          model: aiStrategy.model,
          pricing_actions: aiStrategy.data.pricing_actions,
          telegram_upsell_rules: aiStrategy.data.telegram_upsell_rules,
        },
      });
      toast.success('Saved to AI Insights Log', 'Persisted to ai_insights_log table.');
    } catch (err) {
      toast.error('Could not save insight', getErrorMessage(err));
    } finally {
      setSavingInsight(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <LoadingSkeleton variant="cards" count={4} label="Loading profit analytics…" />
        <LoadingSkeleton variant="table" count={6} label="Loading dish profitability…" />
      </div>
    );
  }
  if (error) return <ErrorState error={error} onRetry={() => void load()} />;

  const foodCostHealthy = report.blendedFoodCostPct > 0 && report.blendedFoodCostPct <= 38;
  const maxDailyRev = Math.max(1, ...report.dailySeries.map((d) => d.revenue));

  return (
    <div className="animate-fade-up space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-100">
              Menu Engineering & Profit Analytics
            </h1>
            <span className="rounded-full bg-brand-500/15 px-3 py-0.5 text-xs font-semibold text-brand-400">
              {mode === 'demo' ? '35-Day Demo Engine' : 'Live Production Data'}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Real dish-level COGS from <code className="font-mono text-xs text-brand-400">recipes × cost_per_unit</code>,
            profitability quadrants, and 7×24 rush-hour demand intelligence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date Window Switcher */}
          <div className="inline-flex rounded-full border border-slate-800 bg-slate-900/90 p-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  range === opt.id
                    ? 'bg-brand-500 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void load({ silent: true })}
            disabled={refreshing}
            className="btn-secondary rounded-full px-3.5 py-2 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleGenerateAiStrategy}
            disabled={aiLoading}
            className="btn-primary rounded-full px-4 py-2 text-xs"
          >
            {aiLoading ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Analyzing with Gemini...
              </>
            ) : (
              <>
                <Sparkles className="size-3.5" />
                AI Menu Strategy
              </>
            )}
          </button>
        </div>
      </div>

      {/* Transparent Live Mode Notice when production order volume is still low */}
      {mode === 'live' && report.orderCount < 10 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-brand-500/25 bg-brand-500/[0.07] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 size-4 shrink-0 text-brand-400" />
            <div className="text-xs leading-relaxed text-slate-300">
              <strong className="text-slate-100">
                Live Mode currently has {report.orderCount} {report.orderCount === 1 ? 'order' : 'orders'} in this window.
              </strong>{' '}
              Every dish’s real COGS & unit profit margin is already live from your Supabase recipes and ingredient costs,
              and the scatter matrix & 7×24 heatmap will fill automatically as real orders arrive.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMode('demo')}
            className="btn-secondary shrink-0 rounded-full px-3.5 py-1.5 text-xs"
          >
            Preview 35-Day Demo Data
          </button>
        </div>
      )}

      {/* Row 1: 4 Executive Profit KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Hero Card: Gross Profit */}
        <div className="hero-card-emerald keep-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white/85">Total Gross Profit</span>
            <TrendingUp className="size-4 text-white/90" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tracking-tight text-white">
            {formatCurrency(report.totalGrossProfit)}
          </p>
          <div className="mt-2.5 flex items-center gap-2 text-xs text-white/90">
            <span className="rounded-full bg-white/20 px-2 py-0.5 font-mono font-bold">
              {report.blendedMarginPct.toFixed(1)}% margin
            </span>
            <span className="truncate text-white/80">Rev {formatCurrency(report.totalRevenue)}</span>
          </div>
        </div>

        {/* Food Cost (COGS) */}
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Food Cost (COGS)</span>
            <Percent className="size-4 text-amber-400" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold text-slate-100">
            {formatCurrency(report.totalFoodCost)}
          </p>
          <div className="mt-2.5 flex items-center gap-2 text-xs">
            <span
              className={`rounded-full px-2 py-0.5 font-mono font-semibold ${
                report.blendedFoodCostPct === 0
                  ? 'bg-slate-800 text-slate-400'
                  : foodCostHealthy
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-400'
              }`}
            >
              {report.blendedFoodCostPct.toFixed(1)}% of sales
            </span>
            <span className="text-slate-500">Target &le; 38%</span>
          </div>
        </div>

        {/* Menu Mix Health */}
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Menu Mix Quadrants</span>
            <UtensilsCrossed className="size-4 text-brand-400" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <p className="font-mono text-2xl font-bold text-slate-100">{report.quadrantCounts.star}</p>
            <span className="text-xs font-semibold text-emerald-400">Stars</span>
            <span className="text-slate-600">·</span>
            <p className="font-mono text-2xl font-bold text-slate-100">{report.quadrantCounts.puzzle}</p>
            <span className="text-xs font-semibold text-violet-400">Puzzles</span>
          </div>
          <p className="mt-2.5 text-xs text-slate-400">
            {report.quadrantCounts.plowhorse} Plowhorses · {report.quadrantCounts.dog} Dogs across {report.dishes.length} dishes
          </p>
        </div>

        {/* Peak Demand Window */}
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Peak Rush Window</span>
            <Flame className="size-4 text-brand-400" />
          </div>
          <p className="mt-3 text-xl font-bold text-slate-100">
            {report.heatmap.busiestDay && report.heatmap.peakHour
              ? `${report.heatmap.busiestDay.label} · ${report.heatmap.peakHour.label}`
              : 'No orders yet'}
          </p>
          <p className="mt-2.5 text-xs text-slate-400">
            {report.orderCount} orders · {report.totalUnitsSold} dishes sold
            {report.heatmap.weekendLiftPct !== null && (
              <span className="ml-1.5 font-semibold text-brand-400">
                ({report.heatmap.weekendLiftPct >= 0 ? '+' : ''}
                {report.heatmap.weekendLiftPct}% Thu–Fri)
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Live Gemini AI Menu Engineering Strategy Output (when triggered) */}
      {aiStrategy && (
        <div className="card border-brand-500/35 bg-gradient-to-br from-brand-500/[0.08] via-slate-900 to-slate-900 p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-brand-400" />
                <h2 className="text-base font-bold text-slate-100">Gemini AI Menu & Pricing Strategy</h2>
                <span className="rounded-full bg-brand-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-brand-400">
                  {aiStrategy.model} · {aiStrategy.latencyMs}ms
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-200">{aiStrategy.data.executive_summary}</p>
            </div>
            <button
              type="button"
              onClick={handleSaveAiInsight}
              disabled={savingInsight}
              className="btn-secondary shrink-0 rounded-full px-3.5 py-1.5 text-xs"
            >
              {savingInsight ? <Loader2 className="size-3.5 animate-spin" /> : <BookmarkPlus className="size-3.5" />}
              Save to AI Log
            </button>
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-12">
            {/* Dish Pricing & Portion Actions */}
            <div className="space-y-2.5 lg:col-span-7">
              <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                Recommended Dish Actions
              </p>
              {aiStrategy.data.pricing_actions.map((act, idx) => {
                const qMeta = QUADRANT_META[act.quadrant] ?? QUADRANT_META.star;
                return (
                  <div
                    key={`${act.dish_name}-${idx}`}
                    className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-100">{act.dish_name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${qMeta.badgeClass}`}>
                        {qMeta.label}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{act.recommendation}</p>
                    <p className="mt-1 text-[11px] font-semibold text-brand-400">
                      Expected Impact: {act.expected_impact}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Telegram AI Bot Upsell Rules */}
            <div className="rounded-2xl border border-brand-500/25 bg-slate-950/60 p-4 lg:col-span-5">
              <p className="text-[11px] font-bold tracking-wider text-brand-400 uppercase">
                Telegram AI Bot Upsell Directives
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Push these directly into your Telegram bot prompt to boost Puzzles & clear high-stock perishables:
              </p>
              <ul className="mt-3 space-y-2.5">
                {aiStrategy.data.telegram_upsell_rules.map((rule, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 rounded-xl border border-slate-800/80 bg-slate-900/70 p-3 text-xs leading-relaxed text-slate-200"
                  >
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-500/20 font-mono text-[10px] font-bold text-brand-400">
                      {i + 1}
                    </span>
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Row 2: Menu Engineering 2×2 Scatter Matrix */}
      <MenuEngineeringMatrix
        dishes={report.dishes}
        popularityCutoff={report.popularityCutoff}
        marginCutoff={report.marginCutoff}
        selectedQuadrant={selectedQuadrant}
        onSelectQuadrant={setSelectedQuadrant}
      />

      {/* Row 3: Daily Revenue vs. Gross Profit Trend (real day-by-day bars) */}
      {report.dailySeries.length > 0 && (
        <div className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">Daily Revenue vs. Gross Profit</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Computed day-by-day across {report.dailySeries.length} active days (emerald = Gross Profit, amber = Recipe COGS).
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="size-2.5 rounded-sm bg-brand-500" /> Gross Profit
              </span>
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="size-2.5 rounded-sm bg-amber-400/70" /> Food Cost (COGS)
              </span>
            </div>
          </div>

          <div className="mt-5 flex h-44 items-end gap-1.5 overflow-x-auto pb-2">
            {report.dailySeries.map((day) => {
              const totalH = Math.max(6, (day.revenue / maxDailyRev) * 100);
              const profitShare = day.revenue > 0 ? Math.max(0, (day.grossProfit / day.revenue) * 100) : 0;
              return (
                <div
                  key={day.dateKey}
                  className="group flex h-full min-w-[20px] flex-1 flex-col items-center justify-end gap-1.5"
                  title={`${day.label}: ${day.orders} orders · Revenue ${formatCurrency(day.revenue)} · Profit ${formatCurrency(day.grossProfit)} · COGS ${formatCurrency(day.foodCost)}`}
                >
                  <div
                    className="flex w-full max-w-[30px] flex-col justify-end overflow-hidden rounded-t-md bg-amber-400/55 transition-all group-hover:brightness-110"
                    style={{ height: `${totalH}%` }}
                  >
                    <div
                      className="w-full bg-gradient-to-t from-brand-600 to-brand-400"
                      style={{ height: `${profitShare}%` }}
                    />
                  </div>
                  <span className="truncate font-mono text-[9px] text-slate-500">
                    {report.dailySeries.length <= 16 ? day.label : day.dateKey.slice(8)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Row 4: 7×24 Peak Hours Heatmap */}
      <PeakHoursHeatmap heatmap={report.heatmap} />

      {/* Row 5: Complete Dish Profitability & Recipe COGS Table */}
      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-800 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-100">Dish Profitability & Recipe COGS Ledger</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Click any dish row to expand its exact ingredient-by-ingredient cost formula.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter dishes..."
                className="rounded-full border border-slate-800 bg-slate-950/70 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
              />
            </div>

            <div className="w-48">
              <CustomSelect
                variant="pill"
                searchable={false}
                value={sortBy}
                onChange={(v) => setSortBy(v as SortKey)}
                icon={<ArrowDownUp className="size-3.5 text-brand-400" />}
                options={[
                  { value: 'totalGrossProfit', label: 'Sort: Total Profit' },
                  { value: 'marginPct', label: 'Sort: Margin %' },
                  { value: 'unitsSold', label: 'Sort: Units Sold' },
                  { value: 'foodCost', label: 'Sort: Food Cost' },
                  { value: 'price', label: 'Sort: Selling Price' },
                ]}
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800/80 bg-slate-950/50 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                <th className="px-5 py-3">Dish</th>
                <th className="px-4 py-3">Quadrant</th>
                <th className="px-4 py-3 text-right">Price</th>
                <th className="px-4 py-3 text-right">COGS</th>
                <th className="px-4 py-3 text-right">Unit Profit</th>
                <th className="px-4 py-3">Gross Margin</th>
                <th className="px-4 py-3 text-right">Units Sold</th>
                <th className="px-5 py-3 text-right">Total Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredTableDishes.map((dish: DishProfitRow) => {
                const qMeta = QUADRANT_META[dish.quadrant];
                const isExpanded = expandedDishId === dish.menuItemId;
                return (
                  <DishTableRow
                    key={dish.menuItemId}
                    dish={dish}
                    qMeta={qMeta}
                    isExpanded={isExpanded}
                    onToggle={() => setExpandedDishId(isExpanded ? null : dish.menuItemId)}
                  />
                );
              })}
              {filteredTableDishes.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                    No dishes match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function DishTableRow({
  dish,
  qMeta,
  isExpanded,
  onToggle,
}: {
  dish: DishProfitRow;
  qMeta: (typeof QUADRANT_META)[MenuQuadrant];
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const marginBarColor =
    dish.marginPct >= 65 ? 'bg-brand-500' : dish.marginPct >= 45 ? 'bg-amber-400' : 'bg-rose-400';

  return (
    <>
      <tr
        onClick={onToggle}
        className="cursor-pointer transition hover:bg-slate-950/50"
      >
        <td className="px-5 py-3.5">
          <div className="flex items-center gap-2">
            {isExpanded ? (
              <ChevronUp className="size-3.5 shrink-0 text-brand-400" />
            ) : (
              <ChevronDown className="size-3.5 shrink-0 text-slate-500" />
            )}
            <div>
              <p className="font-semibold text-slate-100">{dish.name}</p>
              <p className="text-[11px] text-slate-500">
                {dish.category}
                {!dish.isAvailable && ' · Unavailable'}
                {!dish.hasRecipe && ' · Missing recipe'}
              </p>
            </div>
          </div>
        </td>
        <td className="px-4 py-3.5">
          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${qMeta.badgeClass}`}>
            {qMeta.label}
          </span>
        </td>
        <td className="px-4 py-3.5 text-right font-mono font-semibold text-slate-200">
          {formatCurrency(dish.price)}
        </td>
        <td className="px-4 py-3.5 text-right font-mono text-amber-400">
          {formatCurrency(dish.foodCost)}
        </td>
        <td className="px-4 py-3.5 text-right font-mono font-semibold text-brand-400">
          {formatCurrency(dish.contributionMargin)}
        </td>
        <td className="px-4 py-3.5">
          <div className="flex items-center gap-2">
            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full rounded-full ${marginBarColor}`}
                style={{ width: `${Math.max(0, Math.min(100, dish.marginPct))}%` }}
              />
            </div>
            <span className="font-mono font-semibold text-slate-200">{dish.marginPct.toFixed(1)}%</span>
          </div>
        </td>
        <td className="px-4 py-3.5 text-right font-mono font-semibold text-slate-200">
          {dish.unitsSold}
        </td>
        <td className="px-5 py-3.5 text-right font-mono font-bold text-slate-100">
          {formatCurrency(dish.totalGrossProfit)}
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-slate-950/60">
          <td colSpan={8} className="px-6 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex-1">
                <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                  Recipe Bill of Materials Cost Formula
                </p>
                {dish.ingredientCosts.length === 0 ? (
                  <p className="mt-1.5 text-xs text-amber-400">
                    No recipe ingredients configured for this dish yet.
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {dish.ingredientCosts.map((c) => (
                      <span
                        key={c.ingredientId}
                        className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-300"
                      >
                        {c.name}: {c.quantity} {c.unit} × {formatCurrency(c.unitCost)} ={' '}
                        <strong className="text-amber-400">{formatCurrency(c.lineCost)}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2 text-xs sm:max-w-xs">
                <p className="font-bold text-brand-400">Action Recommendation</p>
                <p className="mt-0.5 text-slate-300">{qMeta.actionHint}</p>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
