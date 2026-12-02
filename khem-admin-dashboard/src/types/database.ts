/**
 * KHEM AI — Smart Restaurant OS
 * Database type contract for the Admin Dashboard.
 *
 * Mirrors the Supabase (PostgreSQL) schema owned by the Database Engineer.
 * If the schema changes, update this file (or replace it with the output of
 * `supabase gen types typescript`) — the service layer is the only consumer
 * that touches raw rows, so the blast radius stays small.
 *
 * Conventions:
 *  - `UUID`      → Postgres `uuid`
 *  - `Timestamp` → Postgres `timestamptz`, serialized as ISO-8601 strings
 *  - `numeric`   → JS `number` (PostgREST returns numerics as numbers)
 */

export type UUID = string;
export type Timestamp = string;

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type OrderSource = 'telegram' | 'admin' | 'phone' | 'walk_in';

export type MeasurementUnit = 'g' | 'kg' | 'ml' | 'l' | 'liters' | 'pcs' | 'pack' | 'box' | 'bottle' | (string & {});

export type MovementType = 'purchase' | 'consumption' | 'adjustment' | 'waste' | 'return';

export type AdminRole = 'owner' | 'manager' | 'staff';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type BotConversationStatus = 'bot_active' | 'human_takeover' | 'resolved';
export type BotMessageSender = 'customer' | 'bot' | 'admin';
export type UpsellMode = 'off' | 'balanced' | 'high_margin' | 'clear_surplus';
export type AiInsightType =
  | 'stock_forecast'
  | 'churn_alert'
  | 'order_discrepancy'
  | 'margin_tip'
  | 'invoice_scan'
  | 'copilot_note'
  | 'auto_86'
  | 'system_error'
  | 'action_proposal';
export type AiInsightSeverity = 'info' | 'warning' | 'critical' | 'opportunity';
export type AiInsightStatus = 'active' | 'actioned' | 'dismissed';

export type SpecialOfferType = 'free_item' | 'percent_discount' | 'fixed_discount' | 'free_delivery' | 'bogo';
export type OfferScheduleMode = 'manual' | 'today' | 'week' | 'custom' | 'always';
export type OfferTargetScope = 'entire_order' | 'categories' | 'dishes';

export interface SpecialOffer {
  id: UUID;
  name: string;
  description: string | null;
  offer_type: SpecialOfferType;
  discount_value: number;
  max_discount_amount?: number | null;
  menu_item_id: UUID | null;
  category: string | null;
  target_scope?: OfferTargetScope;
  target_menu_item_ids?: UUID[];
  target_categories?: string[];
  min_order_amount: number;
  max_uses?: number | null;
  applicable_channels?: OrderSource[];
  active_days?: number[];
  happy_hour_start?: string | null;
  happy_hour_end?: string | null;
  promo_code?: string | null;
  buy_quantity?: number;
  get_quantity?: number;
  reward_menu_item_id?: UUID | null;
  schedule_mode: OfferScheduleMode;
  starts_at: Timestamp | null;
  ends_at: Timestamp | null;
  is_active: boolean;
  auto_apply: boolean;
  usage_count: number;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type ProposedActionType =
  | 'confirm_order'
  | 'cancel_order'
  | 'apply_order_fixes_and_prep'
  | 'update_menu_price'
  | 'toggle_menu_availability'
  | 'restock_ingredient'
  | 'create_offer'
  | 'toggle_offer'
  | 'update_bot_settings';

export type OrderVerificationFixType =
  | 'add_item'
  | 'update_quantity'
  | 'update_item_note'
  | 'update_customer_notes'
  | 'update_address';

export interface OrderVerificationFix {
  fix_type: OrderVerificationFixType;
  label: string;
  menu_item_id?: UUID | null;
  item_name?: string | null;
  order_item_id?: UUID | null;
  quantity?: number | null;
  note?: string | null;
  address?: string | null;
}

export interface ProposedAction {
  type: ProposedActionType | string;
  order_id?: UUID;
  order_number?: number;
  customer_name?: string;
  items_summary?: string;
  is_complimentary?: boolean;
  total_amount?: number;
  confidence_score?: number;
  suggested_fixes?: OrderVerificationFix[];
  menu_item_id?: UUID;
  item_name?: string;
  old_price?: number;
  new_price?: number;
  delta_price?: number;
  is_available?: boolean;
  ingredient_id?: UUID;
  ingredient_name?: string;
  unit?: string;
  quantity?: number;
  current_stock?: number;
  offer_id?: UUID;
  offer_name?: string;
  offer_type?: SpecialOfferType;
  discount_value?: number;
  schedule_mode?: OfferScheduleMode;
  auto_apply?: boolean;
  is_active?: boolean;
  delivery_fee_default?: number;
  active_announcement?: string;
  opening_hours?: string;
  note?: string;
  [key: string]: unknown;
}

export interface AiVerificationNote {
  type: 'missing_item' | 'quantity_mismatch' | 'note_mismatch' | 'address_check' | 'verified';
  severity: 'info' | 'warning' | 'critical';
  message: string;
  suggested_fixes?: OrderVerificationFix[];
}

export const ORDER_STATUSES: readonly OrderStatus[] = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'cancelled',
] as const;

