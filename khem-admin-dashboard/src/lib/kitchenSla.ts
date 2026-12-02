/**
 * KHEM AI — Real-Time Kitchen Prep SLA & Queue Engine
 *
 * Uses each dish's `prep_time_minutes` to compute realistic kitchen ETAs,
 * identify bottleneck dishes, track active countdowns, rank the live kitchen
 * queue by urgency, and flag overdue orders for immediate admin notification.
 */
import type {
  Ingredient,
  OrderDetails,
  OrderItemWithMenuItem,
  OrderStatus,
  RecipeWithIngredient,
  UUID,
} from '../types/database';

export type SlaUrgency = 'on_track' | 'due_soon' | 'overdue' | 'completed';

export interface DishPrepBreakdown {
  itemId: string;
  name: string;
  quantity: number;
  prepMinutes: number;
  isBottleneck: boolean;
}

export interface OrderPrepEstimate {
  /** Total expected prep time in minutes (base + batch buffer + extra delay buffer). */
  expectedPrepMinutes: number;
  /** Longest single dish prep time (parallel kitchen stations baseline). */
  baseMinutes: number;
  /** Realistic kitchen load overhead for multi-dish / high-quantity cooked tickets. */
  batchBufferMinutes: number;
  /** Admin-added delay buffer (e.g. +5m during rush hour). */
  extraPrepMinutes: number;
  /** Name of the slowest dish setting the station pace. */
  bottleneckDishName: string | null;
  bottleneckMinutes: number;
  /** Total cooked item count (items with prep_time >= 5m). */
  cookedQty: number;
  breakdown: DishPrepBreakdown[];
}

export interface OrderSlaSnapshot {
  order: OrderDetails;
  estimate: OrderPrepEstimate;
  urgency: SlaUrgency;
  /** Human-readable timer headline (e.g. "11:42 left", "+03:18 LATE", "Wait 6m"). */
  headline: string;
  /** Compact chip text for tables & sidebar (e.g. "11m left", "+3m LATE", "Est 15m"). */
  compactLabel: string;
  /** Subtext explanation (e.g. "Due by 4:34 PM", "Waiting to start prep"). */
  subLabel: string;
  /** Seconds elapsed in the current SLA phase. */
  elapsedSec: number;
  /** Target SLA seconds for the current phase. */
  targetSec: number;
  /** Remaining seconds (negative when overdue!). */
  remainingSec: number;
  /** Progress percentage 0..100 (capped at 100 when overdue). */
  progressPct: number;
  /** Timestamp (ms) when the current phase started. */
  phaseStartMs: number;
  /** Target completion timestamp (ms). */
  targetAtMs: number;
  /** 1-based position inside the active kitchen queue (null if delivered/cancelled). */
  queuePosition: number | null;
  /** Number of active kitchen tickets ahead of this order. */
  ordersAhead: number;
  /** Whether this order should trigger a late-order alert. */
  isLate: boolean;
  /** Exact minutes overdue (0 if on time). */
  overdueMinutes: number;
}

const DEFAULT_DISH_PREP_MIN = 12;
const PENDING_CONFIRM_SLA_MIN = 5;
const CONFIRMED_START_SLA_MIN = 8;
const READY_DISPATCH_SLA_MIN = 10;

