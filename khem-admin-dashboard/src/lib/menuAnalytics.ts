/**
 * KHEM AI — Menu Engineering & Peak Hours Analytics Engine
 *
 * Pure deterministic calculations over live or demo restaurant rows:
 *   • Recipe-level COGS (Food Cost per Dish) from recipes × ingredients.cost_per_unit
 *   • Gross Profit Margin (EGP & %) per dish
 *   • Kasavana & Smith 2×2 Menu Engineering Matrix (Stars / Plowhorses / Puzzles / Dogs)
 *   • 7-Day × 24-Hour Peak Demand Heatmap (Cairo Sat–Fri week)
 *   • Daily Revenue vs. COGS vs. Gross Profit time series
 */
import type { Ingredient, MenuItem, OrderDetails, RecipeWithIngredient } from '../types/database';

export type AnalyticsRange = '7d' | '14d' | '30d' | 'all';
export type MenuQuadrant = 'star' | 'plowhorse' | 'puzzle' | 'dog';

export interface DishIngredientCost {
  ingredientId: string;
  name: string;
  quantity: number;
  unit: string;
  unitCost: number;
  lineCost: number;
  missingCost: boolean;
}

export interface DishProfitRow {
  menuItemId: string;
  name: string;
  category: string;
  isAvailable: boolean;
  price: number;
  foodCost: number;
  foodCostPct: number;
  contributionMargin: number;
  marginPct: number;
  unitsSold: number;
  revenue: number;
  totalFoodCost: number;
  totalGrossProfit: number;
  quadrant: MenuQuadrant;
  hasRecipe: boolean;
  missingCostCount: number;
  ingredientCosts: DishIngredientCost[];
}

export interface HeatmapCell {
  dayIndex: number; // 0 = Sat, 1 = Sun, 2 = Mon, 3 = Tue, 4 = Wed, 5 = Thu, 6 = Fri
  dayLabel: string;
  hour: number; // 0..23
  orderCount: number;
  revenue: number;
  avgOrderValue: number;
}

export interface PeakHoursAnalytics {
  days: string[];
  grid: HeatmapCell[][]; // [7][24]
  maxOrders: number;
  maxRevenue: number;
  busiestDay: { label: string; orders: number; revenue: number } | null;
  peakHour: { hour: number; label: string; orders: number; revenue: number } | null;
  weekendLiftPct: number | null;
  lunchOrders: number;
  dinnerOrders: number;
}

export interface DailyProfitPoint {
  dateKey: string; // YYYY-MM-DD
  label: string;   // e.g. Nov 21
  orders: number;
  revenue: number;
  foodCost: number;
  grossProfit: number;
}

export interface MenuAnalyticsReport {
  range: AnalyticsRange;
  orderCount: number;
  totalUnitsSold: number;
  totalRevenue: number;
  totalFoodCost: number;
  totalGrossProfit: number;
  blendedMarginPct: number;
  blendedFoodCostPct: number;
  popularityCutoff: number;
  marginCutoff: number;
  dishes: DishProfitRow[];
  quadrantCounts: Record<MenuQuadrant, number>;
  heatmap: PeakHoursAnalytics;
  dailySeries: DailyProfitPoint[];
  highStockIngredients: Array<{ name: string; current_stock: number; unit: string }>;
}

const CAIRO_DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
// JS Date.getDay(): 0=Sun..6=Sat -> map to Sat=0, Sun=1, Mon=2, Tue=3, Wed=4, Thu=5, Fri=6
const jsDayToCairoIndex = (jsDay: number) => (jsDay + 1) % 7;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function getRangeStartIso(range: AnalyticsRange, now: number = Date.now()): string | undefined {
  if (range === 'all') return undefined;
  const days = range === '7d' ? 7 : range === '14d' ? 14 : 30;
  return new Date(now - days * 86_400_000).toISOString();
}

export function formatHourRange(hour: number): string {
  const fmt = (h: number) => {
    const normalized = ((h % 24) + 24) % 24;
    const suffix = normalized >= 12 ? 'PM' : 'AM';
    const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
    return `${h12}${suffix}`;
  };
  return `${fmt(hour)}–${fmt(hour + 1)}`;
}

