import type { MovementType, OrderSource, OrderStatus, StockStatus } from '../../types/database';
import { titleCase } from '../../lib/format';

const ORDER_STYLES: Record<OrderStatus, string> = {
  pending: 'bg-amber-500/10 text-amber-300 ring-amber-500/20',
  confirmed: 'bg-sky-500/10 text-sky-300 ring-sky-500/20',
  preparing: 'bg-violet-500/10 text-violet-300 ring-violet-500/20',
  ready: 'bg-teal-500/10 text-teal-300 ring-teal-500/20',
  out_for_delivery: 'bg-indigo-500/10 text-indigo-300 ring-indigo-500/20',
  delivered: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/20',
  cancelled: 'bg-slate-500/10 text-slate-400 ring-slate-500/20',
};

const STOCK_STYLES: Record<StockStatus, { cls: string; label: string }> = {
  in_stock: { cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/20', label: 'In stock' },
  low_stock: { cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/20', label: 'Low stock' },
  out_of_stock: { cls: 'bg-rose-500/10 text-rose-300 ring-rose-500/20', label: 'Out of stock' },
};

const base = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap';

export function OrderStatusBadge({ status }: { status: OrderStatus | string | null | undefined }) {
  const normalized = (status ?? 'pending').toLowerCase() as OrderStatus;
  const style = ORDER_STYLES[normalized] ?? ORDER_STYLES.pending;
  return (
    <span className={`${base} ${style}`}>
      <span className="size-1.5 rounded-full bg-current" />
      {titleCase(status || 'pending')}
    </span>
  );
}

export function StockStatusBadge({ status }: { status: StockStatus | string | null | undefined }) {
  const normalized = (status ?? 'in_stock') as StockStatus;
  const s = STOCK_STYLES[normalized] ?? STOCK_STYLES.in_stock;
  return (
    <span className={`${base} ${s.cls}`}>
      <span className="size-1.5 rounded-full bg-current" />
      {s.label}
    </span>
  );
}

const SOURCE_STYLES: Record<OrderSource, { cls: string; label: string }> = {
  telegram: { cls: 'bg-sky-500/15 text-sky-400 ring-sky-500/30', label: 'Telegram Bot' },
  admin: { cls: 'bg-brand-500/15 text-brand-300 ring-brand-500/30', label: 'Admin Manual' },
  phone: { cls: 'bg-emerald-500/15 text-emerald-400 ring-emerald-500/30', label: 'Phone Call' },
  walk_in: { cls: 'bg-amber-500/15 text-amber-400 ring-amber-500/30', label: 'Walk-In' },
};

export function OrderSourceBadge({ source }: { source?: OrderSource | string | null | undefined }) {
  const normalized = (source ?? 'admin') as OrderSource;
  const s = SOURCE_STYLES[normalized] ?? SOURCE_STYLES.admin;
  return (
    <span className={`${base} ${s.cls}`}>
      <span className="size-1.5 rounded-full bg-current" />
      {s.label}
    </span>
  );
}

const MOVEMENT_STYLES: Record<MovementType, { cls: string; label: string }> = {
  purchase: { cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/20', label: 'Restock / Purchase' },
  consumption: { cls: 'bg-sky-500/10 text-sky-300 ring-sky-500/20', label: 'Order Deduction' },
  waste: { cls: 'bg-rose-500/10 text-rose-300 ring-rose-500/20', label: 'Waste / Spoilage' },
  adjustment: { cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/20', label: 'Stock Adjustment' },
  return: { cls: 'bg-indigo-500/10 text-indigo-300 ring-indigo-500/20', label: 'Stock Return' },
};

export function MovementTypeBadge({ type }: { type: MovementType | string | null | undefined }) {
  const normalized = (type ?? 'consumption').toLowerCase() as MovementType;
  const s = MOVEMENT_STYLES[normalized] ?? {
    cls: 'bg-slate-500/10 text-slate-300 ring-slate-500/20',
    label: titleCase(type || 'Movement'),
  };
  return (
    <span className={`${base} ${s.cls}`}>
      <span className="size-1.5 rounded-full bg-current" />
      {s.label}
    </span>
  );
}
