import { useState, useMemo, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Users,
  Search,
  RefreshCw,
  MapPin,
  TrendingUp,
  Receipt,
  UserCheck,
  ChevronRight,
  Copy,
  Check,
  SlidersHorizontal,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../services/khemApi';
import type { CustomerWithStats, UUID } from '../types/database';
import { formatCurrency, formatDateTime, formatRelativeTime, formatNumber, initials } from '../lib/format';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { CustomerHistoryDrawer } from '../components/customers/CustomerHistoryDrawer';
import { OrderDetailsDrawer } from '../components/orders/OrderDetailsDrawer';
import { useToast } from '../components/ui/Toast';
import { CustomSelect } from '../components/ui/CustomSelect';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

type LoyaltyFilter = 'all' | 'repeat' | 'single' | 'inactive';
type SortOption = 'orders_desc' | 'spend_desc' | 'recent_desc' | 'name_asc';

export function CustomersPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [customers, setCustomers] = useState<CustomerWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [loyaltyFilter, setLoyaltyFilter] = useState<LoyaltyFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('orders_desc');

  // Drawers state
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerWithStats | null>(null);
  const [inspectedOrderId, setInspectedOrderId] = useState<UUID | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Load customers
  const loadCustomers = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const data = await khemApi.listCustomersWithStats();
      setCustomers(data);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  useRealtimeSync(['customers', 'orders'], () => {
    void loadCustomers(true);
  });

  // Command Palette deep-link: ?open=<customerId>
  useEffect(() => {
    const openId = searchParams.get('open');
    const q = searchParams.get('q');
    if (!openId && !q) return;
    if (q) setSearchQuery(q);
    if (openId) {
      if (customers.length === 0) return;
      const found = customers.find((c) => c.id === openId);
      if (found) setSelectedCustomer(found);
    }
    setSearchParams({}, { replace: true });
  }, [searchParams, customers, setSearchParams]);

  // Copy phone helper
  const handleCopyPhone = (e: React.MouseEvent, phone: string | null, customerId: string) => {
    e.stopPropagation();
    if (!phone) return;
    navigator.clipboard.writeText(phone);
    setCopiedId(customerId);
    toast.info('Phone copied', `${phone} copied to clipboard.`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Top KPI Metrics
  const stats = useMemo(() => {
    const total = customers.length;
    const repeat = customers.filter((c) => c.orders_count > 1).length;
    const repeatRate = total > 0 ? Math.round((repeat / total) * 100) : 0;
    const totalRevenue = customers.reduce((acc, curr) => acc + (curr.total_spend || 0), 0);
    const avgSpend = total > 0 ? totalRevenue / total : 0;

    return { total, repeat, repeatRate, totalRevenue, avgSpend };
  }, [customers]);

  // Filter & sort
  const filteredCustomers = useMemo(() => {
    return customers
      .filter((c) => {
        // Loyalty filter
        if (loyaltyFilter === 'repeat' && c.orders_count <= 1) return false;
        if (loyaltyFilter === 'single' && c.orders_count !== 1) return false;
        if (loyaltyFilter === 'inactive' && c.orders_count > 0) return false;

        // Search query
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const cName = (c.name || c.full_name || '').toLowerCase();
          const cPhone = (c.phone || '').toLowerCase();
          const cAddr = (c.delivery_address || c.default_address || '').toLowerCase();
          const cNotes = (c.notes || c.telegram_username || '').toLowerCase();
          if (!cName.includes(q) && !cPhone.includes(q) && !cAddr.includes(q) && !cNotes.includes(q)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'orders_desc':
            return b.orders_count - a.orders_count;
          case 'spend_desc':
            return b.total_spend - a.total_spend;
          case 'recent_desc': {
            const timeA = a.last_order_at ? new Date(a.last_order_at).getTime() : 0;
            const timeB = b.last_order_at ? new Date(b.last_order_at).getTime() : 0;
            return timeB - timeA;
          }
          case 'name_asc':
            return (a.name || a.full_name).localeCompare(b.name || b.full_name);
          default:
            return 0;
        }
      });
  }, [customers, loyaltyFilter, searchQuery, sortBy]);

  return (
    <div className="space-y-6">
      {/* Title & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-3">
            <span className="p-2 rounded-xl bg-brand-500/12 border border-brand-500/20 text-brand-400">
              <Users className="w-5 h-5" />
            </span>
            Customers Directory
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Searchable directory of customer profiles, contact info, delivery addresses, and complete order histories.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => loadCustomers(true)}
            disabled={refreshing || loading}
            className="btn-secondary p-2.5"
            title="Refresh customer profiles"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-brand-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Customers */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Customers</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-extrabold text-white tracking-tight tabular-nums">
            {formatNumber(stats.total)}
          </div>
          <div className="text-xs text-slate-400 mt-1">Registered delivery profiles</div>
        </div>

        {/* Repeat Customers */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Repeat Customers</span>
            <UserCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-extrabold text-emerald-400 tracking-tight tabular-nums">
            {formatNumber(stats.repeat)}
          </div>
          <div className="text-xs text-emerald-400/80 mt-1">
            <span className="font-mono font-semibold">{stats.repeatRate}%</span> retention (&gt;1 order)
          </div>
        </div>

        {/* Lifetime Revenue */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Customer Revenue</span>
            <TrendingUp className="w-4 h-4 text-amber-400" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-extrabold text-white tracking-tight tabular-nums">
            {formatCurrency(stats.totalRevenue)}
          </div>
          <div className="text-xs text-slate-400 mt-1">Aggregated customer spend</div>
        </div>

        {/* Average Customer Spend */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Average LTV</span>
            <Receipt className="w-4 h-4 text-sky-400" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-extrabold text-white tracking-tight tabular-nums">
            {formatCurrency(stats.avgSpend)}
          </div>
          <div className="text-xs text-slate-400 mt-1">Average spend per client</div>
        </div>
      </div>

      {/* Search and Filters Bar */}
      <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* Search bar */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search customers by name, phone number, address, or notes..."
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500 text-sm transition-all"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Loyalty Filter */}
          <div className="w-48">
            <CustomSelect
              variant="sm"
              searchable={false}
              value={loyaltyFilter}
              onChange={(v) => setLoyaltyFilter(v as LoyaltyFilter)}
              icon={<SlidersHorizontal className="size-3.5" />}
              options={[
                { value: 'all', label: `All Customers (${customers.length})` },
                { value: 'repeat', label: 'Repeat (>1 order)' },
                { value: 'single', label: 'Single Order (1)' },
                { value: 'inactive', label: 'No Orders (0)' },
              ]}
            />
          </div>

          {/* Sort Dropdown */}
          <div className="w-48">
            <CustomSelect
              variant="sm"
              searchable={false}
              value={sortBy}
              onChange={(v) => setSortBy(v as SortOption)}
              icon={<SlidersHorizontal className="size-3.5" />}
              options={[
                { value: 'orders_desc', label: 'Orders (High to Low)' },
                { value: 'spend_desc', label: 'Spend (High to Low)' },
                { value: 'recent_desc', label: 'Most Recent Order' },
                { value: 'name_asc', label: 'Name (A-Z)' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Main Table */}
      {loading ? (
        <LoadingSkeleton variant="table" count={8} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Failed to load customers"
          onRetry={() => loadCustomers()}
        />
      ) : filteredCustomers.length === 0 ? (
        <EmptyState
          title="No customers found"
          description={
            searchQuery || loyaltyFilter !== 'all'
              ? 'No customers match your search criteria. Try modifying your filters.'
              : 'Your customer directory is currently empty.'
          }
          icon={Users}
          action={
            searchQuery || loyaltyFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setLoyaltyFilter('all');
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
              >
                Reset Filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-950/60 border-b border-slate-800 text-xs uppercase font-semibold text-slate-400 tracking-wider">
                <tr>
                  <th className="py-3.5 px-4">Customer</th>
                  <th className="py-3.5 px-4">Phone Number</th>
                  <th className="py-3.5 px-4">Delivery Address</th>
                  <th className="py-3.5 px-4">Orders</th>
                  <th className="py-3.5 px-4">Total Spend</th>
                  <th className="py-3.5 px-4">Last Order</th>
                  <th className="py-3.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredCustomers.map((c) => {
                  const isCopied = copiedId === c.id;
                  const displayName = c.name || c.full_name;
                  const displayAddress = c.delivery_address || c.default_address;
                  const displayPhone = c.phone;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedCustomer(c)}
                      className="hover:bg-slate-800/40 transition-colors cursor-pointer group"
                    >
                      {/* Name & Avatar */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-brand-500/12 border border-brand-500/25 text-brand-400 font-bold flex items-center justify-center text-xs shrink-0 group-hover:border-brand-500/50 transition-colors">
                            {initials(displayName)}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-100 group-hover:text-brand-400 transition-colors flex items-center gap-2">
                              <span>{displayName}</span>
                              {c.orders_count >= 5 && (
                                <span className="px-1.5 py-0.2 rounded bg-brand-500/15 text-brand-400 text-[10px] font-bold">
                                  VIP
                                </span>
                              )}
                            </div>
                            {(c.notes || c.telegram_username) && (
                              <div className="text-xs text-slate-500 line-clamp-1 max-w-xs">
                                {c.notes || `@${c.telegram_username}`}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Phone with copy button */}
                      <td className="py-3.5 px-4">
                        <div className="inline-flex items-center gap-2">
                          <span className="font-mono text-xs text-slate-300">{displayPhone || '—'}</span>
                          {displayPhone && (
                            <button
                              type="button"
                              onClick={(e) => handleCopyPhone(e, displayPhone, c.id)}
                              className="p-1 rounded text-slate-500 hover:text-white transition-colors"
                              title="Copy phone number"
                            >
                              {isCopied ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Address */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 text-xs text-slate-400 max-w-xs truncate">
                          <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span className="truncate">{displayAddress || '—'}</span>
                        </div>
                      </td>

                      {/* Orders Count */}
                      <td className="py-3.5 px-4 font-mono">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                            c.orders_count >= 5
                              ? 'bg-amber-500/10 border border-amber-500/20 text-amber-400'
                              : c.orders_count > 1
                              ? 'bg-sky-500/10 border border-sky-500/20 text-sky-400'
                              : c.orders_count === 1
                              ? 'bg-slate-800 border border-slate-700 text-slate-300'
                              : 'bg-slate-900 border border-slate-800 text-slate-500'
                          }`}
                        >
                          {c.orders_count} {c.orders_count === 1 ? 'order' : 'orders'}
                        </span>
                      </td>

                      {/* Total Spend */}
                      <td className="py-3.5 px-4 font-mono font-bold text-white">
                        {formatCurrency(c.total_spend)}
                      </td>

                      {/* Last Order Date */}
                      <td className="py-3.5 px-4 text-xs text-slate-400">
                        {c.last_order_at ? (
                          <div>
                            <div>{formatRelativeTime(c.last_order_at)}</div>
                            <div className="text-[11px] text-slate-500">
                              {formatDateTime(c.last_order_at)}
                            </div>
                          </div>
                        ) : (
                          'Never'
                        )}
                      </td>

                      {/* Action */}
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCustomer(c);
                          }}
                          className="btn-secondary px-3 py-1.5 text-xs group-hover:border-brand-500/40 group-hover:text-brand-400"
                        >
                          <span>History</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Customer History Drawer */}
      <CustomerHistoryDrawer
        customer={selectedCustomer}
        isOpen={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        onOpenOrderDetails={(orderId) => setInspectedOrderId(orderId)}
      />

      {/* Sub-Drawer: Order Details when clicked from customer history */}
      <OrderDetailsDrawer
        orderId={inspectedOrderId}
        isOpen={Boolean(inspectedOrderId)}
        onClose={() => setInspectedOrderId(null)}
        onOrderUpdated={() => {
          loadCustomers();
        }}
      />
    </div>
  );
}
