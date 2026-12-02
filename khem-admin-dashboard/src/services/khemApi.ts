/**
 * KHEM AI — Hybrid Data & RPC Service
 *
 * The single gateway between the UI and data. Every screen calls `khemApi.*` and never
 * touches Supabase directly. Two interchangeable sources implement the same contract:
 *
 *   • liveSource → Supabase (PostgREST + RPC), governed by RLS with the user's JWT.
 *   • demoSource → in-memory mock DB with simulated latency / failures.
 *
 * Toggle via `dataMode.set('live' | 'demo')` (exposed in the header switch).
 * Privileged writes go through Postgres functions (RPC) — never raw table updates — so
 * business rules (stock deduction, totals) live in the database, not the browser.
 */
import type { PostgrestError, RealtimeChannel } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  ACTIVE_ORDER_STATUSES,
  type AddOrderItemParams,
  type AdminUser,
  type AiInsight,
  type AiInsightSeverity,
  type AiInsightStatus,
  type AiInsightType,
  type AiVerificationNote,
  type BotConversation,
  type BotConversationStatus,
  type BotMessage,
  type BotSettings,
  type CreateCustomerOrderParams,
  type Customer,
  type CustomerWithStats,
  type DispatchNotificationResult,
  type Ingredient,
  type InventoryMovement,
  type InventoryMovementWithIngredient,
  type InventoryStatus,
  type RecordMovementParams,
  type MeasurementUnit,
  type MenuItem,
  type OperatingExpense,
  type Order,
  type OrderDetails,
  type OrderItem,
  type OrderRealtimeEvent,
  type OrderStatus,
  type OrderWithCustomer,
  type RealtimeOrderAction,
  type Recipe,
  type RecipeWithIngredient,
  type ShiftReport,
  type SpecialOffer,
  type StockGuardianDishEvent,
  type StockGuardianFlaggedItem,
  type StockGuardianReport,
  type StockGuardianSupplierDraft,
  type StockStatus,
  type Supplier,
  type Timestamp,
  type UUID,
} from '../types/database';
import { createMockDb, DEMO_ADMIN_USER_ID, type MockDb } from './mockData';

/* ================================================================== */
/* Public types                                                        */
/* ================================================================== */

export type DataMode = 'live' | 'demo';

export type ConnectionState = 'connected' | 'connecting' | 'disconnected' | 'unconfigured' | 'demo';

export interface ConnectionCheck {
  state: ConnectionState;
  latencyMs: number | null;
  checkedAt: string;
  message?: string;
}

export interface DashboardStats {
  ordersToday: number;
  ordersYesterday: number;
  ordersChangePct: number | null;
  cancelledToday: number;
  cancelledYesterday: number;
  revenueToday: number;
  revenueYesterday: number;
  revenueChangePct: number | null;
  avgOrderValue: number;
  activeOrders: number;
  pendingOrders: number;
  lowStockCount: number;
  outOfStockCount: number;
  availableMenuItems: number;
  totalMenuItems: number;
}

export interface ListOrdersParams {
  status?: OrderStatus | OrderStatus[];
  limit?: number;
  since?: string;
}

export interface OrderVerificationResult {
  ok: boolean;
  order_id: UUID;
  order_number?: number;
  confidence_score: number;
  notes: AiVerificationNote[];
  suggested_fixes?: import('../types/database').OrderVerificationFix[];
  has_mismatch: boolean;
  auto_confirmed: boolean;
  auto_prepped?: boolean;
  prep_error?: string | null;
  is_repeat_customer?: boolean;
  prior_orders_count?: number;
}

export interface DemoSettings {
  /** Base simulated network latency in ms (± jitter). */
  latencyMs: number;
  /** When true, ~every request fails — for exercising error states. */
  simulateErrors: boolean;
}

export type RealtimeTableName =
  | 'orders'
  | 'order_items'
  | 'menu_items'
  | 'ingredients'
  | 'inventory_movements'
  | 'inventory_status'
  | 'recipes'
  | 'customers'
  | 'suppliers'
  | 'bot_conversations'
  | 'bot_messages'
  | 'bot_settings'
  | 'ai_insights_log'
  | 'shift_reports'
  | 'special_offers'
  | 'operating_expenses';

export interface RealtimeTableEvent {
  table: RealtimeTableName;
  eventType: RealtimeOrderAction;
  record: Record<string, unknown> | null;
  old: Record<string, unknown> | null;
}

/** Normalized error thrown by every khemApi method. */
export class ApiError extends Error {
  code: string | undefined;
  details: string | undefined;
  hint: string | undefined;

  constructor(message: string, opts: { code?: string; details?: string; hint?: string } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = opts.code;
    this.details = opts.details;
    this.hint = opts.hint;
  }
}

/** The contract both data sources implement. */
export interface KhemDataSource {
  getCurrentAdmin(userId: UUID): Promise<AdminUser | null>;
  updateAdminDisplayName(fullName: string): Promise<AdminUser>;
  getDashboardStats(): Promise<DashboardStats>;
  listOrders(params?: ListOrdersParams): Promise<OrderWithCustomer[]>;
  listOrdersWithItems(params?: ListOrdersParams): Promise<OrderDetails[]>;
  getOrderDetails(orderId: UUID): Promise<OrderDetails>;
  listMenuItems(): Promise<MenuItem[]>;
  toggleMenuItemAvailability(id: UUID, isAvailable: boolean): Promise<MenuItem>;
  createMenuItem(item: {
    name: string;
    category: string;
    price: number;
    description?: string | null;
    prep_time_minutes?: number | null;
    is_available?: boolean;
  }): Promise<MenuItem>;
  updateMenuItem(
    id: UUID,
    updates: Partial<{
      name: string;
      category: string;
      price: number;
      description?: string | null;
      prep_time_minutes?: number | null;
      is_available?: boolean;
    }>,
  ): Promise<MenuItem>;
  deleteMenuItem(id: UUID): Promise<void>;

  listCustomers(): Promise<Customer[]>;
  listCustomersWithStats(): Promise<CustomerWithStats[]>;
  getCustomerOrders(customerId: UUID): Promise<Order[]>;

  listIngredients(): Promise<Ingredient[]>;
  createIngredient(input: {
    name: string;
    unit: string;
    current_stock: number;
    minimum_stock: number;
    cost_per_unit?: number | null;
    supplier_id?: UUID | null;
    supplier?: string | null;
  }): Promise<Ingredient>;
  getInventoryStatus(filter?: StockStatus[]): Promise<InventoryStatus[]>;
  listInventoryMovements(limit?: number): Promise<InventoryMovementWithIngredient[]>;
  recordInventoryMovement(params: RecordMovementParams): Promise<InventoryMovementWithIngredient>;
  listRecipes(menuItemId?: UUID): Promise<RecipeWithIngredient[]>;
  addRecipeIngredient(params: {
    menuItemId: UUID;
    ingredientId: UUID;
    quantityRequired: number;
  }): Promise<RecipeWithIngredient>;
  updateRecipeIngredient(id: UUID, quantityRequired: number): Promise<RecipeWithIngredient>;
  deleteRecipeIngredient(id: UUID): Promise<void>;
  // RPCs
  updateOrderStatus(orderId: UUID, status: OrderStatus): Promise<void>;
  notifyCustomerDispatch(orderId: UUID, force?: boolean): Promise<DispatchNotificationResult>;
  verifyOrderWithAi(orderId: UUID, opts?: { tryAutoConfirm?: boolean }): Promise<OrderVerificationResult>;
  runStockGuardian(opts?: { triggerSource?: string; forceNotify?: boolean }): Promise<StockGuardianReport>;
  confirmOrder(orderId: UUID): Promise<void>;
  prepareOrder(orderId: UUID): Promise<void>;
  calculateOrderTotal(orderId: UUID): Promise<number>;
  createCustomerOrder(params: CreateCustomerOrderParams): Promise<Order>;
  addOrderItem(params: AddOrderItemParams): Promise<OrderItem>;
  updateOrderItem(
    orderItemId: UUID,
    orderId: UUID,
    updates: { quantity?: number; notes?: string | null },
  ): Promise<OrderItem>;
  deleteOrderItem(orderItemId: UUID, orderId: UUID): Promise<void>;
  updateOrderInfo(
    orderId: UUID,
    updates: {
      delivery_address?: string | null;
      customer_notes?: string | null;
      delivery_fee?: number;
      discount_amount?: number;
      is_complimentary?: boolean;
      applied_offer_id?: UUID | null;
      applied_offer_name?: string | null;
      extra_prep_minutes?: number;
      ai_confidence_score?: number | null;
      ai_verification_notes?: AiVerificationNote[] | null;
    },
  ): Promise<Order>;
  // Special Offers & Promotions
  listSpecialOffers(): Promise<SpecialOffer[]>;
  createSpecialOffer(
    input: Omit<SpecialOffer, 'id' | 'usage_count' | 'created_at' | 'updated_at'>,
  ): Promise<SpecialOffer>;
  updateSpecialOffer(
    id: UUID,
    updates: Partial<Omit<SpecialOffer, 'id' | 'created_at' | 'updated_at'>>,
  ): Promise<SpecialOffer>;
  deleteSpecialOffer(id: UUID): Promise<void>;
  // Production Analytics, Suppliers, Bot Monitor, AI Insights & Shift Reports
  updateIngredientThreshold(id: UUID, minimumStock: number, costPerUnit?: number | null): Promise<Ingredient>;
  listSuppliers(): Promise<Supplier[]>;
  createSupplier(input: {
    name: string;
    contact_name?: string | null;
    phone?: string | null;
    whatsapp?: string | null;
    email?: string | null;
    category?: string | null;
    lead_time_days?: number;
    notes?: string | null;
  }): Promise<Supplier>;
  updateSupplier(id: UUID, updates: Partial<Omit<Supplier, 'id' | 'created_at' | 'updated_at'>>): Promise<Supplier>;
  listBotConversations(): Promise<BotConversation[]>;
  getBotMessages(conversationId: UUID): Promise<BotMessage[]>;
  getBotMessagesPage(
    conversationId: UUID,
    opts?: { limit?: number; before?: Timestamp },
  ): Promise<{ messages: BotMessage[]; hasMore: boolean; totalCount: number }>;
  autoArchiveQuietConversations(inactiveHours?: number): Promise<{ archivedCount: number }>;
  deleteBotConversation(conversationId: UUID): Promise<void>;
  sendAdminBotReply(conversationId: UUID, body: string): Promise<BotMessage>;
  setConversationMode(conversationId: UUID, status: BotConversationStatus): Promise<BotConversation>;
  markCustomerConversationRead(conversationId: UUID): Promise<void>;
  sendAdminToCustomerMessage(params: {
    conversationId: UUID;
    body?: string;
    event?: 'admin_reply' | 'takeover_started' | 'takeover_ended';
    switchToTakeover?: boolean;
    returnToAi?: boolean;
  }): Promise<{ message: BotMessage | null; delivered: boolean; reason?: string }>;
  simulateCustomerMessage(params: {
    conversationId?: UUID;
    customerName?: string;
    body: string;
    intent?: string;
    escalateNote?: string;
    botReassurance?: string;
  }): Promise<{ conversation: BotConversation; message: BotMessage }>;
  getOwnerConversation(): Promise<{ conversation: BotConversation | null; messages: BotMessage[] }>;
  markOwnerConversationRead(conversationId: UUID): Promise<void>;
  resetOwnerSession(mode: 'soft' | 'hard'): Promise<{
    clearedBefore: Timestamp | null;
    sessionEpoch: number;
    deletedCount: number;
  }>;
  sendAdminToOwnerMessage(params: {
    conversationId: UUID;
    body?: string;
    event?: 'admin_reply' | 'takeover_started' | 'takeover_ended';
    switchToTakeover?: boolean;
    returnToAi?: boolean;
  }): Promise<{ message: BotMessage | null; delivered: boolean; reason?: string }>;
  simulateOwnerMessage(body: string, opts?: { requestTakeover?: boolean; urgent?: boolean }): Promise<BotMessage>;
  getBotSettings(): Promise<BotSettings | null>;
  updateBotSettings(updates: Partial<Omit<BotSettings, 'id' | 'updated_at'>>): Promise<BotSettings>;
  listAiInsights(): Promise<AiInsight[]>;
  createAiInsight(input: {
    insight_type: AiInsightType;
    severity?: AiInsightSeverity;
    title: string;
    summary: string;
    payload?: Record<string, unknown> | null;
  }): Promise<AiInsight>;
  updateAiInsightStatus(id: UUID, status: AiInsightStatus): Promise<AiInsight>;
  markAllAiInsightsRead(): Promise<number>;
  listShiftReports(): Promise<ShiftReport[]>;
  createShiftReport(input: Omit<ShiftReport, 'id' | 'created_at'>): Promise<ShiftReport>;
  deleteShiftReport(id: UUID): Promise<void>;
  // Operating Expenses (Financial P&L Overhead)
  listOperatingExpenses(): Promise<OperatingExpense[]>;
  createOperatingExpense(
    input: Omit<OperatingExpense, 'id' | 'created_at' | 'updated_at'>,
  ): Promise<OperatingExpense>;
  updateOperatingExpense(
    id: UUID,
    updates: Partial<Omit<OperatingExpense, 'id' | 'created_at' | 'updated_at'>>,
  ): Promise<OperatingExpense>;
  deleteOperatingExpense(id: UUID): Promise<void>;
  // Realtime & Simulation
  subscribeToOrders(callback: (event: OrderRealtimeEvent) => void): () => void;
  subscribeToTables(tables: RealtimeTableName[], callback: (event: RealtimeTableEvent) => void): () => void;
  simulateIncomingOrder(): Promise<Order>;
  // Health
  checkConnection(): Promise<ConnectionCheck>;
}

/** Postgres function names — single place to rename if the DB team changes them. */
export const RPC = {
  updateOrderStatus: 'update_order_status',
  confirmOrder: 'confirm_order',
  prepareOrder: 'prepare_order',
  calculateOrderTotal: 'calculate_order_total',
  createCustomerOrder: 'create_customer_order',
  addOrderItem: 'add_order_item',
} as const;

/* ================================================================== */
/* Mode store (framework-agnostic, consumed via useSyncExternalStore)   */
/* ================================================================== */

const MODE_KEY = 'khem.dataMode';
const DEMO_SETTINGS_KEY = 'khem.demoSettings';

function readInitialMode(): DataMode {
  if (!isSupabaseConfigured) return 'demo';
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(MODE_KEY) : null;
  return stored === 'demo' || stored === 'live' ? stored : 'live';
}

function readDemoSettings(): DemoSettings {
  const fallback: DemoSettings = { latencyMs: 450, simulateErrors: false };
  try {
    const raw = localStorage.getItem(DEMO_SETTINGS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DemoSettings>;
    // Never restore simulateErrors=true across reloads so users can never get locked out of Demo Mode
    return { latencyMs: typeof parsed.latencyMs === 'number' ? parsed.latencyMs : fallback.latencyMs, simulateErrors: false };
  } catch {
    return fallback;
  }
}

type Listener = () => void;

function createStore<T>(initial: T, persistKey?: string) {
  let value = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => value,
    set(next: T) {
      if (Object.is(next, value)) return;
      value = next;
      if (persistKey) {
        try {
          localStorage.setItem(persistKey, typeof next === 'string' ? next : JSON.stringify(next));
        } catch {
          /* storage unavailable — non-fatal */
        }
      }
      listeners.forEach((l) => l());
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const dataMode = createStore<DataMode>(readInitialMode(), MODE_KEY);
export const demoSettings = createStore<DemoSettings>(readDemoSettings(), DEMO_SETTINGS_KEY);

/* ================================================================== */
/* Shared helpers                                                      */
/* ================================================================== */

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
};

const startOfYesterday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - 1);
  return d.toISOString();
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const pctChange = (current: number, previous: number): number | null => {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
};

/**
 * Authoritatively computes stock status:
 *   • current_stock <= 0 → 'out_of_stock' (Critical)
 *   • current_stock <= minimum_threshold → 'low_stock' (Low Stock Warning, including when on threshold)
 *   • current_stock > minimum_threshold → 'in_stock' (Healthy)
 */
export function resolveStockStatus(
  currentStock: number | string | null | undefined,
  minThreshold: number | string | null | undefined,
  rawStatus?: string | null,
): StockStatus {
  const stock = Number(currentStock);
  const min = Number(minThreshold);
  const validStock = Number.isFinite(stock) ? stock : 0;
  const validMin = Number.isFinite(min) ? min : 0;

  if (validStock <= 0) return 'out_of_stock';
  if (validMin > 0 && validStock <= validMin) return 'low_stock';

  if (rawStatus) {
    const s = String(rawStatus).toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (s === 'out_of_stock' || s === 'critical' || s === 'empty') return 'out_of_stock';
    if (s === 'low_stock' || s === 'low' || s === 'reorder') return 'low_stock';
    if (s === 'in_stock' || s === 'ok' || s === 'healthy') return 'in_stock';
  }

  return 'in_stock';
}

function computeStats(
  todayOrders: Array<{ status: OrderStatus; total_amount: number }>,
  yesterdayOrders: Array<{ status: OrderStatus; total_amount: number }>,
  activeCount: number,
  pendingCount: number,
  stock: Array<{ stock_status: StockStatus }>,
  menu: Array<{ is_available: boolean }>,
): DashboardStats {
  const billableToday = todayOrders.filter((o) => o.status !== 'cancelled');
  const cancelledToday = todayOrders.length - billableToday.length;
  const revenueToday = round2(billableToday.reduce((sum, o) => sum + Number(o.total_amount), 0));

  const billableYesterday = yesterdayOrders.filter((o) => o.status !== 'cancelled');
  const cancelledYesterday = yesterdayOrders.length - billableYesterday.length;
  const revenueYesterday = round2(billableYesterday.reduce((sum, o) => sum + Number(o.total_amount), 0));

  return {
    ordersToday: billableToday.length,
    ordersYesterday: billableYesterday.length,
    ordersChangePct: pctChange(billableToday.length, billableYesterday.length),
    cancelledToday,
    cancelledYesterday,
    revenueToday,
    revenueYesterday,
    revenueChangePct: pctChange(revenueToday, revenueYesterday),
    avgOrderValue: billableToday.length ? round2(revenueToday / billableToday.length) : 0,
    activeOrders: activeCount,
    pendingOrders: pendingCount,
    lowStockCount: stock.filter((s) => s.stock_status === 'low_stock').length,
    outOfStockCount: stock.filter((s) => s.stock_status === 'out_of_stock').length,
    availableMenuItems: menu.filter((m) => m.is_available).length,
    totalMenuItems: menu.length,
  };
}

/* ================================================================== */
/* LIVE source — Supabase                                              */
/* ================================================================== */

function toApiError(err: PostgrestError | Error, context: string): ApiError {
  if (err instanceof ApiError) return err;
  const pg = err as Partial<PostgrestError>;
  const raw = err.message || 'Unknown error';

  // Friendly translations for the most common failure classes.
  let message = `${context}: ${raw}`;
  if (pg.code === '42501' || /permission denied|row-level security/i.test(raw)) {
    message = `${context}: you don't have permission for this action (RLS).`;
  } else if (pg.code === 'PGRST301' || /JWT/i.test(raw)) {
    message = `${context}: your session has expired — please sign in again.`;
  } else if (/Failed to fetch|NetworkError|ERR_NAME_NOT_RESOLVED/i.test(raw)) {
    message = `${context}: cannot reach the server. Check your connection or Supabase URL.`;
  } else if (pg.code === 'PGRST202') {
    message = `${context}: database function not found. Ask the DB team to deploy it.`;
  }
  return new ApiError(message, { code: pg.code, details: pg.details, hint: pg.hint });
}

/** Awaits a PostgREST builder, throws a normalized ApiError, returns typed data. */
async function run<T>(
  query: PromiseLike<{ data: unknown; error: PostgrestError | null }>,
  context: string,
): Promise<T> {
  if (!isSupabaseConfigured) {
    throw new ApiError('Live mode is not configured. Set VITE_SUPABASE_URL in .env or switch to Demo mode.', {
      code: 'NOT_CONFIGURED',
    });
  }
  try {
    const { data, error } = await query;
    if (error) throw toApiError(error, context);
    return data as T;
  } catch (err) {
    throw toApiError(err as Error, context);
  }
}

const ORDER_WITH_CUSTOMER = '*, customer:customers(id, full_name, phone)';

/** Normalize status values between DB (`pending_confirmation` / `canceled`) and UI (`pending` / `cancelled`). */
function normalizeOrderStatus(raw: Record<string, unknown>): OrderStatus {
  const s = String(raw.status ?? raw.order_status ?? 'pending').trim().toLowerCase();
  if (s === 'pending_confirmation') return 'pending';
  if (s === 'canceled') return 'cancelled';
  return s as OrderStatus;
}

/** Stable short numeric display number derived from UUID when DB has no `order_number` sequence. */
function deriveOrderNumber(raw: Record<string, unknown>): number {
  if (typeof raw.order_number === 'number' && Number.isFinite(raw.order_number)) return raw.order_number;
  const id = String(raw.id ?? '');
  const hex = id.replace(/-/g, '').slice(-4);
  const parsed = parseInt(hex, 16);
  return Number.isFinite(parsed) ? 1000 + (parsed % 9000) : 1000;
}

function normalizeOrderRow<T extends Order>(raw: Record<string, unknown>): T {
  const deliveryFee = Number(raw.delivery_fee ?? 0);
  const totalAmount = Number(raw.total_amount ?? 0);
  const subtotal = raw.subtotal !== null && raw.subtotal !== undefined ? Number(raw.subtotal) : Math.max(0, round2(totalAmount - deliveryFee));
  return {
    ...(raw as unknown as T),
    order_number: deriveOrderNumber(raw),
    status: normalizeOrderStatus(raw),
    source: (raw.source ?? 'telegram') as Order['source'],
    delivery_fee: deliveryFee,
    subtotal,
    discount_amount: Number(raw.discount_amount ?? 0),
    is_complimentary: Boolean(raw.is_complimentary ?? false),
    applied_offer_id: (raw.applied_offer_id ?? null) as UUID | null,
    applied_offer_name: (raw.applied_offer_name ?? null) as string | null,
    ai_confidence_score:
      raw.ai_confidence_score !== null && raw.ai_confidence_score !== undefined
        ? Number(raw.ai_confidence_score)
        : null,
    ai_verification_notes: Array.isArray(raw.ai_verification_notes)
      ? (raw.ai_verification_notes as AiVerificationNote[])
      : null,
    total_amount: totalAmount,
    prep_started_at: (raw.prep_started_at ?? raw.stock_deducted_at ?? null) as Timestamp | null,
    extra_prep_minutes: Number(raw.extra_prep_minutes ?? 0),
    dispatched_at: (raw.dispatched_at ?? null) as Timestamp | null,
    dispatch_notified_at: (raw.dispatch_notified_at ?? null) as Timestamp | null,
  };
}

function normalizeMovementType(rawType: string | null | undefined): InventoryMovement['movement_type'] {
  const t = String(rawType ?? 'consumption').toLowerCase();
  if (t === 'purchase_in' || t === 'purchase') return 'purchase';
  if (t === 'waste_out' || t === 'waste') return 'waste';
  if (t === 'order_out' || t === 'consumption') return 'consumption';
  if (t === 'adjustment_in' || t === 'adjustment_out' || t === 'adjustment') return 'adjustment';
  if (t === 'return') return 'return';
  return 'adjustment';
}

const TELEGRAM_SIM_CUSTOMERS = [
  { name: 'Kareem Tarek', phone: '+20 100 892 3412', address: '12 Al-Batal Ahmed, Mohandessin, Giza', notes: 'Please call before arrival' },
  { name: 'Nour El-Sherif', phone: '+20 112 456 7890', address: 'Bldg 5, Road 9, Maadi, Cairo', notes: 'Leave at reception if not answering' },
  { name: 'Ziad Mansour', phone: '+20 122 334 5566', address: '30 El-Thawra St, Heliopolis, Cairo', notes: 'Extra spicy sauce on the side please' },
  { name: 'Mariam Adel', phone: '+20 106 778 9900', address: 'Villa 14, Beverly Hills, Sheikh Zayed', notes: 'Ring bell twice' },
  { name: 'Youssef Hossam', phone: '+20 101 234 8877', address: '48 Abbas El-Akkad, Nasr City, Cairo', notes: 'No onions please, extra napkins' },
  { name: 'Salma Gamal', phone: '+20 114 908 1122', address: '19 Gezira St, Zamalek, Cairo', notes: 'Cut sandwiches in half please' },
  { name: 'Omar El-Masry', phone: '+20 127 551 6644', address: 'Compound Swan Lake, 5th Settlement, New Cairo', notes: 'Call gate security upon arrival' },
  { name: 'Hana Mostafa', phone: '+20 115 333 9090', address: '9 Mourad St, Giza Square', notes: 'Make it well-done please' },
  { name: 'Tarek Nabil', phone: '+20 109 612 4433', address: '22 Makram Ebeid, Nasr City, Cairo', notes: 'Need change for 500 EGP' },
  { name: 'Farah Ashraf', phone: '+20 120 745 8899', address: '14 Degla Square, Maadi, Cairo', notes: 'Extra ketchup & garlic dip' },
];

let lastSimCustomerIdx = -1;

function shuffleCopy<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildSimulatedTelegramOrder(availableItems: MenuItem[]) {
  let idx = Math.floor(Math.random() * TELEGRAM_SIM_CUSTOMERS.length);
  if (idx === lastSimCustomerIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (TELEGRAM_SIM_CUSTOMERS.length - 1))) % TELEGRAM_SIM_CUSTOMERS.length;
  }
  lastSimCustomerIdx = idx;
  const customer = TELEGRAM_SIM_CUSTOMERS[idx];

  const shuffled = shuffleCopy(availableItems);
  const maxPick = Math.min(shuffled.length, 4);
  const numItems = maxPick > 0 ? Math.floor(Math.random() * maxPick) + 1 : 0;
  const chosen = shuffled.slice(0, numItems).map((item) => ({
    item,
    qty: Math.floor(Math.random() * 3) + 1,
  }));

  const itemsPhrase = chosen.map((c) => `${c.qty}x ${c.item.name}`).join(', ');
  const templates = [
    `Salam! Can I order ${itemsPhrase || '2 meals'}? Deliver to ${customer.address}. ${customer.notes}.`,
    `Hi KHEM bot! Please send ${itemsPhrase || '2 meals'} to ${customer.address}. Note: ${customer.notes}.`,
    `Hey! I'd like to place an order for ${itemsPhrase || '2 meals'}. Address: ${customer.address} (${customer.notes}).`,
    `Good evening, can we get ${itemsPhrase || '2 meals'} delivered to ${customer.address}? ${customer.notes}!`,
    `Order please: ${itemsPhrase || '2 meals'} -> ${customer.address}. ${customer.notes}. Thanks!`,
  ];
  const rawMsg = templates[Math.floor(Math.random() * templates.length)];
  const deliveryFees = [15, 20, 25, 30];
  const deliveryFee = deliveryFees[Math.floor(Math.random() * deliveryFees.length)];

  return { customer, chosen, rawMsg, deliveryFee };
}

