/**
 * KHEM AI — Financial P&L, Goal Hit-Rate & Shift Reconciliation Engine
 *
 * Deterministic financial calculations strictly separated from operational Analytics:
 *   • True Profit Waterfall (Gross Menu Value -> Discounts -> Complimentary Gifts ->
 *     Net Collected Revenue -> Food Cost -> Waste -> Delivery Pass-Through ->
 *     Operating Expenses -> Real Net Profit & Margin %)
 *   • Cancelled orders are ALWAYS excluded from revenue, COGS, goals, and profit
 *     (counted separately for visibility).
 *   • Daily Sales Goal History & Hit-Rate Tracker connected to bot_settings.daily_sales_goals.
 *   • Channel, Category & Promo/Gift ROI breakdowns.
 *   • Period-over-Period comparison (Today vs Yesterday, 7d vs prior 7d, 30d vs prior 30d, or Custom).
 *   • Printable executive PDF/paper reports (Shift Closing Report OR any Date Range P&L) + CSV Export.
 */
import type {
  DailySalesGoalsConfig,
  Ingredient,
  InventoryMovementWithIngredient,
  MenuItem,
  OperatingExpense,
  OrderDetails,
  OrderSource,
  RecipeWithIngredient,
  ShiftReport,
} from '../types/database';
import { formatCurrency, formatNumber } from './format';

export type EarningsPeriodPreset = 'today' | '7d' | '30d' | 'custom';

export interface DateWindow {
  startDate: string; // YYYY-MM-DD (local)
  endDate: string;   // YYYY-MM-DD (local)
  startMs: number;
  endMs: number;
  days: number;
  label: string;
}

export interface ChannelFinancialRow {
  source: OrderSource;
  label: string;
  orders: number;
  revenue: number;
  avgOrderValue: number;
  foodCost: number;
  grossProfit: number;
  marginPct: number;
  sharePct: number;
}

export interface CategoryFinancialRow {
  category: string;
  units: number;
  revenue: number;
  foodCost: number;
  grossProfit: number;
  marginPct: number;
  sharePct: number;
}

export interface DailyGoalPoint {
  dateKey: string; // YYYY-MM-DD
  label: string;   // e.g. Nov 24
  weekday: string; // e.g. Tue
  weekdayIdx: number; // 0=Sun..6=Sat
  goal: number;
  actual: number;
  orders: number;
  foodCost: number;
  wasteCost: number;
  netProfit: number;
  hit: boolean;
  pct: number;
  gap: number; // actual - goal
}

export interface PromoRoiMetrics {
  promoOrderCount: number;
  promoOrderRevenue: number;
  totalDiscountsGiven: number;
  complimentaryOrderCount: number;
  complimentaryMenuValue: number;
  complimentaryFoodCost: number;
  promoNetContribution: number;
}

export interface ExpenseAllocationRow {
  expense: OperatingExpense;
  dailyRate: number;
  allocatedAmount: number;
}

export interface PeriodFinancialSummary {
  window: DateWindow;
  billableOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  cancelledValueExcluded: number;
  avgOrderValue: number;

  // Waterfall lines (exact reconciliation)
  grossMenuValue: number;
  offerDiscounts: number;
  complimentaryMenuValue: number;
  deliveryFeesCollected: number;
  netCollectedRevenue: number; // = sum(order.total_amount) on non-cancelled orders

  paidItemsFoodCost: number;
  complimentaryFoodCost: number;
  totalFoodCost: number;
  wasteCost: number;
  wasteEventsCount: number;
  deliveryPassThroughCost: number;
  operatingExpensesAllocated: number;

  grossProfit: number;        // netCollectedRevenue - deliveryPassThroughCost - totalFoodCost
  grossMarginPct: number;
  foodCostPct: number;
  wastePct: number;
  netProfit: number;          // netCollectedRevenue - totalFoodCost - wasteCost - deliveryPassThroughCost - opEx
  netMarginPct: number;

  channels: ChannelFinancialRow[];
  categories: CategoryFinancialRow[];
  promoRoi: PromoRoiMetrics;
  expenseBreakdown: ExpenseAllocationRow[];
  topDishes: Array<{ name: string; quantity: number; revenue: number; foodCost: number }>;
  dailyPoints: DailyGoalPoint[];

  // Goal tracking
  goalTotal: number;
  goalActualTotal: number;
  goalHitDays: number;
  goalTrackedDays: number;
  goalHitRatePct: number;
  currentStreak: number;
  bestDay: DailyGoalPoint | null;
  weakestWeekday: { weekday: string; avgRevenue: number; avgGoal: number; avgGap: number } | null;
  avgDailyGap: number;
}

export interface PeriodDelta {
  netProfitPct: number | null;
  netProfitDiff: number;
  revenuePct: number | null;
  revenueDiff: number;
  foodCostPctDiff: number; // percentage points
  wasteCostPct: number | null;
  wasteCostDiff: number;
  ordersDiff: number;
  netMarginPctDiff: number; // percentage points
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDateStart(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();
}

export function parseLocalDateEnd(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).getTime();
}

