import { useMemo, useState } from 'react';
import { Award, Gem, Layers, Sparkles, TrendingDown, Zap } from 'lucide-react';
import { formatCurrency } from '../../lib/format';
import type { DishProfitRow, MenuQuadrant } from '../../lib/menuAnalytics';

export const QUADRANT_META: Record<
  MenuQuadrant,
  {
    label: string;
    plural: string;
    shortAdvice: string;
    actionHint: string;
    colorHex: string;
    badgeClass: string;
    tintClass: string;
    icon: typeof Award;
  }
> = {
  star: {
    label: 'Star',
    plural: 'Stars',
    shortAdvice: 'High Profit · High Popularity',
    actionHint: 'Protect recipe quality & feature prominently in Telegram AI menus.',
    colorHex: '#10b981',
    badgeClass: 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30',
    tintClass: 'border-emerald-500/25 bg-emerald-500/[0.06]',
    icon: Award,
  },
  plowhorse: {
    label: 'Plowhorse',
    plural: 'Plowhorses',
    shortAdvice: 'Tighter Margin · High Popularity',
    actionHint: 'Nudge price +10–15 EGP, trim costly garnish, or pair with high-margin drinks.',
    colorHex: '#f59e0b',
    badgeClass: 'bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30',
    tintClass: 'border-amber-500/25 bg-amber-500/[0.06]',
    icon: Zap,
  },
  puzzle: {
    label: 'Puzzle',
    plural: 'Puzzles',
    shortAdvice: 'High Profit · Lower Popularity',
    actionHint: 'Prime upsell target! Instruct the Telegram AI bot to recommend this dish more.',
    colorHex: '#8b5cf6',
    badgeClass: 'bg-violet-500/15 text-violet-400 ring-1 ring-violet-500/30',
    tintClass: 'border-violet-500/25 bg-violet-500/[0.06]',
    icon: Gem,
  },
  dog: {
    label: 'Dog',
    plural: 'Dogs',
    shortAdvice: 'Low Profit · Low Popularity',
    actionHint: 'Re-engineer ingredient cost, reprice, or retire from the menu.',
    colorHex: '#f43f5e',
    badgeClass: 'bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30',
    tintClass: 'border-rose-500/25 bg-rose-500/[0.06]',
    icon: TrendingDown,
  },
};

interface Props {
  dishes: DishProfitRow[];
  popularityCutoff: number;
  marginCutoff: number;
  selectedQuadrant: MenuQuadrant | 'all';
  onSelectQuadrant: (q: MenuQuadrant | 'all') => void;
}