export function formatMmSs(totalSeconds: number): string {
  const abs = Math.max(0, Math.floor(Math.abs(totalSeconds)));
  const hours = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatClockTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * Computes a realistic kitchen prep time estimate from an order's line items.
 *
 * Real kitchen model:
 * - Stations cook dishes in parallel, so baseline = MAX(dish prep_time_minutes).
 * - Multi-item cooked tickets add a small plating/grill-load buffer:
 *   +2 min for each extra cooked item beyond 2 (capped at +10 min).
 * - Admin-added `extra_prep_minutes` (e.g. rush-hour +5m) is added cleanly on top.
 */
export function computeOrderPrepEstimate(
  items: OrderItemWithMenuItem[] | undefined | null,
  extraPrepMinutes = 0,
): OrderPrepEstimate {
  const safeExtra = Math.max(0, Math.round(Number(extraPrepMinutes) || 0));
  const list = items ?? [];

  if (list.length === 0) {
    const base = DEFAULT_DISH_PREP_MIN;
    return {
      expectedPrepMinutes: base + safeExtra,
      baseMinutes: base,
      batchBufferMinutes: 0,
      extraPrepMinutes: safeExtra,
      bottleneckDishName: null,
      bottleneckMinutes: base,
      cookedQty: 0,
      breakdown: [],
    };
  }

  let maxPrep = 0;
  let bottleneckName: string | null = null;
  let cookedQty = 0;

  const rawRows = list.map((line) => {
    const rawPrep = line.menu_item?.prep_time_minutes;
    const prep =
      rawPrep !== null && rawPrep !== undefined && Number.isFinite(Number(rawPrep))
        ? Math.max(0, Number(rawPrep))
        : DEFAULT_DISH_PREP_MIN;
    const qty = Math.max(1, Number(line.quantity) || 1);
    if (prep >= 5) cookedQty += qty;
    if (prep > maxPrep) {
      maxPrep = prep;
      bottleneckName = line.menu_item?.name ?? 'Menu Item';
    }
    return {
      itemId: line.id,
      name: line.menu_item?.name ?? 'Menu Item',
      quantity: qty,
      prepMinutes: prep,
    };
  });

  const baseMinutes = Math.max(3, maxPrep);
  const batchBufferMinutes = Math.min(10, Math.max(0, cookedQty - 2) * 2);
  const expectedPrepMinutes = baseMinutes + batchBufferMinutes + safeExtra;

  const breakdown: DishPrepBreakdown[] = rawRows
    .map((r) => ({
      ...r,
      isBottleneck: r.prepMinutes === maxPrep && maxPrep > 0,
    }))
    .sort((a, b) => b.prepMinutes - a.prepMinutes);

  return {
    expectedPrepMinutes,
    baseMinutes,
    batchBufferMinutes,
    extraPrepMinutes: safeExtra,
    bottleneckDishName: bottleneckName,
    bottleneckMinutes: maxPrep,
    cookedQty,
    breakdown,
  };
}

function parseMs(ts: string | null | undefined, fallbackMs: number): number {
  if (!ts) return fallbackMs;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : fallbackMs;
}

/**
 * Evaluates live SLA state for a single order at `nowMs`.
 */
export function evaluateOrderSla(
  order: OrderDetails,
  nowMs: number,
  queueMeta?: { queuePosition: number | null; ordersAhead: number },
): OrderSlaSnapshot {
  const estimate = computeOrderPrepEstimate(order.items, order.extra_prep_minutes ?? 0);
  const status: OrderStatus = order.status;
  const createdMs = parseMs(order.created_at, nowMs);
  const queuePosition = queueMeta?.queuePosition ?? null;
  const ordersAhead = queueMeta?.ordersAhead ?? 0;

  if (status === 'delivered' || status === 'cancelled') {
    const endMs = parseMs(order.completed_at ?? order.updated_at, nowMs);
    const totalSec = Math.max(0, Math.floor((endMs - createdMs) / 1000));
    return {
      order,
      estimate,
      urgency: 'completed',
      headline: status === 'delivered' ? `Completed in ${Math.max(1, Math.round(totalSec / 60))}m` : 'Cancelled',
      compactLabel: status === 'delivered' ? `${Math.max(1, Math.round(totalSec / 60))}m total` : 'Cancelled',
      subLabel: `Est. prep was ${estimate.expectedPrepMinutes}m`,
      elapsedSec: totalSec,
      targetSec: estimate.expectedPrepMinutes * 60,
      remainingSec: 0,
      progressPct: 100,
      phaseStartMs: createdMs,
      targetAtMs: endMs,
      queuePosition: null,
      ordersAhead: 0,
      isLate: false,
      overdueMinutes: 0,
    };
  }

  // 1. PREPARING — Active Kitchen Countdown against exact Dish Prep ETA!
  if (status === 'preparing') {
    const startMs = parseMs(
      order.prep_started_at ?? order.stock_deducted_at ?? order.updated_at ?? order.created_at,
      createdMs,
    );
    const targetSec = estimate.expectedPrepMinutes * 60;
    const elapsedSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
    const remainingSec = targetSec - elapsedSec;
    const targetAtMs = startMs + targetSec * 1000;
    const progressPct = Math.min(100, Math.round((elapsedSec / Math.max(1, targetSec)) * 100));

    let urgency: SlaUrgency = 'on_track';
    if (remainingSec <= 0) urgency = 'overdue';
    else if (remainingSec <= Math.min(180, Math.round(targetSec * 0.25))) urgency = 'due_soon';

    const overdueMinutes = remainingSec < 0 ? Math.max(1, Math.ceil(Math.abs(remainingSec) / 60)) : 0;
    const leftMinutes = Math.max(1, Math.ceil(remainingSec / 60));

    return {
      order,
      estimate,
      urgency,
      headline: remainingSec <= 0 ? `+${formatMmSs(Math.abs(remainingSec))} LATE` : `${formatMmSs(remainingSec)} left`,
      compactLabel: remainingSec <= 0 ? `+${overdueMinutes}m LATE` : `${leftMinutes}m left`,
      subLabel:
        remainingSec <= 0
          ? `ETA (${estimate.expectedPrepMinutes}m) passed at ${formatClockTime(targetAtMs)}`
          : `Due by ${formatClockTime(targetAtMs)} · Est. ${estimate.expectedPrepMinutes}m prep`,
      elapsedSec,
      targetSec,
      remainingSec,
      progressPct,
      phaseStartMs: startMs,
      targetAtMs,
      queuePosition,
      ordersAhead,
      isLate: remainingSec <= 0,
      overdueMinutes,
    };
  }

  // 2. PENDING — Confirmation SLA (flag if sitting unconfirmed > 5 min)
  if (status === 'pending') {
    const targetSec = PENDING_CONFIRM_SLA_MIN * 60;
    const elapsedSec = Math.max(0, Math.floor((nowMs - createdMs) / 1000));
    const remainingSec = targetSec - elapsedSec;
    const targetAtMs = createdMs + targetSec * 1000;
    const progressPct = Math.min(100, Math.round((elapsedSec / targetSec) * 100));

    let urgency: SlaUrgency = 'on_track';
    if (remainingSec <= 0) urgency = 'overdue';
    else if (remainingSec <= 120) urgency = 'due_soon';

    const waitMin = Math.floor(elapsedSec / 60);
    const overdueMinutes = remainingSec < 0 ? Math.max(1, Math.ceil(Math.abs(remainingSec) / 60)) : 0;

    return {
      order,
      estimate,
      urgency,
      headline:
        remainingSec <= 0
          ? `Unconfirmed ${waitMin}m (+${formatMmSs(Math.abs(remainingSec))})`
          : `Est. ${estimate.expectedPrepMinutes}m prep`,
      compactLabel: remainingSec <= 0 ? `Wait ${waitMin}m!` : `Est ${estimate.expectedPrepMinutes}m`,
      subLabel:
        remainingSec <= 0
          ? `Awaiting confirmation for ${waitMin}m · Est. ${estimate.expectedPrepMinutes}m prep once started`
          : `Confirm within ${formatMmSs(remainingSec)} · Est. ${estimate.expectedPrepMinutes}m prep`,
      elapsedSec,
      targetSec,
      remainingSec,
      progressPct,
      phaseStartMs: createdMs,
      targetAtMs,
      queuePosition,
      ordersAhead,
      isLate: remainingSec <= 0,
      overdueMinutes,
    };
  }

  // 3. CONFIRMED — Queued for Kitchen Start
  if (status === 'confirmed') {
    const startMs = parseMs(order.confirmed_at ?? order.updated_at ?? order.created_at, createdMs);
    const targetSec = CONFIRMED_START_SLA_MIN * 60;
    const elapsedSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
    const remainingSec = targetSec - elapsedSec;
    const targetAtMs = startMs + targetSec * 1000;
    const progressPct = Math.min(100, Math.round((elapsedSec / targetSec) * 100));

    let urgency: SlaUrgency = 'on_track';
    if (remainingSec <= 0) urgency = 'overdue';
    else if (remainingSec <= 180) urgency = 'due_soon';

    const waitMin = Math.floor(elapsedSec / 60);
    const overdueMinutes = remainingSec < 0 ? Math.max(1, Math.ceil(Math.abs(remainingSec) / 60)) : 0;

    return {
      order,
      estimate,
      urgency,
      headline: `Queued · ${estimate.expectedPrepMinutes}m prep`,
      compactLabel: remainingSec <= 0 ? `Queue +${waitMin}m` : `Est ${estimate.expectedPrepMinutes}m`,
      subLabel:
        remainingSec <= 0
          ? `Confirmed ${waitMin}m ago — start kitchen prep now`
          : `Ready to start · ${estimate.expectedPrepMinutes}m expected cook time`,
      elapsedSec,
      targetSec,
      remainingSec,
      progressPct,
      phaseStartMs: startMs,
      targetAtMs,
      queuePosition,
      ordersAhead,
      isLate: remainingSec <= 0,
      overdueMinutes,
    };
  }

  // 4. READY / OUT FOR DELIVERY — Dispatch Handoff Timer
  const readyStartMs = parseMs(order.prepared_at ?? order.updated_at ?? order.created_at, createdMs);
  const targetSec = READY_DISPATCH_SLA_MIN * 60;
  const elapsedSec = Math.max(0, Math.floor((nowMs - readyStartMs) / 1000));
  const remainingSec = targetSec - elapsedSec;
  const progressPct = Math.min(100, Math.round((elapsedSec / targetSec) * 100));
  const isWaitingPickup = status === 'ready';
  const urgency: SlaUrgency =
    isWaitingPickup && remainingSec <= 0 ? 'overdue' : isWaitingPickup && remainingSec <= 180 ? 'due_soon' : 'on_track';
  const mins = Math.max(1, Math.floor(elapsedSec / 60));

  return {
    order,
    estimate,
    urgency,
    headline: isWaitingPickup ? `Ready ${formatMmSs(elapsedSec)}` : `Out ${mins}m`,
    compactLabel: isWaitingPickup ? `Ready ${mins}m` : `En route`,
    subLabel: isWaitingPickup
      ? remainingSec <= 0
        ? `Waiting at pass for ${mins}m — dispatch courier now`
        : `Cooked & waiting for rider pickup`
      : `Dispatched to customer`,
    elapsedSec,
    targetSec,
    remainingSec,
    progressPct,
    phaseStartMs: readyStartMs,
    targetAtMs: readyStartMs + targetSec * 1000,
    queuePosition: null,
    ordersAhead: 0,
    isLate: isWaitingPickup && remainingSec <= 0,
    overdueMinutes: isWaitingPickup && remainingSec < 0 ? Math.ceil(Math.abs(remainingSec) / 60) : 0,
  };
}

const STATUS_PRIORITY: Record<OrderStatus, number> = {
  preparing: 1,
  confirmed: 2,
  pending: 3,
  ready: 4,
  out_for_delivery: 5,
  delivered: 6,
  cancelled: 7,
};

/**
 * Builds the urgency-sorted Kitchen Queue with accurate 1-based queue positions
 * for every active kitchen order.
 */
export function buildKitchenQueue(activeOrders: OrderDetails[], nowMs: number): OrderSlaSnapshot[] {
  // First determine FIFO kitchen queue positions among kitchen tickets (preparing -> confirmed -> pending)
  const kitchenTickets = activeOrders
    .filter((o) => o.status === 'preparing' || o.status === 'confirmed' || o.status === 'pending')
    .sort((a, b) => {
      const pDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
      if (pDiff !== 0) return pDiff;
      return Date.parse(a.created_at) - Date.parse(b.created_at);
    });

  const posMap = new Map<string, { queuePosition: number; ordersAhead: number }>();
  kitchenTickets.forEach((ord, idx) => {
    posMap.set(ord.id, { queuePosition: idx + 1, ordersAhead: idx });
  });

  // Evaluate SLA for every active order
  const snapshots = activeOrders.map((ord) => evaluateOrderSla(ord, nowMs, posMap.get(ord.id)));

  // Sort for KDS Display: Overdue first (most overdue first), then due_soon, then preparing/confirmed/pending by remainingSec
  return snapshots.sort((a, b) => {
    const urgencyRank = (u: SlaUrgency) => (u === 'overdue' ? 0 : u === 'due_soon' ? 1 : u === 'on_track' ? 2 : 3);
    const uDiff = urgencyRank(a.urgency) - urgencyRank(b.urgency);
    if (uDiff !== 0) return uDiff;

    // Inside same urgency bucket, most urgent (smallest/most negative remainingSec) first
    if (a.order.status === 'preparing' && b.order.status === 'preparing') {
      return a.remainingSec - b.remainingSec;
    }
    const pDiff = STATUS_PRIORITY[a.order.status] - STATUS_PRIORITY[b.order.status];
    if (pDiff !== 0) return pDiff;
    return a.remainingSec - b.remainingSec;
  });
}

/* ================================================================== */
/* KDS Live Batch Aggregator (Dishes + Raw Recipe Ingredients)         */
/* ================================================================== */

export interface AggregatedDishLoad {
  menuItemId: UUID;
  name: string;
  category: string;
  quantity: number;
  orderCount: number;
  prepMinutes: number;
}

export interface AggregatedIngredientLoad {
  ingredientId: UUID;
  name: string;
  unit: string;
  totalRequired: number;
  currentStock: number;
  reorderLevel: number;
  isLowStock: boolean;
  ticketCount: number;
}

export interface KitchenBatchAggregation {
  ticketCount: number;
  totalDishesQty: number;
  dishes: AggregatedDishLoad[];
  ingredients: AggregatedIngredientLoad[];
}

/**
 * Aggregates every dish AND raw recipe ingredient currently needed across a
 * set of KDS tickets (e.g. all `preparing` tickets, or `preparing` + `confirmed`).
 */
export function aggregateKitchenIngredients(
  snapshots: OrderSlaSnapshot[],
  recipes: RecipeWithIngredient[],
  ingredients: Ingredient[],
): KitchenBatchAggregation {
  const recipesByDish = new Map<UUID, RecipeWithIngredient[]>();
  for (const r of recipes) {
    const list = recipesByDish.get(r.menu_item_id) ?? [];
    list.push(r);
    recipesByDish.set(r.menu_item_id, list);
  }

  const ingById = new Map<UUID, Ingredient>();
  for (const ing of ingredients) ingById.set(ing.id, ing);

  const dishMap = new Map<
    UUID,
    { menuItemId: UUID; name: string; category: string; quantity: number; orders: Set<UUID>; prepMinutes: number }
  >();
  const ingLoadMap = new Map<
    UUID,
    { ingredientId: UUID; name: string; unit: string; totalRequired: number; orders: Set<UUID> }
  >();

  let totalDishesQty = 0;

  for (const snap of snapshots) {
    const ord = snap.order;
    for (const line of ord.items ?? []) {
      const qty = Math.max(1, Number(line.quantity) || 1);
      totalDishesQty += qty;

      const existingDish = dishMap.get(line.menu_item_id);
      if (existingDish) {
        existingDish.quantity += qty;
        existingDish.orders.add(ord.id);
      } else {
        dishMap.set(line.menu_item_id, {
          menuItemId: line.menu_item_id,
          name: line.menu_item?.name ?? 'Menu Item',
          category: line.menu_item?.category ?? 'Menu',
          quantity: qty,
          orders: new Set([ord.id]),
          prepMinutes: Number(line.menu_item?.prep_time_minutes ?? DEFAULT_DISH_PREP_MIN),
        });
      }

      const dishRecipes = recipesByDish.get(line.menu_item_id) ?? [];
      for (const rec of dishRecipes) {
        const req = Number(rec.quantity_required) * qty;
        if (!Number.isFinite(req) || req <= 0) continue;

        const ingInfo = ingById.get(rec.ingredient_id);
        const existingIng = ingLoadMap.get(rec.ingredient_id);
        if (existingIng) {
          existingIng.totalRequired = Math.round((existingIng.totalRequired + req) * 1000) / 1000;
          existingIng.orders.add(ord.id);
        } else {
          ingLoadMap.set(rec.ingredient_id, {
            ingredientId: rec.ingredient_id,
            name: ingInfo?.name ?? rec.ingredient?.name ?? 'Ingredient',
            unit: ingInfo?.unit ?? rec.ingredient?.unit ?? 'pcs',
            totalRequired: Math.round(req * 1000) / 1000,
            orders: new Set([ord.id]),
          });
        }
      }
    }
  }

  const dishes: AggregatedDishLoad[] = Array.from(dishMap.values())
    .map((d) => ({
      menuItemId: d.menuItemId,
      name: d.name,
      category: d.category,
      quantity: d.quantity,
      orderCount: d.orders.size,
      prepMinutes: d.prepMinutes,
    }))
    .sort((a, b) => b.quantity - a.quantity || b.prepMinutes - a.prepMinutes);

  const aggIngredients: AggregatedIngredientLoad[] = Array.from(ingLoadMap.values())
    .map((x) => {
      const ing = ingById.get(x.ingredientId);
      const currentStock = Number(ing?.current_stock ?? 0);
      const reorderLevel = Number(ing?.reorder_level ?? 0);
      return {
        ingredientId: x.ingredientId,
        name: x.name,
        unit: x.unit,
        totalRequired: x.totalRequired,
        currentStock,
        reorderLevel,
        isLowStock: currentStock <= reorderLevel || currentStock < x.totalRequired,
        ticketCount: x.orders.size,
      };
    })
    .sort((a, b) => b.ticketCount - a.ticketCount || b.totalRequired - a.totalRequired);

  return {
    ticketCount: snapshots.length,
    totalDishesQty,
    dishes,
    ingredients: aggIngredients,
  };
}

