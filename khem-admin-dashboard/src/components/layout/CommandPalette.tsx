import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CornerDownLeft,
  Loader2,
  Moon,
  Package,
  ReceiptText,
  Search,
  Settings,
  Sparkles,
  Sun,
  User,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { khemApi, resolveStockStatus } from '../../services/khemApi';
import { useDataMode } from '../../context/DataModeContext';
import { useTheme } from '../../context/ThemeContext';
import { useOrderDrawer } from '../../context/OrderDrawerContext';
import { NAV_ITEMS } from './navigation';
import { formatCurrency, formatNumber, titleCase } from '../../lib/format';
import type {
  CustomerWithStats,
  InventoryStatus,
  MenuItem,
  OrderWithCustomer,
} from '../../types/database';
import type { SettingsTabId } from '../settings/SettingsModal';

type ScopeTab = 'all' | 'orders' | 'dishes' | 'ingredients' | 'customers' | 'actions';

interface CommandResult {
  id: string;
  group: 'Orders' | 'Menu Dishes' | 'Ingredients' | 'Customers' | 'Pages & Actions';
  scope: Exclude<ScopeTab, 'all'>;
  title: string;
  subtitle: string;
  badge?: string;
  badgeTone?: 'brand' | 'amber' | 'rose' | 'sky' | 'slate';
  rightMeta?: string;
  icon: typeof Search;
  iconClass: string;
  actionLabel: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenCopilot: () => void;
  onOpenSettings: (tab?: SettingsTabId) => void;
}

const SCOPE_TABS: Array<{ id: ScopeTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'orders', label: 'Orders' },
  { id: 'dishes', label: 'Dishes' },
  { id: 'ingredients', label: 'Ingredients' },
  { id: 'customers', label: 'Customers' },
  { id: 'actions', label: 'Pages & Actions' },
];

const BADGE_TONES: Record<NonNullable<CommandResult['badgeTone']>, string> = {
  brand: 'bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/25',
  amber: 'bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/25',
  rose: 'bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30',
  sky: 'bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/25',
  slate: 'bg-slate-800/80 text-slate-300 ring-1 ring-slate-700/80',
};