export function MenuEngineeringMatrix({
  dishes,
  popularityCutoff,
  marginCutoff,
  selectedQuadrant,
  onSelectQuadrant,
}: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const visibleDishes = useMemo(
    () => (selectedQuadrant === 'all' ? dishes : dishes.filter((d) => d.quadrant === selectedQuadrant)),
    [dishes, selectedQuadrant],
  );

  const activeDish = useMemo(() => {
    const id = hoveredId ?? selectedId;
    if (id) {
      const found = dishes.find((d) => d.menuItemId === id);
      if (found) return found;
    }
    return visibleDishes[0] ?? dishes[0] ?? null;
  }, [hoveredId, selectedId, visibleDishes, dishes]);

  // SVG coordinate system
  const W = 680;
  const H = 370;
  const pad = { top: 34, right: 28, bottom: 44, left: 60 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { maxX, minY, maxY, maxProfit } = useMemo(() => {
    const maxUnits = Math.max(popularityCutoff * 2.1, ...dishes.map((d) => d.unitsSold), 5);
    const margins = dishes.map((d) => d.contributionMargin);
    const loY = Math.min(0, ...margins);
    const hiY = Math.max(marginCutoff * 1.9, ...margins, 40);
    const hiProfit = Math.max(1, ...dishes.map((d) => Math.max(0, d.totalGrossProfit)));
    return { maxX: maxUnits * 1.12, minY: loY, maxY: hiY * 1.12, maxProfit: hiProfit };
  }, [dishes, popularityCutoff, marginCutoff]);

  const toX = (units: number) => pad.left + (Math.max(0, units) / maxX) * plotW;
  const toY = (margin: number) =>
    pad.top + plotH - ((margin - minY) / Math.max(1, maxY - minY)) * plotH;

  const cutX = Math.min(pad.left + plotW - 12, Math.max(pad.left + 12, toX(popularityCutoff)));
  const cutY = Math.min(pad.top + plotH - 12, Math.max(pad.top + 12, toY(marginCutoff)));

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => minY + t * (maxY - minY));
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(t * maxX));

  return (
    <div className="card p-5 sm:p-6">
      {/* Header + Quadrant Filter Pills */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-100">Menu Engineering Matrix</h2>
            <span className="rounded-full bg-brand-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-brand-400">
              2×2 Profit vs. Popularity
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Bubble size = Total Gross Profit · Dashed lines = 70% Popularity Rule ({popularityCutoff} units) & Avg Margin ({formatCurrency(marginCutoff)})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'star', 'plowhorse', 'puzzle', 'dog'] as const).map((q) => {
            const active = selectedQuadrant === q;
            const label = q === 'all' ? `All (${dishes.length})` : `${QUADRANT_META[q].plural} (${dishes.filter((d) => d.quadrant === q).length})`;
            return (
              <button
                key={q}
                type="button"
                onClick={() => onSelectQuadrant(q)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? 'bg-brand-500 text-white shadow-sm'
                    : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: Scatter Plot (Left 7 cols) + Live Dish Inspector (Right 5 cols) */}
      <div className="mt-5 grid gap-5 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/50 p-2 sm:p-3">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="h-auto w-full select-none"
              role="img"
              aria-label="Menu Engineering 2x2 Scatter Chart"
            >
              {/* 4 Subtle Quadrant Background Tints */}
              {/* Top-Left: Puzzles (High Margin, Lower Popularity) */}
              <rect
                x={pad.left}
                y={pad.top}
                width={Math.max(0, cutX - pad.left)}
                height={Math.max(0, cutY - pad.top)}
                fill="rgba(139, 92, 246, 0.07)"
              />
              {/* Top-Right: Stars (High Margin, High Popularity) */}
              <rect
                x={cutX}
                y={pad.top}
                width={Math.max(0, pad.left + plotW - cutX)}
                height={Math.max(0, cutY - pad.top)}
                fill="rgba(16, 185, 129, 0.09)"
              />
              {/* Bottom-Left: Dogs (Low Margin, Low Popularity) */}
              <rect
                x={pad.left}
                y={cutY}
                width={Math.max(0, cutX - pad.left)}
                height={Math.max(0, pad.top + plotH - cutY)}
                fill="rgba(244, 63, 94, 0.06)"
              />
              {/* Bottom-Right: Plowhorses (Low Margin, High Popularity) */}
              <rect
                x={cutX}
                y={cutY}
                width={Math.max(0, pad.left + plotW - cutX)}
                height={Math.max(0, pad.top + plotH - cutY)}
                fill="rgba(245, 158, 11, 0.07)"
              />

              {/* Gridlines */}
              {yTicks.map((val, i) => {
                const y = toY(val);
                return (
                  <g key={`y-${i}`}>
                    <line
                      x1={pad.left}
                      y1={y}
                      x2={pad.left + plotW}
                      y2={y}
                      stroke="currentColor"
                      className="text-slate-800"
                      strokeWidth="1"
                    />
                    <text
                      x={pad.left - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-500 font-mono text-[10px]"
                    >
                      {Math.round(val)}
                    </text>
                  </g>
                );
              })}

              {xTicks.map((val, i) => {
                const x = toX(val);
                return (
                  <g key={`x-${i}`}>
                    <line
                      x1={x}
                      y1={pad.top}
                      x2={x}
                      y2={pad.top + plotH}
                      stroke="currentColor"
                      className="text-slate-800/70"
                      strokeWidth="1"
                    />
                    <text
                      x={x}
                      y={pad.top + plotH + 18}
                      textAnchor="middle"
                      className="fill-slate-500 font-mono text-[10px]"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {/* Benchmark Crosshairs */}
              <line
                x1={cutX}
                y1={pad.top}
                x2={cutX}
                y2={pad.top + plotH}
                stroke="#34d399"
                strokeOpacity="0.45"
                strokeWidth="1.5"
                strokeDasharray="5 4"
              />
              <line
                x1={pad.left}
                y1={cutY}
                x2={pad.left + plotW}
                y2={cutY}
                stroke="#34d399"
                strokeOpacity="0.45"
                strokeWidth="1.5"
                strokeDasharray="5 4"
              />

              {/* Quadrant Corner Labels */}
              <text x={pad.left + 10} y={pad.top + 16} className="fill-violet-400 text-[10px] font-bold tracking-wider uppercase">
                ◆ PUZZLES · Upsell
              </text>
              <text x={pad.left + plotW - 10} y={pad.top + 16} textAnchor="end" className="fill-emerald-400 text-[10px] font-bold tracking-wider uppercase">
                ★ STARS · Protect
              </text>
              <text x={pad.left + 10} y={pad.top + plotH - 10} className="fill-rose-400 text-[10px] font-bold tracking-wider uppercase">
                ● DOGS · Rethink
              </text>
              <text x={pad.left + plotW - 10} y={pad.top + plotH - 10} textAnchor="end" className="fill-amber-400 text-[10px] font-bold tracking-wider uppercase">
                ⚡ PLOWHORSES · Reprice
              </text>

              {/* Axis Titles */}
              <text
                x={pad.left + plotW / 2}
                y={H - 8}
                textAnchor="middle"
                className="fill-slate-400 text-[11px] font-semibold"
              >
                Popularity — Units Sold
              </text>
              <text
                x={16}
                y={pad.top + plotH / 2}
                textAnchor="middle"
                transform={`rotate(-90 16 ${pad.top + plotH / 2})`}
                className="fill-slate-400 text-[11px] font-semibold"
              >
                Unit Profit Margin (EGP)
              </text>

              {/* Bubbles */}
              {visibleDishes.map((dish) => {
                const cx = toX(dish.unitsSold);
                const cy = toY(dish.contributionMargin);
                const ratio = Math.sqrt(Math.max(0, dish.totalGrossProfit) / maxProfit);
                const r = 7 + ratio * 15;
                const meta = QUADRANT_META[dish.quadrant];
                const isActive = activeDish?.menuItemId === dish.menuItemId;
                const placeLabelLeft = cx > pad.left + plotW * 0.72;

                return (
                  <g
                    key={dish.menuItemId}
                    className="cursor-pointer transition-opacity"
                    onMouseEnter={() => setHoveredId(dish.menuItemId)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => setSelectedId(dish.menuItemId)}
                  >
                    {isActive && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r + 5}
                        fill={meta.colorHex}
                        fillOpacity="0.22"
                        stroke={meta.colorHex}
                        strokeWidth="1.5"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill={meta.colorHex}
                      fillOpacity={isActive ? 0.92 : 0.72}
                      stroke={isActive ? '#ffffff' : meta.colorHex}
                      strokeWidth={isActive ? 2 : 1.2}
                    />
                    <text
                      x={placeLabelLeft ? cx - r - 6 : cx + r + 6}
                      y={cy + 3.5}
                      textAnchor={placeLabelLeft ? 'end' : 'start'}
                      className={`text-[10.5px] font-semibold transition-all ${
                        isActive ? 'fill-slate-100' : 'fill-slate-400'
                      }`}
                    >
                      {dish.name.length > 20 ? `${dish.name.slice(0, 19)}…` : dish.name}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Right Panel: Selected Dish Cost & Strategy Inspector */}
        <div className="xl:col-span-5">
          {activeDish ? (
            <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-800 bg-slate-950/50 p-4 sm:p-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                      {activeDish.category}
                    </p>
                    <h3 className="mt-0.5 text-lg font-bold text-slate-100">{activeDish.name}</h3>
                  </div>
                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${QUADRANT_META[activeDish.quadrant].badgeClass}`}>
                    {(() => {
                      const QIcon = QUADRANT_META[activeDish.quadrant].icon;
                      return <QIcon className="size-3.5" />;
                    })()}
                    {QUADRANT_META[activeDish.quadrant].label}
                  </span>
                </div>

                {/* Strategic Action Box */}
                <div className={`mt-3 rounded-xl border p-3 text-xs ${QUADRANT_META[activeDish.quadrant].tintClass}`}>
                  <p className="flex items-center gap-1.5 font-bold text-slate-100">
                    <Sparkles className="size-3.5 text-brand-400" />
                    {QUADRANT_META[activeDish.quadrant].shortAdvice}
                  </p>
                  <p className="mt-1 leading-relaxed text-slate-300">
                    {QUADRANT_META[activeDish.quadrant].actionHint}
                  </p>
                </div>

                {/* Dish Unit Economics Grid */}
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                    <p className="text-[11px] text-slate-500">Selling Price</p>
                    <p className="mt-0.5 font-mono text-base font-bold text-slate-100">
                      {formatCurrency(activeDish.price)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                    <p className="text-[11px] text-slate-500">Recipe COGS</p>
                    <p className="mt-0.5 font-mono text-base font-bold text-amber-400">
                      {formatCurrency(activeDish.foodCost)}
                      <span className="ml-1.5 text-[11px] font-medium text-slate-400">
                        ({activeDish.foodCostPct.toFixed(0)}%)
                      </span>
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                    <p className="text-[11px] text-slate-500">Unit Profit Margin</p>
                    <p className="mt-0.5 font-mono text-base font-bold text-brand-400">
                      {formatCurrency(activeDish.contributionMargin)}
                      <span className="ml-1.5 text-[11px] font-medium text-slate-400">
                        ({activeDish.marginPct.toFixed(0)}%)
                      </span>
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                    <p className="text-[11px] text-slate-500">Period Contribution</p>
                    <p className="mt-0.5 font-mono text-base font-bold text-slate-100">
                      {formatCurrency(activeDish.totalGrossProfit)}
                      <span className="ml-1.5 text-[11px] font-medium text-slate-400">
                        ({activeDish.unitsSold} sold)
                      </span>
                    </p>
                  </div>
                </div>

                {/* Live Recipe BOM Cost Breakdown */}
                <div className="mt-4">
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    <Layers className="size-3.5 text-brand-400" />
                    Recipe Cost Breakdown ({activeDish.ingredientCosts.length} ingredients)
                  </p>
                  {activeDish.ingredientCosts.length === 0 ? (
                    <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-300">
                      No recipe linked yet. Add ingredients in the Recipes page to calculate exact COGS.
                    </p>
                  ) : (
                    <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                      {activeDish.ingredientCosts.map((ing) => (
                        <div
                          key={ing.ingredientId}
                          className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/60 px-3 py-1.5 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-slate-200">{ing.name}</span>
                            <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                              {ing.quantity} {ing.unit} × {formatCurrency(ing.unitCost)}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono font-semibold text-slate-200">
                            {ing.missingCost ? 'No cost' : formatCurrency(ing.lineCost)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <p className="mt-3 text-[11px] text-slate-500">
                Click or hover any bubble on the chart to inspect its live recipe COGS and margin.
              </p>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
              Add menu items and recipes to unlock the Menu Engineering Matrix.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
