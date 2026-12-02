import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BarChart3,
  Check,
  MoreVertical,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatCurrency, formatNumber } from '../../lib/format';
import type { DashboardStats } from '../../services/khemApi';
import type { DailySalesGoalsConfig } from '../../types/database';

interface DailySalesGoalCardProps {
  stats: DashboardStats;
  goalsConfig: DailySalesGoalsConfig | null | undefined;
  onSaveGoal: (nextConfig: DailySalesGoalsConfig, todayGoal: number) => Promise<void>;
}

const TOTAL_SEGMENTS = 26;
const GOAL_PRESETS = [5000, 10000, 15000, 25000, 50000];
const LOCAL_GOAL_KEY = 'khem.dailySalesGoals.v1';

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readLocalGoalFallback(): DailySalesGoalsConfig {
  try {
    const raw = localStorage.getItem(LOCAL_GOAL_KEY);
    if (!raw) return { default_goal: 10000, by_date: {} };
    const parsed = JSON.parse(raw) as Partial<DailySalesGoalsConfig>;
    return {
      default_goal:
        typeof parsed.default_goal === 'number' && parsed.default_goal > 0 ? parsed.default_goal : 10000,
      by_date: parsed.by_date && typeof parsed.by_date === 'object' ? parsed.by_date : {},
    };
  } catch {
    return { default_goal: 10000, by_date: {} };
  }
}

export function writeLocalGoalFallback(config: DailySalesGoalsConfig): void {
  try {
    localStorage.setItem(LOCAL_GOAL_KEY, JSON.stringify(config));
  } catch {
    /* ignore storage error */
  }
}

