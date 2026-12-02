/**
 * KHEM AI — Live Restaurant Context Builder & Safe 1-Click Action Executor
 *
 * Feeds "Ask KHEM" Copilot a complete, accurate real-time snapshot from whichever
 * source is active (Live Supabase OR 35-Day Demo Mode), and safely executes
 * admin-approved 1-click recommendations through khemApi.
 */
import { computeMenuAnalytics, getRangeStartIso } from './menuAnalytics';
import { aggregateKitchenIngredients, buildKitchenQueue } from './kitchenSla';
import { formatCurrency } from './format';
import { khemApi, type DataMode } from '../services/khemApi';
import type { CopilotExecutableAction } from '../services/aiService';
import { ACTIVE_ORDER_STATUSES, type Ingredient, type MenuItem } from '../types/database';

export interface CopilotSnapshotMeta {
  mode: DataMode;
  capturedAt: string;
  orderCount30d: number;
  dishCount: number;
  ingredientCount: number;
  movementCount: number;
  customerCount: number;
}

export interface BuiltCopilotContext {
  meta: CopilotSnapshotMeta;
  payload: Record<string, unknown>;
  menuIndex: Map<string, MenuItem>;
  ingredientIndex: Map<string, Ingredient>;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function buildLiveCopilotContext(mode: DataMode): Promise<BuiltCopilotContext> {
  const since30d = getRangeStartIso('30d');
  const since7d = getRangeStartIso('7d');

  const [
    stats,
    menuItems,
    recipes,
    ingredients,
    inventoryStatus,
    movements,
    orders30d,
    customers,
    suppliers,
    botSettings,
  ] = await Promise.all([
    khemApi.getDashboardStats(),
    khemApi.listMenuItems(),
    khemApi.listRecipes(),
    khemApi.listIngredients(),
    khemApi.getInventoryStatus(),
    khemApi.listInventoryMovements(120),
    khemApi.listOrdersWithItems({ since: since30d, limit: 1500 }),
    khemApi.listCustomersWithStats(),
    khemApi.listSuppliers().catch(() => []),
    khemApi.getBotSettings().catch(() => null),
  ]);

  const orders7d = orders30d.filter((o) => since7d && o.created_at >= since7d);

  const analytics30d = computeMenuAnalytics({
    range: '30d',
    menuItems,
    recipes,
    ingredients,
    orders: orders30d,
  });
  const analytics7d = computeMenuAnalytics({
    range: '7d',
    menuItems,
    recipes,
    ingredients,
    orders: orders7d,
  });

  const units7dByDish = new Map(analytics7d.dishes.map((d) => [d.menuItemId, d.unitsSold]));
  const profit7dByDish = new Map(analytics7d.dishes.map((d) => [d.menuItemId, d.totalGrossProfit]));

  // Summarize waste, adjustments, and restocks from recent movements
  const wasteMovements = movements
    .filter((m) => m.movement_type === 'waste' || m.movement_type === 'adjustment')
    .slice(0, 25)
    .map((m) => ({
      ingredient: m.ingredient?.name ?? 'Unknown',
      unit: m.ingredient?.unit ?? 'pcs',
      type: m.movement_type,
      quantity: m.quantity,
      note: m.note,
      date: m.created_at.slice(0, 16).replace('T', ' '),
    }));

  const recentMovements = movements.slice(0, 35).map((m) => ({
    ingredient: m.ingredient?.name ?? 'Unknown',
    unit: m.ingredient?.unit ?? 'pcs',
    type: m.movement_type,
    quantity: m.quantity,
    note: m.note,
    date: m.created_at.slice(0, 16).replace('T', ' '),
  }));

  // Compute total waste cost over recent movements
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const totalWasteValueEgp = round2(
    movements
      .filter((m) => m.movement_type === 'waste')
      .reduce((sum, m) => {
        const cost = Number(ingMap.get(m.ingredient_id)?.cost_per_unit ?? 0);
        return sum + Math.abs(Number(m.quantity)) * cost;
      }, 0),
  );

  // Customer RFM cohorts (Top VIPs & At-Risk VIPs silent >= 14 days)
  const nowMs = Date.now();
  const enrichedCustomers = customers.map((c) => {
    const daysSince = c.last_order_at
      ? Math.max(0, Math.floor((nowMs - new Date(c.last_order_at).getTime()) / 86_400_000))
      : null;
    return {
      name: c.full_name,
      orders: c.orders_count,
      total_spent_egp: round2(c.total_spend),
      days_since_last_order: daysSince,
    };
  });

  const atRiskVips = enrichedCustomers
    .filter((c) => c.orders >= 3 && c.days_since_last_order !== null && c.days_since_last_order >= 14)
    .sort((a, b) => b.total_spent_egp - a.total_spent_egp)
    .slice(0, 8);

  const topVips = [...enrichedCustomers]
    .sort((a, b) => b.total_spent_egp - a.total_spent_egp)
    .slice(0, 8);

  // Recent cancelled orders (count & root-cause visibility for AI insights — NEVER included in revenue, profit, food cost, or customer spend)
  const cancelledOrders = orders30d
    .filter((o) => o.status === 'cancelled')
    .slice(0, 10)
    .map((o) => ({
      order_number: o.order_number,
      cancelled_order_value_not_received_egp: o.total_amount,
      date: o.created_at.slice(0, 16).replace('T', ' '),
      notes: o.customer_notes,
    }));
  const totalCancelledCount30d = orders30d.filter((o) => o.status === 'cancelled').length;

  const statusByIngId = new Map(inventoryStatus.map((s) => [s.ingredient_id, s]));

  // Live Kitchen Display System (KDS) context so Ask KHEM knows real-time grill load & late orders
  const activeOrdersNow = orders30d.filter((o) => ACTIVE_ORDER_STATUSES.includes(o.status));
  const kdsQueue = buildKitchenQueue(activeOrdersNow, nowMs);
  const cookingSnaps = kdsQueue.filter((s) => s.order.status === 'preparing');
  const cookingBatch = aggregateKitchenIngredients(cookingSnaps, recipes, ingredients);
  const queuedBatch = aggregateKitchenIngredients(
    kdsQueue.filter((s) => s.order.status === 'preparing' || s.order.status === 'confirmed'),
    recipes,
    ingredients,
  );

  const payload: Record<string, unknown> = {
    data_source: mode === 'live' ? 'LIVE_PRODUCTION_SUPABASE' : 'DEMO_35_DAY_SIMULATION',
    current_timestamp: new Date().toISOString(),
    currency: 'EGP',
    kitchen_display_live: {
      counts: {
        pending: kdsQueue.filter((s) => s.order.status === 'pending').length,
        confirmed: kdsQueue.filter((s) => s.order.status === 'confirmed').length,
        preparing: cookingSnaps.length,
        ready: kdsQueue.filter((s) => s.order.status === 'ready').length,
        overdue_now: kdsQueue.filter((s) => s.isLate).length,
        due_soon_now: kdsQueue.filter((s) => s.urgency === 'due_soon').length,
      },
      overdue_tickets: kdsQueue
        .filter((s) => s.isLate)
        .map((s) => ({
          order_number: s.order.order_number,
          status: s.order.status,
          customer: s.order.customer?.full_name ?? 'Guest',
          overdue_minutes: s.overdueMinutes,
          expected_prep_minutes: s.estimate.expectedPrepMinutes,
          bottleneck_dish: s.estimate.bottleneckDishName,
        })),
      currently_cooking_dishes: cookingBatch.dishes.slice(0, 10).map((d) => ({
        dish: d.name,
        quantity: d.quantity,
        tickets: d.orderCount,
      })),
      currently_cooking_ingredients: cookingBatch.ingredients.slice(0, 12).map((i) => ({
        ingredient: i.name,
        required: `${i.totalRequired} ${i.unit}`,
        current_stock: `${i.currentStock} ${i.unit}`,
        low_stock_risk: i.isLowStock,
      })),
      active_and_queued_ingredients: queuedBatch.ingredients.slice(0, 12).map((i) => ({
        ingredient: i.name,
        required: `${i.totalRequired} ${i.unit}`,
      })),
    },
    today_vs_yesterday: {
      today_revenue: stats.revenueToday,
      yesterday_revenue: stats.revenueYesterday,
      revenue_change_pct: stats.revenueChangePct,
      today_orders: stats.ordersToday,
      yesterday_orders: stats.ordersYesterday,
      orders_change_pct: stats.ordersChangePct,
      active_orders_now: stats.activeOrders,
      pending_confirmation_now: stats.pendingOrders,
    },
    summary_7d: {
      orders: analytics7d.orderCount,
      units_sold: analytics7d.totalUnitsSold,
      revenue_egp: analytics7d.totalRevenue,
      food_cost_egp: analytics7d.totalFoodCost,
      gross_profit_egp: analytics7d.totalGrossProfit,
      gross_margin_pct: analytics7d.blendedMarginPct,
    },
    summary_30d: {
      orders: analytics30d.orderCount,
      units_sold: analytics30d.totalUnitsSold,
      revenue_egp: analytics30d.totalRevenue,
      food_cost_egp: analytics30d.totalFoodCost,
      gross_profit_egp: analytics30d.totalGrossProfit,
      gross_margin_pct: analytics30d.blendedMarginPct,
      food_cost_pct: analytics30d.blendedFoodCostPct,
      quadrants: analytics30d.quadrantCounts,
      recent_waste_cost_egp: totalWasteValueEgp,
      cancelled_orders_today: stats.cancelledToday,
      cancelled_orders_30d: totalCancelledCount30d,
      cancelled_money_policy: 'Cancelled orders are strictly excluded from revenue, gross profit, food cost, sales goal, and customer spending.',
    },
    peak_hours_30d: {
      busiest_day: analytics30d.heatmap.busiestDay,
      peak_hour: analytics30d.heatmap.peakHour,
      weekend_thu_fri_lift_pct: analytics30d.heatmap.weekendLiftPct,
      lunch_orders: analytics30d.heatmap.lunchOrders,
      dinner_orders: analytics30d.heatmap.dinnerOrders,
    },
    menu_dishes: analytics30d.dishes.map((d) => ({
      menu_item_id: d.menuItemId,
      name: d.name,
      category: d.category,
      is_available: d.isAvailable,
      price_egp: d.price,
      food_cost_egp: d.foodCost,
      unit_profit_egp: d.contributionMargin,
      margin_pct: d.marginPct,
      quadrant: d.quadrant,
      units_sold_7d: units7dByDish.get(d.menuItemId) ?? 0,
      gross_profit_7d_egp: profit7dByDish.get(d.menuItemId) ?? 0,
      units_sold_30d: d.unitsSold,
      revenue_30d_egp: d.revenue,
      gross_profit_30d_egp: d.totalGrossProfit,
    })),
    inventory: ingredients.map((ing) => {
      const st = statusByIngId.get(ing.id);
      return {
        ingredient_id: ing.id,
        name: ing.name,
        unit: ing.unit,
        current_stock: st?.current_stock ?? ing.current_stock,
        minimum_stock: st?.reorder_level ?? ing.reorder_level,
        status: st?.stock_status ?? 'in_stock',
        cost_per_unit_egp: ing.cost_per_unit,
        supplier: ing.supplier,
      };
    }),
    waste_and_adjustment_events: wasteMovements,
    recent_inventory_movements: recentMovements,
    customers_summary: {
      total_customers: customers.length,
      at_risk_vips_silent_14d_plus: atRiskVips,
      top_vips: topVips,
    },
    cancelled_orders_sample: cancelledOrders,
    suppliers: suppliers.map((s) => ({ name: s.name, category: s.category, lead_time_days: s.lead_time_days })),
    auto_86_guardian: {
      enabled: botSettings?.auto_86_enabled ?? true,
      owner_telegram_configured: Boolean(botSettings?.owner_telegram_chat_id),
      currently_auto_86_dishes: menuItems
        .filter((m) => !m.is_available && m.auto_86_disabled)
        .map((m) => ({
          menu_item_id: m.id,
          name: m.name,
          reason: m.auto_86_reason ?? 'Depleted recipe stock',
          auto_86_at: m.auto_86_at ?? null,
        })),
    },
    bot_settings: botSettings
      ? {
          opening_hours: botSettings.opening_hours,
          delivery_zones: botSettings.delivery_zones,
          delivery_fee_default: botSettings.delivery_fee_default,
          active_announcement: botSettings.active_announcement,
          upsell_mode: botSettings.upsell_mode,
          auto_86_enabled: botSettings.auto_86_enabled ?? true,
        }
      : null,
  };

  return {
    meta: {
      mode,
      capturedAt: new Date().toISOString(),
      orderCount30d: orders30d.length,
      dishCount: menuItems.length,
      ingredientCount: ingredients.length,
      movementCount: movements.length,
      customerCount: customers.length,
    },
    payload,
    menuIndex: new Map(menuItems.map((m) => [m.id, m])),
    ingredientIndex: ingMap,
  };
}

/**
 * Safely executes an admin-approved Copilot recommendation via khemApi.
 * Validates target IDs against live catalog before mutating.
 */
export async function executeCopilotAction(
  action: CopilotExecutableAction,
  menuIndex: Map<string, MenuItem>,
  ingredientIndex: Map<string, Ingredient>,
): Promise<string> {
  switch (action.action_type) {
    case 'update_menu_price': {
      const dish =
        menuIndex.get(action.target_id) ??
        [...menuIndex.values()].find((m) => m.name.toLowerCase() === action.target_name.toLowerCase());
      if (!dish) throw new Error(`Dish "${action.target_name}" not found in current menu.`);
      const newPrice = Math.max(1, Math.round(Number(action.numeric_value) * 100) / 100);
      await khemApi.updateMenuItem(dish.id, { price: newPrice });
      return `Updated ${dish.name} price: ${formatCurrency(dish.price)} → ${formatCurrency(newPrice)}`;
    }

    case 'toggle_menu_availability': {
      const dish =
        menuIndex.get(action.target_id) ??
        [...menuIndex.values()].find((m) => m.name.toLowerCase() === action.target_name.toLowerCase());
      if (!dish) throw new Error(`Dish "${action.target_name}" not found in current menu.`);
      await khemApi.toggleMenuItemAvailability(dish.id, Boolean(action.boolean_value));
      return `${dish.name} is now marked ${action.boolean_value ? 'Available' : 'Sold Out (86’d)'}.`;
    }

    case 'restock_ingredient': {
      const ing =
        ingredientIndex.get(action.target_id) ??
        [...ingredientIndex.values()].find((i) => i.name.toLowerCase() === action.target_name.toLowerCase());
      if (!ing) throw new Error(`Ingredient "${action.target_name}" not found in inventory.`);
      const qty = Math.abs(Number(action.numeric_value));
      if (!qty || qty <= 0) throw new Error('Invalid restock quantity.');
      await khemApi.recordInventoryMovement({
        ingredientId: ing.id,
        movementType: 'purchase',
        quantity: qty,
        note: action.text_value?.trim() || 'Restocked via Ask KHEM Copilot recommendation',
      });
      return `Added +${qty} ${ing.unit} of ${ing.name} to live inventory.`;
    }

    case 'update_min_threshold': {
      const ing =
        ingredientIndex.get(action.target_id) ??
        [...ingredientIndex.values()].find((i) => i.name.toLowerCase() === action.target_name.toLowerCase());
      if (!ing) throw new Error(`Ingredient "${action.target_name}" not found in inventory.`);
      const nextMin = Math.max(0, Number(action.numeric_value));
      await khemApi.updateIngredientThreshold(ing.id, nextMin);
      return `Updated ${ing.name} minimum threshold to ${nextMin} ${ing.unit}.`;
    }

    case 'update_bot_announcement': {
      const announcement = action.text_value?.trim() || action.description;
      await khemApi.updateBotSettings({ active_announcement: announcement });
      return `Published live Telegram Bot announcement: "${announcement.slice(0, 80)}${announcement.length > 80 ? '…' : ''}"`;
    }

    case 'save_ai_insight': {
      await khemApi.createAiInsight({
        insight_type: 'copilot_note',
        severity: 'opportunity',
        title: action.title,
        summary: action.text_value?.trim() || action.description,
        payload: { source: 'ask_khem_copilot', impact: action.impact_badge },
      });
      return `Saved insight "${action.title}" to ai_insights_log.`;
    }

    default:
      throw new Error(`Unsupported action type: ${String(action.action_type)}`);
  }
}