/** Shared live Realtime channel + multiplexed listeners across ALL published public tables. */
const liveOrderListeners = new Set<(event: OrderRealtimeEvent) => void>();
const liveTableListeners = new Set<{ tables: Set<RealtimeTableName>; callback: (event: RealtimeTableEvent) => void }>();
let liveRealtimeChannel: RealtimeChannel | null = null;
let liveChannelSeq = 0;

function ensureLiveRealtimeChannel() {
  if (!isSupabaseConfigured || liveRealtimeChannel) return;
  const channelName = `khem-db-realtime-${++liveChannelSeq}`;
  liveRealtimeChannel = supabase
    .channel(channelName)
    .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
      const tbl = payload.table as RealtimeTableName;
      const eventType = payload.eventType as RealtimeOrderAction;
      const record = ((payload.new as Record<string, unknown>) || (payload.old as Record<string, unknown>) || null);
      const oldRec = (payload.old as Record<string, unknown>) || null;

      if (tbl === 'orders') {
        const orderEvent: OrderRealtimeEvent = {
          eventType,
          order: (payload.new as Order) || (payload.old as Order),
          old: payload.old as Partial<Order>,
        };
        liveOrderListeners.forEach((listener) => {
          try {
            listener(orderEvent);
          } catch (e) {
            console.error('[khemApi] Realtime order listener error:', e);
          }
        });
      }

      const tableEvent: RealtimeTableEvent = {
        table: tbl,
        eventType,
        record,
        old: oldRec,
      };
      liveTableListeners.forEach((sub) => {
        if (sub.tables.has(tbl)) {
          try {
            sub.callback(tableEvent);
          } catch (e) {
            console.error('[khemApi] Realtime table listener error:', e);
          }
        }
      });
    })
    .subscribe();
}

function cleanupLiveRealtimeChannelIfIdle() {
  if (liveOrderListeners.size === 0 && liveTableListeners.size === 0 && liveRealtimeChannel) {
    const ch = liveRealtimeChannel;
    liveRealtimeChannel = null;
    void supabase.removeChannel(ch);
  }
}

const N8N_VERIFY_ORDER_WEBHOOK_URL = 'https://khemkhem.app.n8n.cloud/webhook/khem-verify-order';

function runDemoSemanticVerifier(orderId: UUID, tryAutoConfirm: boolean): OrderVerificationResult {
  const order = requireOrder(orderId);
  const lines = mockDb.order_items
    .filter((i) => i.order_id === orderId)
    .map((i) => ({
      ...i,
      dish: mockDb.menu_items.find((m) => m.id === i.menu_item_id),
    }));

  const raw = String(order.telegram_raw_message ?? '').trim();
  const rawLower = raw.toLowerCase();
  const notes: AiVerificationNote[] = [];
  const suggestedFixes: import('../types/database').OrderVerificationFix[] = [];
  let score = 98;

  if (raw) {
    // 1. Check quantity mismatches & missing dishes mentioned in raw message
    for (const dish of mockDb.menu_items) {
      const nameLower = dish.name.toLowerCase();
      const shortKey = nameLower.split(' ').slice(-2).join(' ');
      const mentioned = rawLower.includes(nameLower) || (shortKey.length >= 6 && rawLower.includes(shortKey));
      if (!mentioned) continue;

      const escaped = nameLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const qtyMatch = rawLower.match(new RegExp(`(\\d+)\\s*[x×]?\\s*${escaped}`));
      const wantedQty = qtyMatch && Number.isFinite(Number(qtyMatch[1])) && Number(qtyMatch[1]) > 0 ? Number(qtyMatch[1]) : 1;

      const matchedLine = lines.find((l) => l.menu_item_id === dish.id);
      if (!matchedLine) {
        notes.push({
          type: 'missing_item',
          severity: 'critical',
          message: `Customer mentioned "${dish.name}" in their message, but it is missing from the parsed order items.`,
        });
        suggestedFixes.push({
          fix_type: 'add_item',
          label: `Add ${wantedQty}× ${dish.name}`,
          menu_item_id: dish.id,
          item_name: dish.name,
          quantity: wantedQty,
        });
        score -= 34;
      } else if (qtyMatch && wantedQty !== matchedLine.quantity) {
        notes.push({
          type: 'quantity_mismatch',
          severity: 'critical',
          message: `Customer requested ${wantedQty}× ${dish.name}, but the bot only parsed ${matchedLine.quantity}×.`,
        });
        suggestedFixes.push({
          fix_type: 'update_quantity',
          label: `Update ${dish.name} qty to ${wantedQty}`,
          order_item_id: matchedLine.id,
          item_name: dish.name,
          quantity: wantedQty,
        });
        score -= 30;
      }
    }

    // 2. Check modification phrases ("no onions", "extra spicy", "no mayo", "extra sauce", etc.)
    const modChecks: Array<{ regex: RegExp; label: string }> = [
      { regex: /\bno onions?\b|بدون بصل/i, label: 'No onions' },
      { regex: /\bextra spicy\b|مشطشط|سبايسي/i, label: 'Extra spicy' },
      { regex: /\bno mayo\b|بدون مايونيز/i, label: 'No mayo' },
      { regex: /\bextra garlic\b|ثومية زيادة/i, label: 'Extra garlic' },
      { regex: /\bwell[- ]done\b/i, label: 'Well-done' },
      { regex: /\bcut .*in half\b/i, label: 'Cut in half' },
    ];
    const combinedNotes = `${order.customer_notes ?? ''} ${lines.map((l) => l.notes ?? '').join(' ')}`.toLowerCase();
    for (const mod of modChecks) {
      if (mod.regex.test(raw) && !mod.regex.test(combinedNotes)) {
        notes.push({
          type: 'note_mismatch',
          severity: 'warning',
          message: `Customer asked for "${mod.label}", but this instruction is missing from item & kitchen notes.`,
        });
        const firstLine = lines[0];
        if (firstLine) {
          suggestedFixes.push({
            fix_type: 'update_item_note',
            label: `Add note "${mod.label}" to ${firstLine.dish?.name ?? 'item'}`,
            order_item_id: firstLine.id,
            item_name: firstLine.dish?.name ?? null,
            note: mod.label,
          });
        } else {
          suggestedFixes.push({
            fix_type: 'update_customer_notes',
            label: `Add kitchen note "${mod.label}"`,
            note: mod.label,
          });
        }
        score -= 14;
      }
    }

    // 3. Check delivery address on non-walk-in orders
    if (order.source !== 'walk_in' && (!order.delivery_address || order.delivery_address.trim().length < 5)) {
      notes.push({
        type: 'address_check',
        severity: 'warning',
        message: 'Delivery address looks incomplete — verify street and apartment details before dispatching.',
      });
      score -= 12;
    }
  }

  score = Math.max(15, Math.min(100, Math.round(score)));
  const hasMismatch = notes.some((n) => n.type !== 'verified' && (n.severity === 'critical' || n.severity === 'warning'));

  if (notes.length === 0) {
    notes.push({
      type: 'verified',
      severity: 'info',
      message: raw
        ? 'All ordered dishes, quantities, modification notes, and delivery details match the customer message.'
        : 'Order items and totals verified cleanly.',
    });
  }

  if (suggestedFixes.length > 0 && notes[0]) {
    notes[0] = { ...notes[0], suggested_fixes: suggestedFixes };
  }

  const priorOrders = order.customer_id
    ? mockDb.orders.filter(
        (o) =>
          o.customer_id === order.customer_id &&
          o.id !== order.id &&
          o.status !== 'cancelled' &&
          o.status !== 'pending',
      ).length
    : 0;
  const isRepeat = priorOrders >= 1;

  let autoConfirmed = false;
  const settings = mockDb.bot_settings;
  const threshold = Number(settings.auto_confirm_threshold ?? 95);

  // AUTO-CONFIRM MODE (ON + confidence > threshold, non-complimentary, pending):
  // Silently apply all AI suggested fixes (ONLY in Auto-Confirm mode) & move Pending -> Confirmed without notifying admin.
  if (
    tryAutoConfirm &&
    settings.auto_confirm_enabled &&
    score > threshold &&
    !order.is_complimentary &&
    order.status === 'pending'
  ) {
    let appliedCount = 0;
    for (const fix of suggestedFixes) {
      if (fix.fix_type === 'add_item' && fix.menu_item_id) {
        const dish = mockDb.menu_items.find((m) => m.id === fix.menu_item_id);
        if (dish) {
          const qty = Math.max(1, Number(fix.quantity ?? 1));
          mockDb.order_items.push({
            id: crypto.randomUUID(),
            order_id: orderId,
            menu_item_id: dish.id,
            quantity: qty,
            unit_price: dish.price,
            line_total: round2(dish.price * qty),
            notes: fix.note ?? null,
            is_complimentary: false,
            offer_label: null,
            created_at: new Date().toISOString(),
          });
          appliedCount += 1;
        }
      } else if (fix.fix_type === 'update_quantity' && fix.order_item_id && fix.quantity && fix.quantity >= 1) {
        const line = mockDb.order_items.find((i) => i.id === fix.order_item_id && i.order_id === orderId);
        if (line) {
          line.quantity = Math.max(1, Math.round(fix.quantity));
          line.line_total = round2(line.unit_price * line.quantity);
          appliedCount += 1;
        }
      } else if (fix.fix_type === 'update_item_note' && fix.order_item_id && fix.note) {
        const line = mockDb.order_items.find((i) => i.id === fix.order_item_id && i.order_id === orderId);
        if (line) {
          line.notes = fix.note;
          appliedCount += 1;
        }
      } else if (fix.fix_type === 'update_customer_notes' && fix.note) {
        order.customer_notes = order.customer_notes ? `${order.customer_notes} · ${fix.note}` : fix.note;
        appliedCount += 1;
      } else if (fix.fix_type === 'update_address' && fix.address) {
        order.delivery_address = fix.address;
        appliedCount += 1;
      }
    }

    if (appliedCount > 0) {
      const subtotal = mockDb.order_items
        .filter((i) => i.order_id === orderId)
        .reduce((s, i) => s + (i.is_complimentary ? 0 : i.unit_price * i.quantity), 0);
      order.subtotal = round2(subtotal);
      order.total_amount = round2(Math.max(0, subtotal - Number(order.discount_amount ?? 0)) + Number(order.delivery_fee ?? 0));
    }

    const now = new Date().toISOString();
    order.status = 'confirmed';
    order.confirmed_at = now;
    autoConfirmed = true;

    const cleanNotes: AiVerificationNote[] = [
      {
        type: 'verified',
        severity: 'info',
        message: `Auto-Confirmed (${score}% AI confidence${
          appliedCount > 0 ? ` · ${appliedCount} AI fix${appliedCount === 1 ? '' : 'es'} applied silently` : ''
        }).`,
      },
    ];
    order.ai_confidence_score = score;
    order.ai_verification_notes = cleanNotes;
    order.updated_at = now;
    notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order) });

    return {
      ok: true,
      order_id: order.id,
      order_number: order.order_number,
      confidence_score: score,
      notes: cleanNotes,
      suggested_fixes: [],
      has_mismatch: false,
      auto_confirmed: true,
      auto_prepped: false,
      prep_error: null,
      is_repeat_customer: isRepeat,
      prior_orders_count: priorOrders,
    };
  }

  order.ai_confidence_score = score;
  order.ai_verification_notes = notes;
  order.updated_at = new Date().toISOString();
  notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order) });

  // Notify admin if Auto-Confirm is ON and score <= threshold, OR mismatches/fixes exist, OR score < 85
  const shouldNotify =
    (settings.auto_confirm_enabled && score <= threshold) ||
    hasMismatch ||
    suggestedFixes.length > 0 ||
    score < 85;

  if (shouldNotify && suggestedFixes.length > 0) {
    const existingProp = mockDb.ai_insights_log.find(
      (i) =>
        i.insight_type === 'action_proposal' &&
        i.status === 'active' &&
        (i.payload as Record<string, unknown> | null)?.proposed_action &&
        ((i.payload as Record<string, unknown>).proposed_action as Record<string, unknown>)?.order_id === order.id,
    );
    if (!existingProp) {
      const prop: AiInsight = {
        id: crypto.randomUUID(),
        insight_type: 'action_proposal',
        severity: score < 70 ? 'critical' : 'warning',
        title: `1-Click Fix & Confirm (${score}%) — Order #${order.order_number}`,
        summary: `AI detected ${suggestedFixes.length} fix${suggestedFixes.length === 1 ? '' : 'es'}: ${suggestedFixes.map((f) => f.label).join(' · ')}. Apply fixes & confirm order in 1 click.`,
        payload: {
          source_agent: 'customer_bot',
          proposed_action: {
            type: 'apply_order_fixes_and_prep',
            order_id: order.id,
            order_number: order.order_number,
            confidence_score: score,
            suggested_fixes: suggestedFixes,
          },
        },
        status: 'active',
        created_at: new Date().toISOString(),
        actioned_at: null,
      };
      mockDb.ai_insights_log.unshift(prop);
      notifyDemoTableEvent('ai_insights_log', 'INSERT', prop);
    }
  } else if (shouldNotify) {
    const existingInsight = mockDb.ai_insights_log.find(
      (i) => i.insight_type === 'order_discrepancy' && i.status === 'active' && i.payload?.order_id === order.id,
    );
    if (!existingInsight) {
      const insight: AiInsight = {
        id: crypto.randomUUID(),
        insight_type: 'order_discrepancy',
        severity: score < 70 ? 'critical' : 'warning',
        title: `Check Order #${order.order_number} (${score}% AI Confidence)`,
        summary:
          notes
            .filter((n) => n.type !== 'verified')
            .map((n) => n.message)
            .join(' • ') ||
          `Order scored ${score}% (below >${threshold}% Auto-Confirm threshold) — please review before confirming.`,
        payload: { order_id: order.id, order_number: order.order_number, confidence_score: score, notes },
        status: 'active',
        created_at: new Date().toISOString(),
        actioned_at: null,
      };
      mockDb.ai_insights_log.unshift(insight);
      notifyDemoTableEvent('ai_insights_log', 'INSERT', insight);
    }
  }

  return {
    ok: true,
    order_id: order.id,
    order_number: order.order_number,
    confidence_score: score,
    notes,
    suggested_fixes: suggestedFixes,
    has_mismatch: hasMismatch,
    auto_confirmed: autoConfirmed,
    auto_prepped: false,
    prep_error: null,
    is_repeat_customer: isRepeat,
    prior_orders_count: priorOrders,
  };
}

