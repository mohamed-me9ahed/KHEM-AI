import { useState } from 'react';
import { CalendarClock, Flame, Sun, Moon, TrendingUp } from 'lucide-react';
import { formatCurrency } from '../../lib/format';
import { formatHourRange, type HeatmapCell, type PeakHoursAnalytics } from '../../lib/menuAnalytics';

interface Props {
  heatmap: PeakHoursAnalytics;
}

type HeatMetric = 'orders' | 'revenue';

function intensityClass(ratio: number): string {
  if (ratio <= 0) return 'bg-slate-900/70 border-slate-800/70 text-slate-600';
  if (ratio < 0.25) return 'bg-emerald-500/15 border-emerald-500/20 text-emerald-400';
  if (ratio < 0.5) return 'bg-emerald-500/35 border-emerald-500/35 text-emerald-200';
  if (ratio < 0.78) return 'bg-emerald-500/65 border-emerald-400/50 text-white keep-white';
  return 'bg-emerald-500 border-emerald-300 text-white keep-white shadow-sm shadow-emerald-500/30';
}

export function PeakHoursHeatmap({ heatmap }: Props) {
  const [metric, setMetric] = useState<HeatMetric>('orders');
  const [hovered, setHovered] = useState<HeatmapCell | null>(null);

  const maxVal = metric === 'orders' ? heatmap.maxOrders : heatmap.maxRevenue;
  const totalShiftOrders = Math.max(1, heatmap.lunchOrders + heatmap.dinnerOrders);
  const dinnerSharePct = Math.round((heatmap.dinnerOrders / totalShiftOrders) * 100);

  return (
    <div className="card p-5 sm:p-6">
      {/* Header + Metric Switch */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <CalendarClock className="size-4 text-brand-400" />
            <h2 className="text-base font-bold text-slate-100">Peak Hours Heatmap (7 Days × 24 Hours)</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Spot exact Cairo lunch, dinner, and Thursday–Friday weekend rush windows for smarter kitchen staffing & prep.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-full border border-slate-800 bg-slate-950/70 p-0.5">
            {(['orders', 'revenue'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMetric(m)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  metric === m ? 'bg-brand-500 text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {m === 'orders' ? 'Order Volume' : 'Revenue (EGP)'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Cell Inspector Banner */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-slate-950/60 px-3.5 py-2 text-xs">
        {hovered ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-bold text-brand-400">
              {hovered.dayLabel} · {formatHourRange(hovered.hour)}
            </span>
            <span className="text-slate-200">
              <strong className="font-mono">{hovered.orderCount}</strong> {hovered.orderCount === 1 ? 'order' : 'orders'}
            </span>
            <span className="text-slate-200">
              Revenue: <strong className="font-mono text-brand-400">{formatCurrency(hovered.revenue)}</strong>
            </span>
            {hovered.orderCount > 0 && (
              <span className="text-slate-400">
                Avg Ticket: <strong className="font-mono text-slate-200">{formatCurrency(hovered.avgOrderValue)}</strong>
              </span>
            )}
          </div>
        ) : (
          <span className="text-slate-400">
            Hover or tap any hour block below to inspect exact orders, revenue, and average ticket size.
          </span>
        )}

        {/* Intensity Legend */}
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <span>Quiet</span>
          <span className="size-3 rounded-[4px] border border-slate-800 bg-slate-900/70" />
          <span className="size-3 rounded-[4px] border border-emerald-500/20 bg-emerald-500/15" />
          <span className="size-3 rounded-[4px] border border-emerald-500/35 bg-emerald-500/35" />
          <span className="size-3 rounded-[4px] border border-emerald-400/50 bg-emerald-500/65" />
          <span className="size-3 rounded-[4px] border border-emerald-300 bg-emerald-500" />
          <span>Peak Rush</span>
        </div>
      </div>

      {/* 7 × 24 Matrix Grid */}
      <div className="mt-4 overflow-x-auto pb-2">
        <div className="min-w-[740px]">
          {/* Hour Headers */}
          <div className="mb-1.5 grid grid-cols-[54px_repeat(24,minmax(0,1fr))] gap-1 text-center font-mono text-[10px] text-slate-500">
            <div />
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className={h === heatmap.peakHour?.hour ? 'font-bold text-brand-400' : ''}>
                {h === 0 ? '12a' : h < 12 ? `${h}` : h === 12 ? '12p' : `${h - 12}`}
              </div>
            ))}
          </div>

          {/* 7 Day Rows */}
          <div className="space-y-1">
            {heatmap.grid.map((row, dayIdx) => {
              const dayLabel = heatmap.days[dayIdx];
              const isWeekend = dayLabel === 'Thu' || dayLabel === 'Fri';
              return (
                <div key={dayLabel} className="grid grid-cols-[54px_repeat(24,minmax(0,1fr))] items-center gap-1">
                  <div className="flex items-center gap-1 pr-1 text-xs font-semibold">
                    <span className={isWeekend ? 'text-brand-400' : 'text-slate-400'}>{dayLabel}</span>
                    {isWeekend && <span className="size-1.5 rounded-full bg-brand-400" title="Cairo Weekend" />}
                  </div>

                  {row.map((cell) => {
                    const val = metric === 'orders' ? cell.orderCount : cell.revenue;
                    const ratio = maxVal > 0 ? val / maxVal : 0;
                    const isHovered = hovered?.dayIndex === cell.dayIndex && hovered?.hour === cell.hour;

                    return (
                      <button
                        key={cell.hour}
                        type="button"
                        onMouseEnter={() => setHovered(cell)}
                        onFocus={() => setHovered(cell)}
                        onClick={() => setHovered(cell)}
                        className={`flex h-7 items-center justify-center rounded-md border font-mono text-[10px] font-semibold transition-transform ${intensityClass(ratio)} ${
                          isHovered ? 'scale-110 ring-2 ring-brand-400' : 'hover:scale-105'
                        }`}
                        title={`${cell.dayLabel} ${formatHourRange(cell.hour)}: ${cell.orderCount} orders · ${formatCurrency(cell.revenue)}`}
                      >
                        {cell.orderCount > 0 ? (metric === 'orders' ? cell.orderCount : Math.round(cell.revenue / 100) / 10 + 'k') : ''}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Staffing & Prep Insights Strip */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <Flame className="size-3.5 text-brand-400" /> Busiest Day
          </p>
          <p className="mt-1 text-sm font-bold text-slate-100">
            {heatmap.busiestDay ? `${heatmap.busiestDay.label} (${heatmap.busiestDay.orders} orders)` : 'No orders yet'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <Moon className="size-3.5 text-violet-400" /> Peak Rush Hour
          </p>
          <p className="mt-1 text-sm font-bold text-slate-100">
            {heatmap.peakHour ? `${heatmap.peakHour.label} (${heatmap.peakHour.orders} orders)` : 'No orders yet'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <Sun className="size-3.5 text-amber-400" /> Shift Split (Lunch vs. Dinner)
          </p>
          <p className="mt-1 text-sm font-bold text-slate-100">
            {heatmap.lunchOrders + heatmap.dinnerOrders > 0
              ? `${100 - dinnerSharePct}% Lunch · ${dinnerSharePct}% Dinner`
              : 'Waiting for orders'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <TrendingUp className="size-3.5 text-brand-400" /> Thu–Fri Weekend Surge
          </p>
          <p className="mt-1 text-sm font-bold text-brand-400">
            {heatmap.weekendLiftPct !== null
              ? `${heatmap.weekendLiftPct >= 0 ? '+' : ''}${heatmap.weekendLiftPct}% vs. weekdays`
              : 'Needs multi-day data'}
          </p>
        </div>
      </div>
    </div>
  );
}
