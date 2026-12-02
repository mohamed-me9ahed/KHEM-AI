import { useEffect, useState, useCallback } from 'react';
import {
  X,
  Phone,
  MapPin,
  Clock,
  ShoppingBag,
  TrendingUp,
  Receipt,
  Copy,
  Check,
  Calendar,
  ChevronRight,
  Loader2,
  FileText,
  AlertCircle,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import type { CustomerWithStats, Order, UUID } from '../../types/database';
import { formatCurrency, formatDateTime, formatRelativeTime, initials } from '../../lib/format';
import { OrderStatusBadge, OrderSourceBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/Toast';

interface CustomerHistoryDrawerProps {
  customer: CustomerWithStats | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenOrderDetails?: (orderId: UUID) => void;
}

export function CustomerHistoryDrawer({
  customer,
  isOpen,
  onClose,
  onOpenOrderDetails,
}: CustomerHistoryDrawerProps) {
  const toast = useToast();

  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);

  const fetchOrders = useCallback(async (customerId: UUID) => {
    try {
      setLoading(true);
      setError(null);
      const data = await khemApi.getCustomerOrders(customerId);
      setOrders(data);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && customer) {
      fetchOrders(customer.id);
    } else {
      setOrders([]);
      setError(null);
    }
  }, [isOpen, customer, fetchOrders]);

  if (!isOpen || !customer) return null;

  const displayName = customer.name || customer.full_name || 'Valued Customer';
  const displayAddress = customer.delivery_address || customer.default_address;

  const handleCopyPhone = () => {
    if (!customer.phone) return;
    navigator.clipboard.writeText(customer.phone);
    setCopiedPhone(true);
    toast.info('Phone copied', `${customer.phone} copied to clipboard.`);
    setTimeout(() => setCopiedPhone(false), 2000);
  };

  const avgOrderValue =
    customer.orders_count > 0 ? customer.total_spend / customer.orders_count : 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Drawer Panel */}
      <div className="relative w-full max-w-xl bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col h-full overflow-hidden z-10 animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="p-4 sm:p-6 border-b border-slate-800 bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950/90 flex items-start justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-4">
            <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center text-slate-950 font-bold text-lg shadow-lg shadow-amber-500/20">
              {initials(displayName)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-white tracking-tight">
                  {displayName}
                </h2>
                {customer.orders_count >= 5 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-semibold">
                    VIP Customer
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 flex items-center gap-2 mt-1">
                <span>Customer ID:</span>
                <span className="font-mono text-slate-300">{customer.id.slice(0, 8)}...</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
          {/* Customer Quick Stats Bar */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
            <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80">
              <div className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <ShoppingBag className="w-3.5 h-3.5 text-amber-400" />
                <span>Total Orders</span>
              </div>
              <div className="text-lg font-bold text-white font-mono">
                {customer.orders_count}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80">
              <div className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                <span>Total Spend</span>
              </div>
              <div className="text-lg font-bold text-emerald-400 font-mono">
                {formatCurrency(customer.total_spend)}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80">
              <div className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <Receipt className="w-3.5 h-3.5 text-sky-400" />
                <span>Avg Order</span>
              </div>
              <div className="text-lg font-bold text-white font-mono">
                {formatCurrency(avgOrderValue)}
              </div>
            </div>
          </div>

          {/* Contact Details Card */}
          <div className="p-4 rounded-xl bg-slate-950/40 border border-slate-800 space-y-3">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Contact & Delivery Profile
            </h3>

            {/* Phone */}
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2.5 text-slate-300">
                <Phone className="w-4 h-4 text-slate-500" />
                <span className="font-mono">{customer.phone}</span>
              </div>
              <button
                type="button"
                onClick={handleCopyPhone}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors text-xs flex items-center gap-1"
                title="Copy phone number"
              >
                {copiedPhone ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPhone ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            {/* Address */}
            <div className="flex items-start gap-2.5 text-sm text-slate-300 pt-2 border-t border-slate-800/60">
              <MapPin className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                {displayAddress || 'No default delivery address registered.'}
              </span>
            </div>

            {/* Registered Date & Last Active */}
            <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-xs text-slate-400">
              <div className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>Joined: {formatDateTime(customer.created_at)}</span>
              </div>
              {customer.last_order_at && (
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  <span>Last order: {formatRelativeTime(customer.last_order_at)}</span>
                </div>
              )}
            </div>

            {/* Notes if present */}
            {customer.notes && (
              <div className="pt-2 border-t border-slate-800/60 text-xs text-amber-300/90 bg-amber-500/5 p-2.5 rounded-lg border border-amber-500/10 flex items-start gap-2">
                <FileText className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>Notes: {customer.notes}</span>
              </div>
            )}
          </div>

          {/* Orders History List Header */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-amber-400" />
                <span>Complete Order History ({orders.length})</span>
              </h3>
              {loading && (
                <div className="flex items-center gap-1.5 text-xs text-amber-400">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Loading...</span>
                </div>
              )}
            </div>

            {/* Order Cards */}
            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-20 rounded-xl bg-slate-800/40 animate-pulse border border-slate-800"
                  />
                ))}
              </div>
            ) : error ? (
              <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>Failed to load orders: {error}</span>
              </div>
            ) : orders.length === 0 ? (
              <div className="text-center py-10 bg-slate-950/40 rounded-xl border border-slate-800/80 p-6 space-y-2">
                <ShoppingBag className="w-8 h-8 text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-300">
                  No orders found
                </div>
                <p className="text-xs text-slate-500">
                  This customer has not placed any orders yet.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((ord) => (
                  <div
                    key={ord.id}
                    onClick={() => onOpenOrderDetails?.(ord.id)}
                    className="p-4 rounded-xl bg-slate-950/50 hover:bg-slate-800/40 border border-slate-800 hover:border-slate-700 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-white group-hover:text-amber-400 transition-colors">
                          #{ord.id.slice(0, 8)}
                        </span>
                        <OrderSourceBadge source={ord.source} />
                      </div>
                      <OrderStatusBadge status={ord.status} />
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-400 mt-2">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-500" />
                        <span>{formatDateTime(ord.created_at)}</span>
                        <span>({formatRelativeTime(ord.created_at)})</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono font-bold text-sm ${
                            ord.status === 'cancelled' ? 'text-slate-500 line-through' : 'text-white'
                          }`}
                          title={ord.status === 'cancelled' ? 'Cancelled order — not counted in customer spend' : undefined}
                        >
                          {formatCurrency(ord.total_amount)}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-amber-400 transition-colors" />
                      </div>
                    </div>

                    {ord.status === 'cancelled' && (
                      <p className="text-[11px] text-rose-400/90 mt-1.5">
                        Cancelled — excluded from total customer spending
                      </p>
                    )}

                    {ord.customer_notes && (
                      <p className="text-xs text-slate-500 italic mt-2 line-clamp-1 border-t border-slate-800/50 pt-1.5">
                        "{ord.customer_notes}"
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            {displayName} • {orders.length} orders recorded
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-colors"
          >
            Close Panel
          </button>
        </div>
      </div>
    </div>
  );
}