export function resolveDateWindow(
  preset: EarningsPeriodPreset,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date(),
): { current: DateWindow; previous: DateWindow } {
  const todayKey = toLocalDateKey(now);
  let startKey = todayKey;
  let endKey = todayKey;
  let label = 'Today';

  if (preset === 'today') {
    startKey = todayKey;
    endKey = todayKey;
    label = `Today (${now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })})`;
  } else if (preset === '7d') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    startKey = toLocalDateKey(start);
    endKey = todayKey;
    label = 'Last 7 Days';
  } else if (preset === '30d') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    startKey = toLocalDateKey(start);
    endKey = todayKey;
    label = 'Last 30 Days';
  } else {
    const s = customStart && /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : todayKey;
    const e = customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : todayKey;
    startKey = s <= e ? s : e;
    endKey = s <= e ? e : s;
    label = startKey === endKey ? startKey : `${startKey} → ${endKey}`;
  }

  const startMs = parseLocalDateStart(startKey);
  const endMs = parseLocalDateEnd(endKey);
  const days = Math.max(1, Math.round((parseLocalDateStart(endKey) - startMs) / 86_400_000) + 1);

  const prevEndDate = new Date(startMs - 86_400_000);
  const prevStartDate = new Date(startMs - days * 86_400_000);
  const prevStartKey = toLocalDateKey(prevStartDate);
  const prevEndKey = toLocalDateKey(prevEndDate);
  const prevLabel =
    preset === 'today'
      ? 'Yesterday'
      : preset === '7d'
        ? 'Prior 7 Days'
        : preset === '30d'
          ? 'Prior 30 Days'
          : `${prevStartKey} → ${prevEndKey}`;

  return {
    current: { startDate: startKey, endDate: endKey, startMs, endMs, days, label },
    previous: {
      startDate: prevStartKey,
      endDate: prevEndKey,
      startMs: parseLocalDateStart(prevStartKey),
      endMs: parseLocalDateEnd(prevEndKey),
      days,
      label: prevLabel,
    },
  };
}

export function getExpenseDailyRate(expense: OperatingExpense): number {
  const amt = Math.max(0, Number(expense.amount ?? 0));
  if (expense.cadence === 'daily') return amt;
  if (expense.cadence === 'weekly') return amt / 7;
  if (expense.cadence === 'monthly') return amt / 30;
  return 0;
}

