/**
 * KHEM AI — 35-Day Realistic Restaurant Historical Data Engine (Demo Mode)
 *
 * Deterministic seeded generator that produces ~210 realistic orders over the past
 * 35 days with authentic restaurant patterns:
 *   • Lunch rush (13:00–15:30) & Dinner rush (19:00–23:30)
 *   • Cairo weekend surge on Thursday (+40%) & Friday (+55%)
 *   • 25 customers across RFM cohorts (Loyal VIPs, At-Risk VIPs silent 16–24d, Regulars, New)
 *   • 14 dishes with complete BOM recipes & real EGP unit costs producing genuine
 *     Stars, Plowhorses, Puzzles & Dogs for the Menu Engineering Matrix
 *   • 35-day inventory_movements ledger (weekly restocks, order deductions & spoilage)
 *   • Suppliers, Telegram Bot Conversations, Bot Settings, AI Insights & Shift Reports
 */
import type {
  AdminUser,
  AiInsight,
  AiVerificationNote,
  BotConversation,
  BotMessage,
  BotSettings,
  Customer,
  Ingredient,
  InventoryMovement,
  MenuItem,
  OperatingExpense,
  Order,
  OrderItem,
  OrderSource,
  OrderStatus,
  Recipe,
  ShiftReport,
  SpecialOffer,
  Supplier,
} from '../types/database';

export interface MockDb {
  customers: Customer[];
  menu_items: MenuItem[];
  orders: Order[];
  order_items: OrderItem[];
  ingredients: Ingredient[];
  recipes: Recipe[];
  inventory_movements: InventoryMovement[];
  admin_users: AdminUser[];
  suppliers: Supplier[];
  bot_conversations: BotConversation[];
  bot_messages: BotMessage[];
  bot_settings: BotSettings;
  ai_insights_log: AiInsight[];
  shift_reports: ShiftReport[];
  special_offers: SpecialOffer[];
  operating_expenses: OperatingExpense[];
}