const liveSource: KhemDataSource = {
  async getCurrentAdmin(userId) {
    const row = await run<AdminUser | null>(
      supabase.from('admin_users').select('*').eq('user_id', userId).eq('is_active', true).maybeSingle(),
      'Admin verification',
    );
    if (!row) return null;
    const { data: authData } = await supabase.auth.getUser();
    const email = row.email || authData.user?.email || '';
    const metaName =
      typeof authData.user?.user_metadata?.full_name === 'string'
        ? authData.user.user_metadata.full_name.trim()
        : '';
    return {
      ...row,
      email,
      full_name: row.full_name?.trim() || metaName || null,
    };
  },

  async updateAdminDisplayName(fullName) {
    const cleaned = fullName.trim();
    if (!cleaned) throw new ApiError('Display name cannot be empty.');
    const res = await run<{ ok: boolean; user_id: UUID; full_name: string; is_active: boolean }>(
      supabase.rpc('update_my_admin_display_name' as never, { p_full_name: cleaned } as never),
      'Update admin display name',
    );
    const { data: authData } = await supabase.auth.getUser();
    return {
      id: res.user_id,
      user_id: res.user_id,
      email: authData.user?.email ?? '',
      full_name: res.full_name,
      role: 'manager',
      is_active: res.is_active,
      created_at: new Date().toISOString(),
    };
  },

  async getDashboardStats() {
    const todayMs = new Date(startOfToday()).getTime();
    const yesterdayMs = new Date(startOfYesterday()).getTime();
    const [allOrdersRaw, stock, menu] = await Promise.all([
      run<Array<Record<string, unknown>>>(
        supabase.from('orders').select('id, status, order_status, total_amount, created_at'),
        'Load orders for metrics',
      ),
      this.getInventoryStatus(),
      run<Array<{ is_available: boolean }>>(supabase.from('menu_items').select('is_available'), 'Load menu'),
    ]);
    const allOrders = allOrdersRaw.map((r) => ({
      status: normalizeOrderStatus(r),
      total_amount: Number(r.total_amount ?? 0),
      created_ms: new Date(String(r.created_at ?? '')).getTime(),
    }));
    const todayOrders = allOrders.filter((o) => Number.isFinite(o.created_ms) && o.created_ms >= todayMs);
    const yesterdayOrders = allOrders.filter(
      (o) => Number.isFinite(o.created_ms) && o.created_ms >= yesterdayMs && o.created_ms < todayMs,
    );
    const active = allOrders.filter((o) => ACTIVE_ORDER_STATUSES.includes(o.status));
    return computeStats(
      todayOrders,
      yesterdayOrders,
      active.length,
      active.filter((o) => o.status === 'pending').length,
      stock,
      menu,
    );
  },

  async listOrders(params = {}) {
    let q = supabase.from('orders').select(ORDER_WITH_CUSTOMER).order('created_at', { ascending: false });
    if (params.since) q = q.gte('created_at', params.since);
    if (params.limit && !params.status) q = q.limit(params.limit);
    const rawRows = await run<Array<Record<string, unknown>>>(q, 'Load orders');
    let normalized = rawRows.map((r) => normalizeOrderRow<OrderWithCustomer>(r));
    if (params.status) {
      const statuses = Array.isArray(params.status) ? params.status : [params.status];
      normalized = normalized.filter((o) => statuses.includes(o.status));
    }
    if (params.limit) normalized = normalized.slice(0, params.limit);
    return normalized;
  },

  async getOrderDetails(orderId) {
    const raw = await run<Record<string, unknown> | null>(
      supabase
        .from('orders')
        .select(`${ORDER_WITH_CUSTOMER}, items:order_items(*, menu_item:menu_items(id, name, category, prep_time_minutes))`)
        .eq('id', orderId)
        .maybeSingle(),
      'Load order details',
    );
    if (!raw) throw new ApiError('Order not found', { code: 'NOT_FOUND' });
    const normalized = normalizeOrderRow<OrderDetails>(raw);
    const rawItems = Array.isArray(raw.items) ? (raw.items as Array<Record<string, unknown>>) : [];
    normalized.items = rawItems.map((it) => {
      const qty = Number(it.quantity ?? 1);
      const isComp = Boolean(it.is_complimentary ?? false);
      const unitPrice = isComp ? 0 : Number(it.unit_price ?? 0);
      return {
        ...(it as unknown as OrderDetails['items'][number]),
        quantity: qty,
        unit_price: unitPrice,
        is_complimentary: isComp,
        offer_label: (it.offer_label ?? null) as string | null,
        line_total: isComp
          ? 0
          : it.line_total !== undefined && it.line_total !== null
            ? Number(it.line_total)
            : round2(qty * unitPrice),
        notes: (it.notes ?? null) as string | null,
      };
    });
    return normalized;
  },

  listMenuItems: () =>
    run<MenuItem[]>(
      supabase.from('menu_items').select('*').order('category').order('name'),
      'Load menu items',
    ),

  async toggleMenuItemAvailability(id, isAvailable) {
    return run<MenuItem>(
      supabase
        .from('menu_items')
        .update({
          is_available: isAvailable,
          auto_86_disabled: false,
          auto_86_reason: null,
          auto_86_at: null,
        } as never)
        .eq('id', id)
        .select('*')
        .single(),
      'Toggle menu item availability',
    );
  },

  async createMenuItem(item) {
    return run<MenuItem>(
      supabase
        .from('menu_items')
        .insert({
          name: item.name,
          category: item.category,
          price: item.price,
          description: item.description ?? null,
          prep_time_minutes: item.prep_time_minutes ?? 15,
          is_available: item.is_available ?? true,
        })
        .select('*')
        .single(),
      'Create menu item',
    );
  },

  async updateMenuItem(id, updates) {
    return run<MenuItem>(
      supabase.from('menu_items').update(updates).eq('id', id).select('*').single(),
      'Update menu item',
    );
  },

  async deleteMenuItem(id) {
    await run(supabase.from('menu_items').delete().eq('id', id), 'Delete menu item');
  },

  listCustomers: () =>
    run<Customer[]>(
      supabase.from('customers').select('*').order('created_at', { ascending: false }),
      'Load customers',
    ),

  async listCustomersWithStats() {
    const [customers, rawOrders] = await Promise.all([
      run<Customer[]>(supabase.from('customers').select('*').order('created_at', { ascending: false }), 'Load customers'),
      run<Array<Record<string, unknown>>>(
        supabase.from('orders').select('id, customer_id, status, order_status, total_amount, created_at'),
        'Load customer orders',
      ),
    ]);

    const orders = rawOrders.map((r) => ({
      id: String(r.id ?? ''),
      customer_id: (r.customer_id as string | null) ?? null,
      status: normalizeOrderStatus(r),
      total_amount: Number(r.total_amount ?? 0),
      created_at: String(r.created_at ?? ''),
    }));

    return customers.map((c) => {
      const custOrders = orders.filter((o) => o.customer_id === c.id);
      const billableOrders = custOrders.filter((o) => o.status !== 'cancelled');
      const spend = billableOrders.reduce((sum, o) => sum + Number(o.total_amount), 0);
      const sorted = [...custOrders].sort((a, b) => b.created_at.localeCompare(a.created_at));
      return {
        ...c,
        name: c.full_name,
        delivery_address: c.default_address,
        orders_count: billableOrders.length,
        cancelled_orders_count: custOrders.length - billableOrders.length,
        total_spend: round2(spend),
        last_order_at: sorted[0]?.created_at ?? null,
      };
    });
  },

  async getCustomerOrders(customerId) {
    const rawRows = await run<Array<Record<string, unknown>>>(
      supabase
        .from('orders')
        .select('*')
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false }),
      'Load customer order history',
    );
    return rawRows.map((r) => normalizeOrderRow<Order>(r));
  },

  listIngredients: () =>
    run<Ingredient[]>(supabase.from('ingredients').select('*').order('name'), 'Load ingredients'),

  async createIngredient(input) {
    const cleanName = input.name.trim();
    const cleanUnit = input.unit.trim();
    const openingStock = Math.max(0, Number(input.current_stock) || 0);
    const minStock = Math.max(0, Number(input.minimum_stock) || 0);
    const now = new Date().toISOString();

    const raw = await run<Record<string, unknown>>(
      supabase
        .from('ingredients')
        .insert({
          name: cleanName,
          unit: cleanUnit,
          current_stock: openingStock,
          minimum_stock: minStock,
          cost_per_unit: input.cost_per_unit ?? null,
          supplier_id: input.supplier_id ?? null,
          supplier: input.supplier ?? null,
          updated_at: now,
        } as never)
        .select('*')
        .single(),
      'Create ingredient',
    );

    const created: Ingredient = {
      ...(raw as unknown as Ingredient),
      current_stock: Number(raw.current_stock ?? openingStock),
      reorder_level: Number(raw.minimum_stock ?? raw.reorder_level ?? minStock),
      cost_per_unit: raw.cost_per_unit !== null && raw.cost_per_unit !== undefined ? Number(raw.cost_per_unit) : null,
      created_at: String(raw.created_at ?? raw.updated_at ?? now),
      updated_at: String(raw.updated_at ?? now),
    };

    if (openingStock > 0) {
      try {
        await supabase.from('inventory_movements').insert({
          ingredient_id: created.id,
          movement_type: 'purchase',
          quantity: openingStock,
          note: `Opening stock for new ingredient (${cleanName})`,
        } as never);
      } catch {
        /* non-fatal audit ledger entry */
      }
    }

    return created;
  },

  async getInventoryStatus(filter) {
    let rows: Array<Record<string, unknown>> = [];
    try {
      rows = await run<Array<Record<string, unknown>>>(
        supabase.from('ingredients').select('*').order('name'),
        'Load ingredients stock status',
      );
    } catch {
      rows = await run<Array<Record<string, unknown>>>(
        supabase.from('inventory_status').select('*').order('name'),
        'Load inventory status',
      );
    }

    const normalized: InventoryStatus[] = rows.map((row) => {
      const id = (row.ingredient_id ?? row.id) as UUID;
      const currentStock = Number(row.current_stock ?? 0);
      const minStock = Number(row.minimum_stock ?? row.reorder_level ?? 0);
      const status = resolveStockStatus(currentStock, minStock, row.stock_status as string | null);

      return {
        ingredient_id: id,
        name: String(row.name ?? 'Unknown'),
        unit: (row.unit ?? 'pcs') as MeasurementUnit,
        current_stock: currentStock,
        reorder_level: minStock,
        minimum_stock: minStock,
        stock_status: status,
        last_movement_at: (row.last_movement_at ?? row.updated_at ?? null) as Timestamp | null,
      };
    });

    if (filter?.length) {
      return normalized.filter((item) => filter.includes(item.stock_status));
    }
    return normalized;
  },

  async listInventoryMovements(limit = 200) {
    let rawRows: Array<Record<string, unknown>> = [];
    try {
      rawRows = await run<Array<Record<string, unknown>>>(
        supabase
          .from('inventory_movements')
          .select('*, ingredient:ingredients(id, name, unit)')
          .order('created_at', { ascending: false })
          .limit(limit),
        'Load inventory movements',
      );
    } catch {
      rawRows = await run<Array<Record<string, unknown>>>(
        supabase
          .from('inventory_movements')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(limit),
        'Load inventory movements',
      );
    }

    return rawRows.map((row) => {
      const rawType = String(row.movement_type ?? 'consumption');
      const normalizedType = normalizeMovementType(rawType);
      const qty = Number(row.quantity ?? 0);
      const signedQty =
        rawType === 'adjustment_out' || normalizedType === 'waste' || normalizedType === 'consumption'
          ? -Math.abs(qty)
          : Math.abs(qty);
      const joinedIng = row.ingredient as { id: UUID; name: string; unit: MeasurementUnit } | null | undefined;
      const fallbackName = String(row.ingredient_name ?? joinedIng?.name ?? 'Ingredient');
      const fallbackUnit = (row.unit ?? joinedIng?.unit ?? 'pcs') as MeasurementUnit;

      return {
        id: String(row.id),
        ingredient_id: String(row.ingredient_id),
        movement_type: normalizedType,
        quantity: signedQty,
        reference_order_id: (row.reference_order_id ?? row.order_id ?? null) as UUID | null,
        note: (row.note ?? row.notes ?? null) as string | null,
        created_by: (row.created_by ?? null) as UUID | null,
        created_at: String(row.created_at),
        ingredient: joinedIng ?? { id: String(row.ingredient_id), name: fallbackName, unit: fallbackUnit },
        order: null,
      };
    });
  },

  async recordInventoryMovement(params) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      throw new ApiError(
        'You must be signed in with an authorized administrator account to record inventory movements. Please sign in again.',
        { code: 'UNAUTHENTICATED' },
      );
    }

    const numericQty = Number(params.quantity);
    const rawQty = Math.abs(numericQty);

    // Map to canonical Postgres trigger movement types so `update_inventory_on_inbound` updates stock atomically
    let dbMovementType: string;
    if (params.movementType === 'purchase') dbMovementType = 'purchase_in';
    else if (params.movementType === 'waste') dbMovementType = 'waste_out';
    else if (params.movementType === 'consumption') dbMovementType = 'order_out';
    else if (params.movementType === 'adjustment') dbMovementType = numericQty < 0 ? 'adjustment_out' : 'adjustment_in';
    else dbMovementType = 'purchase_in';

    const inserted = await run<Record<string, unknown>>(
      supabase
        .from('inventory_movements')
        .insert({
          ingredient_id: params.ingredientId,
          movement_type: dbMovementType as InventoryMovement['movement_type'],
          quantity: rawQty,
          note: params.note ?? null,
          notes: params.note ?? null,
          created_by: user.id,
        } as never)
        .select('*')
        .single(),
      'Record inventory movement',
    );

    const ing = await run<Ingredient>(
      supabase.from('ingredients').select('*').eq('id', params.ingredientId).single(),
      'Fetch updated ingredient',
    );

    // Closed-loop Auto-86 & Restock check right after any inventory movement (non-blocking)
    void this.runStockGuardian({ triggerSource: 'inventory_movement' }).catch(() => {});

    return {
      id: String(inserted.id),
      ingredient_id: params.ingredientId,
      movement_type: params.movementType,
      quantity: dbMovementType.endsWith('_out') ? -rawQty : rawQty,
      reference_order_id: null,
      note: (inserted.note ?? inserted.notes ?? params.note ?? null) as string | null,
      created_by: user.id,
      created_at: String(inserted.created_at ?? new Date().toISOString()),
      ingredient: { id: ing.id, name: ing.name, unit: ing.unit },
      order: null,
    };
  },

  async listRecipes(menuItemId) {
    let q = supabase.from('recipes').select('*, ingredient:ingredients(id, name, unit, current_stock)');
    if (menuItemId) q = q.eq('menu_item_id', menuItemId);
    return run<RecipeWithIngredient[]>(q, 'Load recipes');
  },

  async addRecipeIngredient(params) {
    const inserted = await run<Recipe>(
      supabase
        .from('recipes')
        .insert({
          menu_item_id: params.menuItemId,
          ingredient_id: params.ingredientId,
          quantity_required: params.quantityRequired,
        })
        .select('*')
        .single(),
      'Add recipe ingredient',
    );
    const ing = await run<Ingredient>(
      supabase.from('ingredients').select('id, name, unit, current_stock').eq('id', params.ingredientId).single(),
      'Fetch ingredient for recipe',
    );
    return {
      ...inserted,
      ingredient: ing ? { id: ing.id, name: ing.name, unit: ing.unit, current_stock: ing.current_stock } : null,
    };
  },

  async updateRecipeIngredient(id, quantityRequired) {
    const updated = await run<Recipe>(
      supabase
        .from('recipes')
        .update({ quantity_required: quantityRequired })
        .eq('id', id)
        .select('*')
        .single(),
      'Update recipe ingredient',
    );
    const ing = await run<Ingredient>(
      supabase.from('ingredients').select('id, name, unit, current_stock').eq('id', updated.ingredient_id).single(),
      'Fetch ingredient for recipe',
    );
    return {
      ...updated,
      ingredient: ing ? { id: ing.id, name: ing.name, unit: ing.unit, current_stock: ing.current_stock } : null,
    };
  },

  async deleteRecipeIngredient(id) {
    await run(supabase.from('recipes').delete().eq('id', id), 'Delete recipe ingredient');
  },

  async updateOrderStatus(orderId, status) {
    const dbStatus = status === 'pending' ? 'pending_confirmation' : status;
    try {
      await run(
        supabase.rpc(RPC.updateOrderStatus, { p_order_id: orderId, p_status: dbStatus as OrderStatus }),
        'Update order status',
      );
    } catch {
      await run(
        supabase
          .from('orders')
          .update({ status, order_status: dbStatus } as never)
          .eq('id', orderId),
        'Update order status',
      );
    }
  },

  async notifyCustomerDispatch(orderId, force = false) {
    if (!isSupabaseConfigured) {
      return { ok: false, notified: false, reason: 'not_configured', order_id: orderId };
    }
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        return { ok: false, notified: false, reason: 'unauthorized', order_id: orderId };
      }

      const res = await fetch(`${SUPABASE_URL}/functions/v1/khem-dispatch-notify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          apikey: SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ order_id: orderId, force }),
      });

      const data = (await res.json().catch(() => ({}))) as Partial<DispatchNotificationResult>;
      return {
        ok: Boolean(data.ok ?? res.ok),
        notified: Boolean(data.notified),
        reason: String(data.reason || (data.notified ? 'sent' : 'skipped')),
        order_id: data.order_id ?? orderId,
        order_number: data.order_number ?? null,
        telegram_chat_id: data.telegram_chat_id ?? null,
        telegram_message_id: data.telegram_message_id ?? null,
        message: data.message,
      };
    } catch (err) {
      return {
        ok: false,
        notified: false,
        reason: 'network_error',
        order_id: orderId,
        message: err instanceof Error ? err.message : 'Could not reach dispatch notification service',
      };
    }
  },

  async verifyOrderWithAi(orderId, opts = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(N8N_VERIFY_ORDER_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: orderId,
          try_auto_confirm: opts.tryAutoConfirm !== false,
        }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as Partial<OrderVerificationResult> & {
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new ApiError(data.message || data.error || `AI verification failed (HTTP ${res.status})`);
      }
      return {
        ok: true,
        order_id: data.order_id ?? orderId,
        order_number: data.order_number,
        confidence_score: Number(data.confidence_score ?? 90),
        notes: Array.isArray(data.notes) ? data.notes : [],
        suggested_fixes: Array.isArray(data.suggested_fixes) ? data.suggested_fixes : [],
        has_mismatch: Boolean(data.has_mismatch),
        auto_confirmed: Boolean(data.auto_confirmed),
        auto_prepped: Boolean(data.auto_prepped),
        prep_error: data.prep_error ?? null,
        is_repeat_customer: Boolean(data.is_repeat_customer),
        prior_orders_count: Number(data.prior_orders_count ?? 0),
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(err instanceof Error ? err.message : 'Semantic AI verifier request failed');
    } finally {
      clearTimeout(timer);
    }
  },

  async runStockGuardian(opts = {}) {
    const triggerSource = opts.triggerSource ?? 'dashboard_manual';
    const forceNotify = Boolean(opts.forceNotify);

    if (!isSupabaseConfigured) {
      throw new ApiError('Live mode is not configured.', { code: 'NOT_CONFIGURED' });
    }

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (accessToken) {
        const res = await fetch(`${SUPABASE_URL}/functions/v1/khem-stock-guardian`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
            apikey: SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({ trigger_source: triggerSource, force_notify: forceNotify }),
        });
        if (res.ok) {
          const data = (await res.json()) as StockGuardianReport;
          if (data && data.ok) return data;
        }
      }
    } catch {
      /* fall through to direct RPC */
    }

    const rpcRes = await run<StockGuardianReport>(
      supabase.rpc('run_auto_86_stock_guardian' as never, {
        p_trigger_source: triggerSource,
        p_force_notify: forceNotify,
      } as never),
      'Run Auto-86 stock guardian',
    );
    return { ...rpcRes, owner_notified: false, executed_via: 'supabase_rpc_fallback' };
  },

  async confirmOrder(orderId) {
    await run(supabase.rpc(RPC.confirmOrder, { p_order_id: orderId }), 'Confirm order');
  },

  async prepareOrder(orderId) {
    await run(supabase.rpc(RPC.prepareOrder, { p_order_id: orderId }), 'Prepare order');
    // Closed-loop Auto-86 check immediately after recipe stock deduction (non-blocking)
    void this.runStockGuardian({ triggerSource: 'order_prepared' }).catch(() => {});
  },

  async calculateOrderTotal(orderId) {
    try {
      const res = await run<number>(supabase.rpc(RPC.calculateOrderTotal, { p_order_id: orderId }), 'Calculate order total');
      return round2(res);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'PGRST202' || err.code === '42883')) {
        // Fallback: sum order lines + delivery fee
        const [items, order] = await Promise.all([
          run<OrderItem[]>(supabase.from('order_items').select('*').eq('order_id', orderId), 'Load items'),
          run<Order>(supabase.from('orders').select('*').eq('id', orderId).single(), 'Load order'),
        ]);
        const subtotal = items.reduce((s, i) => s + i.unit_price * i.quantity, 0);
        return round2(subtotal + order.delivery_fee);
      }
      throw err;
    }
  },

  async createCustomerOrder(params) {
    let customerId = params.customerId ?? null;
    let telegramId: number | null = null;

    // 1. Resolve or create customer using the live schema (`telegram_id` bigint NOT NULL, `full_name`, `phone`, `address`)
    if (customerId) {
      const existing = await supabase.from('customers').select('id, telegram_id').eq('id', customerId).maybeSingle();
      if (existing.data) {
        telegramId = Number((existing.data as unknown as { telegram_id?: number }).telegram_id ?? 0) || null;
      }
    } else {
      const cleanName = params.customerName?.trim() || 'Telegram Guest';
      const cleanPhone = params.phone?.trim() || null;

      if (cleanPhone) {
        const found = await supabase.from('customers').select('id, telegram_id').eq('phone', cleanPhone).maybeSingle();
        if (found.data) {
          customerId = found.data.id;
          telegramId = Number((found.data as unknown as { telegram_id?: number }).telegram_id ?? 0) || null;
        }
      }

      if (!customerId) {
        const generatedTgId = Math.floor(5_000_000_000 + Math.random() * 900_000_000);
        const createdCust = await run<Record<string, unknown>>(
          supabase
            .from('customers')
            .insert({
              telegram_id: generatedTgId,
              full_name: cleanName,
              phone: cleanPhone,
              address: params.deliveryAddress?.trim() || null,
            } as never)
            .select('id, telegram_id')
            .single(),
          'Create customer for order',
        );
        customerId = String(createdCust.id);
        telegramId = Number(createdCust.telegram_id ?? generatedTgId);
      }
    }

    const idempotencyKey = params.idempotencyKey ?? crypto.randomUUID();

    const effectiveDeliveryFee = params.source === 'walk_in' ? 0 : Math.max(0, Math.round(Number(params.deliveryFee ?? 0)));

    // 2. Call the authoritative Postgres RPC `create_customer_order(p_telegram_id, p_idempotency_key, p_delivery_address)`
    if (telegramId) {
      try {
        const rpcRes = (await supabase.rpc(RPC.createCustomerOrder as never, {
          p_telegram_id: telegramId,
          p_idempotency_key: idempotencyKey,
          p_delivery_address: params.source === 'walk_in' ? null : (params.deliveryAddress ?? null),
        } as never)) as { data: unknown; error: PostgrestError | null };

        if (!rpcRes.error && rpcRes.data) {
          const orderId = typeof rpcRes.data === 'string' ? rpcRes.data : (rpcRes.data as Order).id;
          // Persist dashboard metadata (source, notes, delivery_fee, raw Telegram message)
          await supabase
            .from('orders')
            .update({
              status: 'pending',
              source: params.source ?? 'admin',
              delivery_fee: effectiveDeliveryFee,
              customer_notes: params.customerNotes ?? null,
              telegram_raw_message: params.telegramRawMessage ?? null,
            } as never)
            .eq('id', orderId);

          const ord = await run<Record<string, unknown>>(
            supabase.from('orders').select('*').eq('id', orderId).single(),
            'Get created order',
          );
          return normalizeOrderRow<Order>(ord);
        }
      } catch {
        /* fallback to direct insert */
      }
    }

    // 3. Direct table insert fallback matching the exact live `orders` NOT NULL constraints
    const inserted = await run<Record<string, unknown>>(
      supabase
        .from('orders')
        .insert({
          customer_id: customerId!,
          order_status: 'pending_confirmation',
          status: 'pending',
          idempotency_key: idempotencyKey,
          source: params.source ?? 'admin',
          delivery_address: params.source === 'walk_in' ? null : (params.deliveryAddress ?? null),
          delivery_fee: params.isComplimentary ? 0 : effectiveDeliveryFee,
          discount_amount: Math.max(0, Number(params.discountAmount ?? 0)),
          is_complimentary: Boolean(params.isComplimentary ?? false),
          applied_offer_id: params.appliedOfferId ?? null,
          applied_offer_name: params.appliedOfferName ?? null,
          customer_notes: params.customerNotes ?? null,
          telegram_raw_message: params.telegramRawMessage ?? null,
          subtotal: 0,
          total_amount: params.isComplimentary ? 0 : effectiveDeliveryFee,
        } as never)
        .select('*')
        .single(),
      'Create order',
    );
    return normalizeOrderRow<Order>(inserted);
  },

  async addOrderItem(params) {
    const wantsCustom = Boolean(params.isComplimentary) || params.unitPrice !== undefined || Boolean(params.offerLabel) || Boolean(params.notes);

    // 1. Use complimentary/custom RPC when adding free gifts, custom prices, or notes
    if (wantsCustom) {
      try {
        const rpcRes = await supabase.rpc('add_order_item_custom' as never, {
          p_order_id: params.orderId,
          p_menu_item_id: params.menuItemId,
          p_quantity: params.quantity,
          p_is_complimentary: Boolean(params.isComplimentary),
          p_unit_price: params.isComplimentary ? 0 : (params.unitPrice ?? null),
          p_notes: params.notes ?? null,
          p_offer_label: params.offerLabel ?? null,
        } as never);
        if (!rpcRes.error) {
          const rawData = (rpcRes as { data?: unknown }).data;
          const itemId = typeof rawData === 'string' ? rawData : null;
          const q = supabase.from('order_items').select('*');
          const latest = await run<Array<Record<string, unknown>>>(
            itemId ? q.eq('id', itemId).limit(1) : q.eq('order_id', params.orderId).eq('menu_item_id', params.menuItemId).limit(1),
            'Load added custom order line',
          );
          const row = latest[0];
          if (row) {
            const qty = Number(row.quantity ?? params.quantity);
            const unitPrice = Boolean(row.is_complimentary) ? 0 : Number(row.unit_price ?? 0);
            return {
              ...(row as unknown as OrderItem),
              quantity: qty,
              unit_price: unitPrice,
              is_complimentary: Boolean(row.is_complimentary),
              offer_label: (row.offer_label as string | null) ?? null,
              line_total: round2(qty * unitPrice),
              notes: (row.notes as string | null) ?? params.notes ?? null,
            };
          }
        }
      } catch {
        /* fallback to direct insert below */
      }
    } else {
      // Standard menu item RPC
      try {
        const rpcRes = await supabase.rpc(RPC.addOrderItem as never, {
          p_order_id: params.orderId,
          p_menu_item_id: params.menuItemId,
          p_quantity: params.quantity,
        } as never);
        if (!rpcRes.error) {
          const latest = await run<Array<Record<string, unknown>>>(
            supabase
              .from('order_items')
              .select('*')
              .eq('order_id', params.orderId)
              .eq('menu_item_id', params.menuItemId)
              .limit(1),
            'Load added order line',
          );
          const row = latest[0];
          if (row) {
            const qty = Number(row.quantity ?? params.quantity);
            const unitPrice = Number(row.unit_price ?? 0);
            return {
              ...(row as unknown as OrderItem),
              quantity: qty,
              unit_price: unitPrice,
              line_total: round2(qty * unitPrice),
              notes: params.notes ?? null,
            };
          }
        }
      } catch {
        /* fallback to direct insert */
      }
    }

    const menuItem = await run<MenuItem>(
      supabase.from('menu_items').select('*').eq('id', params.menuItemId).single(),
      'Get menu item price',
    );
    const effectiveUnit = params.isComplimentary ? 0 : (params.unitPrice ?? menuItem.price);
    const lineTotal = round2(effectiveUnit * params.quantity);
    const item = await run<Record<string, unknown>>(
      supabase
        .from('order_items')
        .insert({
          order_id: params.orderId,
          menu_item_id: params.menuItemId,
          quantity: params.quantity,
          unit_price: effectiveUnit,
          is_complimentary: Boolean(params.isComplimentary),
          offer_label: params.isComplimentary ? (params.offerLabel ?? 'Complimentary Gift') : (params.offerLabel ?? null),
          notes: params.notes ?? null,
        } as never)
        .select('*')
        .single(),
      'Add order line',
    );

    try {
      await this.calculateOrderTotal(params.orderId);
    } catch {
      /* non-fatal */
    }

    return {
      ...(item as unknown as OrderItem),
      unit_price: effectiveUnit,
      is_complimentary: Boolean(params.isComplimentary),
      offer_label: params.isComplimentary ? (params.offerLabel ?? 'Complimentary Gift') : (params.offerLabel ?? null),
      line_total: lineTotal,
      notes: params.notes ?? null,
    };
  },

  async updateOrderItem(orderItemId, orderId, updates) {
    const existing = await run<Record<string, unknown>>(
      supabase.from('order_items').select('*').eq('id', orderItemId).single(),
      'Load order item',
    );
    const nextQty = updates.quantity ?? Number(existing.quantity ?? 1);
    const unitPrice = Number(existing.unit_price ?? 0);
    const lineTotal = round2(unitPrice * nextQty);

    const itemPatch: Record<string, unknown> = { quantity: nextQty };
    if (updates.notes !== undefined) itemPatch.notes = updates.notes;

    const updated = await run<Record<string, unknown>>(
      supabase
        .from('order_items')
        .update(itemPatch as never)
        .eq('id', orderItemId)
        .select('*')
        .single(),
      'Update order item',
    );

    try {
      const allLines = await run<Array<{ quantity: number; unit_price: number }>>(
        supabase.from('order_items').select('quantity, unit_price').eq('order_id', orderId),
        'Load lines',
      );
      const subtotal = round2(allLines.reduce((s, l) => s + Number(l.unit_price) * Number(l.quantity), 0));
      const ord = await run<Record<string, unknown>>(
        supabase.from('orders').select('delivery_fee').eq('id', orderId).single(),
        'Order',
      );
      const fee = Number(ord.delivery_fee ?? 0);
      await supabase
        .from('orders')
        .update({ subtotal: Math.round(subtotal), total_amount: round2(subtotal + fee) } as never)
        .eq('id', orderId);
    } catch {
      /* non-fatal */
    }
    return {
      ...(updated as unknown as OrderItem),
      quantity: nextQty,
      unit_price: unitPrice,
      line_total: lineTotal,
      notes: updates.notes ?? null,
    };
  },

  async deleteOrderItem(orderItemId, orderId) {
    await run(supabase.from('order_items').delete().eq('id', orderItemId), 'Remove order item');
    try {
      const allLines = await run<Array<{ quantity: number; unit_price: number }>>(
        supabase.from('order_items').select('quantity, unit_price').eq('order_id', orderId),
        'Load lines',
      );
      const subtotal = round2(allLines.reduce((s, l) => s + Number(l.unit_price) * Number(l.quantity), 0));
      const ord = await run<Record<string, unknown>>(
        supabase.from('orders').select('delivery_fee').eq('id', orderId).single(),
        'Order',
      );
      const fee = Number(ord.delivery_fee ?? 0);
      await supabase
        .from('orders')
        .update({ subtotal: Math.round(subtotal), total_amount: round2(subtotal + fee) } as never)
        .eq('id', orderId);
    } catch {
      /* non-fatal */
    }
  },

  async updateOrderInfo(orderId, updates) {
    const patch: Record<string, unknown> = { ...updates };
    const affectsTotal =
      updates.delivery_fee !== undefined ||
      updates.discount_amount !== undefined ||
      updates.is_complimentary !== undefined;

    if (affectsTotal) {
      const existing = await run<Record<string, unknown>>(
        supabase.from('orders').select('source, subtotal, delivery_fee, discount_amount, is_complimentary').eq('id', orderId).single(),
        'Read order before updating pricing',
      );
      const isWalkIn = String(existing.source ?? '') === 'walk_in';
      const isComp = updates.is_complimentary !== undefined ? Boolean(updates.is_complimentary) : Boolean(existing.is_complimentary);
      const rawFee = updates.delivery_fee !== undefined ? Number(updates.delivery_fee) : Number(existing.delivery_fee ?? 0);
      const safeFee = isWalkIn || isComp ? 0 : Math.max(0, Math.round(rawFee || 0));
      const sub = Number(existing.subtotal ?? 0);
      const rawDisc = updates.discount_amount !== undefined ? Number(updates.discount_amount) : Number(existing.discount_amount ?? 0);
      const safeDisc = Math.min(sub, Math.max(0, round2(rawDisc || 0)));
      patch.delivery_fee = safeFee;
      patch.discount_amount = safeDisc;
      patch.total_amount = Math.max(0, round2(sub - safeDisc + safeFee));
    }

    const updated = await run<Record<string, unknown>>(
      supabase.from('orders').update(patch as never).eq('id', orderId).select('*').single(),
      'Update order info',
    );

    if (affectsTotal) {
      try {
        await this.calculateOrderTotal(orderId);
        const refreshed = await run<Record<string, unknown>>(
          supabase.from('orders').select('*').eq('id', orderId).single(),
          'Reload order after total update',
        );
        return normalizeOrderRow<Order>(refreshed);
      } catch {
        /* non-fatal — total_amount already updated above */
      }
    }

    return normalizeOrderRow<Order>(updated);
  },

  listSpecialOffers: () =>
    run<SpecialOffer[]>(
      supabase.from('special_offers').select('*').order('created_at', { ascending: false }),
      'Load special offers',
    ),

  createSpecialOffer: (input) =>
    run<SpecialOffer>(
      supabase
        .from('special_offers')
        .insert({
          ...input,
          updated_at: new Date().toISOString(),
        } as never)
        .select('*')
        .single(),
      'Create special offer',
    ),

  updateSpecialOffer: (id, updates) =>
    run<SpecialOffer>(
      supabase
        .from('special_offers')
        .update({
          ...updates,
          updated_at: new Date().toISOString(),
        } as never)
        .eq('id', id)
        .select('*')
        .single(),
      'Update special offer',
    ),

  deleteSpecialOffer: async (id) => {
    await run(supabase.from('special_offers').delete().eq('id', id), 'Delete special offer');
  },

  subscribeToOrders(callback) {
    if (!isSupabaseConfigured) return () => {};
    liveOrderListeners.add(callback);
    ensureLiveRealtimeChannel();

    return () => {
      liveOrderListeners.delete(callback);
      cleanupLiveRealtimeChannelIfIdle();
    };
  },

  subscribeToTables(tables, callback) {
    if (!isSupabaseConfigured) return () => {};
    const entry = { tables: new Set<RealtimeTableName>(tables), callback };
    liveTableListeners.add(entry);
    ensureLiveRealtimeChannel();

    return () => {
      liveTableListeners.delete(entry);
      cleanupLiveRealtimeChannelIfIdle();
    };
  },

  async simulateIncomingOrder() {
    const items = await this.listMenuItems();
    const available = items.filter((m) => m.is_available);
    const { customer, chosen, rawMsg, deliveryFee } = buildSimulatedTelegramOrder(available);

    const order = await this.createCustomerOrder({
      customerName: customer.name,
      phone: customer.phone,
      deliveryAddress: customer.address,
      deliveryFee,
      customerNotes: customer.notes,
      telegramRawMessage: rawMsg,
      source: 'telegram',
    });

    try {
      for (const c of chosen) {
        await this.addOrderItem({
          orderId: order.id,
          menuItemId: c.item.id,
          quantity: c.qty,
        });
      }
      await this.calculateOrderTotal(order.id);
      // Automatically run AI semantic verification on every new simulated order (non-blocking)
      void this.verifyOrderWithAi(order.id, { tryAutoConfirm: true }).catch(() => {});
    } catch {
      /* non-fatal fallback */
    }

    return order;
  },

  async listOrdersWithItems(params = {}) {
    let q = supabase
      .from('orders')
      .select(`${ORDER_WITH_CUSTOMER}, items:order_items(*, menu_item:menu_items(id, name, category, prep_time_minutes))`)
      .order('created_at', { ascending: false });
    if (params.since) q = q.gte('created_at', params.since);
    if (params.limit && !params.status) q = q.limit(params.limit);
    const rawRows = await run<Array<Record<string, unknown>>>(q, 'Load orders with items');
    let normalized = rawRows.map((raw) => {
      const ord = normalizeOrderRow<OrderDetails>(raw);
      const rawItems = Array.isArray(raw.items) ? (raw.items as Array<Record<string, unknown>>) : [];
      ord.items = rawItems.map((it) => {
        const qty = Number(it.quantity ?? 1);
        const unitPrice = Number(it.unit_price ?? 0);
        return {
          ...(it as unknown as OrderDetails['items'][number]),
          quantity: qty,
          unit_price: unitPrice,
          line_total:
            it.line_total !== undefined && it.line_total !== null ? Number(it.line_total) : round2(qty * unitPrice),
          notes: (it.notes ?? null) as string | null,
        };
      });
      return ord;
    });
    if (params.status) {
      const statuses = Array.isArray(params.status) ? params.status : [params.status];
      normalized = normalized.filter((o) => statuses.includes(o.status));
    }
    if (params.limit) normalized = normalized.slice(0, params.limit);
    return normalized;
  },

  async updateIngredientThreshold(id, minimumStock, costPerUnit) {
    const patch: Record<string, unknown> = { minimum_stock: minimumStock };
    if (costPerUnit !== undefined) patch.cost_per_unit = costPerUnit;
    return run<Ingredient>(
      supabase
        .from('ingredients')
        .update(patch as never)
        .eq('id', id)
        .select('*')
        .single(),
      'Update ingredient threshold',
    );
  },

  listSuppliers: () =>
    run<Supplier[]>(supabase.from('suppliers').select('*').order('name'), 'Load suppliers'),

  createSupplier: (input) =>
    run<Supplier>(
      supabase
        .from('suppliers')
        .insert({
          name: input.name,
          contact_name: input.contact_name ?? null,
          phone: input.phone ?? null,
          whatsapp: input.whatsapp ?? input.phone ?? null,
          email: input.email ?? null,
          category: input.category ?? null,
          lead_time_days: input.lead_time_days ?? 1,
          notes: input.notes ?? null,
        })
        .select('*')
        .single(),
      'Create supplier',
    ),

  updateSupplier: (id, updates) =>
    run<Supplier>(
      supabase
        .from('suppliers')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('*')
        .single(),
      'Update supplier',
    ),

  listBotConversations: () =>
    run<BotConversation[]>(
      supabase.from('bot_conversations').select('*').order('updated_at', { ascending: false }),
      'Load bot conversations',
    ),

  getBotMessages: (conversationId) =>
    run<BotMessage[]>(
      supabase
        .from('bot_messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true }),
      'Load conversation messages',
    ),

  async getBotMessagesPage(conversationId, opts = {}) {
    const limit = Math.max(1, Math.min(200, opts.limit ?? 40));
    let q = supabase
      .from('bot_messages')
      .select('*', { count: 'exact' })
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(limit + 1);
    if (opts.before) q = q.lt('created_at', opts.before);
    const { data, error, count } = await q;
    if (error) throw toApiError(error, 'Load conversation messages');
    const rows = (data ?? []) as BotMessage[];
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      messages: slice.reverse(),
      hasMore,
      totalCount: count ?? slice.length,
    };
  },

  async autoArchiveQuietConversations(inactiveHours = 24) {
    const res = await run<{ ok: boolean; archived_count?: number }>(
      supabase.rpc('auto_archive_quiet_bot_conversations' as never, {
        p_inactive_hours: inactiveHours,
      } as never),
      'Auto-archive quiet conversations',
    );
    return { archivedCount: Number(res?.archived_count ?? 0) };
  },

  async deleteBotConversation(conversationId) {
    await run(
      supabase.rpc('delete_bot_conversation' as never, { p_conversation_id: conversationId } as never),
      'Delete bot conversation',
    );
  },

  async sendAdminBotReply(conversationId, body) {
    const msg = await run<BotMessage>(
      supabase
        .from('bot_messages')
        .insert({ conversation_id: conversationId, sender: 'admin', body })
        .select('*')
        .single(),
      'Send admin reply',
    );
    await supabase
      .from('bot_conversations')
      .update({
        status: 'human_takeover',
        last_message_preview: body.slice(0, 120),
        unread_count: 0,
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversationId);
    return msg;
  },

  setConversationMode: (conversationId, status) =>
    run<BotConversation>(
      supabase
        .from('bot_conversations')
        .update({ status, unread_count: 0, updated_at: new Date().toISOString() })
        .eq('id', conversationId)
        .select('*')
        .single(),
      'Update conversation mode',
    ),

  async markCustomerConversationRead(conversationId) {
    await supabase.from('bot_conversations').update({ unread_count: 0 }).eq('id', conversationId);
  },

  async sendAdminToCustomerMessage({
    conversationId,
    body = '',
    event = 'admin_reply',
    switchToTakeover = false,
    returnToAi = false,
  }) {
    const cleanBody = body.trim();
    const now = new Date().toISOString();

    let nextStatus: BotConversationStatus | undefined;
    if (event === 'takeover_started' || switchToTakeover) nextStatus = 'human_takeover';
    else if (event === 'takeover_ended' || returnToAi) nextStatus = 'bot_active';

    let savedMessage: BotMessage | null = null;
    if (cleanBody) {
      savedMessage = await run<BotMessage>(
        supabase
          .from('bot_messages')
          .insert({
            conversation_id: conversationId,
            sender: 'admin',
            body: cleanBody,
            metadata: { role: 'admin', event },
          })
          .select('*')
          .single(),
        'Save admin reply to customer',
      );
    } else if (event === 'takeover_started' || event === 'takeover_ended') {
      savedMessage = await run<BotMessage>(
        supabase
          .from('bot_messages')
          .insert({
            conversation_id: conversationId,
            sender: 'admin',
            body:
              event === 'takeover_started'
                ? 'Admin took over this customer chat (Customer AI paused).'
                : 'Admin handed this customer chat back to KHEM AI Assistant.',
            metadata: { role: 'system', event },
          })
          .select('*')
          .single(),
        'Log customer takeover status change',
      );
    }

    const convoPatch: {
      unread_count: number;
      updated_at: string;
      status?: BotConversationStatus;
      detected_intent?: string;
      last_message_preview?: string;
    } = {
      unread_count: 0,
      updated_at: now,
    };
    if (nextStatus) convoPatch.status = nextStatus;
    if (event === 'takeover_ended' || returnToAi) convoPatch.detected_intent = 'resolved_by_human';
    if (cleanBody) convoPatch.last_message_preview = `Admin: ${cleanBody}`.slice(0, 120);

    const updatedConvo = await run<BotConversation>(
      supabase
        .from('bot_conversations')
        .update(convoPatch)
        .eq('id', conversationId)
        .select('*')
        .single(),
      'Update customer conversation',
    );

    if (event === 'takeover_ended' || returnToAi) {
      void supabase
        .from('ai_insights_log')
        .update({ status: 'actioned', actioned_at: now })
        .eq('status', 'active')
        .contains('payload', { conversation_id: conversationId })
        .then(() => {});
    }

    const chatId = updatedConvo.telegram_chat_id.trim();
    if (!chatId || chatId.startsWith('owner:')) {
      return { message: savedMessage, delivered: false, reason: 'invalid_customer_chat_id' };
    }

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        return { message: savedMessage, delivered: false, reason: 'unauthorized' };
      }
      const res = await fetch(`${SUPABASE_URL}/functions/v1/khem-customer-bridge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          apikey: SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          chat_id: chatId,
          event,
          message: cleanBody,
          wake_ai: Boolean(event === 'takeover_ended' || returnToAi),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { delivered?: boolean; reason?: string };
      return {
        message: savedMessage,
        delivered: Boolean(data.delivered),
        reason: data.reason,
      };
    } catch (err) {
      return {
        message: savedMessage,
        delivered: false,
        reason: err instanceof Error ? err.message : 'network_error',
      };
    }
  },

  async simulateCustomerMessage({ conversationId, customerName = 'Telegram Guest', body, intent = 'general_inquiry' }) {
    let chatId = '';
    if (conversationId) {
      const existing = await run<BotConversation | null>(
        supabase.from('bot_conversations').select('*').eq('id', conversationId).maybeSingle(),
        'Load conversation for simulation',
      );
      chatId = existing?.telegram_chat_id ?? '';
    }
    if (!chatId) chatId = String(7900000000 + Math.floor(Math.random() * 999999));

    const res = await run<{ conversation_id: UUID }>(
      supabase.rpc('telegram_customer_ingest_message' as never, {
        p_telegram_chat_id: chatId,
        p_customer_name: customerName,
        p_user_message: body,
      } as never),
      'Simulate customer message',
    );
    const [convo, msgs] = await Promise.all([
      run<BotConversation>(
        supabase.from('bot_conversations').select('*').eq('id', res.conversation_id).single(),
        'Load simulated conversation',
      ),
      this.getBotMessages(res.conversation_id),
    ]);
    if (intent && convo.detected_intent !== intent) {
      await supabase.from('bot_conversations').update({ detected_intent: intent }).eq('id', convo.id);
    }
    return { conversation: convo, message: msgs[msgs.length - 1] };
  },

  async getOwnerConversation() {
    const rows = await run<BotConversation[]>(
      supabase
        .from('bot_conversations')
        .select('*')
        .or('telegram_chat_id.like.owner:%,detected_intent.eq.owner_executive')
        .order('updated_at', { ascending: false })
        .limit(1),
      'Load Owner Executive conversation',
    );
    let convo: BotConversation | null = rows[0] ?? null;
    if (!convo) {
      try {
        convo = await run<BotConversation>(
          supabase
            .from('bot_conversations')
            .insert({
              telegram_chat_id: 'owner:5196454450',
              customer_name: 'Restaurant Owner',
              status: 'bot_active',
              detected_intent: 'owner_executive',
              last_message_preview: 'Owner Executive AI channel ready',
              unread_count: 0,
            })
            .select('*')
            .single(),
          'Initialize Owner Executive conversation',
        );
      } catch {
        convo = null;
      }
    }
    if (!convo) return { conversation: null, messages: [] };
    const messages = await run<BotMessage[]>(
      supabase
        .from('bot_messages')
        .select('*')
        .eq('conversation_id', convo.id)
        .order('created_at', { ascending: true })
        .limit(200),
      'Load Owner Executive messages',
    );
    return { conversation: convo, messages };
  },

  async markOwnerConversationRead(conversationId) {
    await supabase
      .from('bot_conversations')
      .update({ unread_count: 0 })
      .eq('id', conversationId);
  },

  async resetOwnerSession(mode) {
    const res = await run<{
      ok: boolean;
      cleared_before: Timestamp | null;
      session_epoch: number;
      deleted_messages?: number;
    }>(
      supabase.rpc('owner_reset_session' as never, { p_mode: mode, p_chat_id: '5196454450' } as never),
      mode === 'hard' ? 'Permanently clear Owner chat' : 'Start fresh Owner session',
    );
    return {
      clearedBefore: res?.cleared_before ?? null,
      sessionEpoch: Number(res?.session_epoch ?? 1),
      deletedCount: Number(res?.deleted_messages ?? 0),
    };
  },

  async sendAdminToOwnerMessage({
    conversationId,
    body = '',
    event = 'admin_reply',
    switchToTakeover = false,
    returnToAi = false,
  }) {
    const cleanBody = body.trim();
    const now = new Date().toISOString();

    let nextStatus: BotConversationStatus | undefined;
    if (event === 'takeover_started' || switchToTakeover) nextStatus = 'human_takeover';
    else if (event === 'takeover_ended' || returnToAi) nextStatus = 'bot_active';

    let savedMessage: BotMessage | null = null;
    if (cleanBody) {
      savedMessage = await run<BotMessage>(
        supabase
          .from('bot_messages')
          .insert({
            conversation_id: conversationId,
            sender: 'admin',
            body: cleanBody,
            metadata: { role: 'admin', event },
          })
          .select('*')
          .single(),
        'Save admin message to Owner',
      );
    } else if (event === 'takeover_started' || event === 'takeover_ended') {
      savedMessage = await run<BotMessage>(
        supabase
          .from('bot_messages')
          .insert({
            conversation_id: conversationId,
            sender: 'admin',
            body:
              event === 'takeover_started'
                ? 'Admin took over the chat (Executive AI paused).'
                : 'Admin handed control back to KHEM Executive AI.',
            metadata: { role: 'system', event },
          })
          .select('*')
          .single(),
        'Log takeover status change',
      );
    }

    const convoPatch: {
      unread_count: number;
      updated_at: string;
      status?: BotConversationStatus;
      last_message_preview?: string;
    } = {
      unread_count: 0,
      updated_at: now,
    };
    if (nextStatus) convoPatch.status = nextStatus;
    if (cleanBody) convoPatch.last_message_preview = `Admin: ${cleanBody}`.slice(0, 120);

    const updatedConvo = await run<BotConversation>(
      supabase
        .from('bot_conversations')
        .update(convoPatch)
        .eq('id', conversationId)
        .select('*')
        .single(),
      'Update Owner conversation',
    );

    const chatId = updatedConvo.telegram_chat_id.replace(/^owner:/i, '') || '5196454450';

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        return { message: savedMessage, delivered: false, reason: 'unauthorized' };
      }
      const res = await fetch(`${SUPABASE_URL}/functions/v1/khem-owner-bridge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          apikey: SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          chat_id: chatId,
          event,
          message: cleanBody,
          wake_ai: Boolean(event === 'takeover_ended' || returnToAi),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { delivered?: boolean; reason?: string };
      return {
        message: savedMessage,
        delivered: Boolean(data.delivered),
        reason: data.reason,
      };
    } catch (err) {
      return {
        message: savedMessage,
        delivered: false,
        reason: err instanceof Error ? err.message : 'network_error',
      };
    }
  },

  async simulateOwnerMessage(body, opts = {}) {
    await run(
      supabase.rpc('owner_request_admin_contact' as never, {
        p_message: body,
        p_urgent: Boolean(opts.urgent),
        p_request_takeover: Boolean(opts.requestTakeover),
        p_chat_id: '5196454450',
      } as never),
      'Send owner test message',
    );
    const { messages } = await this.getOwnerConversation();
    return messages[messages.length - 1];
  },

  async getBotSettings() {
    const rows = await run<BotSettings[]>(
      supabase.from('bot_settings').select('*').order('updated_at', { ascending: false }).limit(1),
      'Load bot settings',
    );
    return rows[0] ?? null;
  },

  async updateBotSettings(updates) {
    const existing = await this.getBotSettings();
    const now = new Date().toISOString();
    if (existing) {
      return run<BotSettings>(
        supabase
          .from('bot_settings')
          .update({ ...updates, updated_at: now })
          .eq('id', existing.id)
          .select('*')
          .single(),
        'Update bot settings',
      );
    }
    return run<BotSettings>(
      supabase
        .from('bot_settings')
        .insert({
          opening_hours: updates.opening_hours ?? 'Daily 11:00 AM – 1:00 AM',
          delivery_zones: updates.delivery_zones ?? 'Cairo & Giza',
          delivery_fee_default: updates.delivery_fee_default ?? 25,
          active_announcement: updates.active_announcement ?? null,
          auto_confirm_enabled: updates.auto_confirm_enabled ?? false,
          auto_confirm_threshold: updates.auto_confirm_threshold ?? 95,
          auto_prep_enabled: updates.auto_prep_enabled ?? false,
          upsell_mode: updates.upsell_mode ?? 'balanced',
          owner_telegram_chat_id: updates.owner_telegram_chat_id ?? null,
          auto_86_enabled: updates.auto_86_enabled ?? true,
          guardrail_notes: updates.guardrail_notes ?? null,
          updated_at: now,
        })
        .select('*')
        .single(),
      'Save bot settings',
    );
  },

  listAiInsights: () =>
    run<AiInsight[]>(
      supabase.from('ai_insights_log').select('*').order('created_at', { ascending: false }).limit(50),
      'Load AI insights',
    ),

  createAiInsight: (input) =>
    run<AiInsight>(
      supabase
        .from('ai_insights_log')
        .insert({
          insight_type: input.insight_type,
          severity: input.severity ?? 'info',
          title: input.title,
          summary: input.summary,
          payload: input.payload ?? null,
        })
        .select('*')
        .single(),
      'Save AI insight',
    ),

  updateAiInsightStatus: (id, status) =>
    run<AiInsight>(
      supabase
        .from('ai_insights_log')
        .update({ status, actioned_at: status === 'actioned' ? new Date().toISOString() : null })
        .eq('id', id)
        .select('*')
        .single(),
      'Update AI insight status',
    ),

  markAllAiInsightsRead: async () => {
    const { data, error } = await supabase
      .from('ai_insights_log')
      .update({ status: 'actioned', actioned_at: new Date().toISOString() })
      .eq('status', 'active')
      .select('id');
    if (error) throw toApiError(error, 'Mark all notifications read');
    return (data ?? []).length;
  },

  listShiftReports: () =>
    run<ShiftReport[]>(
      supabase.from('shift_reports').select('*').order('created_at', { ascending: false }).limit(60),
      'Load shift reports',
    ),

  createShiftReport: (input) =>
    run<ShiftReport>(
      supabase.from('shift_reports').insert(input as never).select('*').single(),
      'Create shift report',
    ),

  deleteShiftReport: async (id) => {
    await run(supabase.from('shift_reports').delete().eq('id', id), 'Delete shift report');
  },

  listOperatingExpenses: () =>
    run<OperatingExpense[]>(
      supabase.from('operating_expenses').select('*').order('created_at', { ascending: false }),
      'Load operating expenses',
    ),

  createOperatingExpense: (input) =>
    run<OperatingExpense>(
      supabase
        .from('operating_expenses')
        .insert({ ...input, updated_at: new Date().toISOString() } as never)
        .select('*')
        .single(),
      'Create operating expense',
    ),

  updateOperatingExpense: (id, updates) =>
    run<OperatingExpense>(
      supabase
        .from('operating_expenses')
        .update({ ...updates, updated_at: new Date().toISOString() } as never)
        .eq('id', id)
        .select('*')
        .single(),
      'Update operating expense',
    ),

  deleteOperatingExpense: async (id) => {
    await run(supabase.from('operating_expenses').delete().eq('id', id), 'Delete operating expense');
  },

  async checkConnection() {
    const checkedAt = new Date().toISOString();
    if (!isSupabaseConfigured) {
      return { state: 'unconfigured', latencyMs: null, checkedAt, message: 'Supabase URL not set in .env' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const started = performance.now();
    try {
      const res = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/auth/v1/health`, {
        headers: { apikey: SUPABASE_ANON_KEY },
        signal: controller.signal,
      });
      const latencyMs = Math.round(performance.now() - started);
      return res.ok
        ? { state: 'connected', latencyMs, checkedAt }
        : { state: 'disconnected', latencyMs, checkedAt, message: `Health check returned ${res.status}` };
    } catch (err) {
      return {
        state: 'disconnected',
        latencyMs: null,
        checkedAt,
        message: (err as Error).name === 'AbortError' ? 'Health check timed out' : 'Network unreachable',
      };
    } finally {
      clearTimeout(timer);
    }
  },
};