export function DailySalesGoalCard({ stats, goalsConfig, onSaveGoal }: DailySalesGoalCardProps) {
  const todayKey = useMemo(() => getLocalDateKey(), []);
  const todayLabel = useMemo(
    () => new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
    [],
  );

  const effectiveConfig: DailySalesGoalsConfig = useMemo(() => {
    const local = readLocalGoalFallback();
    if (!goalsConfig) return local;
    return {
      default_goal:
        typeof goalsConfig.default_goal === 'number' && goalsConfig.default_goal > 0
          ? goalsConfig.default_goal
          : local.default_goal,
      by_date: {
        ...local.by_date,
        ...(goalsConfig.by_date ?? {}),
      },
    };
  }, [goalsConfig]);

  const activeGoal = useMemo(() => {
    const daySpecific = effectiveConfig.by_date?.[todayKey];
    if (typeof daySpecific === 'number' && daySpecific > 0) return daySpecific;
    return effectiveConfig.default_goal > 0 ? effectiveConfig.default_goal : 10000;
  }, [effectiveConfig, todayKey]);

  const isCustomForToday = typeof effectiveConfig.by_date?.[todayKey] === 'number';

  const [editing, setEditing] = useState(false);
  const [draftGoal, setDraftGoal] = useState(String(activeGoal));
  const [applyAsDefault, setApplyAsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraftGoal(String(activeGoal));
    }
  }, [activeGoal, editing]);

  // Strictly non-cancelled revenue & sales count for today
  const salesCount = stats.ordersToday;
  const totalSales = stats.revenueToday;
  const rawPct = activeGoal > 0 ? (totalSales / activeGoal) * 100 : 0;
  const clampedPct = Math.min(100, Math.max(0, rawPct));
  const filledSegments =
    totalSales <= 0 ? 0 : Math.max(1, Math.min(TOTAL_SEGMENTS, Math.round((clampedPct / 100) * TOTAL_SEGMENTS)));
  const remainingEgp = Math.max(0, activeGoal - totalSales);
  const exceededEgp = Math.max(0, totalSales - activeGoal);
  const goalReached = activeGoal > 0 && totalSales >= activeGoal;

  const displayPct = rawPct >= 100 ? `${Math.round(rawPct)}%` : `${rawPct.toFixed(1)}%`;

  const salesDeltaLabel =
    stats.ordersChangePct !== null
      ? `${stats.ordersChangePct > 0 ? '+' : ''}${stats.ordersChangePct}%`
      : salesCount > 0
        ? 'New'
        : '0%';
  const salesDeltaDown = stats.ordersChangePct !== null && stats.ordersChangePct < 0;

  const revDeltaLabel =
    stats.revenueChangePct !== null
      ? `${stats.revenueChangePct > 0 ? '+' : ''}${stats.revenueChangePct}%`
      : totalSales > 0
        ? 'New'
        : '0%';
  const revDeltaDown = stats.revenueChangePct !== null && stats.revenueChangePct < 0;

  // Build 26 radial capsule segments along a 180-degree semi-circle
  const segments = useMemo(() => {
    const cx = 160;
    const cy = 152;
    const radius = 114;
    return Array.from({ length: TOTAL_SEGMENTS }, (_, idx) => {
      // Sweep from 180° (left) to 0° (right)
      const angleDeg = 180 - (idx / (TOTAL_SEGMENTS - 1)) * 180;
      const rad = (angleDeg * Math.PI) / 180;
      const x = cx + radius * Math.cos(rad);
      const y = cy - radius * Math.sin(rad);
      // Rotate each capsule radially pointing toward the center
      const rotDeg = -angleDeg;
      return { idx, x, y, rotDeg };
    });
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const numeric = Math.round(Number(draftGoal));
    if (!Number.isFinite(numeric) || numeric <= 0) return;

    const nextConfig: DailySalesGoalsConfig = {
      default_goal: applyAsDefault ? numeric : effectiveConfig.default_goal,
      by_date: {
        ...(effectiveConfig.by_date ?? {}),
        [todayKey]: numeric,
      },
    };

    setSaving(true);
    try {
      writeLocalGoalFallback(nextConfig);
      await onSaveGoal(nextConfig, numeric);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card animate-fade-up relative flex flex-col justify-between p-5 sm:p-6">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BarChart3 className="size-4 shrink-0 text-slate-200" />
          <h3 className="truncate text-base font-bold text-slate-100">Sales Overview</h3>
          <span className="hidden rounded-full border border-slate-800 bg-slate-950/70 px-2.5 py-0.5 text-[11px] font-semibold text-slate-400 sm:inline-flex">
            Today · {todayLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-brand-500/40 hover:text-slate-100"
            title="Adjust today's daily sales goal"
          >
            <Target className="size-3 text-brand-400" />
            <span className="font-mono">{formatCurrency(activeGoal)}</span>
          </button>
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            aria-label="Adjust daily sales goal"
            title="Adjust daily sales goal"
            className={`grid size-8 place-items-center rounded-full border transition ${
              editing
                ? 'border-brand-500/40 bg-brand-500/15 text-brand-400'
                : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-100'
            }`}
          >
            {editing ? <X className="size-4" /> : <MoreVertical className="size-4" />}
          </button>
        </div>
      </div>

      {/* Inline Daily Sales Goal Editor */}
      {editing && (
        <form
          onSubmit={handleSave}
          className="animate-fade-up mt-4 rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-100">Adjust Sales Goal for {todayLabel}</p>
              <p className="text-[11px] text-slate-400">
                Set a custom target for today (e.g. higher on weekends). Cancelled orders are never counted.
              </p>
            </div>
            {isCustomForToday && (
              <span className="rounded-md bg-brand-500/15 px-2 py-0.5 text-[10px] font-bold text-brand-400">
                Custom Today
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs font-semibold text-slate-500">
                EGP
              </span>
              <input
                type="number"
                min={100}
                step={100}
                value={draftGoal}
                onChange={(e) => setDraftGoal(e.target.value)}
                autoFocus
                required
                className="input py-2 pl-12 font-mono text-sm font-bold"
                placeholder="10000"
              />
            </div>
            <button
              type="submit"
              disabled={saving || !Number(draftGoal) || Number(draftGoal) <= 0}
              className="btn-primary shrink-0 px-4 py-2 text-xs"
            >
              <Check className="size-3.5" />
              <span>{saving ? 'Saving...' : 'Save Goal'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap gap-1.5">
              {GOAL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDraftGoal(String(preset))}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                    Number(draftGoal) === preset
                      ? 'border-brand-500/50 bg-brand-500/15 text-brand-400'
                      : 'border-slate-800 bg-[var(--app-surface)] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {preset >= 1000 ? `${preset / 1000}K` : preset}
                </button>
              ))}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-slate-400">
              <input
                type="checkbox"
                checked={applyAsDefault}
                onChange={(e) => setApplyAsDefault(e.target.checked)}
                className="size-3.5 rounded accent-brand-500"
              />
              <span>Also save as default daily goal</span>
            </label>
          </div>
        </form>
      )}

      {/* Main 2-Column Content (Exact Sales Overview Layout) */}
      <div className="mt-5 grid grid-cols-1 items-center gap-5 md:grid-cols-[minmax(195px,0.82fr)_1.25fr]">
        {/* Left Stack: 2 Metric Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-1">
          {/* Card A: Number of Sales (Today, non-cancelled) */}
          <div className="rounded-2xl border border-slate-800/80 bg-[var(--app-surface-elevated)] p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium leading-snug text-slate-400">
                Number of
                <br />
                Sales
              </p>
              <span
                className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                  salesDeltaDown
                    ? 'bg-rose-500/15 text-rose-400'
                    : 'bg-brand-500 text-white keep-white'
                }`}
                title={`Today: ${salesCount} valid sales vs. Yesterday: ${stats.ordersYesterday}`}
              >
                <span>{salesDeltaLabel}</span>
                {salesDeltaDown ? <TrendingDown className="size-3" /> : <TrendingUp className="size-3" />}
              </span>
            </div>
            <p className="mt-3 font-mono text-2xl font-extrabold tracking-tight text-slate-100 tabular-nums">
              {formatNumber(salesCount)}
            </p>
            {stats.cancelledToday > 0 && (
              <p className="mt-1 text-[10.5px] text-slate-500">
                Excludes {stats.cancelledToday} cancelled today
              </p>
            )}
          </div>

          {/* Card B: Total Sales (Today, non-cancelled revenue) */}
          <div className="rounded-2xl border border-slate-800/80 bg-[var(--app-surface-elevated)] p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium leading-snug text-slate-400">Total Sales</p>
              <span
                className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                  revDeltaDown
                    ? 'bg-rose-500/15 text-rose-400'
                    : 'bg-slate-800 text-slate-100 ring-1 ring-slate-700'
                }`}
                title={`Today: ${formatCurrency(totalSales)} vs. Yesterday: ${formatCurrency(stats.revenueYesterday)}`}
              >
                <span>{revDeltaLabel}</span>
                {revDeltaDown ? <TrendingDown className="size-3" /> : <TrendingUp className="size-3" />}
              </span>
            </div>
            <p className="mt-3 font-mono text-2xl font-extrabold tracking-tight text-slate-100 tabular-nums">
              {formatCurrency(totalSales)}
            </p>
            <p className="mt-1 text-[10.5px] text-slate-500">
              Avg. {formatCurrency(stats.avgOrderValue)} / sale
            </p>
          </div>
        </div>

        {/* Right Column: Segmented Semi-Circle Gauge + Bottom Insight Pill */}
        <div className="flex flex-col items-center justify-between">
          <div className="relative flex w-full max-w-[320px] flex-col items-center">
            <svg viewBox="0 0 320 170" className="w-full overflow-visible" role="img" aria-label={`Daily sales goal ${displayPct}`}>
              {segments.map((seg) => {
                const isFilled = seg.idx < filledSegments;
                return (
                  <rect
                    key={seg.idx}
                    x={-13}
                    y={-4.2}
                    width={26}
                    height={8.4}
                    rx={4.2}
                    transform={`translate(${seg.x.toFixed(2)}, ${seg.y.toFixed(2)}) rotate(${seg.rotDeg.toFixed(2)})`}
                    fill={
                      isFilled
                        ? goalReached
                          ? 'var(--color-emerald-400, #34d399)'
                          : 'var(--color-brand-400)'
                        : 'var(--color-slate-800)'
                    }
                    className="transition-colors duration-300"
                  />
                );
              })}
            </svg>

            {/* Centered Big Percentage & Goal Label */}
            <div className="-mt-[68px] flex flex-col items-center text-center sm:-mt-[74px]">
              <p
                className={`font-mono text-4xl font-extrabold tracking-tight tabular-nums sm:text-[42px] leading-none transition-colors duration-300 ${
                  goalReached ? 'text-emerald-400' : 'text-slate-100'
                }`}
              >
                {displayPct}
              </p>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="mt-1.5 text-xs font-medium text-slate-400 transition hover:text-brand-400"
                title="Click to adjust today's sales goal"
              >
                Sales Goal · <span className="font-mono font-semibold text-slate-300">{formatCurrency(activeGoal)}</span>
              </button>
            </div>
          </div>

          {/* Bottom Summary Pill Bar */}
          <div className="mt-5 flex w-full items-center justify-between gap-2 rounded-full border border-slate-800/80 bg-[var(--app-surface-elevated)] py-1.5 pr-1.5 pl-4 text-xs">
            <span className="truncate font-medium text-slate-300">
              {goalReached
                ? `Goal beaten by ${formatCurrency(exceededEgp)} today`
                : `${formatCurrency(remainingEgp)} left to hit today’s goal`}
            </span>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[11px] font-bold ${
                goalReached
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : revDeltaDown
                    ? 'bg-rose-500/15 text-rose-400'
                    : 'bg-brand-500 text-white keep-white'
              }`}
            >
              {goalReached ? (
                <>
                  <Check className="size-3" />
                  <span>Hit</span>
                </>
              ) : (
                <>
                  {revDeltaDown ? <TrendingDown className="size-3" /> : <TrendingUp className="size-3" />}
                  <span>{revDeltaLabel}</span>
                </>
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