/** Deterministic, valid-looking UUIDs: uid('a', 3) → 0000000a-0000-4000-8000-000000000003 */
const uid = (prefix: string, n: number) =>
  `${prefix.padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const DEMO_ADMIN_USER_ID = uid('ad', 1);

/** Fast deterministic PRNG (Mulberry32) so Demo Mode analytics are rich and reproducible. */
function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createMockDb(now: number = Date.now()): MockDb {
  const rng = createRng(20261121);
  const randInt = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];
  const round2 = (n: number) => Math.round(n * 100) / 100;

  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const created = ago(60 * 24 * 45);

  /* ---------------- Admins ---------------- */
  const admin_users: AdminUser[] = [
    {
      id: uid('a', 1),
      user_id: DEMO_ADMIN_USER_ID,
      email: 'admin@khem.ai',
      full_name: 'Mohamed El-Mohamady',
      role: 'owner',
      is_active: true,
      created_at: created,
    },
  ];

  /* ---------------- Suppliers ---------------- */
  const supplierSeed: Array<[string, string, string, string, string, number, string]> = [
    ['El-Masry Butchery', 'Hossam El-Masry', '+20 100 441 8820', 'orders@elmasrymeat.eg', 'Meat & Grills', 1, 'Daily morning cold-chain delivery before 10 AM'],
    ['Cairo Poultry', 'Tarek Mansour', '+20 111 720 3315', 'supply@cairopoultry.eg', 'Poultry', 1, 'Fresh marinated cuts, min order 15 kg'],
    ['Cairo Artisan Bakery', 'Samir Badr', '+20 122 505 9102', 'bakery@cairoartisan.eg', 'Bakery & Breads', 1, 'Baked fresh twice daily (6 AM & 4 PM)'],
    ['Obour Fresh Produce', 'Mahmoud Reda', '+20 109 883 1144', 'produce@obourfarms.eg', 'Vegetables & Herbs', 1, 'Direct farm-gate seasonal vegetables & mint'],
    ['Delta Dairy & Beverages', 'Nadia Fouad', '+20 106 312 7780', 'b2b@deltadairy.eg', 'Dairy & Coffee', 2, 'Specialty beans, cheese slices & fresh milk'],
  ];
  const suppliers: Supplier[] = supplierSeed.map(([name, contact_name, phone, email, category, lead_time_days, notes], i) => ({
    id: uid('sup', i + 1),
    name,
    contact_name,
    phone,
    whatsapp: phone,
    email,
    category,
    lead_time_days,
    notes,
    is_active: true,
    created_at: created,
    updated_at: ago(60 * 24 * 2),
  }));
  const SUP = (n: number) => suppliers[n - 1];

  /* ---------------- 25 Customers Across Natural RFM Cohorts ---------------- */
  // Cohorts:
  //   0..5   -> Loyal VIPs (frequent orders all month, active within last 4 days)
  //   6..10  -> At-Risk VIPs (ordered 4–7 times earlier in days 17–34, silent last 16+ days!)
  //   11..18 -> Regulars (steady 1–2 orders/week)
  //   19..24 -> New / Occasional customers
  const customerSeed: Array<[string, string, string, string]> = [
    // Loyal VIPs (1..6)
    ['Ahmed Hassan', '+20 100 123 4567', 'ahmed_h', '12 Tahrir St, Downtown, Cairo'],
    ['Mariam Adel', '+20 111 222 3344', 'mariam.adel', '7 Road 9, Maadi, Cairo'],
    ['Omar Khaled', '+20 122 987 6543', 'omark', '45 Abbas El-Akkad, Nasr City'],
    ['Nour El-Din', '+20 109 555 0101', 'nour_eldin', '3 El-Thawra St, Heliopolis'],
    ['Salma Youssef', '+20 128 444 7788', 'salmay', '18 Gameat El-Dewal, Mohandessin'],
    ['Youssef Tarek', '+20 101 777 2233', 'ytarek', 'Building 22, Sheikh Zayed'],
    // At-Risk VIPs (7..11 — high historic spend, silent >16 days!)
    ['Hana Mostafa', '+20 115 333 9090', 'hana_m', '9 Mourad St, Giza'],
    ['Karim Fathy', '+20 127 666 1212', 'karimf', '60 Makram Ebeid, Nasr City'],
    ['Farah Ashraf', '+20 120 745 8899', 'farah_a', '14 Degla Square, Maadi, Cairo'],
    ['Ziad Mansour', '+20 122 334 5566', 'ziadm', '30 El-Thawra St, Heliopolis'],
    ['Laila Ibrahim', '+20 100 918 4421', 'laila_ib', '21 Brazil St, Zamalek, Cairo'],
    // Regulars (12..19)
    ['Tarek Nabil', '+20 109 612 4433', 'tarekn', '22 Makram Ebeid, Nasr City'],
    ['Dina Samir', '+20 114 290 5541', 'dina_s', '5 Hassan Sabry St, Zamalek'],
    ['Mostafa Ezzat', '+20 102 448 7732', 'mezzat', 'Compound Palm Hills, 6th October'],
    ['Rana Wagdy', '+20 111 875 2190', 'ranaw', '11 Merghany St, Heliopolis'],
    ['Sherif Adel', '+20 128 192 6640', 'sherif_a', '42 Syria St, Mohandessin'],
    ['Yara Magdy', '+20 106 534 1188', 'yaram', 'Road 233, Degla, Maadi'],
    ['Seif El-Gamal', '+20 101 667 9901', 'seifg', 'Swan Lake, 5th Settlement, New Cairo'],
    ['Nadine Hatem', '+20 115 802 3347', 'nadine_h', '88 Shooting Club St, Dokki'],
    // New / Occasional (20..25)
    ['Khaled Shawky', '+20 120 412 8855', 'kshawky', '15 Korba Square, Heliopolis'],
    ['Malak Amr', '+20 100 556 7711', 'malak_amr', 'Bldg 9, Rehab City, New Cairo'],
    ['Bassem Raouf', '+20 112 904 2288', 'bassem_r', '104 Nile Corniche, Maadi'],
    ['Aya Mohamed', '+20 127 339 4410', 'aya_mo', '27 Lebanon St, Mohandessin'],
    ['Adham Lotfy', '+20 109 771 6623', 'adhaml', 'Beverly Hills, Sheikh Zayed'],
    ['Jana Sherif', '+20 114 662 1095', 'jana_s', '19 Gezira St, Zamalek'],
  ];

  const customers: Customer[] = customerSeed.map(([full_name, phone, username, address], i) => ({
    id: uid('c', i + 1),
    telegram_id: 5_100_000_000 + i * 7919,
    telegram_user_id: String(5_100_000_000 + i * 7919),
    telegram_username: username,
    full_name,
    phone,
    address,
    default_address: address,
    created_at: ago(60 * 24 * (42 - Math.min(i, 36))),
    updated_at: ago(60 * 24 * Math.max(1, 20 - i)),
  }));

  /* ---------------- 18 Raw Ingredients (With Real EGP Cost & Supplier Links) ---------------- */
  const ingSeed: Array<[string, Ingredient['unit'], number, number, number, number]> = [
    ['Beef Patty', 'pcs', 28, 20, 38.0, 1],
    ['Burger Bun', 'pcs', 64, 25, 7.5, 3],
    ['Cheddar Cheese Slice', 'pcs', 26, 30, 6.5, 5],       // Low stock!
    ['Potato', 'kg', 24, 15, 22.0, 4],
    ['Coffee Beans', 'kg', 9.5, 3, 480.0, 5],
    ['Milk', 'l', 58, 12, 34.0, 5],
    ['Chicken Breast', 'kg', 22, 8, 195.0, 2],
    ['Chicken Thighs', 'kg', 16, 6, 145.0, 2],
    ['Minced Beef', 'kg', 4.2, 6, 380.0, 1],              // Low stock!
    ['Baladi Bread', 'pcs', 110, 40, 2.5, 3],
    ['Red Onions', 'kg', 15, 5, 18.0, 4],
    ['Fresh Tomato', 'kg', 11, 4, 16.0, 4],
    ['Iceberg Lettuce', 'kg', 7.5, 3, 35.0, 4],
    ['Tortilla Wrap', 'pcs', 48, 18, 8.0, 3],
    ['Chocolate Syrup', 'l', 5.2, 2, 160.0, 5],
    ['Fresh Mint & Lemon', 'kg', 3.4, 5, 40.0, 4],        // Low stock!
    ['Mozzarella Cheese', 'kg', 9.0, 3, 260.0, 5],
    ['Fresh Mango', 'kg', 0, 5, 72.0, 4],                 // Out of stock!
  ];

  const ingredients: Ingredient[] = ingSeed.map(([name, unit, stock, reorder, cost, supIdx], i) => ({
    id: uid('i', i + 1),
    name,
    unit,
    current_stock: stock,
    reorder_level: reorder,
    cost_per_unit: cost,
    supplier: SUP(supIdx).name,
    supplier_id: SUP(supIdx).id,
    created_at: created,
    updated_at: ago(30 * (i + 1)),
  }));
  const I = (n: number) => ingredients[n - 1];

  /* ---------------- 14 Menu Items (Designed for Realistic Menu Engineering Matrix) ---------------- */
  // Format: [name, desc, category, price, prep, available, popularityWeight]
  const menuSeed: Array<[string, string, string, number, number, boolean, number]> = [
    // STARS (High popularity + High margin)
    ['Classic Burger', 'Flame-grilled beef patty, melted cheddar & signature sauce on toasted brioche.', 'Burgers', 155, 12, true, 22],
    ['Double Smash Burger', 'Two seared beef patties, double cheddar, iceberg lettuce & house sauce.', 'Burgers', 210, 14, true, 18],
    ['Iced Mocha', 'Double espresso blended with chilled milk and rich Belgian chocolate.', 'Drinks', 70, 4, true, 20],
    ['Cheesy Fries', 'Crispy golden skin-on fries smothered in melted cheddar sauce.', 'Sides', 85, 8, true, 19],
    // PLOWHORSES (High popularity + Tighter margin)
    ['Hawawshi', 'Spiced minced beef and caramelized red onions baked inside crispy baladi bread.', 'Egyptian Mains', 115, 15, true, 17],
    ['Crispy Chicken Wrap', 'Chargrilled chicken breast, melted mozzarella & crisp lettuce in a warm tortilla.', 'Chicken', 120, 10, true, 16],
    // PUZZLES (Lower popularity + Very High margin — prime AI upsell targets!)
    ['Classic Iced Latte', 'Smooth double-shot espresso poured over cold fresh milk and ice.', 'Drinks', 65, 4, true, 6],
    ['Fresh Mint Lemonade', 'Chilled freshly squeezed lemon blended with crushed garden mint leaves.', 'Drinks', 55, 3, true, 5],
    ['Loaded Beef Fries', 'Crispy fries topped with seasoned minced beef and double melted cheddar.', 'Sides', 135, 10, true, 7],
    ['Caramelized Onion Chicken', 'Slow-roasted chicken thighs glazed with caramelized red onions & spices.', 'Egyptian Mains', 225, 22, true, 6],
    // DOGS (Low popularity + Lower margin)
    ['Grilled Chicken Platter', 'Herb-marinated chicken breast with roasted potatoes and fresh tomatoes.', 'Chicken', 185, 18, true, 4],
    ['Single Mini Burger', 'Simple single beef patty burger with cheddar on a soft bun.', 'Burgers', 82, 10, true, 3],
    ['Herb Chicken Breast', 'Simple chargrilled chicken breast with sliced onions & tomato.', 'Chicken', 145, 15, true, 3],
    // Sold-out seasonal item (Out of stock Mango!)
    ['Fresh Mango Juice', 'Seasonal Ismailia mango blended to order.', 'Drinks', 60, 3, false, 1],
  ];

  const menu_items: MenuItem[] = menuSeed.map(([name, description, category, price, prep, available], i) => ({
    id: uid('m', i + 1),
    name,
    description,
    category,
    price,
    image_url: null,
    is_available: available,
    prep_time_minutes: prep,
    created_at: created,
    updated_at: ago(60 * (i + 2)),
  }));
  const M = (n: number) => menu_items[n - 1];

  /* ---------------- Complete Recipes (14/14 Dishes Mapped) ---------------- */
  const recipeSeed: Array<[number, number, number]> = [
    [1, 1, 1], [1, 2, 1], [1, 3, 1], [1, 13, 0.03],                           // Classic Burger (~53 EGP cost -> ~66% margin)
    [2, 1, 2], [2, 2, 1], [2, 3, 2], [2, 13, 0.04],                           // Double Smash (~98 EGP cost -> ~53% margin)
    [3, 5, 0.02], [3, 6, 0.25], [3, 15, 0.03],                                // Iced Mocha (~23 EGP cost -> ~67% margin)
    [4, 4, 0.25], [4, 3, 2],                                                  // Cheesy Fries (~18.5 EGP cost -> ~78% margin)
    [5, 9, 0.2], [5, 10, 1], [5, 11, 0.06],                                   // Hawawshi (~79.5 EGP cost -> ~31% margin - Plowhorse)
    [6, 7, 0.22], [6, 14, 1], [6, 17, 0.08], [6, 13, 0.04],                   // Crispy Chicken Wrap (~73 EGP cost -> ~39% margin - Plowhorse)
    [7, 5, 0.02], [7, 6, 0.25],                                               // Classic Iced Latte (~18 EGP cost -> ~72% margin - Puzzle)
    [8, 16, 0.12],                                                            // Fresh Mint Lemonade (~4.8 EGP cost -> ~91% margin - Puzzle)
    [9, 4, 0.25], [9, 9, 0.1], [9, 3, 2],                                     // Loaded Beef Fries (~56.5 EGP cost -> ~58% margin - Puzzle)
    [10, 8, 0.35], [10, 11, 0.15], [10, 4, 0.15],                             // Caramelized Onion Chicken (~56.7 EGP cost -> ~75% margin - Puzzle)
    [11, 7, 0.38], [11, 4, 0.25], [11, 12, 0.1],                              // Grilled Chicken Platter (~81 EGP cost -> ~56% margin - Dog/low vol)
    [12, 1, 1], [12, 2, 1], [12, 3, 1],                                       // Single Mini Burger (~52 EGP cost -> ~36% margin - Dog)
    [13, 7, 0.35], [13, 11, 0.08], [13, 12, 0.1],                             // Herb Chicken Breast (~71 EGP cost -> ~51% margin - Dog)
    [14, 18, 0.3],                                                            // Fresh Mango Juice (~21.6 EGP cost)
  ];

  const recipes: Recipe[] = recipeSeed.map(([m, ing, qty], i) => ({
    id: uid('r', i + 1),
    menu_item_id: M(m).id,
    ingredient_id: I(ing).id,
    quantity_required: qty,
    created_at: created,
  }));

  // Weighted menu item picker (excludes sold-out Mango for recent orders)
  const weightedMenuPool: number[] = [];
  menuSeed.forEach((entry, idx) => {
    if (entry[5]) {
      for (let k = 0; k < entry[6]; k++) weightedMenuPool.push(idx + 1);
    }
  });

  // Realistic restaurant hourly distribution (heavy Lunch 13-15 & Dinner 19-23)
  const weightedHours = [
    11, 12, 12,
    13, 13, 13, 13, 14, 14, 14, 14, 15, 15, 15,
    16, 17, 18, 18,
    19, 19, 19, 19, 20, 20, 20, 20, 20, 21, 21, 21, 21, 21, 22, 22, 22, 22, 23, 23,
  ];

  /* ---------------- 35-Day Historical Orders + Today's Live Pipeline ---------------- */
  const orders: Order[] = [];
  const order_items: OrderItem[] = [];
  const inventory_movements: InventoryMovement[] = [];
  let orderSeq = 1;
  let lineSeq = 1;
  let mvSeq = 1;

  const pushOrder = (opts: {
    customerIdx: number | null;
    status: OrderStatus;
    source: OrderSource;
    createdAtMs: number;
    prepStartedMs?: number;
    items: Array<[number, number, string?]>;
    deliveryFee?: number;
    note?: string | null;
    telegramMessage?: string | null;
    aiConfidence?: number | null;
    aiNotes?: AiVerificationNote[] | null;
  }) => {
    const id = uid('o', orderSeq++);
    const createdAt = new Date(opts.createdAtMs).toISOString();
    let subtotal = 0;
    for (const [mIdx, qty, itemNote] of opts.items) {
      const dish = M(mIdx);
      const line_total = round2(dish.price * qty);
      subtotal = round2(subtotal + line_total);
      order_items.push({
        id: uid('oi', lineSeq++),
        order_id: id,
        menu_item_id: dish.id,
        quantity: qty,
        unit_price: dish.price,
        line_total,
        notes: itemNote ?? null,
        created_at: createdAt,
      });
    }

    const fee = opts.deliveryFee ?? (opts.source === 'walk_in' ? 0 : 25);
    const customer = opts.customerIdx !== null ? customers[opts.customerIdx] : null;
    const stages: OrderStatus[] = ['pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered'];
    const stageIdx = stages.indexOf(opts.status);
    const reached = (s: OrderStatus) => opts.status !== 'cancelled' && stageIdx >= stages.indexOf(s);

    const orderNum = 1000 + orderSeq;
    const confirmedAt = reached('confirmed') ? new Date(opts.createdAtMs + 2 * 60_000).toISOString() : null;
    const prepStartedAt = reached('preparing')
      ? new Date(opts.prepStartedMs ?? opts.createdAtMs + 3 * 60_000).toISOString()
      : null;
    const preparedAt = reached('ready') ? new Date(opts.createdAtMs + randInt(14, 24) * 60_000).toISOString() : null;
    const completedAt = opts.status === 'delivered' ? new Date(opts.createdAtMs + randInt(32, 48) * 60_000).toISOString() : null;

    orders.push({
      id,
      order_number: orderNum,
      customer_id: customer?.id ?? null,
      status: opts.status,
      source: opts.source,
      subtotal,
      delivery_fee: fee,
      total_amount: round2(subtotal + fee),
      delivery_address: opts.source === 'walk_in' ? null : customer?.default_address ?? null,
      customer_notes: opts.note ?? null,
      telegram_raw_message: opts.telegramMessage ?? null,
      ai_confidence_score: opts.aiConfidence ?? null,
      ai_verification_notes: opts.aiNotes ?? null,
      confirmed_at: confirmedAt,
      prep_started_at: prepStartedAt,
      stock_deducted_at: prepStartedAt,
      extra_prep_minutes: 0,
      prepared_at: preparedAt,
      completed_at: completedAt,
      created_at: createdAt,
      updated_at: completedAt ?? preparedAt ?? prepStartedAt ?? confirmedAt ?? createdAt,
    });

    // Record realistic recipe consumption movement for a representative subset of prepared/delivered orders
    if (reached('preparing') && opts.createdAtMs >= now - 30 * 86_400_000) {
      const firstDishId = M(opts.items[0][0]).id;
      const dishRecipes = recipes.filter((r) => r.menu_item_id === firstDishId);
      const primaryRec = dishRecipes[0];
      if (primaryRec && (orderSeq % 2 === 0 || opts.createdAtMs >= now - 3 * 86_400_000)) {
        const qtyUsed = round2(primaryRec.quantity_required * opts.items[0][1]);
        inventory_movements.push({
          id: uid('mv', mvSeq++),
          ingredient_id: primaryRec.ingredient_id,
          movement_type: 'consumption',
          quantity: -qtyUsed,
          reference_order_id: id,
          note: `Order #${orderNum} kitchen prep deduction`,
          created_by: null,
          created_at: new Date(opts.createdAtMs + 4 * 60_000).toISOString(),
        });
      }
    }

    return id;
  };

  // A. Generate 35 days of historical orders (Day -35 up to Yesterday Day -1)
  const todayMidnight = new Date(now);
  todayMidnight.setHours(0, 0, 0, 0);

  for (let daysAgo = 35; daysAgo >= 1; daysAgo--) {
    const dayDate = new Date(todayMidnight.getTime() - daysAgo * 86_400_000);
    const dow = dayDate.getDay(); // 0=Sun..4=Thu,5=Fri,6=Sat
    // Authentic Cairo restaurant demand curve: Thu/Fri surge, Sat busy, Sun/Mon quieter
    let dailyCount = dow === 5 ? randInt(8, 11) : dow === 4 ? randInt(7, 9) : dow === 6 ? randInt(6, 8) : randInt(3, 6);
    if (daysAgo === 1) dailyCount = 7; // Clean baseline for Yesterday vs Today comparison!

    for (let k = 0; k < dailyCount; k++) {
      const hour = pick(weightedHours);
      const minute = randInt(0, 59);
      const ts = new Date(dayDate);
      ts.setHours(hour, minute, randInt(0, 59), 0);

      // Select customer respecting RFM cohorts:
      // At-Risk VIPs (indices 6..10) ONLY ordered 17–35 days ago (silent last 16 days!)
      let custIdx: number | null;
      const rCust = rng();
      if (daysAgo >= 17 && rCust < 0.34) {
        custIdx = randInt(6, 10); // At-Risk VIPs historical activity!
      } else if (rCust < 0.62) {
        custIdx = randInt(0, 5); // Loyal VIPs
      } else if (rCust < 0.87) {
        custIdx = randInt(11, 18); // Regulars
      } else if (rCust < 0.96) {
        custIdx = randInt(19, 24); // New / Occasional
      } else {
        custIdx = null; // Walk-in
      }

      const sourceRoll = rng();
      const source: OrderSource =
        custIdx === null ? 'walk_in' : sourceRoll < 0.68 ? 'telegram' : sourceRoll < 0.84 ? 'phone' : 'admin';

      const status: OrderStatus = rng() < 0.06 ? 'cancelled' : 'delivered';

      const numLines = rng() < 0.45 ? 2 : rng() < 0.82 ? 3 : 1;
      const chosenSet = new Set<number>();
      const lineItems: Array<[number, number, string?]> = [];
      for (let l = 0; l < numLines; l++) {
        let mIdx = pick(weightedMenuPool);
        let guard = 0;
        while (chosenSet.has(mIdx) && guard++ < 8) mIdx = pick(weightedMenuPool);
        chosenSet.add(mIdx);
        lineItems.push([mIdx, rng() < 0.72 ? 1 : 2]);
      }

      const itemsPhrase = lineItems.map(([m, q]) => `${q}x ${M(m).name}`).join(', ');
      const tgMsg =
        source === 'telegram' && custIdx !== null
          ? `Hi KHEM! Please send ${itemsPhrase} to ${customers[custIdx].default_address}.`
          : null;

      pushOrder({
        customerIdx: custIdx,
        status,
        source,
        createdAtMs: ts.getTime(),
        items: lineItems,
        note: status === 'cancelled' ? 'Customer requested cancellation' : null,
        telegramMessage: tgMsg,
        aiConfidence: source === 'telegram' ? round2(94 + rng() * 5.5) : null,
      });
    }
  }

  // B. Today's Live Operational Orders (mix of delivered + active KDS pipeline + pending verification tests!)
  const todayBaseMs = Math.max(todayMidnight.getTime() + 10 * 60_000, now - 4 * 3_600_000);
  const minsAgoMs = (m: number) => Math.max(todayMidnight.getTime() + 60_000, now - m * 60_000);

  // Completed earlier today
  pushOrder({ customerIdx: 4, status: 'delivered', source: 'telegram', createdAtMs: Math.max(todayBaseMs, minsAgoMs(160)), items: [[1, 2], [4, 2], [3, 2]], telegramMessage: '2 Classic Burger, 2 Cheesy Fries, and 2 Iced Mocha to Mohandessin please.' , aiConfidence: 99 });
  pushOrder({ customerIdx: 5, status: 'delivered', source: 'admin', createdAtMs: minsAgoMs(125), items: [[2, 1], [6, 2], [7, 2]] });
  pushOrder({ customerIdx: null, status: 'delivered', source: 'walk_in', createdAtMs: minsAgoMs(98), items: [[5, 2], [8, 2]] });
  pushOrder({ customerIdx: 12, status: 'delivered', source: 'telegram', createdAtMs: minsAgoMs(72), items: [[10, 1], [4, 1], [3, 1]], telegramMessage: '1 Caramelized Onion Chicken, 1 Cheesy Fries, 1 Iced Mocha — Zamalek.', aiConfidence: 98 });

  // Active live kitchen tickets (for KDS, Overview & Sidebar!)
  pushOrder({ customerIdx: 3, status: 'out_for_delivery', source: 'telegram', createdAtMs: minsAgoMs(42), items: [[2, 2], [4, 1], [3, 2]], telegramMessage: '2 Double Smash Burger, 1 Cheesy Fries, 2 Iced Mocha to 3 El-Thawra St, Heliopolis.', aiConfidence: 97 });
  pushOrder({ customerIdx: 14, status: 'ready', source: 'telegram', createdAtMs: minsAgoMs(28), items: [[5, 2], [9, 1]], telegramMessage: '2 Hawawshi and 1 Loaded Beef Fries please — 11 Merghany St.', aiConfidence: 96 });
  pushOrder({ customerIdx: 2, status: 'preparing', source: 'telegram', createdAtMs: minsAgoMs(19), prepStartedMs: minsAgoMs(16), items: [[1, 2], [6, 1], [7, 2]], telegramMessage: 'Evening! 2 Classic Burger, 1 Crispy Chicken Wrap, 2 Classic Iced Latte — Nasr City.', aiConfidence: 98 });
  pushOrder({ customerIdx: 15, status: 'preparing', source: 'phone', createdAtMs: minsAgoMs(12), prepStartedMs: minsAgoMs(9), items: [[2, 1], [4, 2]] });
  pushOrder({ customerIdx: 16, status: 'confirmed', source: 'telegram', createdAtMs: minsAgoMs(10), items: [[10, 2], [8, 2]], telegramMessage: 'Please send 2 Caramelized Onion Chicken and 2 Fresh Mint Lemonade to Degla Maadi.', aiConfidence: 97 });

  // Pending Telegram orders with deliberate subtle bot discrepancies for Admin + AI Verification!
  const pendingOrder2Id = pushOrder({
    customerIdx: 1,
    status: 'pending',
    source: 'telegram',
    createdAtMs: minsAgoMs(6),
    items: [[6, 1, 'Extra garlic dip'], [3, 1]],
    note: 'Extra garlic dip',
    telegramMessage: 'Hi KHEM! Can I order 1 Crispy Chicken Wrap (extra garlic dip) and 2 Iced Mocha? Deliver to 7 Road 9, Maadi, Apt 4.',
    aiConfidence: 74,
    aiNotes: [
      {
        type: 'quantity_mismatch',
        severity: 'warning',
        message: 'Customer requested 2× Iced Mocha, but bot placed 1× Iced Mocha.',
        suggested_fixes: [
          {
            fix_type: 'update_quantity',
            label: 'Update Iced Mocha qty to 2',
            item_name: M(3).name,
            quantity: 2,
          },
        ],
      },
    ],
  });

  const pendingOrder1Id = pushOrder({
    customerIdx: 0,
    status: 'pending',
    source: 'telegram',
    createdAtMs: minsAgoMs(2),
    items: [[1, 2, 'One extra spicy'], [4, 1]],
    note: 'One burger extra spicy',
    telegramMessage: 'Salam! Please send 2 Classic Burgers (one extra spicy, no onions), 1 Cheesy Fries, and 1 Fresh Mint Lemonade to 12 Tahrir St, Downtown.',
    aiConfidence: 68,
    aiNotes: [
      {
        type: 'missing_item',
        severity: 'critical',
        message: 'Customer asked for 1× Fresh Mint Lemonade which is missing from the bot order.',
        suggested_fixes: [
          {
            fix_type: 'add_item',
            label: `Add 1× ${M(8).name}`,
            menu_item_id: M(8).id,
            item_name: M(8).name,
            quantity: 1,
          },
          {
            fix_type: 'update_item_note',
            label: `Add note "No onions" to ${M(1).name}`,
            item_name: M(1).name,
            note: 'No onions',
          },
        ],
      },
      {
        type: 'note_mismatch',
        severity: 'warning',
        message: 'Customer specified "no onions" — verify kitchen note on Classic Burger.',
      },
    ],
  });

  /* ---------------- 35-Day Inventory Restocks & Waste Movements ---------------- */
  const restockSchedule: Array<[number, number, number, string]> = [
    [1, 60, 28, 'Weekly El-Masry beef patties shipment'],
    [2, 100, 27, 'Cairo Artisan Bakery buns delivery'],
    [7, 25, 25, 'Cairo Poultry chicken breast intake'],
    [9, 15, 24, 'Minced beef fresh batch'],
    [4, 40, 21, 'Obour Farm potatoes crate'],
    [6, 50, 20, 'Delta Dairy fresh milk restock'],
    [1, 65, 14, 'Weekly beef patties restock'],
    [3, 80, 14, 'Cheddar cheese packs delivery'],
    [7, 22, 11, 'Chicken breast weekly restock'],
    [10, 120, 10, 'Baladi bread morning delivery'],
    [6, 45, 7, 'Delta Dairy fresh milk delivery'],
    [1, 55, 5, 'Pre-weekend beef patties top-up'],
    [2, 90, 4, 'Brioche burger buns delivery'],
    [5, 8, 3, 'Specialty espresso beans delivery'],
    [16, 6, 2, 'Obour fresh mint & lemon crate'],
  ];
  for (const [ingIdx, qty, daysAgo, note] of restockSchedule) {
    inventory_movements.push({
      id: uid('mv', mvSeq++),
      ingredient_id: I(ingIdx).id,
      movement_type: 'purchase',
      quantity: qty,
      reference_order_id: null,
      note,
      created_by: DEMO_ADMIN_USER_ID,
      created_at: ago(60 * 24 * daysAgo - 9 * 60),
    });
  }

  const wasteEvents: Array<[number, number, number, string]> = [
    [18, -2.4, 9, 'Overripe mangoes discarded during morning QC'],
    [13, -1.2, 6, 'Wilted iceberg lettuce trimmed'],
    [1, -4, 3, 'Grill overheat — 4 patties discarded'],
    [6, -2.5, 1, 'Opened milk carton expired at shift close'],
  ];
  for (const [ingIdx, qty, daysAgo, note] of wasteEvents) {
    inventory_movements.push({
      id: uid('mv', mvSeq++),
      ingredient_id: I(ingIdx).id,
      movement_type: 'waste',
      quantity: qty,
      reference_order_id: null,
      note,
      created_by: DEMO_ADMIN_USER_ID,
      created_at: ago(60 * 24 * daysAgo + 2 * 60),
    });
  }

  /* ---------------- Telegram Bot Conversations & Messages ---------------- */
  const bot_conversations: BotConversation[] = [
    {
      id: uid('bc', 99),
      customer_id: null,
      telegram_chat_id: 'owner:5196454450',
      customer_name: 'Restaurant Owner',
      status: 'bot_active',
      detected_intent: 'owner_executive',
      order_id: null,
      last_message_preview: 'Can you draft a professional procurement email with live Egypt prices for our low-stock items?',
      unread_count: 1,
      cleared_before: null,
      session_epoch: 1,
      started_at: ago(60 * 26),
      updated_at: ago(3),
    },
    {
      id: uid('bc', 1),
      customer_id: customers[0].id,
      telegram_chat_id: customers[0].telegram_user_id!,
      customer_name: customers[0].full_name,
      status: 'bot_active',
      detected_intent: 'ordering',
      order_id: pendingOrder1Id,
      last_message_preview: 'Salam! Please send 2 Classic Burgers (one extra spicy, no onions)...',
      unread_count: 1,
      started_at: ago(5),
      updated_at: ago(2),
    },
    {
      id: uid('bc', 2),
      customer_id: customers[1].id,
      telegram_chat_id: customers[1].telegram_user_id!,
      customer_name: customers[1].full_name,
      status: 'human_takeover',
      detected_intent: 'human_handoff',
      order_id: pendingOrder2Id,
      last_message_preview: 'Wait — did the bot include 2 Iced Mochas or just 1?',
      unread_count: 2,
      started_at: ago(11),
      updated_at: ago(4),
    },
    {
      id: uid('bc', 3),
      customer_id: customers[6].id,
      telegram_chat_id: customers[6].telegram_user_id!,
      customer_name: customers[6].full_name,
      status: 'bot_active',
      detected_intent: 'menu_inquiry',
      order_id: null,
      last_message_preview: 'Do you have Fresh Mango Juice available today?',
      unread_count: 0,
      started_at: ago(26),
      updated_at: ago(21),
    },
    {
      id: uid('bc', 4),
      customer_id: customers[4].id,
      telegram_chat_id: customers[4].telegram_user_id!,
      customer_name: customers[4].full_name,
      status: 'resolved',
      detected_intent: 'order_placed',
      order_id: null,
      last_message_preview: 'Thanks! Everything arrived hot and fresh.',
      unread_count: 0,
      started_at: ago(60 * 29),
      updated_at: ago(60 * 28),
    },
  ];

  const bot_messages: BotMessage[] = [
    {
      id: uid('bm', 88),
      conversation_id: uid('bc', 99),
      sender: 'bot',
      body: '🌙 KHEM AI — End-of-Day Stock & KPI Brief\nYesterday total: 19 orders · EGP 6,410\n\n📦 Inventory Needing Restock:\n🟡 Cheddar Cheese Slice: 12/30 pcs → suggested +48 pcs\n🟡 Fresh Mint & Lemon: 4/5 kg → suggested +6 kg\n\n💬 Reply anytime for a full executive overview or procurement draft.',
      metadata: { role: 'executive_ai', event: 'eod_brief' },
      created_at: ago(60 * 24 + 40),
    },
    {
      id: uid('bm', 89),
      conversation_id: uid('bc', 99),
      sender: 'customer',
      body: 'How were our burger margins yesterday?',
      metadata: { role: 'owner', channel: 'owner_executive_bot' },
      created_at: ago(60 * 24 + 25),
    },
    {
      id: uid('bm', 90),
      conversation_id: uid('bc', 99),
      sender: 'bot',
      body: '🍔 Yesterday Burger Margins:\n• Classic Burger: 64.2% gross margin (11 sold)\n• Double Smash Burger: 61.8% gross margin (8 sold)\nOverall kitchen food cost stayed healthy at 35.1%.',
      metadata: { role: 'executive_ai', event: 'ai_reply' },
      created_at: ago(60 * 24 + 24),
    },
    {
      id: uid('bm', 91),
      conversation_id: uid('bc', 99),
      sender: 'bot',
      body: '📊 KHEM AI — Midday Lunch Break Stock Brief\nToday so far: 14 orders · EGP 4,820\n\n📦 Inventory Needing Restock:\n🔴 Fresh Mango: 0/6 kg → suggested +12 kg\n🟡 Cheddar Cheese Slice: 8/30 pcs → suggested +52 pcs\n🟡 Burger Bun: 15/15 pcs → suggested +15 pcs\n\n💬 Reply anytime to draft a professional procurement email with live market prices, request a full overview, or message your Admin.',
      metadata: { role: 'executive_ai', event: 'lunch_brief' },
      created_at: ago(18),
    },
    {
      id: uid('bm', 92),
      conversation_id: uid('bc', 99),
      sender: 'customer',
      body: 'Can you draft a professional procurement email with live Egypt prices for our low-stock items?',
      metadata: { role: 'owner', channel: 'owner_executive_bot' },
      created_at: ago(6),
    },
    {
      id: uid('bm', 93),
      conversation_id: uid('bc', 99),
      sender: 'bot',
      body: '📧 Professional Procurement Email Draft (Live Cairo Market Benchmarks):\n\nTo: [Supplier Email]\nSubject: Urgent Restock Purchase Order — KHEM Restaurant\n\nDear [Supplier Contact Name] / [Company / Supplier Name] Sales Team,\n\nWe would like to place an urgent replenishment order for the following items:\n• Cheddar Cheese Slices — 52 pcs (Live Egypt market ref: ~EGP 6–8/slice)\n• Burger Buns — 15 pcs (Live Egypt market ref: ~EGP 7–9/bun)\n• Fresh Mango — 12 kg (Live Egypt market ref: ~EGP 45–60/kg)\n\nPlease confirm availability, final quotation, and earliest delivery window to [KHEM Restaurant Delivery Address].\n\nBest regards,\nKHEM Restaurant Procurement Team',
      metadata: { role: 'executive_ai', event: 'ai_reply' },
      created_at: ago(5),
    },
    {
      id: uid('bm', 94),
      conversation_id: uid('bc', 99),
      sender: 'customer',
      body: 'Please let the admin know I will review the supplier quote shortly — ping me here if the grill rush gets overloaded.',
      metadata: { role: 'owner', escalated_to_admin: true, urgent: false, takeover_requested: false },
      created_at: ago(3),
    },
    { id: uid('bm', 1), conversation_id: uid('bc', 1), sender: 'customer', body: 'Salam! Please send 2 Classic Burgers (one extra spicy, no onions), 1 Cheesy Fries, and 1 Fresh Mint Lemonade to 12 Tahrir St, Downtown.', metadata: null, created_at: ago(4) },
    { id: uid('bm', 2), conversation_id: uid('bc', 1), sender: 'bot', body: 'Welcome back Ahmed! I created your order (2× Classic Burger, 1× Cheesy Fries) and sent it to our team for quick confirmation.', metadata: { confidence: 68 }, created_at: ago(3) },
    { id: uid('bm', 3), conversation_id: uid('bc', 2), sender: 'customer', body: 'Hi KHEM! Can I order 1 Crispy Chicken Wrap (extra garlic dip) and 2 Iced Mocha? Deliver to 7 Road 9, Maadi, Apt 4.', metadata: null, created_at: ago(8) },
    { id: uid('bm', 4), conversation_id: uid('bc', 2), sender: 'bot', body: 'Got it Mariam! Added 1× Crispy Chicken Wrap and 1× Iced Mocha to your order.', metadata: { confidence: 74 }, created_at: ago(7) },
    { id: uid('bm', 5), conversation_id: uid('bc', 2), sender: 'customer', body: 'Wait — did the bot include 2 Iced Mochas or just 1?', metadata: null, created_at: ago(4) },
    { id: uid('bm', 6), conversation_id: uid('bc', 3), sender: 'customer', body: 'Do you have Fresh Mango Juice available today?', metadata: null, created_at: ago(24) },
    { id: uid('bm', 7), conversation_id: uid('bc', 3), sender: 'bot', body: 'Fresh Mango Juice is temporarily sold out today, Hana! Would you like to try our Fresh Mint Lemonade (55 EGP) or Classic Iced Latte (65 EGP) instead?', metadata: { auto_86: true }, created_at: ago(21) },
    { id: uid('bm', 8), conversation_id: uid('bc', 4), sender: 'customer', body: 'Thanks! Everything arrived hot and fresh.', metadata: null, created_at: ago(60 * 28) },
  ];

  /* ---------------- Bot Settings ---------------- */
  const bot_settings: BotSettings = {
    id: uid('bs', 1),
    opening_hours: 'Daily 11:00 AM – 1:00 AM (Fri until 2:00 AM)',
    delivery_zones: 'Downtown, Maadi, Zamalek, Heliopolis, Nasr City, Mohandessin, Dokki, Giza, Sheikh Zayed, New Cairo',
    delivery_fee_default: 25,
    active_announcement: 'Weekend Combo: Free Fresh Mint Lemonade on orders above 450 EGP!',
    auto_confirm_enabled: false,
    auto_confirm_threshold: 95,
    auto_prep_enabled: false,
    upsell_mode: 'balanced',
    daily_sales_goals: {
      default_goal: 3500,
      by_date: {},
    },
    updated_by: DEMO_ADMIN_USER_ID,
    updated_at: ago(90),
  };

  /* ---------------- AI Insights Log ---------------- */
  const ai_insights_log: AiInsight[] = [
    {
      id: uid('ai', 11),
      insight_type: 'action_proposal',
      severity: 'opportunity',
      title: 'Owner Requested Price Update — Double Smash Burger',
      summary: 'Owner asked via Telegram Executive AI to raise Double Smash Burger from EGP 195 to EGP 210 to protect beef margin. Apply in 1 click.',
      payload: {
        source_agent: 'owner_bot',
        proposed_action: {
          type: 'update_menu_price',
          menu_item_id: menu_items.find((m) => m.name.toLowerCase().includes('smash'))?.id ?? menu_items[0]?.id,
          item_name: menu_items.find((m) => m.name.toLowerCase().includes('smash'))?.name ?? 'Double Smash Burger',
          old_price: menu_items.find((m) => m.name.toLowerCase().includes('smash'))?.price ?? 195,
          new_price: (menu_items.find((m) => m.name.toLowerCase().includes('smash'))?.price ?? 195) + 15,
        },
      },
      status: 'active',
      created_at: ago(6),
      actioned_at: null,
    },
    {
      id: uid('ai', 10),
      insight_type: 'system_error',
      severity: 'critical',
      title: 'Workflow Error — Handle Telegram Restaurant Orders (KHEM AI)',
      summary: 'Node "Customer Gemini 2.5 Flash" failed: Upstream 503 Service Unavailable — automatic fallback engaged.',
      payload: {
        workflow_id: 'jjQdc0CWNaW8nKOZ',
        workflow_name: 'Handle Telegram Restaurant Orders (KHEM AI)',
        failed_node: 'Customer Gemini 2.5 Flash',
        error_message: 'Upstream 503 Service Unavailable — automatic fallback engaged.',
        execution_id: 'demo-exec-9041',
        execution_url: 'https://khemkhem.app.n8n.cloud/workflow/jjQdc0CWNaW8nKOZ/executions',
        editor_url: 'https://khemkhem.app.n8n.cloud/workflow/jjQdc0CWNaW8nKOZ',
        source: 'error_trigger',
        occurrence_count: 1,
      },
      status: 'active',
      created_at: ago(12),
      actioned_at: null,
    },
    {
      id: uid('ai', 11),
      insight_type: 'copilot_note',
      severity: 'warning',
      title: 'Human Takeover Requested — Nourhan Adel',
      summary: 'Customer asked to add extra garlic dip and confirm delivery ETA for Zamalek.',
      payload: {
        urgency: 'high',
        paused_ai: true,
        issue_category: 'human_request',
        conversation_id: uid('bc', 2),
      },
      status: 'active',
      created_at: ago(22),
      actioned_at: null,
    },
    {
      id: uid('ai', 1),
      insight_type: 'stock_forecast',
      severity: 'critical',
      title: 'Cheddar Cheese Slice projected stock-out in ~6 hours',
      summary: 'At current weekend burger & fries demand (26 pcs left vs 30 pcs min), Cheddar Cheese Slice will hit zero during tonight’s dinner rush. Recommended restock: +80 pcs from Delta Dairy.',
      payload: { ingredient_id: I(3).id, suggested_qty: 80 },
      status: 'active',
      created_at: ago(35),
      actioned_at: null,
    },
    {
      id: uid('ai', 2),
      insight_type: 'churn_alert',
      severity: 'warning',
      title: '5 At-Risk VIP customers haven’t ordered in 16+ days',
      summary: 'Hana Mostafa, Karim Fathy, Farah Ashraf, Ziad Mansour, and Laila Ibrahim previously averaged 4–6 orders/month. Sending a personalized win-back offer can recover ~4,200 EGP/month.',
      payload: { count: 5 },
      status: 'active',
      created_at: ago(120),
      actioned_at: null,
    },
    {
      id: uid('ai', 3),
      insight_type: 'margin_tip',
      severity: 'opportunity',
      title: 'Upsell Classic Iced Latte & Caramelized Onion Chicken (72–75% Margin)',
      summary: 'Both dishes are high-margin Puzzles with abundant Milk (58 L) and Chicken Thighs (16 kg). Enabling High-Margin Upsell mode on the Telegram bot can boost net profit per order.',
      payload: { dishes: ['Classic Iced Latte', 'Caramelized Onion Chicken'] },
      status: 'active',
      created_at: ago(240),
      actioned_at: null,
    },
  ];

  /* ---------------- Operating Expenses (Cairo Restaurant Overhead) ---------------- */
  const operating_expenses: OperatingExpense[] = [
    {
      id: uid('ox', 1),
      name: 'Kitchen & Storefront Rent',
      category: 'rent',
      amount: 18000,
      cadence: 'monthly',
      expense_date: null,
      is_active: true,
      notes: 'Maadi branch lease',
      created_at: created,
      updated_at: ago(60 * 24 * 5),
    },
    {
      id: uid('ox', 2),
      name: 'Kitchen & Shift Staff Payroll',
      category: 'staff',
      amount: 24000,
      cadence: 'monthly',
      expense_date: null,
      is_active: true,
      notes: '2 line chefs, 1 prep cook, 1 cashier',
      created_at: created,
      updated_at: ago(60 * 24 * 5),
    },
    {
      id: uid('ox', 3),
      name: 'Electricity, Gas & Water',
      category: 'utilities',
      amount: 4800,
      cadence: 'monthly',
      expense_date: null,
      is_active: true,
      notes: 'Commercial grill & refrigeration',
      created_at: created,
      updated_at: ago(60 * 24 * 4),
    },
    {
      id: uid('ox', 4),
      name: 'Takeaway Boxes, Bags & Cups',
      category: 'packaging',
      amount: 140,
      cadence: 'daily',
      expense_date: null,
      is_active: true,
      notes: 'Branded KHEM kraft boxes & insulated drink sleeves',
      created_at: created,
      updated_at: ago(60 * 24 * 2),
    },
    {
      id: uid('ox', 5),
      name: 'Instagram & Telegram Promo Ads',
      category: 'marketing',
      amount: 1050,
      cadence: 'weekly',
      expense_date: null,
      is_active: true,
      notes: 'Local Cairo dinner-rush ads',
      created_at: created,
      updated_at: ago(60 * 24 * 3),
    },
  ];

  /* ---------------- Shift Reports ---------------- */
  const shift_reports: ShiftReport[] = [
    {
      id: uid('sr', 1),
      shift_date: new Date(todayMidnight.getTime() - 86_400_000).toISOString().slice(0, 10),
      shift_label: 'Full Day Shift',
      closed_by: DEMO_ADMIN_USER_ID,
      closed_by_name: 'Mohamed El-Mohamady',
      total_orders: 9,
      delivered_orders: 8,
      cancelled_orders: 1,
      gross_sales: 3120,
      total_discounts: 160,
      complimentary_cost: 0,
      delivery_fees_collected: 175,
      total_revenue: 3135,
      total_food_cost: 1120,
      total_waste_cost: 85,
      operating_expenses_allocated: 1850,
      net_profit: -95,
      expected_revenue: 3135,
      cash_collected: 1985,
      card_collected: 1150,
      cash_variance: 0,
      channel_breakdown: {
        telegram: { orders: 6, revenue: 2310 },
        admin: { orders: 1, revenue: 425 },
        walk_in: { orders: 1, revenue: 400 },
      },
      top_dishes: [
        { name: 'Classic Burger', quantity: 6, revenue: 930 },
        { name: 'Double Smash Burger', quantity: 4, revenue: 840 },
        { name: 'Iced Mocha', quantity: 5, revenue: 350 },
      ],
      low_stock_snapshot: [
        { name: 'Cheddar Cheese Slice', current_stock: 26, minimum_stock: 30, unit: 'pcs' },
        { name: 'Minced Beef', current_stock: 4.2, minimum_stock: 6, unit: 'kg' },
      ],
      notes: 'Smooth evening shift; discarded 2.5L opened milk carton at closing. Cash drawer balanced to the pound.',
      created_at: ago(60 * 14),
    },
    {
      id: uid('sr', 2),
      shift_date: new Date(todayMidnight.getTime() - 2 * 86_400_000).toISOString().slice(0, 10),
      shift_label: 'Weekend Dinner Rush',
      closed_by: DEMO_ADMIN_USER_ID,
      closed_by_name: 'Mohamed El-Mohamady',
      total_orders: 13,
      delivered_orders: 13,
      cancelled_orders: 0,
      gross_sales: 4890,
      total_discounts: 210,
      complimentary_cost: 53,
      delivery_fees_collected: 250,
      total_revenue: 4930,
      total_food_cost: 1690,
      total_waste_cost: 0,
      operating_expenses_allocated: 1850,
      net_profit: 1087,
      expected_revenue: 4930,
      cash_collected: 2810,
      card_collected: 2100,
      cash_variance: -20,
      channel_breakdown: {
        telegram: { orders: 9, revenue: 3680 },
        phone: { orders: 2, revenue: 720 },
        walk_in: { orders: 2, revenue: 530 },
      },
      top_dishes: [
        { name: 'Double Smash Burger', quantity: 7, revenue: 1470 },
        { name: 'Classic Burger', quantity: 8, revenue: 1240 },
        { name: 'Cheesy Fries', quantity: 9, revenue: 765 },
      ],
      low_stock_snapshot: [
        { name: 'Fresh Mango', current_stock: 0, minimum_stock: 5, unit: 'kg' },
      ],
      notes: 'Strong weekend surge; EGP 20 petty cash used for ice bags.',
      created_at: ago(60 * 38),
    },
  ];

  /* ---------------- Special Offers & Promos ---------------- */
  const special_offers: SpecialOffer[] = [
    {
      id: uid('so', 1),
      name: 'Apology Free Dish',
      description: 'Complimentary dish on the house for service recovery (EGP 0 — ingredients still deduct on prep).',
      offer_type: 'free_item',
      discount_value: 0,
      menu_item_id: null,
      category: null,
      min_order_amount: 0,
      schedule_mode: 'manual',
      starts_at: null,
      ends_at: null,
      is_active: true,
      auto_apply: false,
      usage_count: 3,
      created_at: ago(60 * 72),
      updated_at: ago(60 * 12),
    },
    {
      id: uid('so', 2),
      name: 'Free Delivery Voucher',
      description: 'Waive the delivery fee to EGP 0 in one click.',
      offer_type: 'free_delivery',
      discount_value: 0,
      menu_item_id: null,
      category: null,
      min_order_amount: 0,
      schedule_mode: 'manual',
      starts_at: null,
      ends_at: null,
      is_active: true,
      auto_apply: false,
      usage_count: 8,
      created_at: ago(60 * 48),
      updated_at: ago(60 * 10),
    },
    {
      id: uid('so', 3),
      name: 'Signature Burgers 20% Off',
      description: 'Save 20% (up to EGP 100) on Classic Burger & Double Smash Burger — toggle on for Today or 7 Days.',
      offer_type: 'percent_discount',
      discount_value: 20,
      max_discount_amount: 100,
      menu_item_id: null,
      category: null,
      target_scope: 'dishes',
      target_menu_item_ids: menu_items
        .filter((m) => m.name.toLowerCase().includes('burger'))
        .slice(0, 2)
        .map((m) => m.id),
      target_categories: [],
      min_order_amount: 0,
      max_uses: 50,
      applicable_channels: ['telegram', 'admin', 'phone', 'walk_in'],
      active_days: [0, 1, 2, 3, 4, 5, 6],
      happy_hour_start: null,
      happy_hour_end: null,
      promo_code: 'BURGER20',
      buy_quantity: 1,
      get_quantity: 1,
      reward_menu_item_id: null,
      schedule_mode: 'week',
      starts_at: new Date(todayMidnight.getTime()).toISOString(),
      ends_at: new Date(todayMidnight.getTime() + 7 * 86_400_000).toISOString(),
      is_active: true,
      auto_apply: false,
      usage_count: 12,
      created_at: ago(60 * 36),
      updated_at: ago(60 * 6),
    },
  ];

  return {
    customers,
    menu_items,
    orders,
    order_items,
    ingredients,
    recipes,
    inventory_movements,
    admin_users,
    suppliers,
    bot_conversations,
    bot_messages,
    bot_settings,
    ai_insights_log,
    shift_reports,
    special_offers,
    operating_expenses,
  };
}