/** Statuses that represent an order still being worked on. */
export const ACTIVE_ORDER_STATUSES: readonly OrderStatus[] = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'out_for_delivery',
] as const;

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

/** `public.customers` — people who order (mostly via the Telegram agent). */
export interface Customer {
  id: UUID;
  telegram_id?: number | null;
  telegram_user_id: string | null;
  telegram_username: string | null;
  full_name: string;
  /** Alias for full_name */
  name?: string;
  phone: string | null;
  address?: string | null;
  default_address: string | null;
  /** Alias for default_address */
  delivery_address?: string | null;
  /** Optional customer preferences or notes */
  notes?: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** `public.menu_items` — sellable dishes & drinks. */
export interface MenuItem {
  id: UUID;
  name: string;
  description: string | null;
  category: string;
  price: number;
  image_url: string | null;
  is_available: boolean;
  auto_86_disabled?: boolean;
  auto_86_reason?: string | null;
  auto_86_at?: Timestamp | null;
  prep_time_minutes: number | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** `public.orders` — order header. Totals are maintained by DB functions. */
export interface Order {
  id: UUID;
  order_number: number;
  customer_id: UUID | null;
  status: OrderStatus;
  source: OrderSource;
  subtotal: number;
  delivery_fee: number;
  discount_amount?: number;
  total_amount: number;
  is_complimentary?: boolean;
  applied_offer_id?: UUID | null;
  applied_offer_name?: string | null;
  delivery_address: string | null;
  customer_notes: string | null;
  /** Exact raw message sent by the customer to the Telegram bot for order verification. */
  telegram_raw_message?: string | null;
  /** AI semantic verification confidence score (0–100) comparing raw message vs. parsed items. */
  ai_confidence_score?: number | null;
  /** Structured AI discrepancy findings for this order. */
  ai_verification_notes?: AiVerificationNote[] | null;
  confirmed_at: Timestamp | null;
  prep_started_at?: Timestamp | null;
  stock_deducted_at?: Timestamp | null;
  extra_prep_minutes?: number | null;
  prepared_at: Timestamp | null;
  dispatched_at?: Timestamp | null;
  dispatch_notified_at?: Timestamp | null;
  completed_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DispatchNotificationResult {
  ok: boolean;
  notified: boolean;
  reason: string;
  order_id?: UUID | null;
  order_number?: number | null;
  telegram_chat_id?: string | null;
  telegram_message_id?: number | null;
  message?: string;
}

/** `public.order_items` — order lines. `unit_price` is a price snapshot. */
export interface OrderItem {
  id: UUID;
  order_id: UUID;
  menu_item_id: UUID;
  quantity: number;
  unit_price: number;
  line_total: number;
  is_complimentary?: boolean;
  offer_label?: string | null;
  notes: string | null;
  created_at: Timestamp;
}

/** `public.ingredients` — raw stock items. */
export interface Ingredient {
  id: UUID;
  name: string;
  unit: MeasurementUnit;
  current_stock: number;
  reorder_level: number;
  cost_per_unit: number | null;
  supplier: string | null;
  supplier_id?: UUID | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** `public.recipes` — bill of materials: how much of an ingredient one menu item consumes. */
export interface Recipe {
  id: UUID;
  menu_item_id: UUID;
  ingredient_id: UUID;
  quantity_required: number;
  created_at: Timestamp;
}

/**
 * `public.inventory_movements` — append-only stock ledger.
 * `quantity` is signed: positive = stock in, negative = stock out.
 */
export interface InventoryMovement {
  id: UUID;
  ingredient_id: UUID;
  movement_type: MovementType;
  quantity: number;
  reference_order_id: UUID | null;
  note: string | null;
  created_by: UUID | null;
  created_at: Timestamp;
}

/** `public.admin_users` — allow-list of dashboard operators, keyed to `auth.users.id`. */
export interface AdminUser {
  id: UUID;
  user_id: UUID;
  email: string;
  full_name: string | null;
  role: AdminRole;
  is_active: boolean;
  created_at: Timestamp;
}

/** `public.suppliers` — ingredient vendors & lead times for smart restocking. */
export interface Supplier {
  id: UUID;
  name: string;
  contact_name: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  category: string | null;
  lead_time_days: number;
  notes: string | null;
  is_active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** `public.bot_conversations` — live Telegram AI chat threads & human takeover state. */
export interface BotConversation {
  id: UUID;
  customer_id: UUID | null;
  telegram_chat_id: string;
  customer_name: string;
  status: BotConversationStatus;
  detected_intent: string | null;
  order_id: UUID | null;
  last_message_preview: string | null;
  unread_count: number;
  cleared_before?: Timestamp | null;
  session_epoch?: number;
  started_at: Timestamp;
  updated_at: Timestamp;
}

/** `public.bot_messages` — individual chat turns inside a Telegram conversation. */
export interface BotMessage {
  id: UUID;
  conversation_id: UUID;
  sender: BotMessageSender;
  body: string;
  metadata: Record<string, unknown> | null;
  created_at: Timestamp;
}

export interface DailySalesGoalsConfig {
  default_goal: number;
  by_date: Record<string, number>;
}

/** `public.bot_settings` — live AI customer agent knowledge & guardrails. */
export interface BotSettings {
  id: UUID;
  opening_hours: string;
  delivery_zones: string;
  delivery_fee_default: number;
  active_announcement: string | null;
  auto_confirm_enabled: boolean;
  auto_confirm_threshold: number;
  auto_prep_enabled?: boolean;
  upsell_mode: UpsellMode;
  owner_telegram_chat_id?: string | null;
  auto_86_enabled?: boolean;
  guardrail_notes?: string | null;
  daily_sales_goals?: DailySalesGoalsConfig | null;
  updated_by: UUID | null;
  updated_at: Timestamp;
}

export interface StockGuardianDishEvent {
  menu_item_id: UUID;
  dish_name: string;
  category: string;
  reason: string;
  auto_86_at?: Timestamp | null;
}

export interface StockGuardianFlaggedItem {
  ingredient_id: UUID;
  ingredient_name: string;
  unit: MeasurementUnit | string;
  current_stock: number;
  minimum_stock: number;
  stock_status: 'out_of_stock' | 'low_stock';
  suggested_order_qty: number;
  cost_per_unit: number;
  estimated_cost_egp: number;
  supplier_name: string;
  supplier_phone: string;
  lead_time_days: number;
  affected_dishes: string[];
}

export interface StockGuardianSupplierDraft {
  supplier_name: string;
  supplier_phone: string;
  lead_time_days: number;
  total_estimated_cost_egp: number;
  items: Array<{
    ingredient_id: UUID;
    ingredient_name: string;
    unit: string;
    current_stock: number;
    minimum_stock: number;
    stock_status: 'out_of_stock' | 'low_stock';
    suggested_order_qty: number;
    estimated_cost_egp: number;
  }>;
  draft_message: string;
}

export interface StockGuardianReport {
  ok: boolean;
  checked_at: Timestamp;
  trigger_source: string;
  auto_86_enabled: boolean;
  owner_telegram_chat_id: string | null;
  should_notify_owner: boolean;
  owner_notified?: boolean;
  executed_via?: 'n8n_workflow' | 'supabase_rpc_fallback' | 'demo_engine';
  newly_disabled_dishes: StockGuardianDishEvent[];
  newly_restored_dishes: StockGuardianDishEvent[];
  currently_auto_86_dishes: StockGuardianDishEvent[];
  out_of_stock_count: number;
  low_stock_count: number;
  low_or_out_items: StockGuardianFlaggedItem[];
  supplier_drafts: StockGuardianSupplierDraft[];
  total_restock_cost_egp: number;
  insight_id: UUID | null;
}

/** `public.ai_insights_log` — forecasts, churn alerts, margin tips & invoice scans. */
export interface AiInsight {
  id: UUID;
  insight_type: AiInsightType;
  severity: AiInsightSeverity;
  title: string;
  summary: string;
  payload: Record<string, unknown> | null;
  status: AiInsightStatus;
  created_at: Timestamp;
  actioned_at: Timestamp | null;
}

export type OperatingExpenseCategory =
  | 'rent'
  | 'staff'
  | 'utilities'
  | 'packaging'
  | 'marketing'
  | 'maintenance'
  | 'other';

export type OperatingExpenseCadence = 'daily' | 'weekly' | 'monthly' | 'one_time';

/** `public.operating_expenses` — recurring & one-time restaurant overhead for P&L. */
export interface OperatingExpense {
  id: UUID;
  name: string;
  category: OperatingExpenseCategory;
  amount: number;
  cadence: OperatingExpenseCadence;
  expense_date: string | null;
  is_active: boolean;
  notes: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** `public.shift_reports` — end-of-day shift handover & closing snapshots. */
export interface ShiftReport {
  id: UUID;
  shift_date: string;
  shift_label?: string | null;
  closed_by: UUID | null;
  closed_by_name: string | null;
  total_orders: number;
  delivered_orders: number;
  cancelled_orders: number;
  gross_sales?: number;
  total_discounts?: number;
  complimentary_cost?: number;
  delivery_fees_collected?: number;
  total_revenue: number;
  total_food_cost: number;
  total_waste_cost: number;
  operating_expenses_allocated?: number;
  net_profit?: number;
  expected_revenue?: number;
  cash_collected?: number | null;
  card_collected?: number | null;
  cash_variance?: number | null;
  channel_breakdown?: Record<string, { orders: number; revenue: number }> | null;
  top_dishes: Array<{ name: string; quantity: number; revenue: number }> | null;
  low_stock_snapshot: Array<{ name: string; current_stock: number; minimum_stock: number; unit: string }> | null;
  notes: string | null;
  created_at: Timestamp;
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

/** `public.inventory_status` (VIEW) — ingredients enriched with a computed stock status. */
export interface InventoryStatus {
  ingredient_id: UUID;
  name: string;
  unit: MeasurementUnit;
  current_stock: number;
  reorder_level: number;
  /** Alias for reorder_level if schema uses minimum_stock */
  minimum_stock?: number;
  stock_status: StockStatus;
  last_movement_at: Timestamp | null;
}

/* ------------------------------------------------------------------ */
/* Joined / composed shapes used by the UI                              */
/* ------------------------------------------------------------------ */

export type CustomerSummary = Pick<Customer, 'id' | 'full_name' | 'phone'>;

export interface OrderWithCustomer extends Order {
  customer: CustomerSummary | null;
}

export interface OrderItemWithMenuItem extends OrderItem {
  menu_item: Pick<MenuItem, 'id' | 'name' | 'category' | 'prep_time_minutes'> | null;
}

export interface OrderDetails extends OrderWithCustomer {
  items: OrderItemWithMenuItem[];
}

export interface RecipeWithIngredient extends Recipe {
  ingredient: Pick<Ingredient, 'id' | 'name' | 'unit' | 'current_stock'> | null;
}

export interface CustomerWithStats extends Customer {
  name: string;
  delivery_address: string | null;
  orders_count: number;
  cancelled_orders_count?: number;
  total_spend: number;
  last_order_at: Timestamp | null;
}

export interface MenuItemWithRecipeCount extends MenuItem {
  recipes_count?: number;
  can_prepare_servings?: number;
}

export interface InventoryMovementWithIngredient extends InventoryMovement {
  ingredient: Pick<Ingredient, 'id' | 'name' | 'unit'> | null;
  order?: Pick<Order, 'id' | 'order_number' | 'status'> | null;
}

export interface RecordMovementParams {
  ingredientId: UUID;
  movementType: MovementType;
  quantity: number;
  note?: string | null;
}

/* ------------------------------------------------------------------ */
/* supabase-js `Database` generic                                       */
/* ------------------------------------------------------------------ */

/**
 * Interfaces are not assignable to `Record<string, unknown>` (which supabase-js
 * requires for rows), so we flatten them into anonymous object types.
 */
type Flat<T> = { [K in keyof T]: T[K] };

/** Insert payload: `Optional` keys have DB defaults. */
type InsertOf<T, Optional extends keyof T> = Flat<Omit<T, Optional> & Partial<Pick<T, Optional>>>;

type Rel<Name extends string, Col extends string, Ref extends string> = {
  foreignKeyName: Name;
  columns: [Col];
  isOneToOne: false;
  referencedRelation: Ref;
  referencedColumns: ['id'];
};

type TableDef<Row, Insert, Relationships extends unknown[] = []> = {
  Row: Flat<Row>;
  Insert: Insert;
  Update: Partial<Insert>;
  Relationships: Relationships;
};

type Defaults = 'id' | 'created_at';
type DefaultsWithUpdate = Defaults | 'updated_at';

export type Database = {
  public: {
    Tables: {
      customers: TableDef<
        Customer,
        InsertOf<Customer, DefaultsWithUpdate | 'telegram_user_id' | 'telegram_username' | 'phone' | 'default_address'>
      >;
      menu_items: TableDef<
        MenuItem,
        InsertOf<MenuItem, DefaultsWithUpdate | 'description' | 'image_url' | 'is_available' | 'prep_time_minutes'>
      >;
      orders: TableDef<
        Order,
        InsertOf<
          Order,
          | DefaultsWithUpdate
          | 'order_number'
          | 'status'
          | 'source'
          | 'subtotal'
          | 'delivery_fee'
          | 'total_amount'
          | 'delivery_address'
          | 'customer_notes'
          | 'confirmed_at'
          | 'prep_started_at'
          | 'stock_deducted_at'
          | 'extra_prep_minutes'
          | 'prepared_at'
          | 'completed_at'
        >,
        [Rel<'orders_customer_id_fkey', 'customer_id', 'customers'>]
      >;
      order_items: TableDef<
        OrderItem,
        InsertOf<OrderItem, Defaults | 'line_total' | 'notes'>,
        [
          Rel<'order_items_order_id_fkey', 'order_id', 'orders'>,
          Rel<'order_items_menu_item_id_fkey', 'menu_item_id', 'menu_items'>,
        ]
      >;
      ingredients: TableDef<
        Ingredient,
        InsertOf<Ingredient, DefaultsWithUpdate | 'current_stock' | 'reorder_level' | 'cost_per_unit' | 'supplier'>
      >;
      recipes: TableDef<
        Recipe,
        InsertOf<Recipe, Defaults>,
        [
          Rel<'recipes_menu_item_id_fkey', 'menu_item_id', 'menu_items'>,
          Rel<'recipes_ingredient_id_fkey', 'ingredient_id', 'ingredients'>,
        ]
      >;
      inventory_movements: TableDef<
        InventoryMovement,
        InsertOf<InventoryMovement, Defaults | 'reference_order_id' | 'note' | 'created_by'>,
        [
          Rel<'inventory_movements_ingredient_id_fkey', 'ingredient_id', 'ingredients'>,
          Rel<'inventory_movements_reference_order_id_fkey', 'reference_order_id', 'orders'>,
        ]
      >;
      admin_users: TableDef<AdminUser, InsertOf<AdminUser, Defaults | 'full_name' | 'role' | 'is_active'>>;
      suppliers: TableDef<
        Supplier,
        InsertOf<Supplier, DefaultsWithUpdate | 'contact_name' | 'phone' | 'whatsapp' | 'email' | 'category' | 'lead_time_days' | 'notes' | 'is_active'>
      >;
      bot_conversations: TableDef<
        BotConversation,
        InsertOf<BotConversation, 'id' | 'started_at' | 'updated_at' | 'customer_id' | 'status' | 'detected_intent' | 'order_id' | 'last_message_preview' | 'unread_count'>
      >;
      bot_messages: TableDef<
        BotMessage,
        InsertOf<BotMessage, Defaults | 'metadata'>
      >;
      bot_settings: TableDef<
        BotSettings,
        InsertOf<BotSettings, 'id' | 'updated_at' | 'active_announcement' | 'auto_confirm_enabled' | 'auto_confirm_threshold' | 'upsell_mode' | 'updated_by'>
      >;
      ai_insights_log: TableDef<
        AiInsight,
        InsertOf<AiInsight, Defaults | 'severity' | 'payload' | 'status' | 'actioned_at'>
      >;
      shift_reports: TableDef<
        ShiftReport,
        InsertOf<ShiftReport, Defaults | 'shift_date' | 'closed_by' | 'closed_by_name' | 'top_dishes' | 'low_stock_snapshot' | 'notes'>
      >;
      operating_expenses: TableDef<
        OperatingExpense,
        InsertOf<OperatingExpense, DefaultsWithUpdate | 'category' | 'cadence' | 'expense_date' | 'is_active' | 'notes'>
      >;
      special_offers: TableDef<
        SpecialOffer,
        InsertOf<
          SpecialOffer,
          DefaultsWithUpdate | 'description' | 'discount_value' | 'menu_item_id' | 'category' | 'min_order_amount' | 'schedule_mode' | 'starts_at' | 'ends_at' | 'is_active' | 'auto_apply' | 'usage_count'
        >
      >;
    };
    Views: {
      inventory_status: {
        Row: Flat<InventoryStatus>;
        Relationships: [];
      };
    };
    Functions: {
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      update_order_status: { Args: { p_order_id: UUID; p_status: OrderStatus }; Returns: undefined };
      confirm_order: { Args: { p_order_id: UUID }; Returns: undefined };
      prepare_order: { Args: { p_order_id: UUID }; Returns: undefined };
      calculate_order_total: { Args: { p_order_id: UUID }; Returns: number };
      create_customer_order: {
        Args: {
          p_customer_id?: UUID | null;
          p_customer_name?: string | null;
          p_phone?: string | null;
          p_delivery_address?: string | null;
          p_delivery_fee?: number;
          p_customer_notes?: string | null;
          p_source?: OrderSource;
          p_idempotency_key?: string;
        };
        Returns: UUID | Order;
      };
      add_order_item: {
        Args: {
          p_order_id: UUID;
          p_menu_item_id: UUID;
          p_quantity: number;
          p_notes?: string | null;
        };
        Returns: UUID | OrderItem | undefined;
      };
    };
    Enums: {
      order_status: OrderStatus;
      order_source: OrderSource;
      measurement_unit: MeasurementUnit;
      movement_type: MovementType;
      admin_role: AdminRole;
      stock_status: StockStatus;
    };
    CompositeTypes: { [_ in never]: never };
  };
};

export type RealtimeOrderAction = 'INSERT' | 'UPDATE' | 'DELETE';

export interface OrderRealtimeEvent {
  eventType: RealtimeOrderAction;
  order: Order;
  old?: Partial<Order>;
}

export interface CreateCustomerOrderParams {
  customerId?: UUID | null;
  customerName?: string;
  phone?: string;
  deliveryAddress?: string;
  deliveryFee?: number;
  discountAmount?: number;
  isComplimentary?: boolean;
  appliedOfferId?: UUID | null;
  appliedOfferName?: string | null;
  customerNotes?: string;
  telegramRawMessage?: string | null;
  source?: OrderSource;
  idempotencyKey?: string;
}

export interface AddOrderItemParams {
  orderId: UUID;
  menuItemId: UUID;
  quantity: number;
  notes?: string | null;
  isComplimentary?: boolean;
  unitPrice?: number;
  offerLabel?: string | null;
}

export type TableName = keyof Database['public']['Tables'];
export type TableRow<T extends TableName> = Database['public']['Tables'][T]['Row'];
export type TableInsert<T extends TableName> = Database['public']['Tables'][T]['Insert'];
export type TableUpdate<T extends TableName> = Database['public']['Tables'][T]['Update'];