export function CommandPalette({ open, onClose, onOpenCopilot, onOpenSettings }: CommandPaletteProps) {
  const navigate = useNavigate();
  const { mode } = useDataMode();
  const { theme, toggleTheme } = useTheme();
  const { openOrder } = useOrderDrawer();

  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeTab>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);

  const [orders, setOrders] = useState<OrderWithCustomer[]>([]);
  const [dishes, setDishes] = useState<MenuItem[]>([]);
  const [ingredients, setIngredients] = useState<InventoryStatus[]>([]);
  const [customers, setCustomers] = useState<CustomerWithStats[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const loadDataset = useCallback(async () => {
    setLoading(true);
    try {
      const [ordList, menuList, invList, custList] = await Promise.all([
        khemApi.listOrders({ limit: 80 }).catch(() => [] as OrderWithCustomer[]),
        khemApi.listMenuItems().catch(() => [] as MenuItem[]),
        khemApi.getInventoryStatus().catch(() => [] as InventoryStatus[]),
        khemApi.listCustomersWithStats().catch(() => [] as CustomerWithStats[]),
      ]);
      setOrders(ordList);
      setDishes(menuList);
      setIngredients(invList);
      setCustomers(custList);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setScope('all');
    setActiveIndex(0);
    void loadDataset();
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(t);
  }, [open, mode, loadDataset]);

  const results = useMemo<CommandResult[]>(() => {
    const raw = query.trim();
    const q = raw.toLowerCase();
    const numericQ = q.startsWith('#') ? q.slice(1) : q;
    const isOrderHashQuery = raw.startsWith('#');
    const items: CommandResult[] = [];

    const wantScope = (s: Exclude<ScopeTab, 'all'>) => scope === 'all' || scope === s;

    // 1. Orders
    if (wantScope('orders')) {
      const matchedOrders = q
        ? orders
            .filter((o) => {
              const numStr = String(o.order_number);
              const custName = (o.customer?.full_name ?? '').toLowerCase();
              const custPhone = (o.customer?.phone ?? '').toLowerCase();
              const statusStr = o.status.replace(/_/g, ' ').toLowerCase();
              const addr = (o.delivery_address ?? '').toLowerCase();
              const notes = (o.customer_notes ?? '').toLowerCase();
              return (
                numStr.includes(numericQ) ||
                `#${numStr}`.includes(q) ||
                custName.includes(q) ||
                custPhone.includes(q) ||
                statusStr.includes(q) ||
                addr.includes(q) ||
                notes.includes(q)
              );
            })
            .sort((a, b) => {
              const aExact = String(a.order_number) === numericQ ? 1 : 0;
              const bExact = String(b.order_number) === numericQ ? 1 : 0;
              if (aExact !== bExact) return bExact - aExact;
              const aStarts = String(a.order_number).startsWith(numericQ) ? 1 : 0;
              const bStarts = String(b.order_number).startsWith(numericQ) ? 1 : 0;
              return bStarts - aStarts;
            })
            .slice(0, scope === 'orders' ? 12 : isOrderHashQuery ? 8 : 5)
        : orders.slice(0, scope === 'orders' ? 10 : 3);

      for (const o of matchedOrders) {
        const tone: CommandResult['badgeTone'] =
          o.status === 'cancelled'
            ? 'rose'
            : o.status === 'delivered'
              ? 'brand'
              : o.status === 'pending'
                ? 'amber'
                : 'sky';
        items.push({
          id: `order:${o.id}`,
          group: 'Orders',
          scope: 'orders',
          title: `Order #${o.order_number} · ${o.customer?.full_name ?? 'Guest'}`,
          subtitle: [o.customer?.phone, o.delivery_address].filter(Boolean).join(' · ') || 'Click to open order drawer',
          badge: titleCase(o.status.replace(/_/g, ' ')),
          badgeTone: tone,
          rightMeta: formatCurrency(o.total_amount),
          icon: ReceiptText,
          iconClass: 'bg-sky-500/15 text-sky-400 ring-sky-500/25',
          actionLabel: 'Open Drawer',
          onSelect: () => {
            onClose();
            openOrder(o.id);
          },
        });
      }
    }

    // 2. Menu Dishes
    if (wantScope('dishes') && (!isOrderHashQuery || scope === 'dishes')) {
      const matchedDishes = q
        ? dishes
            .filter(
              (d) =>
                d.name.toLowerCase().includes(q) ||
                (d.category ?? '').toLowerCase().includes(q) ||
                (d.description ?? '').toLowerCase().includes(q),
            )
            .slice(0, scope === 'dishes' ? 12 : 5)
        : scope === 'dishes'
          ? dishes.slice(0, 10)
          : [];

      for (const d of matchedDishes) {
        items.push({
          id: `dish:${d.id}`,
          group: 'Menu Dishes',
          scope: 'dishes',
          title: d.name,
          subtitle: `${d.category}${d.prep_time_minutes ? ` · ${d.prep_time_minutes} min prep` : ''}${d.description ? ` · ${d.description}` : ''}`,
          badge: d.is_available ? 'Available' : 'Sold Out',
          badgeTone: d.is_available ? 'brand' : 'rose',
          rightMeta: formatCurrency(d.price),
          icon: UtensilsCrossed,
          iconClass: 'bg-brand-500/15 text-brand-400 ring-brand-500/25',
          actionLabel: 'Open Dish',
          onSelect: () => {
            onClose();
            navigate(`/menu?edit=${encodeURIComponent(d.id)}&q=${encodeURIComponent(d.name)}`);
          },
        });
      }
    }

    // 3. Ingredients / Inventory
    if (wantScope('ingredients') && (!isOrderHashQuery || scope === 'ingredients')) {
      const matchedIng = q
        ? ingredients
            .filter((ing) => {
              const minStock = Number(ing.minimum_stock ?? ing.reorder_level ?? 0);
              const st = resolveStockStatus(ing.current_stock, minStock);
              return (
                ing.name.toLowerCase().includes(q) ||
                String(ing.unit).toLowerCase().includes(q) ||
                st.replace(/_/g, ' ').includes(q)
              );
            })
            .slice(0, scope === 'ingredients' ? 12 : 5)
        : ingredients
            .filter((ing) => {
              const minStock = Number(ing.minimum_stock ?? ing.reorder_level ?? 0);
              return resolveStockStatus(ing.current_stock, minStock) !== 'in_stock';
            })
            .slice(0, scope === 'ingredients' ? 10 : 3);

      for (const ing of matchedIng) {
        const minStock = Number(ing.minimum_stock ?? ing.reorder_level ?? 0);
        const st = resolveStockStatus(ing.current_stock, minStock);
        items.push({
          id: `ing:${ing.ingredient_id}`,
          group: 'Ingredients',
          scope: 'ingredients',
          title: ing.name,
          subtitle: `Stock: ${formatNumber(ing.current_stock)} ${ing.unit} · Reorder threshold: ${formatNumber(minStock)} ${ing.unit}`,
          badge: st === 'out_of_stock' ? 'Out of Stock' : st === 'low_stock' ? 'Low Stock' : 'In Stock',
          badgeTone: st === 'out_of_stock' ? 'rose' : st === 'low_stock' ? 'amber' : 'brand',
          rightMeta: `${formatNumber(ing.current_stock)} ${ing.unit}`,
          icon: st === 'in_stock' ? Package : AlertTriangle,
          iconClass:
            st === 'out_of_stock'
              ? 'bg-rose-500/15 text-rose-400 ring-rose-500/30'
              : st === 'low_stock'
                ? 'bg-amber-500/15 text-amber-400 ring-amber-500/30'
                : 'bg-violet-500/15 text-violet-400 ring-violet-500/25',
          actionLabel: 'Restock / Adjust',
          onSelect: () => {
            onClose();
            navigate(`/inventory?restock=${encodeURIComponent(ing.ingredient_id)}&q=${encodeURIComponent(ing.name)}`);
          },
        });
      }
    }

    // 4. Customers
    if (wantScope('customers') && (!isOrderHashQuery || scope === 'customers')) {
      const matchedCust = q
        ? customers
            .filter((c) => {
              const name = (c.full_name || c.name || '').toLowerCase();
              const phone = (c.phone ?? '').toLowerCase();
              const tg = (c.telegram_username ?? '').toLowerCase();
              const addr = (c.default_address || c.delivery_address || '').toLowerCase();
              return name.includes(q) || phone.includes(q) || tg.includes(q) || addr.includes(q);
            })
            .slice(0, scope === 'customers' ? 12 : 5)
        : scope === 'customers'
          ? customers.slice(0, 10)
          : [];

      for (const c of matchedCust) {
        items.push({
          id: `cust:${c.id}`,
          group: 'Customers',
          scope: 'customers',
          title: c.full_name || c.name || 'Customer',
          subtitle: [c.phone, c.telegram_username ? `@${c.telegram_username}` : null, c.default_address || c.delivery_address]
            .filter(Boolean)
            .join(' · ') || 'Click to open customer profile',
          badge: c.orders_count > 1 ? `${c.orders_count} orders` : `${c.orders_count} order`,
          badgeTone: c.orders_count >= 4 ? 'brand' : 'slate',
          rightMeta: formatCurrency(c.total_spend),
          icon: User,
          iconClass: 'bg-teal-500/15 text-teal-400 ring-teal-500/25',
          actionLabel: 'Open Profile',
          onSelect: () => {
            onClose();
            navigate(`/customers?open=${encodeURIComponent(c.id)}`);
          },
        });
      }
    }

    // 5. Pages & Quick Actions
    if (wantScope('actions') && (!isOrderHashQuery || scope === 'actions')) {
      const quickActions: CommandResult[] = [
        {
          id: 'act:copilot',
          group: 'Pages & Actions',
          scope: 'actions',
          title: 'Ask KHEM AI Business Copilot',
          subtitle: 'Ask questions about revenue, stock, VIPs, or orders in English or Arabic (Alt+K)',
          badge: 'AI',
          badgeTone: 'brand',
          icon: Sparkles,
          iconClass: 'bg-brand-500/15 text-brand-400 ring-brand-500/25',
          actionLabel: 'Open',
          onSelect: () => {
            onClose();
            onOpenCopilot();
          },
        },
        {
          id: 'act:settings',
          group: 'Pages & Actions',
          scope: 'actions',
          title: 'Open Workspace Settings',
          subtitle: 'Account, Light/Dark theme, KHEM AI Engine Gateway, notifications & Demo controls',
          badge: 'Ctrl+,',
          badgeTone: 'slate',
          icon: Settings,
          iconClass: 'bg-slate-800 text-slate-300 ring-slate-700',
          actionLabel: 'Open',
          onSelect: () => {
            onClose();
            onOpenSettings('account');
          },
        },
        {
          id: 'act:theme',
          group: 'Pages & Actions',
          scope: 'actions',
          title: `Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`,
          subtitle: 'Toggle the dashboard color scheme immediately',
          icon: theme === 'dark' ? Sun : Moon,
          iconClass: 'bg-amber-500/15 text-amber-400 ring-amber-500/25',
          actionLabel: 'Toggle',
          onSelect: () => {
            toggleTheme();
            onClose();
          },
        },
        ...NAV_ITEMS.map((nav) => ({
          id: `nav:${nav.to}`,
          group: 'Pages & Actions' as const,
          scope: 'actions' as const,
          title: nav.label,
          subtitle: nav.description,
          icon: nav.icon,
          iconClass: 'bg-slate-800/80 text-slate-300 ring-slate-700/80',
          actionLabel: 'Go to Page',
          onSelect: () => {
            onClose();
            navigate(nav.to);
          },
        })),
      ];

      const matchedActions = q
        ? quickActions.filter(
            (a) =>
              a.title.toLowerCase().includes(q) ||
              a.subtitle.toLowerCase().includes(q),
          )
        : quickActions.slice(0, scope === 'actions' ? 14 : 6);

      items.push(...matchedActions);
    }

    return items;
  }, [
    query,
    scope,
    orders,
    dishes,
    ingredients,
    customers,
    theme,
    onClose,
    openOrder,
    navigate,
    onOpenCopilot,
    onOpenSettings,
    toggleTheme,
  ]);

  // Clamp activeIndex whenever results shrink
  useEffect(() => {
    setActiveIndex(0);
  }, [query, scope]);

  // Scroll selected item into view
  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-cmd-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  // Keyboard navigation inside modal
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (results.length > 0 ? (idx + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) => (results.length > 0 ? (idx - 1 + results.length) % results.length : 0));
      } else if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        results[activeIndex].onSelect();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const curIdx = SCOPE_TABS.findIndex((t) => t.id === scope);
        const nextIdx = (curIdx + (e.shiftKey ? -1 : 1) + SCOPE_TABS.length) % SCOPE_TABS.length;
        setScope(SCOPE_TABS[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, results, activeIndex, scope, onClose]);

  if (!open) return null;

  // Group results preserving order for section headers
  const groupedSections: Array<{ group: CommandResult['group']; entries: Array<{ item: CommandResult; flatIndex: number }> }> =
    [];
  results.forEach((item, flatIndex) => {
    let sec = groupedSections.find((g) => g.group === item.group);
    if (!sec) {
      sec = { group: item.group, entries: [] };
      groupedSections.push(sec);
    }
    sec.entries.push({ item, flatIndex });
  });

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/75 px-3 pt-[8vh] sm:pt-[11vh] backdrop-blur-sm animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
    >
      <div
        className="animate-fade-up flex max-h-[min(78vh,620px)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-800 bg-[var(--app-surface)] shadow-2xl shadow-black/55"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-3 border-b border-slate-800/80 px-5 py-4">
          {loading ? (
            <Loader2 className="size-5 shrink-0 animate-spin text-brand-400" />
          ) : (
            <Search className="size-5 shrink-0 text-brand-400" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search #1045, Milk, Classic Burger, Mariam, or jump to page..."
            className="w-full bg-transparent text-[15px] font-medium text-slate-100 placeholder:text-slate-500 focus:outline-none"
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800/60 hover:text-slate-100"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden rounded-lg border border-slate-800 bg-[var(--app-surface-elevated)] px-2 py-1 font-mono text-[10.5px] font-semibold text-slate-400 transition hover:text-slate-200 sm:inline-flex"
          >
            ESC
          </button>
        </div>

        {/* Scope Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-800/70 bg-[var(--app-surface-elevated)] px-4 py-2">
          {SCOPE_TABS.map((t) => {
            const active = scope === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setScope(t.id)}
                className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? 'bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/30'
                    : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2.5">
          {groupedSections.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <span className="grid size-11 place-items-center rounded-2xl bg-slate-800/60 text-slate-400">
                <Search className="size-5" />
              </span>
              <p className="mt-3 text-sm font-semibold text-slate-100">No matches for &ldquo;{query}&rdquo;</p>
              <p className="mt-1 text-xs text-slate-400">
                Try an order number like <code className="font-mono text-brand-400">#1045</code>, an ingredient like{' '}
                <code className="font-mono text-brand-400">Milk</code>, a dish, or a customer name.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {groupedSections.map((section) => (
                <div key={section.group}>
                  <p className="px-3 py-1 text-[10.5px] font-bold tracking-wider text-slate-500 uppercase">
                    {section.group}
                  </p>
                  <div className="space-y-0.5">
                    {section.entries.map(({ item, flatIndex }) => {
                      const Icon = item.icon;
                      const isSelected = flatIndex === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-cmd-index={flatIndex}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={item.onSelect}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                            isSelected
                              ? 'bg-brand-500/12 ring-1 ring-brand-500/30'
                              : 'hover:bg-slate-800/35'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`grid size-9 shrink-0 place-items-center rounded-xl ring-1 ${item.iconClass}`}
                            >
                              <Icon className="size-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-[13px] font-semibold text-slate-100">{item.title}</span>
                                {item.badge && (
                                  <span
                                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                      BADGE_TONES[item.badgeTone ?? 'slate']
                                    }`}
                                  >
                                    {item.badge}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[11.5px] text-slate-400">{item.subtitle}</p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2.5">
                            {item.rightMeta && (
                              <span className="hidden font-mono text-xs font-semibold text-slate-300 sm:inline">
                                {item.rightMeta}
                              </span>
                            )}
                            {isSelected ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-brand-500/15 px-2 py-1 text-[10.5px] font-semibold text-brand-400">
                                <span>{item.actionLabel}</span>
                                <CornerDownLeft className="size-3" />
                              </span>
                            ) : (
                              <ArrowRight className="size-3.5 text-slate-600" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-[var(--app-surface-elevated)] px-4 py-2.5 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-slate-700 bg-[var(--app-surface)] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                ↑↓
              </kbd>
              Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-slate-700 bg-[var(--app-surface)] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                ↵
              </kbd>
              Open
            </span>
            <span className="hidden items-center gap-1 sm:inline-flex">
              <kbd className="rounded border border-slate-700 bg-[var(--app-surface)] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                Tab
              </kbd>
              Switch category
            </span>
          </div>
          <span className="font-mono text-[10.5px]">
            {orders.length} orders · {dishes.length} dishes · {ingredients.length} stock · {customers.length} customers
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