export function computePeriodFinancials(params: {
  window: DateWindow;
  orders: OrderDetails[];
  menuItems: MenuItem[];
  recipes: RecipeWithIngredient[];
  ingredients: Ingredient[];
  movements: InventoryMovementWithIngredient[];
  expenses: OperatingExpense[];
  goalsConfig?: DailySalesGoalsConfig | null;
  treatDeliveryAsPassThrough?: boolean;
}): PeriodFinancialSummary {
  const {
    window,
    orders,
    menuItems,
    recipes,
    ingredients,
    movements,
    expenses,
    goalsConfig,
    treatDeliveryAsPassThrough = true,
  } = params;

  // Lookup maps
  const menuById = new Map(menuItems.map((m) => [m.id, m]));
  const ingById = new Map(ingredients.map((i) => [i.id, i]));
  const dishUnitCost = new Map<string, number>();

  for (const r of recipes) {
    const ing = ingById.get(r.ingredient_id);
    const unitCost = Number(ing?.cost_per_unit ?? 0);
    const prev = dishUnitCost.get(r.menu_item_id) ?? 0;
    dishUnitCost.set(r.menu_item_id, prev + Number(r.quantity_required ?? 0) * unitCost);
  }

  // Filter orders to window
  const windowOrders = orders.filter((o) => {
    const ms = new Date(o.created_at).getTime();
    return Number.isFinite(ms) && ms >= window.startMs && ms <= window.endMs;
  });

  const cancelled = windowOrders.filter((o) => o.status === 'cancelled');
  const billable = windowOrders.filter((o) => o.status !== 'cancelled');
  const deliveredOrders = billable.filter((o) => o.status === 'delivered').length;
  const cancelledValueExcluded = round2(cancelled.reduce((s, o) => s + Number(o.total_amount ?? 0), 0));

  // Filter waste movements to window
  const wasteMovements = movements.filter((mv) => {
    if (mv.movement_type !== 'waste') return false;
    const ms = new Date(mv.created_at).getTime();
    return Number.isFinite(ms) && ms >= window.startMs && ms <= window.endMs;
  });

  const wasteByDay = new Map<string, number>();
  let wasteCost = 0;
  for (const mv of wasteMovements) {
    const ing = ingById.get(mv.ingredient_id);
    const unitCost = Number(ing?.cost_per_unit ?? 0);
    const cost = Math.abs(Number(mv.quantity ?? 0)) * unitCost;
    wasteCost += cost;
    const dayKey = toLocalDateKey(new Date(mv.created_at));
    wasteByDay.set(dayKey, (wasteByDay.get(dayKey) ?? 0) + cost);
  }
  wasteCost = round2(wasteCost);

  // Allocate active operating expenses to window
  const expenseBreakdown: ExpenseAllocationRow[] = [];
  let operatingExpensesAllocated = 0;
  for (const exp of expenses) {
    if (!exp.is_active) continue;
    const dailyRate = getExpenseDailyRate(exp);
    let allocated = 0;
    if (exp.cadence === 'one_time') {
      if (exp.expense_date && exp.expense_date >= window.startDate && exp.expense_date <= window.endDate) {
        allocated = Math.max(0, Number(exp.amount ?? 0));
      }
    } else {
      allocated = dailyRate * window.days;
    }
    allocated = round2(allocated);
    operatingExpensesAllocated += allocated;
    expenseBreakdown.push({
      expense: exp,
      dailyRate: round2(dailyRate),
      allocatedAmount: allocated,
    });
  }
  operatingExpensesAllocated = round2(operatingExpensesAllocated);

  // Accumulators
  let grossMenuValue = 0;
  let offerDiscounts = 0;
  let complimentaryMenuValue = 0;
  let deliveryFeesCollected = 0;
  let netCollectedRevenue = 0;
  let paidItemsFoodCost = 0;
  let complimentaryFoodCost = 0;

  let promoOrderCount = 0;
  let promoOrderRevenue = 0;
  let promoOrderFoodCost = 0;
  let complimentaryOrderCount = 0;

  const channelMap = new Map<OrderSource, { orders: number; revenue: number; foodCost: number }>([
    ['telegram', { orders: 0, revenue: 0, foodCost: 0 }],
    ['admin', { orders: 0, revenue: 0, foodCost: 0 }],
    ['phone', { orders: 0, revenue: 0, foodCost: 0 }],
    ['walk_in', { orders: 0, revenue: 0, foodCost: 0 }],
  ]);

  const categoryMap = new Map<string, { units: number; revenue: number; foodCost: number }>();
  const dishMap = new Map<string, { name: string; quantity: number; revenue: number; foodCost: number }>();
  const dayStatsMap = new Map<string, { revenue: number; orders: number; foodCost: number; deliveryFees: number }>();

  for (const order of billable) {
    const orderTotal = Math.max(0, Number(order.total_amount ?? 0));
    const orderFee = order.source === 'walk_in' || order.is_complimentary ? 0 : Math.max(0, Number(order.delivery_fee ?? 0));
    const orderDiscount = Math.max(0, Number(order.discount_amount ?? 0));
    const isOrderComp = Boolean(order.is_complimentary);

    netCollectedRevenue += orderTotal;
    deliveryFeesCollected += orderFee;
    offerDiscounts += orderDiscount;

    let orderFoodCost = 0;
    let hasCompLine = isOrderComp;

    for (const line of order.items ?? []) {
      const qty = Math.max(0, Number(line.quantity ?? 0));
      const dish = menuById.get(line.menu_item_id);
      const catalogPrice = Number(dish?.price ?? line.unit_price ?? 0);
      const unitCogs = dishUnitCost.get(line.menu_item_id) ?? 0;
      const lineCogs = qty * unitCogs;
      const isLineComp = isOrderComp || Boolean(line.is_complimentary) || (Number(line.unit_price ?? 0) === 0 && catalogPrice > 0);

      orderFoodCost += lineCogs;

      if (isLineComp) {
        hasCompLine = true;
        grossMenuValue += catalogPrice * qty;
        complimentaryMenuValue += catalogPrice * qty;
        complimentaryFoodCost += lineCogs;
      } else {
        const billedLine =
          line.line_total !== undefined && line.line_total !== null
            ? Number(line.line_total)
            : Number(line.unit_price ?? catalogPrice) * qty;
        const catalogLine = Math.max(billedLine, catalogPrice * qty);
        grossMenuValue += catalogLine;
        if (catalogLine > billedLine) {
          offerDiscounts += catalogLine - billedLine;
        }
        paidItemsFoodCost += lineCogs;
      }

      // Category & dish breakdown
      const cat = line.menu_item?.category ?? dish?.category ?? 'Uncategorized';
      const catEntry = categoryMap.get(cat) ?? { units: 0, revenue: 0, foodCost: 0 };
      const lineRev = isLineComp ? 0 : Number(line.line_total ?? Number(line.unit_price ?? 0) * qty);
      catEntry.units += qty;
      catEntry.revenue += lineRev;
      catEntry.foodCost += lineCogs;
      categoryMap.set(cat, catEntry);

      const dName = line.menu_item?.name ?? dish?.name ?? 'Menu Item';
      const dEntry = dishMap.get(line.menu_item_id) ?? { name: dName, quantity: 0, revenue: 0, foodCost: 0 };
      dEntry.quantity += qty;
      dEntry.revenue += lineRev;
      dEntry.foodCost += lineCogs;
      dishMap.set(line.menu_item_id, dEntry);
    }

    // Handle orders with no loaded line items gracefully
    if (!order.items || order.items.length === 0) {
      grossMenuValue += Math.max(0, Number(order.subtotal ?? orderTotal - orderFee)) + orderDiscount;
    }

    if (hasCompLine) complimentaryOrderCount += 1;
    if (orderDiscount > 0 || Boolean(order.applied_offer_id) || Boolean(order.applied_offer_name)) {
      promoOrderCount += 1;
      promoOrderRevenue += orderTotal;
      promoOrderFoodCost += orderFoodCost;
    }

    const ch = channelMap.get(order.source) ?? { orders: 0, revenue: 0, foodCost: 0 };
    ch.orders += 1;
    ch.revenue += orderTotal;
    ch.foodCost += orderFoodCost;
    channelMap.set(order.source, ch);

    const dayKey = toLocalDateKey(new Date(order.created_at));
    const dayEntry = dayStatsMap.get(dayKey) ?? { revenue: 0, orders: 0, foodCost: 0, deliveryFees: 0 };
    dayEntry.revenue += orderTotal;
    dayEntry.orders += 1;
    dayEntry.foodCost += orderFoodCost;
    dayEntry.deliveryFees += orderFee;
    dayStatsMap.set(dayKey, dayEntry);
  }

  grossMenuValue = round2(grossMenuValue);
  offerDiscounts = round2(offerDiscounts);
  complimentaryMenuValue = round2(complimentaryMenuValue);
  deliveryFeesCollected = round2(deliveryFeesCollected);
  netCollectedRevenue = round2(netCollectedRevenue);
  paidItemsFoodCost = round2(paidItemsFoodCost);
  complimentaryFoodCost = round2(complimentaryFoodCost);
  const totalFoodCost = round2(paidItemsFoodCost + complimentaryFoodCost);
  const deliveryPassThroughCost = treatDeliveryAsPassThrough ? deliveryFeesCollected : 0;

  const grossProfit = round2(netCollectedRevenue - deliveryPassThroughCost - totalFoodCost);
  const netProfit = round2(
    netCollectedRevenue - totalFoodCost - wasteCost - deliveryPassThroughCost - operatingExpensesAllocated,
  );
  const revBase = netCollectedRevenue > 0 ? netCollectedRevenue : 0;
  const grossMarginPct = revBase > 0 ? round2((grossProfit / revBase) * 100) : 0;
  const foodCostPct = revBase > 0 ? round2((totalFoodCost / revBase) * 100) : 0;
  const wastePct = revBase > 0 ? round2((wasteCost / revBase) * 100) : 0;
  const netMarginPct = revBase > 0 ? round2((netProfit / revBase) * 100) : 0;
  const avgOrderValue = billable.length > 0 ? round2(netCollectedRevenue / billable.length) : 0;

  // Channel rows
  const CHANNEL_LABELS: Record<OrderSource, string> = {
    telegram: 'Telegram AI Bot',
    admin: 'Admin Dashboard',
    phone: 'Phone Orders',
    walk_in: 'Walk-in / Counter',
  };
  const channels: ChannelFinancialRow[] = (['telegram', 'admin', 'phone', 'walk_in'] as OrderSource[]).map((source) => {
    const row = channelMap.get(source)!;
    const rev = round2(row.revenue);
    const fc = round2(row.foodCost);
    const gp = round2(rev - fc);
    return {
      source,
      label: CHANNEL_LABELS[source],
      orders: row.orders,
      revenue: rev,
      avgOrderValue: row.orders > 0 ? round2(rev / row.orders) : 0,
      foodCost: fc,
      grossProfit: gp,
      marginPct: rev > 0 ? round2((gp / rev) * 100) : 0,
      sharePct: netCollectedRevenue > 0 ? round2((rev / netCollectedRevenue) * 100) : 0,
    };
  });

  // Category rows
  const totalCatRev = [...categoryMap.values()].reduce((s, c) => s + c.revenue, 0);
  const categories: CategoryFinancialRow[] = [...categoryMap.entries()]
    .map(([category, row]) => {
      const rev = round2(row.revenue);
      const fc = round2(row.foodCost);
      const gp = round2(rev - fc);
      return {
        category,
        units: row.units,
        revenue: rev,
        foodCost: fc,
        grossProfit: gp,
        marginPct: rev > 0 ? round2((gp / rev) * 100) : 0,
        sharePct: totalCatRev > 0 ? round2((rev / totalCatRev) * 100) : 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const topDishes = [...dishMap.values()]
    .map((d) => ({
      name: d.name,
      quantity: d.quantity,
      revenue: round2(d.revenue),
      foodCost: round2(d.foodCost),
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // Daily Goal History & Hit-Rate series across every day in window
  const defaultGoal = Math.max(100, Number(goalsConfig?.default_goal ?? 5000));
  const byDateGoals = goalsConfig?.by_date ?? {};
  const dailyOpExBase = operatingExpensesAllocated / Math.max(1, window.days);
  const dailyPoints: DailyGoalPoint[] = [];

  for (let i = 0; i < window.days; i++) {
    const d = new Date(window.startMs + i * 86_400_000);
    const key = toLocalDateKey(d);
    const dayStat = dayStatsMap.get(key) ?? { revenue: 0, orders: 0, foodCost: 0, deliveryFees: 0 };
    const dayWaste = round2(wasteByDay.get(key) ?? 0);
    const goal = Math.max(100, Number(byDateGoals[key] ?? defaultGoal));
    const actual = round2(dayStat.revenue);
    const delCost = treatDeliveryAsPassThrough ? dayStat.deliveryFees : 0;
    const dayNet = round2(actual - dayStat.foodCost - dayWaste - delCost - dailyOpExBase);
    const pct = goal > 0 ? round2((actual / goal) * 100) : 0;
    dailyPoints.push({
      dateKey: key,
      label: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
      weekdayIdx: d.getDay(),
      goal,
      actual,
      orders: dayStat.orders,
      foodCost: round2(dayStat.foodCost),
      wasteCost: dayWaste,
      netProfit: dayNet,
      hit: actual >= goal,
      pct,
      gap: round2(actual - goal),
    });
  }

  const goalTotal = round2(dailyPoints.reduce((s, p) => s + p.goal, 0));
  const goalActualTotal = round2(dailyPoints.reduce((s, p) => s + p.actual, 0));
  const goalHitDays = dailyPoints.filter((p) => p.hit).length;
  const goalTrackedDays = dailyPoints.length;
  const goalHitRatePct = goalTrackedDays > 0 ? round2((goalHitDays / goalTrackedDays) * 100) : 0;

  // Current consecutive hit streak counting backwards from most recent day
  let currentStreak = 0;
  for (let i = dailyPoints.length - 1; i >= 0; i--) {
    if (dailyPoints[i].hit) currentStreak += 1;
    else break;
  }

  const bestDay = dailyPoints.length
    ? [...dailyPoints].sort((a, b) => b.actual - a.actual)[0]
    : null;

  // Weakest weekday analysis (meaningful when window >= 5 days)
  let weakestWeekday: PeriodFinancialSummary['weakestWeekday'] = null;
  if (dailyPoints.length >= 5) {
    const wdMap = new Map<string, { sumRev: number; sumGoal: number; count: number }>();
    for (const p of dailyPoints) {
      const cur = wdMap.get(p.weekday) ?? { sumRev: 0, sumGoal: 0, count: 0 };
      cur.sumRev += p.actual;
      cur.sumGoal += p.goal;
      cur.count += 1;
      wdMap.set(p.weekday, cur);
    }
    const ranked = [...wdMap.entries()]
      .map(([weekday, v]) => ({
        weekday,
        avgRevenue: round2(v.sumRev / v.count),
        avgGoal: round2(v.sumGoal / v.count),
        avgGap: round2((v.sumRev - v.sumGoal) / v.count),
      }))
      .sort((a, b) => a.avgRevenue - b.avgRevenue);
    weakestWeekday = ranked[0] ?? null;
  }

  const avgDailyGap = goalTrackedDays > 0 ? round2((goalActualTotal - goalTotal) / goalTrackedDays) : 0;

  return {
    window,
    billableOrders: billable.length,
    deliveredOrders,
    cancelledOrders: cancelled.length,
    cancelledValueExcluded,
    avgOrderValue,
    grossMenuValue,
    offerDiscounts,
    complimentaryMenuValue,
    deliveryFeesCollected,
    netCollectedRevenue,
    paidItemsFoodCost,
    complimentaryFoodCost,
    totalFoodCost,
    wasteCost,
    wasteEventsCount: wasteMovements.length,
    deliveryPassThroughCost,
    operatingExpensesAllocated,
    grossProfit,
    grossMarginPct,
    foodCostPct,
    wastePct,
    netProfit,
    netMarginPct,
    channels,
    categories,
    promoRoi: {
      promoOrderCount,
      promoOrderRevenue: round2(promoOrderRevenue),
      totalDiscountsGiven: offerDiscounts,
      complimentaryOrderCount,
      complimentaryMenuValue,
      complimentaryFoodCost,
      promoNetContribution: round2(promoOrderRevenue - promoOrderFoodCost),
    },
    expenseBreakdown,
    topDishes,
    dailyPoints,
    goalTotal,
    goalActualTotal,
    goalHitDays,
    goalTrackedDays,
    goalHitRatePct,
    currentStreak,
    bestDay,
    weakestWeekday,
    avgDailyGap,
  };
}

export function computePeriodDelta(
  current: PeriodFinancialSummary,
  previous: PeriodFinancialSummary,
): PeriodDelta {
  const pctChange = (cur: number, prev: number): number | null => {
    if (Math.abs(prev) < 0.01) return null;
    return round2(((cur - prev) / Math.abs(prev)) * 100);
  };

  return {
    netProfitPct: pctChange(current.netProfit, previous.netProfit),
    netProfitDiff: round2(current.netProfit - previous.netProfit),
    revenuePct: pctChange(current.netCollectedRevenue, previous.netCollectedRevenue),
    revenueDiff: round2(current.netCollectedRevenue - previous.netCollectedRevenue),
    foodCostPctDiff: round2(current.foodCostPct - previous.foodCostPct),
    wasteCostPct: pctChange(current.wasteCost, previous.wasteCost),
    wasteCostDiff: round2(current.wasteCost - previous.wasteCost),
    ordersDiff: current.billableOrders - previous.billableOrders,
    netMarginPctDiff: round2(current.netMarginPct - previous.netMarginPct),
  };
}

/* ================================================================== */
/* CSV Export (Accounting-Ready UTF-8 BOM)                             */
/* ================================================================== */

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function downloadEarningsCsv(summary: PeriodFinancialSummary): void {
  const rows: Array<Array<string | number>> = [
    ['KHEM AI — Financial Earnings & P&L Statement'],
    ['Period', `${summary.window.startDate} to ${summary.window.endDate} (${summary.window.days} day(s))`],
    ['Generated At', new Date().toISOString()],
    [],
    ['--- P&L WATERFALL ---', 'Amount (EGP)', '% of Net Revenue'],
    ['Gross Menu Value', summary.grossMenuValue, ''],
    ['Less: Offer Discounts', -summary.offerDiscounts, ''],
    ['Less: Complimentary Gifts (Menu Value Waived)', -summary.complimentaryMenuValue, ''],
    ['Plus: Delivery Fees Collected', summary.deliveryFeesCollected, ''],
    ['Net Collected Revenue (Excl. Cancelled)', summary.netCollectedRevenue, '100%'],
    ['Less: Food Cost — Paid Items (COGS)', -summary.paidItemsFoodCost, ''],
    ['Less: Food Cost — Complimentary Gifts', -summary.complimentaryFoodCost, ''],
    ['Less: Logged Kitchen Waste Cost', -summary.wasteCost, `${summary.wastePct}%`],
    ['Less: Delivery Fee Pass-Through', -summary.deliveryPassThroughCost, ''],
    ['Less: Allocated Operating Expenses', -summary.operatingExpensesAllocated, ''],
    ['REAL NET PROFIT', summary.netProfit, `${summary.netMarginPct}%`],
    ['Excluded Cancelled Orders', summary.cancelledOrders, `EGP ${summary.cancelledValueExcluded} excluded`],
    [],
    ['--- DAILY REVENUE VS GOAL ---', 'Date', 'Orders', 'Goal (EGP)', 'Actual Revenue (EGP)', 'Food Cost (EGP)', 'Waste (EGP)', 'Est. Net Profit (EGP)', 'Goal Hit'],
    ...summary.dailyPoints.map((d) => [
      d.weekday,
      d.dateKey,
      d.orders,
      d.goal,
      d.actual,
      d.foodCost,
      d.wasteCost,
      d.netProfit,
      d.hit ? 'YES' : 'NO',
    ]),
    [],
    ['--- CHANNEL BREAKDOWN ---', 'Orders', 'Revenue (EGP)', 'AOV (EGP)', 'Food Cost (EGP)', 'Gross Profit (EGP)', 'Margin %'],
    ...summary.channels.map((c) => [c.label, c.orders, c.revenue, c.avgOrderValue, c.foodCost, c.grossProfit, `${c.marginPct}%`]),
    [],
    ['--- OPERATING EXPENSES ALLOCATED ---', 'Category', 'Cadence', 'Base Amount (EGP)', 'Allocated to Period (EGP)'],
    ...summary.expenseBreakdown.map((e) => [
      e.expense.name,
      e.expense.category,
      e.expense.cadence,
      e.expense.amount,
      e.allocatedAmount,
    ]),
  ];

  const csv = '\uFEFF' + rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `KHEM-PnL-${summary.window.startDate}_to_${summary.window.endDate}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ================================================================== */
/* Executive Print / PDF Report Generators                             */
/* ================================================================== */

function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PRINT_BASE_CSS = `
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #09090b;
    background: #ffffff;
    margin: 0;
    padding: 0;
    font-size: 12px;
    line-height: 1.45;
  }
  .mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #09090b; padding-bottom: 12px; margin-bottom: 18px; }
  .brand { font-size: 20px; font-weight: 900; letter-spacing: 0.08em; }
  .subtitle { font-size: 11px; color: #52525b; margin-top: 2px; }
  .meta { text-align: right; font-size: 11px; color: #3f3f46; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
  .kpi { border: 1px solid #d4d4d8; border-radius: 8px; padding: 10px 12px; }
  .kpi-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #52525b; font-weight: 700; }
  .kpi-val { font-size: 16px; font-weight: 800; margin-top: 4px; }
  .kpi-sub { font-size: 10px; color: #71717a; margin-top: 2px; }
  .pos { color: #15803d; }
  .neg { color: #b91c1c; }
  h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; border-bottom: 1px solid #e4e4e7; padding-bottom: 4px; margin: 18px 0 8px; color: #18181b; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th, td { padding: 6px 8px; border-bottom: 1px solid #e4e4e7; text-align: left; font-size: 11.5px; }
  th { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #52525b; background: #fafafa; }
  .num { text-align: right; }
  .total-row td { font-weight: 800; border-top: 2px solid #09090b; border-bottom: 2px solid #09090b; background: #f4f4f5; }
  .sub-row td { font-weight: 700; background: #fafafa; }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .box { border: 1px solid #e4e4e7; border-radius: 8px; padding: 10px 12px; background: #fafafa; }
  .footer { margin-top: 22px; padding-top: 10px; border-top: 1px solid #e4e4e7; display: flex; justify-content: space-between; font-size: 10px; color: #71717a; }
  .sig-row { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 28px; }
  .sig-line { border-top: 1px solid #52525b; padding-top: 4px; font-size: 10.5px; color: #52525b; }
  @media print { .no-print { display: none !important; } }
`;

function openPrintDocument(title: string, bodyHtml: string): boolean {
  const win = window.open('', '_blank', 'width=960,height=800');
  if (!win) return false;
  win.document.open();
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>${PRINT_BASE_CSS}</style>
</head>
<body>
  ${bodyHtml}
  <script>
    window.onload = function () {
      setTimeout(function () { window.print(); }, 180);
    };
  </script>
</body>
</html>`);
  win.document.close();
  return true;
}

export function printEarningsPeriodReport(
  summary: PeriodFinancialSummary,
  previous?: PeriodFinancialSummary | null,
): boolean {
  const delta = previous ? computePeriodDelta(summary, previous) : null;
  const generatedStr = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

  const waterfallRows = [
    { label: 'Gross Menu Value (Full Catalog Value)', amount: summary.grossMenuValue, cls: '' },
    { label: 'Less: Special Offer Discounts', amount: -summary.offerDiscounts, cls: summary.offerDiscounts > 0 ? 'neg' : '' },
    { label: 'Less: Complimentary Free Gifts (Menu Value Waived)', amount: -summary.complimentaryMenuValue, cls: summary.complimentaryMenuValue > 0 ? 'neg' : '' },
    { label: 'Plus: Delivery Fees Collected', amount: summary.deliveryFeesCollected, cls: '' },
    { label: 'NET COLLECTED REVENUE (Excl. Cancelled Orders)', amount: summary.netCollectedRevenue, cls: 'sub-row' },
    { label: 'Less: Food Cost — Paid Items (Recipe COGS)', amount: -summary.paidItemsFoodCost, cls: 'neg' },
    { label: 'Less: Food Cost — Complimentary Gifts (Recipe COGS)', amount: -summary.complimentaryFoodCost, cls: summary.complimentaryFoodCost > 0 ? 'neg' : '' },
    { label: `Less: Logged Kitchen Waste (${summary.wasteEventsCount} event${summary.wasteEventsCount === 1 ? '' : 's'})`, amount: -summary.wasteCost, cls: summary.wasteCost > 0 ? 'neg' : '' },
    { label: 'Less: Delivery Fee Pass-Through', amount: -summary.deliveryPassThroughCost, cls: summary.deliveryPassThroughCost > 0 ? 'neg' : '' },
    { label: `Less: Operating Expenses (${summary.window.days}d Allocated Overhead)`, amount: -summary.operatingExpensesAllocated, cls: summary.operatingExpensesAllocated > 0 ? 'neg' : '' },
    { label: `REAL NET PROFIT (${summary.netMarginPct}% Net Margin)`, amount: summary.netProfit, cls: 'total-row' },
  ];

  const html = `
    <div class="header">
      <div>
        <div class="brand">KHEM AI · FINANCIAL P&amp;L REPORT</div>
        <div class="subtitle">Profit &amp; Loss Statement, Channel Margins &amp; Sales Goal Performance</div>
      </div>
      <div class="meta">
        <div><strong>Period:</strong> ${escapeHtml(summary.window.startDate)} → ${escapeHtml(summary.window.endDate)} (${summary.window.days}d)</div>
        <div><strong>Generated:</strong> ${escapeHtml(generatedStr)}</div>
        <div><strong>Excluded Cancelled:</strong> ${summary.cancelledOrders} order(s) (${escapeHtml(formatCurrency(summary.cancelledValueExcluded))})</div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Net Collected Revenue</div>
        <div class="kpi-val mono">${escapeHtml(formatCurrency(summary.netCollectedRevenue))}</div>
        <div class="kpi-sub">${summary.billableOrders} billable orders · AOV ${escapeHtml(formatCurrency(summary.avgOrderValue))}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Total COGS + Waste</div>
        <div class="kpi-val mono neg">${escapeHtml(formatCurrency(summary.totalFoodCost + summary.wasteCost))}</div>
        <div class="kpi-sub">Food ${summary.foodCostPct}% · Waste ${summary.wastePct}%</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Operating Overhead</div>
        <div class="kpi-val mono">${escapeHtml(formatCurrency(summary.operatingExpensesAllocated))}</div>
        <div class="kpi-sub">${summary.expenseBreakdown.length} active expense item(s)</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Real Net Profit</div>
        <div class="kpi-val mono ${summary.netProfit >= 0 ? 'pos' : 'neg'}">${escapeHtml(formatCurrency(summary.netProfit))}</div>
        <div class="kpi-sub">${summary.netMarginPct}% Net Margin${delta && delta.netProfitPct !== null ? ` (${delta.netProfitPct >= 0 ? '+' : ''}${delta.netProfitPct}% vs prior)` : ''}</div>
      </div>
    </div>

    <h2>1. True Profit Waterfall (Gross Menu Value → Real Net Profit)</h2>
    <table>
      <thead>
        <tr>
          <th>Line Item</th>
          <th class="num">Amount (EGP)</th>
          <th class="num">% of Net Rev</th>
        </tr>
      </thead>
      <tbody>
        ${waterfallRows
          .map((r) => {
            const pct =
              summary.netCollectedRevenue > 0
                ? `${round2((Math.abs(r.amount) / summary.netCollectedRevenue) * 100)}%`
                : '—';
            const rowClass = r.cls === 'total-row' || r.cls === 'sub-row' ? r.cls : '';
            const valClass =
              r.cls === 'total-row'
                ? summary.netProfit >= 0
                  ? 'pos'
                  : 'neg'
                : r.cls === 'neg'
                  ? 'neg'
                  : '';
            return `<tr class="${rowClass}">
              <td>${escapeHtml(r.label)}</td>
              <td class="num mono ${valClass}">${r.amount < 0 ? '-' : ''}${escapeHtml(formatCurrency(Math.abs(r.amount)))}</td>
              <td class="num mono">${pct}</td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>

    <div class="two-col">
      <div>
        <h2>2. Revenue &amp; Margin by Channel</h2>
        <table>
          <thead><tr><th>Channel</th><th class="num">Orders</th><th class="num">Revenue</th><th class="num">Margin</th></tr></thead>
          <tbody>
            ${summary.channels
              .filter((c) => c.orders > 0)
              .map(
                (c) => `<tr>
                <td>${escapeHtml(c.label)}</td>
                <td class="num mono">${c.orders}</td>
                <td class="num mono">${escapeHtml(formatCurrency(c.revenue))}</td>
                <td class="num mono">${c.marginPct}%</td>
              </tr>`,
              )
              .join('') || '<tr><td colspan="4">No orders in selected period.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div>
        <h2>3. Allocated Operating Expenses</h2>
        <table>
          <thead><tr><th>Expense</th><th>Cadence</th><th class="num">Allocated</th></tr></thead>
          <tbody>
            ${summary.expenseBreakdown
              .map(
                (e) => `<tr>
                <td>${escapeHtml(e.expense.name)}</td>
                <td>${escapeHtml(e.expense.cadence)}</td>
                <td class="num mono">${escapeHtml(formatCurrency(e.allocatedAmount))}</td>
              </tr>`,
              )
              .join('') || '<tr><td colspan="3">No active operating expenses configured.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <h2>4. Daily Sales Goal Performance (${summary.goalHitDays}/${summary.goalTrackedDays} Days Hit · ${summary.goalHitRatePct}%)</h2>
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Day</th>
          <th class="num">Orders</th>
          <th class="num">Sales Goal</th>
          <th class="num">Actual Rev</th>
          <th class="num">Gap</th>
          <th class="num">Status</th>
        </tr>
      </thead>
      <tbody>
        ${summary.dailyPoints
          .slice(-31)
          .map(
            (d) => `<tr>
            <td class="mono">${escapeHtml(d.dateKey)}</td>
            <td>${escapeHtml(d.weekday)}</td>
            <td class="num mono">${d.orders}</td>
            <td class="num mono">${escapeHtml(formatCurrency(d.goal))}</td>
            <td class="num mono">${escapeHtml(formatCurrency(d.actual))}</td>
            <td class="num mono ${d.gap >= 0 ? 'pos' : 'neg'}">${d.gap >= 0 ? '+' : ''}${escapeHtml(formatCurrency(d.gap))}</td>
            <td class="num ${d.hit ? 'pos' : 'neg'}"><strong>${d.hit ? 'HIT' : 'MISS'}</strong></td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>

    <div class="sig-row">
      <div class="sig-line">Prepared By (Manager / Admin)</div>
      <div class="sig-line">Reviewed &amp; Approved By (Owner / Accountant)</div>
    </div>

    <div class="footer">
      <span>KHEM AI — Smart Restaurant OS · Financial Command Center</span>
      <span>Report Period: ${escapeHtml(summary.window.startDate)} to ${escapeHtml(summary.window.endDate)}</span>
    </div>
  `;

  return openPrintDocument(`KHEM P&L Report (${summary.window.startDate} to ${summary.window.endDate})`, html);
}

export function printSingleShiftReport(report: ShiftReport): boolean {
  const expected = Number(report.expected_revenue ?? report.total_revenue ?? 0);
  const cash = report.cash_collected !== null && report.cash_collected !== undefined ? Number(report.cash_collected) : null;
  const card = report.card_collected !== null && report.card_collected !== undefined ? Number(report.card_collected) : null;
  const counted = cash !== null || card !== null ? round2((cash ?? 0) + (card ?? 0)) : null;
  const variance =
    report.cash_variance !== null && report.cash_variance !== undefined
      ? Number(report.cash_variance)
      : counted !== null
        ? round2(counted - expected)
        : null;
  const netProfit =
    report.net_profit !== undefined && report.net_profit !== null
      ? Number(report.net_profit)
      : round2(
          Number(report.total_revenue ?? 0) -
            Number(report.total_food_cost ?? 0) -
            Number(report.total_waste_cost ?? 0) -
            Number(report.operating_expenses_allocated ?? 0),
        );
  const closedAtStr = new Date(report.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const channels = report.channel_breakdown ? Object.entries(report.channel_breakdown) : [];

  const html = `
    <div class="header">
      <div>
        <div class="brand">KHEM AI · SHIFT CLOSING Z-REPORT</div>
        <div class="subtitle">${escapeHtml(report.shift_label || 'End-of-Day Shift Reconciliation')}</div>
      </div>
      <div class="meta">
        <div><strong>Shift Date:</strong> <span class="mono">${escapeHtml(report.shift_date)}</span></div>
        <div><strong>Closed By:</strong> ${escapeHtml(report.closed_by_name || 'Admin')}</div>
        <div><strong>Closed At:</strong> ${escapeHtml(closedAtStr)}</div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Net Collected Revenue</div>
        <div class="kpi-val mono">${escapeHtml(formatCurrency(report.total_revenue))}</div>
        <div class="kpi-sub">${report.total_orders} orders (${report.delivered_orders} delivered · ${report.cancelled_orders} cancelled)</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Food Cost + Waste</div>
        <div class="kpi-val mono neg">${escapeHtml(formatCurrency(Number(report.total_food_cost) + Number(report.total_waste_cost)))}</div>
        <div class="kpi-sub">COGS ${escapeHtml(formatCurrency(report.total_food_cost))} · Waste ${escapeHtml(formatCurrency(report.total_waste_cost))}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Operating Overhead</div>
        <div class="kpi-val mono">${escapeHtml(formatCurrency(report.operating_expenses_allocated ?? 0))}</div>
        <div class="kpi-sub">Daily allocated fixed costs</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Shift Net Profit</div>
        <div class="kpi-val mono ${netProfit >= 0 ? 'pos' : 'neg'}">${escapeHtml(formatCurrency(netProfit))}</div>
        <div class="kpi-sub">After COGS, waste &amp; overhead</div>
      </div>
    </div>

    <h2>1. Cash &amp; Card Drawer Reconciliation</h2>
    <table>
      <thead>
        <tr>
          <th>Reconciliation Line</th>
          <th class="num">Amount (EGP)</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>Expected Revenue (System Non-Cancelled Orders)</td><td class="num mono">${escapeHtml(formatCurrency(expected))}</td></tr>
        <tr><td>Actual Cash Counted in Drawer</td><td class="num mono">${cash !== null ? escapeHtml(formatCurrency(cash)) : 'Not recorded'}</td></tr>
        <tr><td>Actual Card / Instapay / Wallet Settled</td><td class="num mono">${card !== null ? escapeHtml(formatCurrency(card)) : 'Not recorded'}</td></tr>
        <tr class="sub-row"><td>Total Counted (Cash + Card)</td><td class="num mono">${counted !== null ? escapeHtml(formatCurrency(counted)) : '—'}</td></tr>
        <tr class="total-row">
          <td>Drawer Variance (Counted − Expected)</td>
          <td class="num mono ${variance === null ? '' : Math.abs(variance) < 0.01 ? 'pos' : variance > 0 ? 'pos' : 'neg'}">
            ${variance === null ? '—' : `${variance > 0 ? '+' : ''}${escapeHtml(formatCurrency(variance))}${Math.abs(variance) < 0.01 ? ' (BALANCED)' : ''}`}
          </td>
        </tr>
      </tbody>
    </table>

    <div class="two-col">
      <div>
        <h2>2. Top Selling Dishes</h2>
        <table>
          <thead><tr><th>Dish</th><th class="num">Qty</th><th class="num">Revenue</th></tr></thead>
          <tbody>
            ${(report.top_dishes ?? [])
              .map(
                (d) => `<tr>
                <td>${escapeHtml(d.name)}</td>
                <td class="num mono">${d.quantity}×</td>
                <td class="num mono">${escapeHtml(formatCurrency(d.revenue))}</td>
              </tr>`,
              )
              .join('') || '<tr><td colspan="3">No dishes recorded.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div>
        <h2>3. Channel Summary &amp; Low Stock Handover</h2>
        ${
          channels.length > 0
            ? `<table>
                <thead><tr><th>Channel</th><th class="num">Orders</th><th class="num">Revenue</th></tr></thead>
                <tbody>
                  ${channels
                    .map(
                      ([ch, v]) => `<tr>
                      <td>${escapeHtml(ch.replace(/_/g, ' '))}</td>
                      <td class="num mono">${v.orders}</td>
                      <td class="num mono">${escapeHtml(formatCurrency(v.revenue))}</td>
                    </tr>`,
                    )
                    .join('')}
                </tbody>
              </table>`
            : ''
        }
        <table>
          <thead><tr><th>Low Stock Item</th><th class="num">On Hand</th><th class="num">Min</th></tr></thead>
          <tbody>
            ${(report.low_stock_snapshot ?? [])
              .map(
                (s) => `<tr>
                <td>${escapeHtml(s.name)}</td>
                <td class="num mono neg">${formatNumber(s.current_stock)} ${escapeHtml(s.unit)}</td>
                <td class="num mono">${formatNumber(s.minimum_stock)} ${escapeHtml(s.unit)}</td>
              </tr>`,
              )
              .join('') || '<tr><td colspan="3">All ingredients healthy at shift close.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    ${
      report.notes
        ? `<h2>4. Manager Handover Notes</h2><div class="box">${escapeHtml(report.notes)}</div>`
        : ''
    }

    <div class="sig-row">
      <div class="sig-line">Shift Manager Signature (${escapeHtml(report.closed_by_name || 'Admin')})</div>
      <div class="sig-line">Owner / Accountant Verification</div>
    </div>

    <div class="footer">
      <span>KHEM AI — Smart Restaurant OS · Shift Z-Report #${escapeHtml(report.id.slice(0, 8))}</span>
      <span>Shift Date: ${escapeHtml(report.shift_date)}</span>
    </div>
  `;

  return openPrintDocument(`KHEM Shift Report — ${report.shift_date} (${report.shift_label || 'Shift'})`, html);
}