/* ================================================================== */
/* DEMO source — in-memory mock DB                                     */
/* ================================================================== */

let mockDb: MockDb = createMockDb();

/** Reset demo data to its initial state (useful after testing mutations). */
export function resetDemoData(): void {
  mockDb = createMockDb();
}

const clone = <T>(v: T): T => structuredClone(v);

async function simulate<T>(
  produce: () => T,
  context: string,
  opts: { allowErrorSimulation?: boolean } = {},
): Promise<T> {
  const { latencyMs, simulateErrors } = demoSettings.get();
  const jitter = latencyMs * 0.4;
  const delay = Math.max(0, latencyMs + (Math.random() * 2 - 1) * jitter);
  await new Promise((r) => setTimeout(r, delay));
  if (simulateErrors && opts.allowErrorSimulation !== false) {
    throw new ApiError(`${context}: simulated network failure (Demo mode)`, { code: 'DEMO_SIMULATED' });
  }
  // Clone so UI can never mutate the mock DB by reference.
  return clone(produce());
}

function demoInventoryStatus(): InventoryStatus[] {
  return mockDb.ingredients
    .map((ing) => {
      const last = mockDb.inventory_movements
        .filter((m) => m.ingredient_id === ing.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      const stock_status: StockStatus =
        ing.current_stock <= 0 ? 'out_of_stock' : ing.current_stock <= ing.reorder_level ? 'low_stock' : 'in_stock';
      return {
        ingredient_id: ing.id,
        name: ing.name,
        unit: ing.unit,
        current_stock: ing.current_stock,
        reorder_level: ing.reorder_level,
        stock_status,
        last_movement_at: last?.created_at ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function demoOrderWithCustomer(orderId: UUID): OrderWithCustomer | null {
  const o = mockDb.orders.find((x) => x.id === orderId);
  if (!o) return null;
  const c = mockDb.customers.find((x) => x.id === o.customer_id);
  return { ...o, customer: c ? { id: c.id, full_name: c.full_name, phone: c.phone } : null };
}

function requireOrder(orderId: UUID) {
  const order = mockDb.orders.find((o) => o.id === orderId);
  if (!order) throw new ApiError('Order not found', { code: 'NOT_FOUND' });
  return order;
}

const ingredientRef = (id: UUID) => {
  const i = mockDb.ingredients.find((x) => x.id === id);
  return i ? { id: i.id, name: i.name, unit: i.unit, current_stock: i.current_stock } : null;
};

const demoRealtimeListeners = new Set<(event: OrderRealtimeEvent) => void>();
const demoTableListeners = new Set<{ tables: Set<RealtimeTableName>; callback: (event: RealtimeTableEvent) => void }>();

function notifyDemoTableEvent(table: RealtimeTableName, eventType: RealtimeOrderAction, record: unknown = null) {
  const evt: RealtimeTableEvent = {
    table,
    eventType,
    record: (record as Record<string, unknown>) ?? null,
    old: null,
  };
  demoTableListeners.forEach((sub) => {
    if (sub.tables.has(table)) {
      try {
        sub.callback(evt);
      } catch (e) {
        console.error('Demo table listener error', e);
      }
    }
  });
}

function notifyDemoOrderEvent(event: OrderRealtimeEvent) {
  demoRealtimeListeners.forEach((listener) => {
    try {
      listener(event);
    } catch (e) {
      console.error('Demo realtime listener error', e);
    }
  });
  notifyDemoTableEvent('orders', event.eventType, event.order);
}

/**
 * Mirrors the live PostgreSQL `run_auto_86_stock_guardian` RPC 1:1 in Demo Mode:
 *  - Auto-86's any available menu item whose recipe has an out-of-stock / insufficient ingredient
 *  - Auto-Restores any previously Auto-86'd menu item once its recipe ingredients are restocked
 *  - Computes grouped Supplier Restock Drafts (qty, EGP cost, copy-ready WhatsApp/Telegram text)
 *  - Logs structured `auto_86` insights into `mockDb.ai_insights_log` with 60-min dedup
 */
function executeDemoStockGuardian(triggerSource: string, forceNotify: boolean): StockGuardianReport {
  const now = new Date().toISOString();
  const auto86Enabled = mockDb.bot_settings.auto_86_enabled ?? true;
  const ownerChatId = mockDb.bot_settings.owner_telegram_chat_id?.trim() || null;

  const ingById = new Map(mockDb.ingredients.map((i) => [i.id, i]));
  const recipesByDish = new Map<UUID, Recipe[]>();
  for (const r of mockDb.recipes) {
    const arr = recipesByDish.get(r.menu_item_id) ?? [];
    arr.push(r);
    recipesByDish.set(r.menu_item_id, arr);
  }

  const newlyDisabled: StockGuardianDishEvent[] = [];
  const newlyRestored: StockGuardianDishEvent[] = [];

  if (auto86Enabled) {
    for (const dish of mockDb.menu_items) {
      const dishRecipes = recipesByDish.get(dish.id) ?? [];
      if (dishRecipes.length === 0) continue;

      const missing = dishRecipes
        .map((r) => {
          const ing = ingById.get(r.ingredient_id);
          if (!ing) return null;
          if (ing.current_stock <= 0 || ing.current_stock < r.quantity_required) {
            return `${ing.name} (${ing.current_stock} ${ing.unit} left)`;
          }
          return null;
        })
        .filter((x): x is string => Boolean(x));

      if (dish.is_available && missing.length > 0) {
        const reason = `Auto-86: out of ${missing.join(', ')}`;
        dish.is_available = false;
        dish.auto_86_disabled = true;
        dish.auto_86_reason = reason;
        dish.auto_86_at = now;
        dish.updated_at = now;
        notifyDemoTableEvent('menu_items', 'UPDATE', dish);
        newlyDisabled.push({
          menu_item_id: dish.id,
          dish_name: dish.name,
          category: dish.category,
          reason: `Out of ${missing.join(', ')}`,
          auto_86_at: now,
        });
      } else if (!dish.is_available && dish.auto_86_disabled && missing.length === 0) {
        dish.is_available = true;
        dish.auto_86_disabled = false;
        dish.auto_86_reason = null;
        dish.auto_86_at = null;
        dish.updated_at = now;
        notifyDemoTableEvent('menu_items', 'UPDATE', dish);
        newlyRestored.push({
          menu_item_id: dish.id,
          dish_name: dish.name,
          category: dish.category,
          reason: 'All recipe ingredients restocked',
        });
      }
    }
  }

  const currentlyAuto86: StockGuardianDishEvent[] = mockDb.menu_items
    .filter((m) => !m.is_available && m.auto_86_disabled)
    .map((m) => ({
      menu_item_id: m.id,
      dish_name: m.name,
      category: m.category,
      reason: m.auto_86_reason ?? 'Missing stock',
      auto_86_at: m.auto_86_at ?? null,
    }));

  const supplierByName = new Map(mockDb.suppliers.map((s) => [s.name.toLowerCase(), s]));
  const dishById = new Map(mockDb.menu_items.map((m) => [m.id, m]));

  const flaggedItems: StockGuardianFlaggedItem[] = [];
  for (const ing of mockDb.ingredients) {
    const minStock = Number(ing.reorder_level ?? 0);
    const curStock = Number(ing.current_stock ?? 0);
    if (curStock > 0 && !(minStock > 0 && curStock <= minStock)) continue;

    const status: 'out_of_stock' | 'low_stock' = curStock <= 0 ? 'out_of_stock' : 'low_stock';
    const targetStock = Math.max(minStock * 2, minStock > 0 ? minStock + 5 : 10);
    const suggestedQty = Math.ceil(Math.max(1, targetStock - curStock));
    const unitCost = Number(ing.cost_per_unit ?? 0);
    const estCost = round2(suggestedQty * unitCost);

    const supName = (ing.supplier || '').trim() || 'General Supplier';
    const supRec = supplierByName.get(supName.toLowerCase());
    const affectedDishes = [
      ...new Set(
        mockDb.recipes
          .filter((r) => r.ingredient_id === ing.id)
          .map((r) => dishById.get(r.menu_item_id)?.name)
          .filter((n): n is string => Boolean(n)),
      ),
    ].sort();

    flaggedItems.push({
      ingredient_id: ing.id,
      ingredient_name: ing.name,
      unit: ing.unit,
      current_stock: curStock,
      minimum_stock: minStock,
      stock_status: status,
      suggested_order_qty: suggestedQty,
      cost_per_unit: unitCost,
      estimated_cost_egp: estCost,
      supplier_name: supRec?.name ?? supName,
      supplier_phone: supRec?.whatsapp || supRec?.phone || '',
      lead_time_days: supRec?.lead_time_days ?? 1,
      affected_dishes: affectedDishes,
    });
  }

  flaggedItems.sort((a, b) => {
    if (a.stock_status !== b.stock_status) return a.stock_status === 'out_of_stock' ? -1 : 1;
    return a.ingredient_name.localeCompare(b.ingredient_name);
  });

  const draftsMap = new Map<string, StockGuardianSupplierDraft>();
  for (const item of flaggedItems) {
    const existing = draftsMap.get(item.supplier_name);
    const lineObj = {
      ingredient_id: item.ingredient_id,
      ingredient_name: item.ingredient_name,
      unit: String(item.unit),
      current_stock: item.current_stock,
      minimum_stock: item.minimum_stock,
      stock_status: item.stock_status,
      suggested_order_qty: item.suggested_order_qty,
      estimated_cost_egp: item.estimated_cost_egp,
    };
    if (existing) {
      existing.items.push(lineObj);
      existing.total_estimated_cost_egp = round2(existing.total_estimated_cost_egp + item.estimated_cost_egp);
    } else {
      draftsMap.set(item.supplier_name, {
        supplier_name: item.supplier_name,
        supplier_phone: item.supplier_phone,
        lead_time_days: item.lead_time_days,
        total_estimated_cost_egp: item.estimated_cost_egp,
        items: [lineObj],
        draft_message: '',
      });
    }
  }

  const supplierDrafts = [...draftsMap.values()]
    .sort((a, b) => b.total_estimated_cost_egp - a.total_estimated_cost_egp)
    .map((d) => {
      const bullets = d.items
        .map(
          (it) =>
            `• ${it.ingredient_name}: ${it.suggested_order_qty} ${it.unit}${
              it.estimated_cost_egp > 0 ? ` (~EGP ${Math.round(it.estimated_cost_egp)})` : ''
            }`,
        )
        .join('\n');
      return {
        ...d,
        draft_message:
          `Hello ${d.supplier_name} — KHEM Restaurant Urgent Restock Order:\n` +
          `${bullets}\n` +
          `Estimated Total: EGP ${d.total_estimated_cost_egp}\n` +
          `Please confirm earliest delivery time. Thank you!`,
      };
    });

  const outCount = flaggedItems.filter((i) => i.stock_status === 'out_of_stock').length;
  const lowCount = flaggedItems.filter((i) => i.stock_status === 'low_stock').length;
  const totalRestockCost = round2(flaggedItems.reduce((s, i) => s + i.estimated_cost_egp, 0));

  const cutoffMs = Date.now() - 60 * 60 * 1000;
  const recentInsightExists = mockDb.ai_insights_log.some(
    (ins) => ins.insight_type === 'auto_86' && ins.status === 'active' && new Date(ins.created_at).getTime() >= cutoffMs,
  );

  let insightId: UUID | null = null;
  if (
    newlyDisabled.length > 0 ||
    newlyRestored.length > 0 ||
    ((outCount > 0 || lowCount > 0) && (!recentInsightExists || forceNotify))
  ) {
    const severity: AiInsightSeverity =
      newlyDisabled.length > 0 || outCount > 0 ? 'critical' : lowCount > 0 ? 'warning' : 'info';
    const title =
      newlyDisabled.length > 0
        ? `Auto-86 Triggered: ${newlyDisabled.length} Dish(es) Paused`
        : newlyRestored.length > 0 && outCount === 0 && lowCount === 0
          ? `Auto-Restore: ${newlyRestored.length} Dish(es) Back Live`
          : outCount > 0
            ? `Critical Stock-Out: ${outCount} Depleted, ${lowCount} Low`
            : `Low-Stock Restock Draft: ${lowCount} Ingredient(s) Below Threshold`;
    const summary =
      newlyDisabled.length > 0
        ? `Paused ${newlyDisabled.length} menu item(s) across the Telegram bot & dashboard due to depleted recipe stock. Restock draft ready (~EGP ${totalRestockCost}).`
        : newlyRestored.length > 0 && outCount === 0 && lowCount === 0
          ? `Restored ${newlyRestored.length} previously Auto-86'd dish(es) automatically after inventory restock.`
          : `${outCount} out-of-stock & ${lowCount} low-stock ingredient(s). Supplier restock drafts total ~EGP ${totalRestockCost}.`;

    const ins: AiInsight = {
      id: crypto.randomUUID(),
      insight_type: 'auto_86',
      severity,
      title,
      summary,
      payload: {
        trigger_source: triggerSource,
        newly_disabled_dishes: newlyDisabled,
        newly_restored_dishes: newlyRestored,
        currently_auto_86_dishes: currentlyAuto86,
        out_of_stock_count: outCount,
        low_stock_count: lowCount,
        total_restock_cost_egp: totalRestockCost,
        supplier_drafts: supplierDrafts,
      },
      status: 'active',
      created_at: now,
      actioned_at: null,
    };
    mockDb.ai_insights_log.unshift(ins);
    insightId = ins.id;
    notifyDemoTableEvent('ai_insights_log', 'INSERT', ins);
  } else if (outCount === 0 && lowCount === 0 && currentlyAuto86.length === 0) {
    for (const ins of mockDb.ai_insights_log) {
      if (ins.insight_type === 'auto_86' && ins.status === 'active') {
        ins.status = 'actioned';
        ins.actioned_at = now;
      }
    }
  }

  const shouldNotifyOwner = Boolean(
    ownerChatId &&
      (newlyDisabled.length > 0 ||
        newlyRestored.length > 0 ||
        ((outCount > 0 || lowCount > 0) && (forceNotify || !recentInsightExists))),
  );

  return {
    ok: true,
    checked_at: now,
    trigger_source: triggerSource,
    auto_86_enabled: auto86Enabled,
    owner_telegram_chat_id: ownerChatId,
    should_notify_owner: shouldNotifyOwner,
    owner_notified: shouldNotifyOwner,
    executed_via: 'demo_engine',
    newly_disabled_dishes: newlyDisabled,
    newly_restored_dishes: newlyRestored,
    currently_auto_86_dishes: currentlyAuto86,
    out_of_stock_count: outCount,
    low_stock_count: lowCount,
    low_or_out_items: flaggedItems,
    supplier_drafts: supplierDrafts,
    total_restock_cost_egp: totalRestockCost,
    insight_id: insightId,
  };
}

const demoSource: KhemDataSource = {
  getCurrentAdmin: (userId) =>
    simulate(
      () => {
        const found = mockDb.admin_users.find((a) => a.user_id === userId && a.is_active) ?? null;
        if (!found) return null;
        try {
          const savedName = typeof localStorage !== 'undefined' ? localStorage.getItem('khem.demoAdminName') : null;
          if (savedName?.trim()) found.full_name = savedName.trim();
        } catch {
          /* ignore */
        }
        return { ...found };
      },
      'Admin verification',
      { allowErrorSimulation: false },
    ),

  updateAdminDisplayName: (fullName) =>
    simulate(
      () => {
        const cleaned = fullName.trim();
        if (!cleaned) throw new ApiError('Display name cannot be empty.');
        const found = mockDb.admin_users[0];
        if (!found) throw new ApiError('Demo admin not found.');
        found.full_name = cleaned;
        try {
          if (typeof localStorage !== 'undefined') localStorage.setItem('khem.demoAdminName', cleaned);
        } catch {
          /* ignore */
        }
        return { ...found };
      },
      'Update admin display name',
      { allowErrorSimulation: false },
    ),

  getDashboardStats: () =>
    simulate(() => {
      const todayMs = new Date(startOfToday()).getTime();
      const yesterdayMs = new Date(startOfYesterday()).getTime();
      const todayOrders = mockDb.orders.filter((o) => new Date(o.created_at).getTime() >= todayMs);
      const yesterdayOrders = mockDb.orders.filter((o) => {
        const ms = new Date(o.created_at).getTime();
        return ms >= yesterdayMs && ms < todayMs;
      });
      const active = mockDb.orders.filter((o) => ACTIVE_ORDER_STATUSES.includes(o.status));
      return computeStats(
        todayOrders,
        yesterdayOrders,
        active.length,
        active.filter((o) => o.status === 'pending').length,
        demoInventoryStatus(),
        mockDb.menu_items,
      );
    }, 'Load dashboard stats'),

  listOrders: (params = {}) =>
    simulate(() => {
      const statuses = params.status ? (Array.isArray(params.status) ? params.status : [params.status]) : null;
      let rows = [...mockDb.orders]
        .filter((o) => (statuses ? statuses.includes(o.status) : true))
        .filter((o) => (params.since ? o.created_at >= params.since : true))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      if (params.limit) rows = rows.slice(0, params.limit);
      return rows.map((o) => demoOrderWithCustomer(o.id)!);
    }, 'Load orders'),

  getOrderDetails: (orderId) =>
    simulate(() => {
      const base = demoOrderWithCustomer(orderId);
      if (!base) throw new ApiError('Order not found', { code: 'NOT_FOUND' });
      const items = mockDb.order_items
        .filter((i) => i.order_id === orderId)
        .map((i) => {
          const m = mockDb.menu_items.find((x) => x.id === i.menu_item_id);
          return {
            ...i,
            menu_item: m
              ? { id: m.id, name: m.name, category: m.category, prep_time_minutes: m.prep_time_minutes }
              : null,
          };
        });
      return { ...base, items };
    }, 'Load order details'),

  listMenuItems: () =>
    simulate(
      () => [...mockDb.menu_items].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)),
      'Load menu items',
    ),

  toggleMenuItemAvailability: (id, isAvailable) =>
    simulate(() => {
      const item = mockDb.menu_items.find((m) => m.id === id);
      if (!item) throw new ApiError('Menu item not found');
      item.is_available = isAvailable;
      item.auto_86_disabled = false;
      item.auto_86_reason = null;
      item.auto_86_at = null;
      item.updated_at = new Date().toISOString();
      notifyDemoTableEvent('menu_items', 'UPDATE', item);
      return { ...item };
    }, 'Toggle menu item availability'),

  createMenuItem: (item) =>
    simulate(() => {
      const created: MenuItem = {
        id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: item.name,
        category: item.category,
        price: item.price,
        description: item.description ?? null,
        prep_time_minutes: item.prep_time_minutes ?? 15,
        is_available: item.is_available ?? true,
        image_url: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      mockDb.menu_items.push(created);
      notifyDemoTableEvent('menu_items', 'INSERT', created);
      return { ...created };
    }, 'Create menu item'),

  updateMenuItem: (id, updates) =>
    simulate(() => {
      const item = mockDb.menu_items.find((m) => m.id === id);
      if (!item) throw new ApiError('Menu item not found');
      Object.assign(item, updates, { updated_at: new Date().toISOString() });
      notifyDemoTableEvent('menu_items', 'UPDATE', item);
      return { ...item };
    }, 'Update menu item'),

  deleteMenuItem: (id) =>
    simulate(() => {
      const idx = mockDb.menu_items.findIndex((m) => m.id === id);
      if (idx >= 0) {
        const [removed] = mockDb.menu_items.splice(idx, 1);
        mockDb.recipes = mockDb.recipes.filter((r) => r.menu_item_id !== id);
        notifyDemoTableEvent('menu_items', 'DELETE', removed);
        notifyDemoTableEvent('recipes', 'DELETE', null);
      }
    }, 'Delete menu item'),

  listCustomers: () =>
    simulate(() => [...mockDb.customers].sort((a, b) => b.created_at.localeCompare(a.created_at)), 'Load customers'),

  listCustomersWithStats: () =>
    simulate(() => {
      return mockDb.customers.map((c) => {
        const custOrders = mockDb.orders.filter((o) => o.customer_id === c.id);
        const billableOrders = custOrders.filter((o) => o.status !== 'cancelled');
        const spend = billableOrders.reduce((sum, o) => sum + Number(o.total_amount), 0);
        const sorted = [...custOrders].sort((a, b) => b.created_at.localeCompare(a.created_at));
        return {
          ...c,
          name: c.full_name,
          delivery_address: c.default_address,
          orders_count: billableOrders.length,
          cancelled_orders_count: custOrders.length - billableOrders.length,
          total_spend: round2(spend),
          last_order_at: sorted[0]?.created_at ?? null,
        };
      });
    }, 'Load customers with stats'),

  getCustomerOrders: (customerId) =>
    simulate(
      () =>
        [...mockDb.orders]
          .filter((o) => o.customer_id === customerId)
          .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      'Load customer order history',
    ),

  listIngredients: () =>
    simulate(() => [...mockDb.ingredients].sort((a, b) => a.name.localeCompare(b.name)), 'Load ingredients'),

  createIngredient: (input) =>
    simulate(() => {
      const cleanName = input.name.trim();
      const cleanUnit = input.unit.trim();
      if (!cleanName) throw new ApiError('Ingredient name is required.');
      if (mockDb.ingredients.some((i) => i.name.toLowerCase() === cleanName.toLowerCase())) {
        throw new ApiError(`An ingredient named "${cleanName}" already exists.`);
      }
      const now = new Date().toISOString();
      const openingStock = Math.max(0, Number(input.current_stock) || 0);
      const minStock = Math.max(0, Number(input.minimum_stock) || 0);
      const created: Ingredient = {
        id: crypto.randomUUID(),
        name: cleanName,
        unit: cleanUnit,
        current_stock: openingStock,
        reorder_level: minStock,
        cost_per_unit: input.cost_per_unit ?? null,
        supplier: input.supplier ?? null,
        supplier_id: input.supplier_id ?? null,
        created_at: now,
        updated_at: now,
      };
      mockDb.ingredients.push(created);
      notifyDemoTableEvent('ingredients', 'INSERT', created);
      if (openingStock > 0) {
        const mv: InventoryMovement = {
          id: crypto.randomUUID(),
          ingredient_id: created.id,
          movement_type: 'purchase',
          quantity: openingStock,
          reference_order_id: null,
          note: `Opening stock for new ingredient (${cleanName})`,
          created_by: DEMO_ADMIN_USER_ID,
          created_at: now,
        };
        mockDb.inventory_movements.unshift(mv);
        notifyDemoTableEvent('inventory_movements', 'INSERT', mv);
      }
      return { ...created };
    }, 'Create ingredient'),

  getInventoryStatus: (filter) =>
    simulate(
      () => demoInventoryStatus().filter((s) => (filter?.length ? filter.includes(s.stock_status) : true)),
      'Load inventory status',
    ),

  listInventoryMovements: (limit = 100) =>
    simulate(
      () =>
        [...mockDb.inventory_movements]
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, limit)
          .map((m) => {
            const ord = m.reference_order_id ? mockDb.orders.find((o) => o.id === m.reference_order_id) : null;
            return {
              ...m,
              ingredient: ingredientRef(m.ingredient_id),
              order: ord ? { id: ord.id, order_number: ord.order_number, status: ord.status } : null,
            };
          }),
      'Load inventory movements',
    ),

  recordInventoryMovement: (params) =>
    simulate(() => {
      const ing = mockDb.ingredients.find((i) => i.id === params.ingredientId);
      if (!ing) throw new ApiError('Ingredient not found');
      const isDeduction = params.movementType === 'waste' || params.movementType === 'consumption';
      const rawQty = Math.abs(Number(params.quantity));
      const stockDelta = isDeduction ? -rawQty : (params.movementType === 'adjustment' && Number(params.quantity) < 0 ? -rawQty : rawQty);

      const mv: InventoryMovement = {
        id: `mv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        ingredient_id: params.ingredientId,
        movement_type: params.movementType,
        quantity: rawQty,
        reference_order_id: null,
        note: params.note ?? null,
        created_by: DEMO_ADMIN_USER_ID,
        created_at: new Date().toISOString(),
      };
      mockDb.inventory_movements.unshift(mv);
      ing.current_stock = Math.max(0, Math.round((Number(ing.current_stock) + stockDelta) * 100) / 100);
      ing.updated_at = new Date().toISOString();
      executeDemoStockGuardian('inventory_movement', false);
      return {
        ...mv,
        ingredient: { id: ing.id, name: ing.name, unit: ing.unit },
        order: null,
      };
    }, 'Record inventory movement'),

  listRecipes: (menuItemId) =>
    simulate(
      () =>
        mockDb.recipes
          .filter((r) => (menuItemId ? r.menu_item_id === menuItemId : true))
          .map((r) => ({ ...r, ingredient: ingredientRef(r.ingredient_id) })),
      'Load recipes',
    ),

  addRecipeIngredient: (params) =>
    simulate(() => {
      const rec = {
        id: `r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        menu_item_id: params.menuItemId,
        ingredient_id: params.ingredientId,
        quantity_required: params.quantityRequired,
        created_at: new Date().toISOString(),
      };
      mockDb.recipes.push(rec);
      notifyDemoTableEvent('recipes', 'INSERT', rec);
      return {
        ...rec,
        ingredient: ingredientRef(params.ingredientId),
      };
    }, 'Add recipe ingredient'),

  updateRecipeIngredient: (id, quantityRequired) =>
    simulate(() => {
      const rec = mockDb.recipes.find((r) => r.id === id);
      if (!rec) throw new ApiError('Recipe requirement not found');
      rec.quantity_required = quantityRequired;
      notifyDemoTableEvent('recipes', 'UPDATE', rec);
      return {
        ...rec,
        ingredient: ingredientRef(rec.ingredient_id),
      };
    }, 'Update recipe ingredient'),

  deleteRecipeIngredient: (id) =>
    simulate(() => {
      const idx = mockDb.recipes.findIndex((r) => r.id === id);
      if (idx >= 0) {
        const [removed] = mockDb.recipes.splice(idx, 1);
        notifyDemoTableEvent('recipes', 'DELETE', removed);
      }
    }, 'Delete recipe ingredient'),

  updateOrderStatus: (orderId, status) =>
    simulate(() => {
      const order = requireOrder(orderId);
      const old = { ...order };
      const now = new Date().toISOString();
      order.status = status;
      order.updated_at = now;
      if (status === 'confirmed') order.confirmed_at ??= now;
      if (status === 'preparing') order.prep_started_at ??= now;
      if (status === 'ready') order.prepared_at ??= now;
      if (status === 'out_for_delivery') {
        order.prepared_at ??= now;
        order.dispatched_at ??= now;
      }
      if (status === 'delivered') order.completed_at ??= now;
      notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order), old });
    }, 'Update order status'),

  notifyCustomerDispatch: (orderId, force = false) =>
    simulate(() => {
      const order = requireOrder(orderId);
      if (order.status !== 'out_for_delivery') {
        return { ok: true, notified: false, reason: 'not_out_for_delivery', order_id: order.id, order_number: order.order_number };
      }
      if (order.source === 'walk_in') {
        return { ok: true, notified: false, reason: 'walk_in_order', order_id: order.id, order_number: order.order_number };
      }
      if (order.dispatch_notified_at && !force) {
        return { ok: true, notified: false, reason: 'already_notified', order_id: order.id, order_number: order.order_number };
      }

      const cust = order.customer_id ? mockDb.customers.find((c) => c.id === order.customer_id) : null;
      const chatId = cust?.telegram_user_id || (cust?.telegram_id ? String(cust.telegram_id) : null);
      if (!chatId) {
        return { ok: true, notified: false, reason: 'no_telegram_chat', order_id: order.id, order_number: order.order_number };
      }

      const now = new Date().toISOString();
      const old = { ...order };
      order.dispatch_notified_at = now;
      order.updated_at = now;

      const customerName = cust?.full_name || 'Valued Customer';
      const msgText =
        `🛵 Your Order #${order.order_number} is Out for Delivery!\n` +
        `Hi ${customerName}, your order has left KHEM AI Restaurant with our rider and is on its way to ${order.delivery_address || 'your address'}.\n` +
        `طلبك رقم #${order.order_number} خرج مع المندوب وفي الطريق إليك! 🍽️`;

      let convo = mockDb.bot_conversations.find((c) => c.telegram_chat_id === chatId || c.customer_id === order.customer_id);
      if (!convo) {
        convo = {
          id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          customer_id: order.customer_id,
          telegram_chat_id: chatId,
          customer_name: customerName,
          status: 'bot_active',
          detected_intent: 'order_dispatch',
          order_id: order.id,
          last_message_preview: msgText.slice(0, 120),
          unread_count: 0,
          started_at: now,
          updated_at: now,
        };
        mockDb.bot_conversations.unshift(convo);
        notifyDemoTableEvent('bot_conversations', 'INSERT', convo);
      } else {
        convo.order_id = order.id;
        convo.last_message_preview = msgText.slice(0, 120);
        convo.updated_at = now;
        notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);
      }

      const botMsg: BotMessage = {
        id: `bmsg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        conversation_id: convo.id,
        sender: 'bot',
        body: msgText,
        metadata: { event: 'rider_dispatched', order_id: order.id },
        created_at: now,
      };
      mockDb.bot_messages.push(botMsg);
      notifyDemoTableEvent('bot_messages', 'INSERT', botMsg);
      notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order), old });

      return {
        ok: true,
        notified: true,
        reason: 'sent',
        order_id: order.id,
        order_number: order.order_number,
        telegram_chat_id: chatId,
        telegram_message_id: Math.floor(10000 + Math.random() * 89999),
      };
    }, 'Notify customer dispatch'),

  verifyOrderWithAi: (orderId, opts = {}) =>
    simulate(
      () => runDemoSemanticVerifier(orderId, opts.tryAutoConfirm !== false),
      'Run AI semantic order verification',
    ),

  runStockGuardian: (opts = {}) =>
    simulate(
      () => executeDemoStockGuardian(opts.triggerSource ?? 'dashboard_manual', Boolean(opts.forceNotify)),
      'Run Auto-86 stock guardian',
    ),

  confirmOrder: (orderId) =>
    simulate(() => {
      const order = requireOrder(orderId);
      if (order.status !== 'pending') {
        throw new ApiError(`Only pending orders can be confirmed (current: ${order.status}).`, { code: 'P0001' });
      }
      const old = { ...order };
      const now = new Date().toISOString();
      order.status = 'confirmed';
      order.confirmed_at = now;
      order.updated_at = now;
      notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order), old });
    }, 'Confirm order'),

  /** Mirrors the DB function: validates stock for every recipe line, then deducts atomically. */
  prepareOrder: (orderId) =>
    simulate(() => {
      const order = requireOrder(orderId);
      if (order.status !== 'confirmed') {
        throw new ApiError(`Only confirmed orders can be prepared (current: ${order.status}).`, { code: 'P0001' });
      }
      const needs = new Map<UUID, number>();
      for (const line of mockDb.order_items.filter((i) => i.order_id === orderId)) {
        for (const r of mockDb.recipes.filter((x) => x.menu_item_id === line.menu_item_id)) {
          needs.set(r.ingredient_id, (needs.get(r.ingredient_id) ?? 0) + r.quantity_required * line.quantity);
        }
      }
      const shortages = [...needs].filter(([id, qty]) => {
        const ing = mockDb.ingredients.find((i) => i.id === id);
        return !ing || ing.current_stock < qty;
      });
      if (shortages.length) {
        const names = shortages.map(([id]) => ingredientRef(id)?.name ?? id).join(', ');
        throw new ApiError(`Insufficient stock: ${names}`, { code: 'P0001', hint: 'Restock before preparing.' });
      }
      const now = new Date().toISOString();
      for (const [id, qty] of needs) {
        const ing = mockDb.ingredients.find((i) => i.id === id)!;
        ing.current_stock = round2(ing.current_stock - qty);
        ing.updated_at = now;
        mockDb.inventory_movements.push({
          id: crypto.randomUUID(),
          ingredient_id: id,
          movement_type: 'consumption',
          quantity: -round2(qty),
          reference_order_id: orderId,
          note: null,
          created_by: null,
          created_at: now,
        });
      }
      const old = { ...order };
      order.status = 'preparing';
      order.prep_started_at = now;
      order.stock_deducted_at = now;
      order.updated_at = now;
      executeDemoStockGuardian('order_prepared', false);
      notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order), old });
    }, 'Prepare order'),

  calculateOrderTotal: (orderId) =>
    simulate(() => {
      const order = requireOrder(orderId);
      const subtotal = mockDb.order_items
        .filter((i) => i.order_id === orderId)
        .reduce((s, i) => s + (i.is_complimentary ? 0 : i.unit_price * i.quantity), 0);
      const fee = order.source === 'walk_in' || order.is_complimentary ? 0 : Math.max(0, Number(order.delivery_fee || 0));
      const disc = Math.min(subtotal, Math.max(0, Number(order.discount_amount ?? 0)));
      const total = Math.max(0, round2(subtotal - disc + fee));
      order.subtotal = round2(subtotal);
      order.delivery_fee = fee;
      order.discount_amount = round2(disc);
      order.total_amount = total;
      return total;
    }, 'Calculate order total'),

  createCustomerOrder: (params) =>
    simulate(() => {
      let customerId = params.customerId ?? null;
      const now = new Date().toISOString();

      if (!customerId && (params.customerName || params.phone)) {
        const newCustomer: Customer = {
          id: crypto.randomUUID(),
          full_name: params.customerName?.trim() || 'Guest Customer',
          phone: params.phone?.trim() || null,
          default_address: params.deliveryAddress?.trim() || null,
          telegram_user_id: params.source === 'telegram' ? `tg_${Date.now()}` : null,
          telegram_username: null,
          created_at: now,
          updated_at: now,
        };
        mockDb.customers.push(newCustomer);
        customerId = newCustomer.id;
      }

      const effectiveFee =
        params.source === 'walk_in' || params.isComplimentary ? 0 : Math.max(0, Math.round(Number(params.deliveryFee ?? 0)));
      const nextOrderNumber = mockDb.orders.reduce((max, o) => Math.max(max, o.order_number), 1000) + 1;
      const newOrder: Order = {
        id: crypto.randomUUID(),
        order_number: nextOrderNumber,
        customer_id: customerId,
        status: 'pending',
        source: params.source ?? 'admin',
        subtotal: 0,
        delivery_fee: effectiveFee,
        discount_amount: Math.max(0, Number(params.discountAmount ?? 0)),
        is_complimentary: Boolean(params.isComplimentary ?? false),
        applied_offer_id: params.appliedOfferId ?? null,
        applied_offer_name: params.appliedOfferName ?? null,
        total_amount: effectiveFee,
        delivery_address: params.source === 'walk_in' ? null : (params.deliveryAddress ?? null),
        customer_notes: params.customerNotes ?? null,
        telegram_raw_message: params.telegramRawMessage ?? null,
        confirmed_at: null,
        prepared_at: null,
        completed_at: null,
        created_at: now,
        updated_at: now,
      };

      mockDb.orders.push(newOrder);
      notifyDemoOrderEvent({ eventType: 'INSERT', order: clone(newOrder) });
      return newOrder;
    }, 'Create customer order'),

  addOrderItem: (params) =>
    simulate(() => {
      const order = requireOrder(params.orderId);
      const menuItem = mockDb.menu_items.find((m) => m.id === params.menuItemId);
      if (!menuItem) throw new ApiError('Menu item not found', { code: 'NOT_FOUND' });

      const effectiveUnit = params.isComplimentary ? 0 : (params.unitPrice ?? menuItem.price);
      const lineTotal = round2(effectiveUnit * params.quantity);
      const newItem: OrderItem = {
        id: crypto.randomUUID(),
        order_id: params.orderId,
        menu_item_id: params.menuItemId,
        quantity: params.quantity,
        unit_price: effectiveUnit,
        line_total: lineTotal,
        is_complimentary: Boolean(params.isComplimentary),
        offer_label: params.isComplimentary ? (params.offerLabel ?? 'Complimentary Gift') : (params.offerLabel ?? null),
        notes: params.notes ?? null,
        created_at: new Date().toISOString(),
      };

      mockDb.order_items.push(newItem);

      // Recalculate totals
      const allLines = mockDb.order_items.filter((i) => i.order_id === params.orderId);
      const subtotal = round2(allLines.reduce((s, i) => s + (i.is_complimentary ? 0 : i.line_total), 0));
      const disc = Math.min(subtotal, Math.max(0, Number(order.discount_amount ?? 0)));
      order.subtotal = subtotal;
      order.total_amount = Math.max(0, round2(subtotal - disc + order.delivery_fee));
      order.updated_at = new Date().toISOString();

      notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order) });
      return newItem;
    }, 'Add order item'),

  updateOrderItem: (orderItemId, orderId, updates) =>
    simulate(() => {
      const order = requireOrder(orderId);
      const item = mockDb.order_items.find((i) => i.id === orderItemId && i.order_id === orderId);
      if (!item) throw new ApiError('Order item not found', { code: 'NOT_FOUND' });

      if (updates.quantity !== undefined) {
        item.quantity = Math.max(1, Math.round(updates.quantity));
        item.line_total = round2(item.unit_price * item.quantity);
      }
      if (updates.notes !== undefined) {
        item.notes = updates.notes;
      }

      const allLines = mockDb.order_items.filter((i) => i.order_id === orderId);
      const subtotal = round2(allLines.reduce((s, i) => s + i.line_total, 0));
      order.subtotal = subtotal;
      order.total_amount = round2(subtotal + order.delivery_fee);
      order.updated_at = new Date().toISOString();

      notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order) });
      return item;
    }, 'Update order item'),

  deleteOrderItem: (orderItemId, orderId) =>
    simulate(() => {
      const order = requireOrder(orderId);
      const idx = mockDb.order_items.findIndex((i) => i.id === orderItemId && i.order_id === orderId);
      if (idx >= 0) mockDb.order_items.splice(idx, 1);

      const allLines = mockDb.order_items.filter((i) => i.order_id === orderId);
      const subtotal = round2(allLines.reduce((s, i) => s + i.line_total, 0));
      order.subtotal = subtotal;
      order.total_amount = round2(subtotal + order.delivery_fee);
      order.updated_at = new Date().toISOString();

      notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order) });
    }, 'Remove order item'),

  updateOrderInfo: (orderId, updates) =>
    simulate(() => {
      const order = requireOrder(orderId);
      if (updates.delivery_address !== undefined) order.delivery_address = updates.delivery_address;
      if (updates.customer_notes !== undefined) order.customer_notes = updates.customer_notes;
      if (updates.extra_prep_minutes !== undefined) order.extra_prep_minutes = updates.extra_prep_minutes;
      if (updates.ai_confidence_score !== undefined) order.ai_confidence_score = updates.ai_confidence_score;
      if (updates.ai_verification_notes !== undefined) order.ai_verification_notes = updates.ai_verification_notes;
      if (updates.is_complimentary !== undefined) order.is_complimentary = updates.is_complimentary;
      if (updates.applied_offer_id !== undefined) order.applied_offer_id = updates.applied_offer_id;
      if (updates.applied_offer_name !== undefined) order.applied_offer_name = updates.applied_offer_name;
      if (updates.discount_amount !== undefined) {
        order.discount_amount = Math.min(order.subtotal, Math.max(0, round2(Number(updates.discount_amount) || 0)));
      }
      if (updates.delivery_fee !== undefined) {
        order.delivery_fee =
          order.source === 'walk_in' || order.is_complimentary
            ? 0
            : Math.max(0, Math.round(Number(updates.delivery_fee) || 0));
      }
      order.total_amount = Math.max(0, round2(order.subtotal - Number(order.discount_amount ?? 0) + order.delivery_fee));
      order.updated_at = new Date().toISOString();
      notifyDemoOrderEvent({ eventType: 'UPDATE', order: clone(order) });
      return order;
    }, 'Update order info'),

  listSpecialOffers: () =>
    simulate(
      () => [...mockDb.special_offers].sort((a, b) => b.created_at.localeCompare(a.created_at)),
      'Load special offers',
    ),

  createSpecialOffer: (input) =>
    simulate(() => {
      const now = new Date().toISOString();
      const created: SpecialOffer = {
        ...input,
        id: crypto.randomUUID(),
        usage_count: 0,
        created_at: now,
        updated_at: now,
      };
      mockDb.special_offers.unshift(created);
      notifyDemoTableEvent('special_offers', 'INSERT', created);
      return clone(created);
    }, 'Create special offer'),

  updateSpecialOffer: (id, updates) =>
    simulate(() => {
      const offer = mockDb.special_offers.find((o) => o.id === id);
      if (!offer) throw new ApiError('Special offer not found', { code: 'NOT_FOUND' });
      Object.assign(offer, updates, { updated_at: new Date().toISOString() });
      notifyDemoTableEvent('special_offers', 'UPDATE', offer);
      return clone(offer);
    }, 'Update special offer'),

  deleteSpecialOffer: (id) =>
    simulate(() => {
      const idx = mockDb.special_offers.findIndex((o) => o.id === id);
      if (idx >= 0) {
        const [removed] = mockDb.special_offers.splice(idx, 1);
        notifyDemoTableEvent('special_offers', 'DELETE', removed);
      }
    }, 'Delete special offer'),

  subscribeToOrders: (callback) => {
    demoRealtimeListeners.add(callback);
    return () => {
      demoRealtimeListeners.delete(callback);
    };
  },

  subscribeToTables: (tables, callback) => {
    const entry = { tables: new Set<RealtimeTableName>(tables), callback };
    demoTableListeners.add(entry);
    return () => {
      demoTableListeners.delete(entry);
    };
  },

  simulateIncomingOrder: async () => {
    const availableItems = mockDb.menu_items.filter((m) => m.is_available);
    const { customer, chosen, rawMsg, deliveryFee } = buildSimulatedTelegramOrder(availableItems);

    const order = await demoSource.createCustomerOrder({
      customerName: customer.name,
      phone: customer.phone,
      deliveryAddress: customer.address,
      deliveryFee,
      customerNotes: customer.notes,
      telegramRawMessage: rawMsg,
      source: 'telegram',
    });

    if (chosen.length > 0) {
      for (let i = 0; i < chosen.length; i++) {
        await demoSource.addOrderItem({
          orderId: order.id,
          menuItemId: chosen[i].item.id,
          quantity: chosen[i].qty,
          notes: i === 0 ? customer.notes : undefined,
        });
      }
      await demoSource.calculateOrderTotal(order.id);
    }

    // Automatically run AI Semantic Order Verification on every simulated Telegram order
    runDemoSemanticVerifier(order.id, true);

    return clone(requireOrder(order.id));
  },

  listOrdersWithItems: (params = {}) =>
    simulate(() => {
      const statuses = params.status ? (Array.isArray(params.status) ? params.status : [params.status]) : null;
      let rows = [...mockDb.orders]
        .filter((o) => (statuses ? statuses.includes(o.status) : true))
        .filter((o) => (params.since ? o.created_at >= params.since : true))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      if (params.limit) rows = rows.slice(0, params.limit);
      return rows.map((o) => {
        const base = demoOrderWithCustomer(o.id)!;
        const items = mockDb.order_items
          .filter((i) => i.order_id === o.id)
          .map((i) => {
            const m = mockDb.menu_items.find((x) => x.id === i.menu_item_id);
            return {
              ...i,
              menu_item: m
                ? { id: m.id, name: m.name, category: m.category, prep_time_minutes: m.prep_time_minutes }
                : null,
            };
          });
        return { ...base, items };
      });
    }, 'Load orders with items'),

  updateIngredientThreshold: (id, minimumStock, costPerUnit) =>
    simulate(() => {
      const ing = mockDb.ingredients.find((i) => i.id === id);
      if (!ing) throw new ApiError('Ingredient not found', { code: 'NOT_FOUND' });
      ing.reorder_level = minimumStock;
      if (costPerUnit !== undefined) ing.cost_per_unit = costPerUnit;
      ing.updated_at = new Date().toISOString();
      notifyDemoTableEvent('ingredients', 'UPDATE', ing);
      notifyDemoTableEvent('inventory_status', 'UPDATE', ing);
      return ing;
    }, 'Update ingredient threshold'),

  listSuppliers: () =>
    simulate(() => [...mockDb.suppliers].sort((a, b) => a.name.localeCompare(b.name)), 'Load suppliers'),

  createSupplier: (input) =>
    simulate(() => {
      const now = new Date().toISOString();
      const sup: Supplier = {
        id: crypto.randomUUID(),
        name: input.name,
        contact_name: input.contact_name ?? null,
        phone: input.phone ?? null,
        whatsapp: input.whatsapp ?? input.phone ?? null,
        email: input.email ?? null,
        category: input.category ?? null,
        lead_time_days: input.lead_time_days ?? 1,
        notes: input.notes ?? null,
        is_active: true,
        created_at: now,
        updated_at: now,
      };
      mockDb.suppliers.push(sup);
      notifyDemoTableEvent('suppliers', 'INSERT', sup);
      return sup;
    }, 'Create supplier'),

  updateSupplier: (id, updates) =>
    simulate(() => {
      const sup = mockDb.suppliers.find((s) => s.id === id);
      if (!sup) throw new ApiError('Supplier not found', { code: 'NOT_FOUND' });
      Object.assign(sup, updates, { updated_at: new Date().toISOString() });
      notifyDemoTableEvent('suppliers', 'UPDATE', sup);
      return sup;
    }, 'Update supplier'),

  listBotConversations: () =>
    simulate(
      () => [...mockDb.bot_conversations].sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
      'Load bot conversations',
    ),

  getBotMessages: (conversationId) =>
    simulate(
      () =>
        mockDb.bot_messages
          .filter((m) => m.conversation_id === conversationId)
          .sort((a, b) => a.created_at.localeCompare(b.created_at)),
      'Load conversation messages',
    ),

  getBotMessagesPage: (conversationId, opts = {}) =>
    simulate(() => {
      const limit = Math.max(1, Math.min(200, opts.limit ?? 40));
      const all = mockDb.bot_messages
        .filter((m) => m.conversation_id === conversationId)
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
      const filtered = opts.before ? all.filter((m) => m.created_at < opts.before!) : all;
      const start = Math.max(0, filtered.length - limit);
      const page = filtered.slice(start);
      return {
        messages: page.map((m) => ({ ...m })),
        hasMore: start > 0,
        totalCount: all.length,
      };
    }, 'Load conversation messages'),

  autoArchiveQuietConversations: (inactiveHours = 24) =>
    simulate(() => {
      const cutoff = Date.now() - Math.max(1, inactiveHours) * 3_600_000;
      const deliveredCutoff = Date.now() - 2 * 3_600_000;
      let archivedCount = 0;
      for (const c of mockDb.bot_conversations) {
        if (c.status !== 'bot_active') continue;
        if (c.telegram_chat_id.startsWith('owner:') || c.detected_intent === 'owner_executive') continue;
        const updatedMs = new Date(c.updated_at).getTime();
        const linkedOrder = c.order_id ? mockDb.orders.find((o) => o.id === c.order_id) : null;
        const orderDone =
          linkedOrder && (linkedOrder.status === 'delivered' || linkedOrder.status === 'cancelled');
        if (updatedMs < cutoff || (orderDone && updatedMs < deliveredCutoff)) {
          c.status = 'resolved';
          c.unread_count = 0;
          archivedCount += 1;
          notifyDemoTableEvent('bot_conversations', 'UPDATE', c);
        }
      }
      return { archivedCount };
    }, 'Auto-archive quiet conversations'),

  deleteBotConversation: (conversationId) =>
    simulate(() => {
      const idx = mockDb.bot_conversations.findIndex((c) => c.id === conversationId);
      if (idx === -1) return;
      const convo = mockDb.bot_conversations[idx];
      if (convo.telegram_chat_id.startsWith('owner:')) {
        throw new ApiError('Cannot delete Owner Executive channel — use Clear / New Session instead.');
      }
      mockDb.bot_conversations.splice(idx, 1);
      for (let i = mockDb.bot_messages.length - 1; i >= 0; i--) {
        if (mockDb.bot_messages[i].conversation_id === conversationId) {
          mockDb.bot_messages.splice(i, 1);
        }
      }
      notifyDemoTableEvent('bot_conversations', 'DELETE', convo);
    }, 'Delete bot conversation'),

  sendAdminBotReply: (conversationId, body) =>
    simulate(() => {
      const convo = mockDb.bot_conversations.find((c) => c.id === conversationId);
      if (!convo) throw new ApiError('Conversation not found', { code: 'NOT_FOUND' });
      const now = new Date().toISOString();
      const msg: BotMessage = {
        id: crypto.randomUUID(),
        conversation_id: conversationId,
        sender: 'admin',
        body,
        metadata: null,
        created_at: now,
      };
      mockDb.bot_messages.push(msg);
      convo.status = 'human_takeover';
      convo.last_message_preview = body.slice(0, 120);
      convo.unread_count = 0;
      convo.updated_at = now;
      notifyDemoTableEvent('bot_messages', 'INSERT', msg);
      notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);
      return msg;
    }, 'Send admin reply'),

  setConversationMode: (conversationId, status) =>
    simulate(() => {
      const convo = mockDb.bot_conversations.find((c) => c.id === conversationId);
      if (!convo) throw new ApiError('Conversation not found', { code: 'NOT_FOUND' });
      convo.status = status;
      convo.unread_count = 0;
      convo.updated_at = new Date().toISOString();
      notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);
      return convo;
    }, 'Update conversation mode'),

  markCustomerConversationRead: (conversationId) =>
    simulate(() => {
      const convo = mockDb.bot_conversations.find((c) => c.id === conversationId);
      if (convo) {
        convo.unread_count = 0;
        notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);
      }
    }, 'Mark customer conversation read'),

  sendAdminToCustomerMessage: ({
    conversationId,
    body = '',
    event = 'admin_reply',
    switchToTakeover = false,
    returnToAi = false,
  }) =>
    simulate(() => {
      const convo = mockDb.bot_conversations.find((c) => c.id === conversationId);
      if (!convo) throw new ApiError('Conversation not found', { code: 'NOT_FOUND' });
      const now = new Date().toISOString();
      const cleanBody = body.trim();

      if (event === 'takeover_started' || switchToTakeover) convo.status = 'human_takeover';
      else if (event === 'takeover_ended' || returnToAi) {
        convo.status = 'bot_active';
        if (convo.detected_intent === 'human_handoff') convo.detected_intent = 'resolved_by_human';
      }

      let msg: BotMessage | null = null;
      if (cleanBody) {
        msg = {
          id: crypto.randomUUID(),
          conversation_id: conversationId,
          sender: 'admin',
          body: cleanBody,
          metadata: { role: 'admin', event },
          created_at: now,
        };
      } else if (event === 'takeover_started' || event === 'takeover_ended') {
        msg = {
          id: crypto.randomUUID(),
          conversation_id: conversationId,
          sender: 'admin',
          body:
            event === 'takeover_started'
              ? 'Admin took over this customer chat (Customer AI paused).'
              : 'Admin handed this customer chat back to KHEM AI Assistant.',
          metadata: { role: 'system', event },
          created_at: now,
        };
      }

      if (msg) {
        mockDb.bot_messages.push(msg);
        notifyDemoTableEvent('bot_messages', 'INSERT', msg);
      }
      convo.unread_count = 0;
      convo.updated_at = now;
      if (cleanBody) convo.last_message_preview = `Admin: ${cleanBody}`.slice(0, 120);
      notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);
      return { message: msg, delivered: true };
    }, 'Send admin message to customer'),

  simulateCustomerMessage: ({
    conversationId,
    customerName = 'Layla Mostafa',
    body,
    intent = 'complaint_support',
    escalateNote,
    botReassurance,
  }) =>
    simulate(() => {
      const now = new Date().toISOString();
      let convo = conversationId
        ? mockDb.bot_conversations.find((c) => c.id === conversationId)
        : undefined;
      if (!convo) {
        convo = {
          id: `bc_demo_${Date.now()}`,
          customer_id: null,
          telegram_chat_id: String(7810000000 + Math.floor(Math.random() * 999999)),
          customer_name: customerName,
          status: escalateNote ? 'human_takeover' : 'bot_active',
          detected_intent: intent,
          order_id: null,
          last_message_preview: body.slice(0, 120),
          unread_count: 1,
          started_at: now,
          updated_at: now,
        };
        mockDb.bot_conversations.unshift(convo);
      } else {
        if (convo.status === 'resolved') convo.status = 'bot_active';
        if (escalateNote) convo.status = 'human_takeover';
        convo.detected_intent = intent;
        convo.last_message_preview = body.slice(0, 120);
        convo.unread_count = (convo.unread_count ?? 0) + 1;
        convo.updated_at = now;
      }

      const msg: BotMessage = {
        id: crypto.randomUUID(),
        conversation_id: convo.id,
        sender: 'customer',
        body,
        metadata: {
          role: 'customer',
          channel: 'customer_telegram_bot',
          telegram_chat_id: convo.telegram_chat_id,
          detected_intent: intent,
          is_human_takeover: !escalateNote && convo.status === 'human_takeover',
        },
        created_at: now,
      };
      mockDb.bot_messages.push(msg);
      notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);
      notifyDemoTableEvent('bot_messages', 'INSERT', msg);

      if (escalateNote) {
        const noteMsg: BotMessage = {
          id: crypto.randomUUID(),
          conversation_id: convo.id,
          sender: 'bot',
          body: escalateNote,
          metadata: {
            role: 'internal_note',
            hidden_from_customer: true,
            escalated_to_admin: true,
            takeover_requested: true,
            issue_category: 'human_request',
            urgency: 'high',
            paused_ai: true,
            telegram_chat_id: convo.telegram_chat_id,
            customer_name: convo.customer_name,
          },
          created_at: new Date(Date.now() + 200).toISOString(),
        };
        mockDb.bot_messages.push(noteMsg);
        notifyDemoTableEvent('bot_messages', 'INSERT', noteMsg);
      }

      if (botReassurance) {
        const botMsg: BotMessage = {
          id: crypto.randomUUID(),
          conversation_id: convo.id,
          sender: 'bot',
          body: botReassurance,
          metadata: { role: 'bot', channel: 'customer_telegram_bot' },
          created_at: new Date(Date.now() + 400).toISOString(),
        };
        mockDb.bot_messages.push(botMsg);
        notifyDemoTableEvent('bot_messages', 'INSERT', botMsg);
      }

      return { conversation: { ...convo }, message: { ...msg } };
    }, 'Simulate incoming customer chat'),

  getOwnerConversation: () =>
    simulate(() => {
      let convo = mockDb.bot_conversations.find(
        (c) => c.telegram_chat_id.startsWith('owner:') || c.detected_intent === 'owner_executive',
      );
      if (!convo) {
        const now = new Date().toISOString();
        convo = {
          id: `bc_owner_${Date.now()}`,
          customer_id: null,
          telegram_chat_id: 'owner:5196454450',
          customer_name: 'Restaurant Owner',
          status: 'bot_active',
          detected_intent: 'owner_executive',
          order_id: null,
          last_message_preview: 'Owner Executive AI channel ready',
          unread_count: 0,
          started_at: now,
          updated_at: now,
        };
        mockDb.bot_conversations.unshift(convo);
      }
      const messages = mockDb.bot_messages
        .filter((m) => m.conversation_id === convo!.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
      return { conversation: { ...convo }, messages: messages.map((m) => ({ ...m })) };
    }, 'Load Owner Executive conversation'),

  markOwnerConversationRead: (conversationId) =>
    simulate(() => {
      const convo = mockDb.bot_conversations.find((c) => c.id === conversationId);
      if (convo) {
        convo.unread_count = 0;
        notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);
      }
    }, 'Mark Owner conversation read'),

  resetOwnerSession: (mode) =>
    simulate(() => {
      const convo = mockDb.bot_conversations.find(
        (c) => c.telegram_chat_id.startsWith('owner:') || c.detected_intent === 'owner_executive',
      );
      if (!convo) return { clearedBefore: null, sessionEpoch: 1, deletedCount: 0 };
      const now = new Date().toISOString();
      const nextEpoch = (convo.session_epoch ?? 1) + 1;
      let deletedCount = 0;
      if (mode === 'hard') {
        for (let i = mockDb.bot_messages.length - 1; i >= 0; i--) {
          if (mockDb.bot_messages[i].conversation_id === convo.id) {
            mockDb.bot_messages.splice(i, 1);
            deletedCount += 1;
          }
        }
        convo.cleared_before = null;
        convo.last_message_preview = 'Chat cleared — fresh session ready';
      } else {
        convo.cleared_before = now;
        convo.last_message_preview = 'Started fresh Owner AI session';
      }
      convo.session_epoch = nextEpoch;
      convo.unread_count = 0;
      convo.updated_at = now;
      notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);
      return {
        clearedBefore: convo.cleared_before ?? null,
        sessionEpoch: nextEpoch,
        deletedCount,
      };
    }, 'Reset Owner Executive session'),

  sendAdminToOwnerMessage: ({
    conversationId,
    body = '',
    event = 'admin_reply',
    switchToTakeover = false,
    returnToAi = false,
  }) =>
    simulate(() => {
      const convo = mockDb.bot_conversations.find((c) => c.id === conversationId);
      if (!convo) throw new ApiError('Owner conversation not found', { code: 'NOT_FOUND' });
      const now = new Date().toISOString();
      const cleanBody = body.trim();

      if (event === 'takeover_started' || switchToTakeover) convo.status = 'human_takeover';
      else if (event === 'takeover_ended' || returnToAi) {
        convo.status = 'bot_active';
        if (convo.detected_intent === 'human_handoff') convo.detected_intent = 'resolved_by_human';
      }

      let msg: BotMessage | null = null;
      if (cleanBody) {
        msg = {
          id: crypto.randomUUID(),
          conversation_id: conversationId,
          sender: 'admin',
          body: cleanBody,
          metadata: { role: 'admin', event },
          created_at: now,
        };
      } else if (event === 'takeover_started' || event === 'takeover_ended') {
        msg = {
          id: crypto.randomUUID(),
          conversation_id: conversationId,
          sender: 'admin',
          body:
            event === 'takeover_started'
              ? 'Admin took over the chat (Executive AI paused).'
              : 'Admin handed control back to KHEM Executive AI.',
          metadata: { role: 'system', event },
          created_at: now,
        };
      }

      if (msg) {
        mockDb.bot_messages.push(msg);
        notifyDemoTableEvent('bot_messages', 'INSERT', msg);
      }
      convo.unread_count = 0;
      convo.updated_at = now;
      if (cleanBody) convo.last_message_preview = `Admin: ${cleanBody}`.slice(0, 120);
      notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);

      return { message: msg, delivered: true };
    }, 'Send admin message to Owner'),

  simulateOwnerMessage: (body, opts = {}) =>
    simulate(() => {
      let convo = mockDb.bot_conversations.find(
        (c) => c.telegram_chat_id.startsWith('owner:') || c.detected_intent === 'owner_executive',
      );
      const now = new Date().toISOString();
      if (!convo) {
        convo = {
          id: `bc_owner_${Date.now()}`,
          customer_id: null,
          telegram_chat_id: 'owner:5196454450',
          customer_name: 'Restaurant Owner',
          status: 'bot_active',
          detected_intent: 'owner_executive',
          order_id: null,
          last_message_preview: body.slice(0, 120),
          unread_count: 1,
          started_at: now,
          updated_at: now,
        };
        mockDb.bot_conversations.unshift(convo);
      }
      if (opts.requestTakeover) convo.status = 'human_takeover';
      convo.unread_count = (convo.unread_count ?? 0) + 1;
      convo.last_message_preview = body.slice(0, 120);
      convo.updated_at = now;

      const msg: BotMessage = {
        id: crypto.randomUUID(),
        conversation_id: convo.id,
        sender: 'customer',
        body,
        metadata: {
          role: 'owner',
          escalated_to_admin: Boolean(opts.requestTakeover || opts.urgent),
          urgent: Boolean(opts.urgent),
          takeover_requested: Boolean(opts.requestTakeover),
        },
        created_at: now,
      };
      mockDb.bot_messages.push(msg);
      notifyDemoTableEvent('bot_messages', 'INSERT', msg);
      notifyDemoTableEvent('bot_conversations', 'UPDATE', convo);
      return msg;
    }, 'Simulate Owner message'),

  getBotSettings: () => simulate(() => mockDb.bot_settings, 'Load bot settings'),

  updateBotSettings: (updates) =>
    simulate(() => {
      Object.assign(mockDb.bot_settings, updates, { updated_at: new Date().toISOString() });
      notifyDemoTableEvent('bot_settings', 'UPDATE', mockDb.bot_settings);
      return mockDb.bot_settings;
    }, 'Update bot settings'),

  listAiInsights: () =>
    simulate(
      () => [...mockDb.ai_insights_log].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50),
      'Load AI insights',
    ),

  createAiInsight: (input) =>
    simulate(() => {
      const insight: AiInsight = {
        id: crypto.randomUUID(),
        insight_type: input.insight_type,
        severity: input.severity ?? 'info',
        title: input.title,
        summary: input.summary,
        payload: input.payload ?? null,
        status: 'active',
        created_at: new Date().toISOString(),
        actioned_at: null,
      };
      mockDb.ai_insights_log.unshift(insight);
      notifyDemoTableEvent('ai_insights_log', 'INSERT', insight);
      return insight;
    }, 'Save AI insight'),

  updateAiInsightStatus: (id, status) =>
    simulate(() => {
      const insight = mockDb.ai_insights_log.find((i) => i.id === id);
      if (!insight) throw new ApiError('AI insight not found', { code: 'NOT_FOUND' });
      insight.status = status;
      insight.actioned_at = status === 'actioned' ? new Date().toISOString() : null;
      notifyDemoTableEvent('ai_insights_log', 'UPDATE', insight);
      return insight;
    }, 'Update AI insight status'),

  markAllAiInsightsRead: () =>
    simulate(() => {
      const nowIso = new Date().toISOString();
      let count = 0;
      for (const ins of mockDb.ai_insights_log) {
        if (ins.status === 'active') {
          ins.status = 'actioned';
          ins.actioned_at = nowIso;
          count += 1;
        }
      }
      if (count > 0) notifyDemoTableEvent('ai_insights_log', 'UPDATE', { count });
      return count;
    }, 'Mark all notifications read'),

  listShiftReports: () =>
    simulate(
      () => [...mockDb.shift_reports].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 60),
      'Load shift reports',
    ),

  createShiftReport: (input) =>
    simulate(() => {
      const report: ShiftReport = {
        ...input,
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      };
      mockDb.shift_reports.unshift(report);
      notifyDemoTableEvent('shift_reports', 'INSERT', report);
      return report;
    }, 'Create shift report'),

  deleteShiftReport: (id) =>
    simulate(() => {
      const idx = mockDb.shift_reports.findIndex((r) => r.id === id);
      if (idx >= 0) {
        const [removed] = mockDb.shift_reports.splice(idx, 1);
        notifyDemoTableEvent('shift_reports', 'DELETE', removed);
      }
    }, 'Delete shift report'),

  listOperatingExpenses: () =>
    simulate(
      () => [...mockDb.operating_expenses].sort((a, b) => b.created_at.localeCompare(a.created_at)),
      'Load operating expenses',
    ),

  createOperatingExpense: (input) =>
    simulate(() => {
      const now = new Date().toISOString();
      const created: OperatingExpense = {
        ...input,
        id: crypto.randomUUID(),
        created_at: now,
        updated_at: now,
      };
      mockDb.operating_expenses.unshift(created);
      notifyDemoTableEvent('operating_expenses', 'INSERT', created);
      return clone(created);
    }, 'Create operating expense'),

  updateOperatingExpense: (id, updates) =>
    simulate(() => {
      const exp = mockDb.operating_expenses.find((e) => e.id === id);
      if (!exp) throw new ApiError('Operating expense not found', { code: 'NOT_FOUND' });
      Object.assign(exp, updates, { updated_at: new Date().toISOString() });
      notifyDemoTableEvent('operating_expenses', 'UPDATE', exp);
      return clone(exp);
    }, 'Update operating expense'),

  deleteOperatingExpense: (id) =>
    simulate(() => {
      const idx = mockDb.operating_expenses.findIndex((e) => e.id === id);
      if (idx >= 0) {
        const [removed] = mockDb.operating_expenses.splice(idx, 1);
        notifyDemoTableEvent('operating_expenses', 'DELETE', removed);
      }
    }, 'Delete operating expense'),

  async checkConnection() {
    return { state: 'demo', latencyMs: null, checkedAt: new Date().toISOString(), message: 'Using local mock data' };
  },
};

/* ================================================================== */
/* Facade                                                              */
/* ================================================================== */

const src = (): KhemDataSource => (dataMode.get() === 'demo' ? demoSource : liveSource);

/** The one object the UI imports. Routes every call to the active source at call time. */
export const khemApi: KhemDataSource = {
  getCurrentAdmin: (...a) => src().getCurrentAdmin(...a),
  updateAdminDisplayName: (...a) => src().updateAdminDisplayName(...a),
  getDashboardStats: () => src().getDashboardStats(),
  listOrders: (...a) => src().listOrders(...a),
  listOrdersWithItems: (...a) => src().listOrdersWithItems(...a),
  getOrderDetails: (...a) => src().getOrderDetails(...a),
  listMenuItems: () => src().listMenuItems(),
  toggleMenuItemAvailability: (...a) => src().toggleMenuItemAvailability(...a),
  createMenuItem: (...a) => src().createMenuItem(...a),
  updateMenuItem: (...a) => src().updateMenuItem(...a),
  deleteMenuItem: (...a) => src().deleteMenuItem(...a),
  listCustomers: () => src().listCustomers(),
  listCustomersWithStats: () => src().listCustomersWithStats(),
  getCustomerOrders: (...a) => src().getCustomerOrders(...a),
  listIngredients: () => src().listIngredients(),
  createIngredient: (...a) => src().createIngredient(...a),
  getInventoryStatus: (...a) => src().getInventoryStatus(...a),
  listInventoryMovements: (...a) => src().listInventoryMovements(...a),
  recordInventoryMovement: (...a) => src().recordInventoryMovement(...a),
  listRecipes: (...a) => src().listRecipes(...a),
  addRecipeIngredient: (...a) => src().addRecipeIngredient(...a),
  updateRecipeIngredient: (...a) => src().updateRecipeIngredient(...a),
  deleteRecipeIngredient: (...a) => src().deleteRecipeIngredient(...a),
  updateOrderStatus: (...a) => src().updateOrderStatus(...a),
  notifyCustomerDispatch: (...a) => src().notifyCustomerDispatch(...a),
  verifyOrderWithAi: (...a) => src().verifyOrderWithAi(...a),
  runStockGuardian: (...a) => src().runStockGuardian(...a),
  confirmOrder: (...a) => src().confirmOrder(...a),
  prepareOrder: (...a) => src().prepareOrder(...a),
  calculateOrderTotal: (...a) => src().calculateOrderTotal(...a),
  createCustomerOrder: (...a) => src().createCustomerOrder(...a),
  addOrderItem: (...a) => src().addOrderItem(...a),
  updateOrderItem: (...a) => src().updateOrderItem(...a),
  deleteOrderItem: (...a) => src().deleteOrderItem(...a),
  updateOrderInfo: (...a) => src().updateOrderInfo(...a),
  listSpecialOffers: () => src().listSpecialOffers(),
  createSpecialOffer: (...a) => src().createSpecialOffer(...a),
  updateSpecialOffer: (...a) => src().updateSpecialOffer(...a),
  deleteSpecialOffer: (...a) => src().deleteSpecialOffer(...a),
  updateIngredientThreshold: (...a) => src().updateIngredientThreshold(...a),
  listSuppliers: () => src().listSuppliers(),
  createSupplier: (...a) => src().createSupplier(...a),
  updateSupplier: (...a) => src().updateSupplier(...a),
  listBotConversations: () => src().listBotConversations(),
  getBotMessages: (...a) => src().getBotMessages(...a),
  getBotMessagesPage: (...a) => src().getBotMessagesPage(...a),
  autoArchiveQuietConversations: (...a) => src().autoArchiveQuietConversations(...a),
  deleteBotConversation: (...a) => src().deleteBotConversation(...a),
  sendAdminBotReply: (...a) => src().sendAdminBotReply(...a),
  setConversationMode: (...a) => src().setConversationMode(...a),
  markCustomerConversationRead: (...a) => src().markCustomerConversationRead(...a),
  sendAdminToCustomerMessage: (...a) => src().sendAdminToCustomerMessage(...a),
  simulateCustomerMessage: (...a) => src().simulateCustomerMessage(...a),
  getOwnerConversation: () => src().getOwnerConversation(),
  markOwnerConversationRead: (...a) => src().markOwnerConversationRead(...a),
  resetOwnerSession: (...a) => src().resetOwnerSession(...a),
  sendAdminToOwnerMessage: (...a) => src().sendAdminToOwnerMessage(...a),
  simulateOwnerMessage: (...a) => src().simulateOwnerMessage(...a),
  getBotSettings: () => src().getBotSettings(),
  updateBotSettings: (...a) => src().updateBotSettings(...a),
  listAiInsights: () => src().listAiInsights(),
  createAiInsight: (...a) => src().createAiInsight(...a),
  updateAiInsightStatus: (...a) => src().updateAiInsightStatus(...a),
  markAllAiInsightsRead: () => src().markAllAiInsightsRead(),
  listShiftReports: () => src().listShiftReports(),
  createShiftReport: (...a) => src().createShiftReport(...a),
  deleteShiftReport: (...a) => src().deleteShiftReport(...a),
  listOperatingExpenses: () => src().listOperatingExpenses(),
  createOperatingExpense: (...a) => src().createOperatingExpense(...a),
  updateOperatingExpense: (...a) => src().updateOperatingExpense(...a),
  deleteOperatingExpense: (...a) => src().deleteOperatingExpense(...a),
  subscribeToOrders: (...a) => src().subscribeToOrders(...a),
  subscribeToTables: (...a) => src().subscribeToTables(...a),
  simulateIncomingOrder: () => src().simulateIncomingOrder(),
  checkConnection: () => src().checkConnection(),
};

export const getErrorMessage = (err: unknown): string => {
  if (err instanceof Error) {
    if (err.message.includes('inventory_movements_movement_type_check')) {
      return 'Database Check Constraint: The PostgreSQL table "inventory_movements" has a check constraint restricting movement types. Run: "ALTER TABLE inventory_movements DROP CONSTRAINT inventory_movements_movement_type_check;" in your Supabase SQL Editor.';
    }
    if (err.message.includes('inventory_movements_quantity_check')) {
      return 'Database Check Constraint: The PostgreSQL table "inventory_movements" has a check constraint requiring positive quantity. Run: "ALTER TABLE inventory_movements DROP CONSTRAINT inventory_movements_quantity_check;" in your Supabase SQL Editor.';
    }
    return err.message;
  }
  return typeof err === 'string' ? err : 'Something went wrong';
};