export function computeMenuAnalytics(params: {
  range: AnalyticsRange;
  menuItems: MenuItem[];
  recipes: RecipeWithIngredient[];
  ingredients: Ingredient[];
  orders: OrderDetails[];
}): MenuAnalyticsReport {
  const { range, menuItems, recipes, ingredients, orders } = params;

  const ingById = new Map<string, Ingredient>(ingredients.map((i) => [i.id, i]));
  const recipesByMenuId = new Map<string, RecipeWithIngredient[]>();
  for (const r of recipes) {
    const list = recipesByMenuId.get(r.menu_item_id) ?? [];
    list.push(r);
    recipesByMenuId.set(r.menu_item_id, list);
  }

  // Filter out cancelled orders for revenue/demand analytics
  const validOrders = orders.filter((o) => o.status !== 'cancelled');

  // Aggregate sales per menu_item_id
  const salesMap = new Map<string, { units: number; revenue: number }>();
  for (const order of validOrders) {
    for (const line of order.items ?? []) {
      const curr = salesMap.get(line.menu_item_id) ?? { units: 0, revenue: 0 };
      const qty = Number(line.quantity ?? 0);
      const lineRev =
        line.line_total !== undefined && line.line_total !== null
          ? Number(line.line_total)
          : qty * Number(line.unit_price ?? 0);
      curr.units += qty;
      curr.revenue += lineRev;
      salesMap.set(line.menu_item_id, curr);
    }
  }

  // Compute raw dish cost & sales first
  const rawDishes = menuItems.map((item) => {
    const dishRecipes = recipesByMenuId.get(item.id) ?? [];
    let missingCostCount = 0;
    const ingredientCosts: DishIngredientCost[] = dishRecipes.map((r) => {
      const ing = ingById.get(r.ingredient_id);
      const unitCost = ing?.cost_per_unit !== null && ing?.cost_per_unit !== undefined ? Number(ing.cost_per_unit) : 0;
      const missingCost = !ing || ing.cost_per_unit === null || ing.cost_per_unit === undefined;
      if (missingCost) missingCostCount += 1;
      const qty = Number(r.quantity_required ?? 0);
      return {
        ingredientId: r.ingredient_id,
        name: ing?.name ?? r.ingredient?.name ?? 'Unknown ingredient',
        quantity: qty,
        unit: ing?.unit ?? r.ingredient?.unit ?? 'pcs',
        unitCost: round2(unitCost),
        lineCost: round2(qty * unitCost),
        missingCost,
      };
    });

    const foodCost = round2(ingredientCosts.reduce((s, c) => s + c.lineCost, 0));
    const price = Number(item.price ?? 0);
    const contributionMargin = round2(price - foodCost);
    const marginPct = price > 0 ? round2((contributionMargin / price) * 100) : 0;
    const foodCostPct = price > 0 ? round2((foodCost / price) * 100) : 0;

    const sales = salesMap.get(item.id) ?? { units: 0, revenue: 0 };
    const revenue = round2(sales.revenue);
    const totalFoodCost = round2(sales.units * foodCost);
    const totalGrossProfit = round2(revenue - totalFoodCost);

    return {
      menuItemId: item.id,
      name: item.name,
      category: item.category,
      isAvailable: item.is_available,
      price,
      foodCost,
      foodCostPct,
      contributionMargin,
      marginPct,
      unitsSold: sales.units,
      revenue,
      totalFoodCost,
      totalGrossProfit,
      hasRecipe: dishRecipes.length > 0,
      missingCostCount,
      ingredientCosts,
    };
  });

  // Compute Menu Engineering Matrix benchmarks (Kasavana & Smith standard)
  const totalUnitsSold = rawDishes.reduce((s, d) => s + d.unitsSold, 0);
  const activeDishCount = Math.max(1, rawDishes.filter((d) => d.isAvailable || d.unitsSold > 0).length);

  // 70% popularity rule: benchmark = (totalUnitsSold / dishCount) * 0.70
  const popularityCutoff =
    totalUnitsSold > 0 ? round2((totalUnitsSold / activeDishCount) * 0.7) : 1;

  // Weighted average contribution margin (falls back to simple average when no orders yet)
  const totalDishGrossProfit = rawDishes.reduce((s, d) => s + d.totalGrossProfit, 0);
  const simpleAvgMargin =
    rawDishes.length > 0
      ? rawDishes.reduce((s, d) => s + d.contributionMargin, 0) / rawDishes.length
      : 0;
  const marginCutoff = round2(
    totalUnitsSold > 0 ? totalDishGrossProfit / totalUnitsSold : simpleAvgMargin,
  );

  const quadrantCounts: Record<MenuQuadrant, number> = {
    star: 0,
    plowhorse: 0,
    puzzle: 0,
    dog: 0,
  };

  const dishes: DishProfitRow[] = rawDishes
    .map((d) => {
      const highPop = totalUnitsSold > 0 ? d.unitsSold >= popularityCutoff : false;
      const highProfit = d.contributionMargin >= marginCutoff;
      const quadrant: MenuQuadrant = highPop
        ? highProfit
          ? 'star'
          : 'plowhorse'
        : highProfit
          ? 'puzzle'
          : 'dog';
      quadrantCounts[quadrant] += 1;
      return { ...d, quadrant };
    })
    .sort((a, b) => b.totalGrossProfit - a.totalGrossProfit || b.marginPct - a.marginPct);

  const totalRevenue = round2(dishes.reduce((s, d) => s + d.revenue, 0));
  const totalFoodCost = round2(dishes.reduce((s, d) => s + d.totalFoodCost, 0));
  const totalGrossProfit = round2(totalRevenue - totalFoodCost);
  const blendedMarginPct = totalRevenue > 0 ? round2((totalGrossProfit / totalRevenue) * 100) : 0;
  const blendedFoodCostPct = totalRevenue > 0 ? round2((totalFoodCost / totalRevenue) * 100) : 0;

  /* ---------------- 7×24 Peak Hours Heatmap ---------------- */
  const grid: HeatmapCell[][] = CAIRO_DAYS.map((dayLabel, dayIndex) =>
    Array.from({ length: 24 }, (_, hour) => ({
      dayIndex,
      dayLabel,
      hour,
      orderCount: 0,
      revenue: 0,
      avgOrderValue: 0,
    })),
  );

  const dishCostById = new Map(dishes.map((d) => [d.menuItemId, d.foodCost]));
  const dailyMap = new Map<string, DailyProfitPoint>();

  let lunchOrders = 0;
  let dinnerOrders = 0;

  for (const order of validOrders) {
    const dt = new Date(order.created_at);
    if (Number.isNaN(dt.getTime())) continue;
    const dayIdx = jsDayToCairoIndex(dt.getDay());
    const hour = dt.getHours();
    const cell = grid[dayIdx][hour];
    const ordRev = Number(order.total_amount ?? 0);
    cell.orderCount += 1;
    cell.revenue = round2(cell.revenue + ordRev);

    if (hour >= 12 && hour <= 16) lunchOrders += 1;
    if (hour >= 18 && hour <= 23) dinnerOrders += 1;

    // Daily profit series
    const dateKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const existing = dailyMap.get(dateKey) ?? {
      dateKey,
      label: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      orders: 0,
      revenue: 0,
      foodCost: 0,
      grossProfit: 0,
    };
    const ordCogs = (order.items ?? []).reduce(
      (s, it) => s + (dishCostById.get(it.menu_item_id) ?? 0) * Number(it.quantity ?? 0),
      0,
    );
    const itemsRev = (order.items ?? []).reduce(
      (s, it) => s + Number(it.line_total ?? Number(it.unit_price ?? 0) * Number(it.quantity ?? 0)),
      0,
    );
    const effectiveRev = itemsRev > 0 ? itemsRev : ordRev;
    existing.orders += 1;
    existing.revenue = round2(existing.revenue + effectiveRev);
    existing.foodCost = round2(existing.foodCost + ordCogs);
    existing.grossProfit = round2(existing.revenue - existing.foodCost);
    dailyMap.set(dateKey, existing);
  }

  let maxOrders = 0;
  let maxRevenue = 0;
  const dayTotals = CAIRO_DAYS.map((label) => ({ label, orders: 0, revenue: 0 }));
  const hourTotals = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: formatHourRange(hour),
    orders: 0,
    revenue: 0,
  }));

  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      const c = grid[d][h];
      c.avgOrderValue = c.orderCount > 0 ? round2(c.revenue / c.orderCount) : 0;
      if (c.orderCount > maxOrders) maxOrders = c.orderCount;
      if (c.revenue > maxRevenue) maxRevenue = c.revenue;
      dayTotals[d].orders += c.orderCount;
      dayTotals[d].revenue = round2(dayTotals[d].revenue + c.revenue);
      hourTotals[h].orders += c.orderCount;
      hourTotals[h].revenue = round2(hourTotals[h].revenue + c.revenue);
    }
  }

  const busiestDay =
    validOrders.length > 0 ? [...dayTotals].sort((a, b) => b.orders - a.orders || b.revenue - a.revenue)[0] : null;
  const peakHour =
    validOrders.length > 0 ? [...hourTotals].sort((a, b) => b.orders - a.orders || b.revenue - a.revenue)[0] : null;

  // Cairo weekend = Thu (index 5) + Fri (index 6) vs Sun–Wed (indices 1..4) + Sat (0)
  const weekendAvg = (dayTotals[5].orders + dayTotals[6].orders) / 2;
  const weekdayAvg = (dayTotals[0].orders + dayTotals[1].orders + dayTotals[2].orders + dayTotals[3].orders + dayTotals[4].orders) / 5;
  const weekendLiftPct =
    weekdayAvg > 0 && weekendAvg > 0 ? Math.round(((weekendAvg - weekdayAvg) / weekdayAvg) * 100) : null;

  const dailySeries = [...dailyMap.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  // Overstocked / high-stock ingredients (great context for Gemini AI upsell rules!)
  const highStockIngredients = ingredients
    .filter((i) => i.reorder_level > 0 && i.current_stock >= i.reorder_level * 2)
    .sort((a, b) => b.current_stock / Math.max(1, b.reorder_level) - a.current_stock / Math.max(1, a.reorder_level))
    .slice(0, 6)
    .map((i) => ({ name: i.name, current_stock: i.current_stock, unit: i.unit }));

  return {
    range,
    orderCount: validOrders.length,
    totalUnitsSold,
    totalRevenue,
    totalFoodCost,
    totalGrossProfit,
    blendedMarginPct,
    blendedFoodCostPct,
    popularityCutoff,
    marginCutoff,
    dishes,
    quadrantCounts,
    heatmap: {
      days: [...CAIRO_DAYS],
      grid,
      maxOrders,
      maxRevenue,
      busiestDay,
      peakHour,
      weekendLiftPct,
      lunchOrders,
      dinnerOrders,
    },
    dailySeries,
    highStockIngredients,
  };
}
