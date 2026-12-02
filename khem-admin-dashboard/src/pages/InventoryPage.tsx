import { useState, useMemo, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Package,
  PackagePlus,
  History,
  AlertTriangle,
  Search,
  Plus,
  RefreshCw,
  RotateCcw,
  Receipt,
  Layers,
  ShieldCheck,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import { khemApi, getErrorMessage, resolveStockStatus } from '../services/khemApi';
import type {
  InventoryStatus,
  InventoryMovementWithIngredient,
  UUID,
} from '../types/database';
import { formatDateTime, formatRelativeTime, formatNumber } from '../lib/format';
import { StockStatusBadge, MovementTypeBadge } from '../components/ui/StatusBadge';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { OrderDetailsDrawer } from '../components/orders/OrderDetailsDrawer';
import { RecordMovementModal } from '../components/inventory/RecordMovementModal';
import { AddIngredientModal } from '../components/inventory/AddIngredientModal';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

type ViewTab = 'status' | 'movements';
type StatusFilter = 'all' | 'out_of_stock' | 'low_stock' | 'in_stock';
type MovementFilter = 'all' | 'consumption' | 'purchase' | 'waste' | 'adjustment';
type DateRangeFilter = 'all' | '24h' | '7d' | '30d';
type SourceFilter = 'all' | 'admin' | 'kitchen';

export function InventoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Tab State
  const [activeTab, setActiveTab] = useState<ViewTab>('status');

  // Inventory Status data state
  const [inventory, setInventory] = useState<InventoryStatus[]>([]);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [errorStatus, setErrorStatus] = useState<string | null>(null);

  // Inventory Movements data state
  const [movements, setMovements] = useState<InventoryMovementWithIngredient[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(true);
  const [errorMovements, setErrorMovements] = useState<string | null>(null);

  // Global refreshing state
  const [refreshing, setRefreshing] = useState(false);

  // Filters for Status Tab
  const [searchQuery, setSearchQuery] = useState('');
  const [showLowStockOnly, setShowLowStockOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Filters for Movements Tab
  const [movementSearch, setMovementSearch] = useState('');
  const [movementTypeFilter, setMovementTypeFilter] = useState<MovementFilter>('all');
  const [dateRangeFilter, setDateRangeFilter] = useState<DateRangeFilter>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');

  // Drawer & Modal states
  const [selectedOrderId, setSelectedOrderId] = useState<UUID | null>(null);
  const [isOrderDrawerOpen, setIsOrderDrawerOpen] = useState(false);
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [isAddIngredientOpen, setIsAddIngredientOpen] = useState(false);
  const [restockTargetIngredientId, setRestockTargetIngredientId] = useState<UUID | null>(null);

  /* ---------------- Data Fetching ---------------- */

  const loadData = useCallback(async (isSilent = false) => {
    if (!isSilent) setRefreshing(true);
    setErrorStatus(null);
    setErrorMovements(null);

    try {
      const [statusData, movementsData] = await Promise.all([
        khemApi.getInventoryStatus(),
        khemApi.listInventoryMovements(100),
      ]);
      setInventory(statusData);
      setMovements(movementsData);
    } catch (err) {
      const msg = getErrorMessage(err);
      setErrorStatus(msg);
      setErrorMovements(msg);
    } finally {
      setLoadingStatus(false);
      setLoadingMovements(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadData(false);
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  useRealtimeSync(['ingredients', 'inventory_status', 'inventory_movements', 'orders'], () => {
    void loadData(true);
  });

  // Command Palette / Activity Bell deep-link: ?restock=<id>&q=<name> or ?tab=movements&type=waste
  useEffect(() => {
    const restockId = searchParams.get('restock');
    const q = searchParams.get('q');
    const tabParam = searchParams.get('tab');
    const typeParam = searchParams.get('type');
    if (!restockId && !q && !tabParam && !typeParam) return;

    if (tabParam === 'movements') {
      setActiveTab('movements');
      if (
        typeParam === 'waste' ||
        typeParam === 'purchase' ||
        typeParam === 'consumption' ||
        typeParam === 'adjustment'
      ) {
        setMovementTypeFilter(typeParam);
      }
      setSearchParams({}, { replace: true });
      return;
    }

    if (q) setSearchQuery(q);
    if (restockId) {
      if (inventory.length === 0) return;
      setActiveTab('status');
      setRestockTargetIngredientId(restockId);
      setIsRecordModalOpen(true);
    }
    setSearchParams({}, { replace: true });
  }, [searchParams, inventory, setSearchParams]);

  /* ---------------- Computed & Normalized Inventory ---------------- */

  const normalizedInventory = useMemo(() => {
    return inventory.map((item) => {
      const minStock = Number(item.minimum_stock ?? item.reorder_level ?? 0);
      const currentStock = Number(item.current_stock ?? 0);
      const computedStatus = resolveStockStatus(currentStock, minStock, item.stock_status);

      return {
        ...item,
        current_stock: currentStock,
        minimum_stock: minStock,
        reorder_level: minStock,
        stock_status: computedStatus,
      };
    });
  }, [inventory]);

  /* ---------------- KPI & Alert Calculations ---------------- */

  const kpis = useMemo(() => {
    const total = normalizedInventory.length;
    const outOfStock = normalizedInventory.filter((i) => i.stock_status === 'out_of_stock').length;
    const lowStock = normalizedInventory.filter((i) => i.stock_status === 'low_stock').length;
    const inStock = normalizedInventory.filter((i) => i.stock_status === 'in_stock').length;
    const belowThreshold = outOfStock + lowStock;

    return {
      total,
      outOfStock,
      lowStock,
      inStock,
      belowThreshold,
      healthyPct: total > 0 ? Math.round((inStock / total) * 100) : 100,
    };
  }, [normalizedInventory]);

  /* ---------------- Filtered Inventory Status ---------------- */

  const filteredInventory = useMemo(() => {
    return normalizedInventory.filter((item) => {
      // Search term
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesUnit = item.unit.toLowerCase().includes(q);
        if (!matchesName && !matchesUnit) return false;
      }

      // Show low stock only toggle
      if (showLowStockOnly) {
        if (item.stock_status === 'in_stock') return false;
      }

      // Explicit status tab filter
      if (statusFilter !== 'all') {
        if (item.stock_status !== statusFilter) return false;
      }

      return true;
    });
  }, [normalizedInventory, searchQuery, showLowStockOnly, statusFilter]);

  /* ---------------- Filtered Movements ---------------- */

  const filteredMovements = useMemo(() => {
    const now = Date.now();
    const cutoffMs =
      dateRangeFilter === '24h'
        ? now - 24 * 60 * 60 * 1000
        : dateRangeFilter === '7d'
          ? now - 7 * 24 * 60 * 60 * 1000
          : dateRangeFilter === '30d'
            ? now - 30 * 24 * 60 * 60 * 1000
            : 0;

    return movements.filter((m) => {
      if (cutoffMs > 0) {
        const ts = new Date(m.created_at).getTime();
        if (!Number.isFinite(ts) || ts < cutoffMs) return false;
      }

      if (sourceFilter === 'admin' && (m.reference_order_id || m.movement_type === 'consumption')) {
        return false;
      }
      if (sourceFilter === 'kitchen' && !m.reference_order_id && m.movement_type !== 'consumption') {
        return false;
      }

      if (movementSearch.trim()) {
        const q = movementSearch.toLowerCase().trim();
        const ingName = m.ingredient?.name.toLowerCase() ?? '';
        const orderNum = m.order?.order_number ? String(m.order.order_number) : '';
        const note = m.note?.toLowerCase() ?? '';
        if (!ingName.includes(q) && !orderNum.includes(q) && !note.includes(q)) {
          return false;
        }
      }

      if (movementTypeFilter !== 'all') {
        if (m.movement_type !== movementTypeFilter) return false;
      }

      return true;
    });
  }, [movements, movementSearch, movementTypeFilter, dateRangeFilter, sourceFilter]);

  /* ---------------- Actions ---------------- */

  const openOrderDrawer = (orderId: UUID) => {
    setSelectedOrderId(orderId);
    setIsOrderDrawerOpen(true);
  };

  const openRestockModal = (ingredientId?: UUID) => {
    setRestockTargetIngredientId(ingredientId ?? null);
    setIsRecordModalOpen(true);
  };

  const handleResetStatusFilters = () => {
    setSearchQuery('');
    setShowLowStockOnly(false);
    setStatusFilter('all');
  };

  const handleResetMovementFilters = () => {
    setMovementSearch('');
    setMovementTypeFilter('all');
    setDateRangeFilter('all');
    setSourceFilter('all');
  };

  const handleMovementRecorded = (ingredientId?: UUID, newStock?: number) => {
    if (ingredientId && newStock !== undefined) {
      setInventory((prev) =>
        prev.map((item) => {
          if (item.ingredient_id === ingredientId) {
            const minStock = Number(item.minimum_stock ?? item.reorder_level ?? 0);
            return {
              ...item,
              current_stock: newStock,
              stock_status: resolveStockStatus(newStock, minStock, item.stock_status),
              last_movement_at: new Date().toISOString(),
            };
          }
          return item;
        }),
      );
    }
    void loadData(true);
  };

  return (
    <div className="space-y-6">
      {/* Page Title & Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold tracking-tight text-slate-100">Inventory & Stock Control</h2>
            <span className="rounded-md bg-brand-500/10 px-2 py-0.5 font-mono text-xs font-semibold text-brand-300 ring-1 ring-brand-500/20">
              Live Stock Ledger
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Real-time ingredient levels from <code className="font-mono text-brand-400">inventory_status</code> view & audit trail from <code className="font-mono text-brand-400">inventory_movements</code>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            id="inventory-refresh-btn"
            onClick={() => loadData(false)}
            disabled={refreshing}
            className="btn-secondary px-3.5 py-2 text-xs"
            title="Refresh inventory"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{refreshing ? 'Syncing...' : 'Refresh'}</span>
          </button>

          <button
            id="inventory-add-ingredient-btn"
            onClick={() => setIsAddIngredientOpen(true)}
            className="btn-secondary px-3.5 py-2 text-xs font-semibold border-brand-500/30 text-brand-300 hover:bg-brand-500/10"
          >
            <PackagePlus className="size-4 text-brand-400" />
            <span>New Ingredient</span>
          </button>

          <button
            id="inventory-record-movement-btn"
            onClick={() => openRestockModal()}
            className="btn-primary px-4 py-2 text-xs font-semibold"
          >
            <Plus className="size-4" />
            <span>Record Movement / Restock</span>
          </button>
        </div>
      </div>

      {/* Requirement 2: Top Alert Banner for Low / Critical Stock */}
      {kpis.belowThreshold > 0 ? (
        <div className="relative overflow-hidden rounded-2xl border border-amber-500/40 bg-gradient-to-r from-amber-950/40 via-amber-900/20 to-slate-900/60 p-4 sm:p-5 shadow-lg shadow-amber-950/30 backdrop-blur-xl">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40">
                <AlertTriangle className="size-5" />
                <span className="absolute -top-1 -right-1 flex size-3">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-rose-400 opacity-75" />
                  <span className="relative inline-flex size-3 rounded-full bg-rose-500" />
                </span>
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">
                    {kpis.belowThreshold} {kpis.belowThreshold === 1 ? 'ingredient requires' : 'ingredients require'} restocking attention
                  </h3>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    {kpis.outOfStock > 0 && (
                      <span className="rounded-full bg-rose-500/20 px-2 py-0.5 font-medium text-rose-300 ring-1 ring-rose-500/30">
                        {kpis.outOfStock} Critical (Out of Stock)
                      </span>
                    )}
                    {kpis.lowStock > 0 && (
                      <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-medium text-amber-300 ring-1 ring-amber-500/30">
                        {kpis.lowStock} Low Stock Warning
                      </span>
                    )}
                  </div>
                </div>
                <p className="mt-0.5 text-xs text-slate-400">
                  Ingredients at or below minimum threshold can block order preparation (<code className="font-mono text-slate-300">prepare_order</code> RPC checks stock).
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  setActiveTab('status');
                  setShowLowStockOnly(true);
                }}
                className={`btn-secondary text-xs py-1.5 px-3 border-amber-500/30 ${
                  showLowStockOnly ? 'bg-amber-500/20 text-amber-200' : 'text-amber-300 hover:bg-amber-500/10'
                }`}
              >
                {showLowStockOnly ? 'Viewing Low Stock' : 'Filter Low Stock Items'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 text-xs text-emerald-300 backdrop-blur-xl">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
          <p className="flex-1">
            <span className="font-medium text-slate-100">All inventory levels are healthy.</span> All {kpis.total} tracked ingredients are currently above their configured minimum stock thresholds.
          </p>
        </div>
      )}

      {/* KPI Cards Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <div className="card p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Total Ingredients</span>
            <Package className="size-4 text-slate-500" />
          </div>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-100 tabular-nums">{kpis.total}</p>
          <p className="mt-1 text-[11px] text-slate-500">Tracked in restaurant</p>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">In Stock (Healthy)</span>
            <ShieldCheck className="size-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-extrabold tracking-tight text-emerald-400 tabular-nums">{kpis.inStock}</p>
          <p className="mt-1 text-[11px] text-slate-500"><span className="font-mono font-semibold">{kpis.healthyPct}%</span> safe stock margin</p>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Low Stock Warning</span>
            <AlertTriangle className="size-4 text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-extrabold tracking-tight text-amber-400 tabular-nums">{kpis.lowStock}</p>
          <p className="mt-1 text-[11px] text-slate-500">At or below reorder level</p>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Out of Stock (Critical)</span>
            <div className="size-2 rounded-full bg-rose-500" />
          </div>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-extrabold tracking-tight text-rose-400 tabular-nums">{kpis.outOfStock}</p>
          <p className="mt-1 text-[11px] text-slate-500">Immediate restock required</p>
        </div>
      </div>

      {/* Segmented Tab Controls */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-px">
        <button
          id="tab-inventory-status"
          onClick={() => setActiveTab('status')}
          className={`relative flex items-center gap-2 px-4 py-3 text-sm font-semibold transition ${
            activeTab === 'status'
              ? 'text-brand-300 border-b-2 border-brand-500 -mb-px'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Package className="size-4" />
          <span>Stock Health & Levels</span>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
            {inventory.length}
          </span>
        </button>

        <button
          id="tab-inventory-movements"
          onClick={() => setActiveTab('movements')}
          className={`relative flex items-center gap-2 px-4 py-3 text-sm font-semibold transition ${
            activeTab === 'movements'
              ? 'text-brand-300 border-b-2 border-brand-500 -mb-px'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <History className="size-4" />
          <span>Movements & Audit Log</span>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
            {movements.length}
          </span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: Stock Health & Status View (inventory_status)                       */}
      {/* ========================================================================= */}
      {activeTab === 'status' && (
        <div className="space-y-4">
          {/* Controls Bar: Search & Quick Low Stock Toggle */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
              <input
                id="inventory-search-input"
                type="text"
                placeholder="Search ingredients by name or unit..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2 pr-3 pl-10 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 hover:text-slate-300"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Quick Filter: Show Low Stock Only & Status Pills */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                id="inventory-low-stock-toggle"
                onClick={() => setShowLowStockOnly((prev) => !prev)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  showLowStockOnly
                    ? 'border-amber-500/50 bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <AlertTriangle className={`size-3.5 ${showLowStockOnly ? 'text-amber-400' : 'text-slate-500'}`} />
                <span>Show Low Stock Only</span>
                {kpis.belowThreshold > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                      showLowStockOnly ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {kpis.belowThreshold}
                  </span>
                )}
              </button>

              <div className="h-5 w-px bg-slate-800 hidden sm:block" />

              <div className="flex items-center rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-xs">
                {(['all', 'out_of_stock', 'low_stock', 'in_stock'] as StatusFilter[]).map((tab) => {
                  const label =
                    tab === 'all'
                      ? 'All'
                      : tab === 'out_of_stock'
                      ? 'Out of Stock'
                      : tab === 'low_stock'
                      ? 'Low Stock'
                      : 'In Stock';
                  return (
                    <button
                      key={tab}
                      onClick={() => setStatusFilter(tab)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        statusFilter === tab
                          ? 'bg-slate-800 text-slate-100 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Table Container */}
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40 backdrop-blur-xl">
            {loadingStatus ? (
              <div className="p-6">
                <LoadingSkeleton variant="table" count={7} />
              </div>
            ) : errorStatus ? (
              <div className="p-8">
                <ErrorState
                  title="Failed to load inventory status"
                  error={errorStatus}
                  onRetry={() => loadData(false)}
                />
              </div>
            ) : filteredInventory.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={Package}
                  title="No ingredients found"
                  description={
                    searchQuery || showLowStockOnly || statusFilter !== 'all'
                      ? 'No ingredients match your active filters or search terms.'
                      : 'No ingredients have been configured in the database.'
                  }
                  action={
                    searchQuery || showLowStockOnly || statusFilter !== 'all' ? (
                      <button onClick={handleResetStatusFilters} className="btn-secondary text-xs">
                        <RotateCcw className="size-3.5" />
                        Reset Filters
                      </button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-slate-950/60 font-mono text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="px-5 py-3.5">Ingredient</th>
                      <th className="px-4 py-3.5">Current Stock</th>
                      <th className="px-4 py-3.5">Min Threshold</th>
                      <th className="px-4 py-3.5 min-w-[160px]">Stock Level Health</th>
                      <th className="px-4 py-3.5">Status</th>
                      <th className="px-4 py-3.5">Last Movement</th>
                      <th className="px-4 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {filteredInventory.map((item) => {
                      const minStock = item.minimum_stock ?? item.reorder_level ?? 0;
                      const ratio = minStock > 0 ? (item.current_stock / minStock) * 100 : 100;
                      const isCritical = item.stock_status === 'out_of_stock';
                      const isLow = item.stock_status === 'low_stock';

                      return (
                        <tr
                          key={item.ingredient_id}
                          className={`transition hover:bg-slate-800/40 ${
                            isCritical ? 'bg-rose-950/10' : isLow ? 'bg-amber-950/10' : ''
                          }`}
                        >
                          {/* Ingredient Name */}
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-3">
                              <div
                                className={`grid size-9 shrink-0 place-items-center rounded-xl border text-xs font-bold ${
                                  isCritical
                                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                                    : isLow
                                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                                    : 'border-slate-800 bg-slate-950 text-slate-300'
                                }`}
                              >
                                {item.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <p className="font-semibold text-slate-100">{item.name}</p>
                                <p className="font-mono text-[11px] text-slate-500">Unit: {item.unit}</p>
                              </div>
                            </div>
                          </td>

                          {/* Current Stock */}
                          <td className="px-4 py-4 font-mono font-bold text-sm">
                            <span
                              className={
                                isCritical
                                  ? 'text-rose-400 font-extrabold'
                                  : isLow
                                  ? 'text-amber-400'
                                  : 'text-slate-100'
                              }
                            >
                              {formatNumber(item.current_stock)}
                            </span>
                            <span className="ml-1 text-xs font-normal text-slate-400">{item.unit}</span>
                          </td>

                          {/* Min Stock Threshold */}
                          <td className="px-4 py-4 font-mono text-slate-400">
                            <span>{formatNumber(minStock)}</span>
                            <span className="ml-1 text-slate-500 text-[11px]">{item.unit}</span>
                          </td>

                          {/* Visual Stock Level Progress Bar */}
                          <td className="px-4 py-4">
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                                <span>{Math.round(ratio)}% of min</span>
                                <span>
                                  {item.current_stock} / {minStock}
                                </span>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    isCritical
                                      ? 'w-1 bg-rose-500'
                                      : isLow
                                      ? 'bg-amber-400'
                                      : 'bg-emerald-400'
                                  }`}
                                  style={{ width: `${Math.min(Math.max(ratio, isCritical ? 2 : 5), 100)}%` }}
                                />
                              </div>
                            </div>
                          </td>

                          {/* Stock Health Status Badge */}
                          <td className="px-4 py-4">
                            <StockStatusBadge status={item.stock_status} />
                          </td>

                          {/* Last Movement Timestamp */}
                          <td className="px-4 py-4 text-slate-400">
                            {item.last_movement_at ? (
                              <div className="flex items-center gap-1.5 text-slate-400">
                                <Clock className="size-3 text-slate-500" />
                                <span>{formatRelativeTime(item.last_movement_at)}</span>
                              </div>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>

                          {/* Action Button: Quick Restock */}
                          <td className="px-4 py-4 text-right">
                            <button
                              id={`restock-btn-${item.ingredient_id}`}
                              onClick={() => openRestockModal(item.ingredient_id)}
                              className="btn-secondary px-3 py-1 text-xs text-brand-300 border-brand-500/20 hover:bg-brand-500/10"
                            >
                              <Plus className="size-3" />
                              <span>Restock</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: Inventory Movements & Audit Log (inventory_movements)              */}
      {/* ========================================================================= */}
      {activeTab === 'movements' && (
        <div className="space-y-4">
          {/* Controls Bar: Search, Date Range, Source & Movement Type Filters */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5 backdrop-blur-xl">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {/* Search Input */}
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="movement-search-input"
                  type="text"
                  placeholder="Search audit trail by ingredient, order #, or note..."
                  value={movementSearch}
                  onChange={(e) => setMovementSearch(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2 pr-3 pl-10 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
                {movementSearch && (
                  <button
                    onClick={() => setMovementSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 hover:text-slate-300"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Timeframe Filter Pills (Last 24h / 7d / 30d / All Time) */}
              <div className="flex flex-wrap items-center rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-xs">
                {(
                  [
                    { id: '24h', label: 'Last 24h' },
                    { id: '7d', label: 'Last 7 Days' },
                    { id: '30d', label: 'Last 30 Days' },
                    { id: 'all', label: 'All Time' },
                  ] as const
                ).map((range) => (
                  <button
                    key={range.id}
                    type="button"
                    onClick={() => setDateRangeFilter(range.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      dateRangeFilter === range.id
                        ? 'keep-white bg-brand-500 text-white shadow-xs'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {range.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Bottom Filter Row: Source (Admin Manual vs Kitchen) & Movement Type */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-3">
              <div className="flex flex-wrap items-center rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-xs">
                {(
                  [
                    { id: 'all', label: 'All Logs' },
                    { id: 'admin', label: 'Admin Manual' },
                    { id: 'kitchen', label: 'Kitchen Order Usage' },
                  ] as const
                ).map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setSourceFilter(src.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      sourceFilter === src.id
                        ? 'bg-slate-800 text-slate-100 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {src.label}
                  </button>
                ))}
              </div>

              {/* Movement Type Filter Tabs */}
              <div className="flex flex-wrap items-center rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-xs">
                {(['all', 'purchase', 'consumption', 'waste', 'adjustment'] as MovementFilter[]).map((type) => {
                  const label =
                    type === 'all'
                      ? 'All Types'
                      : type === 'consumption'
                      ? 'Order Deductions'
                      : type === 'purchase'
                      ? 'Restocks'
                      : type === 'waste'
                      ? 'Waste'
                      : 'Adjustments';
                  return (
                    <button
                      key={type}
                      onClick={() => setMovementTypeFilter(type)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        movementTypeFilter === type
                          ? 'bg-slate-800 text-slate-100 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Movements Audit Log Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40 backdrop-blur-xl">
            {loadingMovements ? (
              <div className="p-6">
                <LoadingSkeleton variant="table" count={7} />
              </div>
            ) : errorMovements ? (
              <div className="p-8">
                <ErrorState
                  title="Failed to load stock movements audit log"
                  error={errorMovements}
                  onRetry={() => loadData(false)}
                />
              </div>
            ) : filteredMovements.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={History}
                  title="No movement records found"
                  description={
                    movementSearch || movementTypeFilter !== 'all' || dateRangeFilter !== 'all' || sourceFilter !== 'all'
                      ? 'No audit log entries match your active filters or timeframe.'
                      : 'No inventory movements have been recorded yet. Stock deductions appear when orders are prepared.'
                  }
                  action={
                    movementSearch || movementTypeFilter !== 'all' || dateRangeFilter !== 'all' || sourceFilter !== 'all' ? (
                      <button onClick={handleResetMovementFilters} className="btn-secondary text-xs">
                        <RotateCcw className="size-3.5" />
                        Reset Filters
                      </button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-slate-950/60 font-mono text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="px-5 py-3.5">Timestamp</th>
                      <th className="px-4 py-3.5">Ingredient</th>
                      <th className="px-4 py-3.5">Movement Type</th>
                      <th className="px-4 py-3.5">Quantity Change</th>
                      <th className="px-4 py-3.5">Linked Order / Source</th>
                      <th className="px-5 py-3.5">Audit Note / Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {filteredMovements.map((mv) => {
                      const isNegative =
                        mv.quantity < 0 || mv.movement_type === 'consumption' || mv.movement_type === 'waste';
                      const hasLinkedOrder = Boolean(mv.reference_order_id);
                      const orderNum = mv.order?.order_number;

                      return (
                        <tr key={mv.id} className="transition hover:bg-slate-800/40">
                          {/* Timestamp */}
                          <td className="px-5 py-4">
                            <div>
                              <p className="font-medium text-slate-200">{formatDateTime(mv.created_at)}</p>
                              <p className="font-mono text-[11px] text-slate-500">{formatRelativeTime(mv.created_at)}</p>
                            </div>
                          </td>

                          {/* Ingredient */}
                          <td className="px-4 py-4">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-100">
                                {mv.ingredient?.name ?? 'Unknown Ingredient'}
                              </span>
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                                {mv.ingredient?.unit ?? ''}
                              </span>
                            </div>
                          </td>

                          {/* Movement Type Badge */}
                          <td className="px-4 py-4">
                            <MovementTypeBadge type={mv.movement_type} />
                          </td>

                          {/* Signed Quantity */}
                          <td className="px-4 py-4 font-mono font-bold text-sm">
                            <div className="flex items-center gap-1.5">
                              {isNegative ? (
                                <ArrowDownRight className="size-4 text-rose-400" />
                              ) : (
                                <ArrowUpRight className="size-4 text-emerald-400" />
                              )}
                              <span className={isNegative ? 'text-rose-400' : 'text-emerald-400'}>
                                {isNegative ? '-' : '+'}
                                {formatNumber(Math.abs(mv.quantity))}
                              </span>
                              <span className="text-xs font-normal text-slate-400">
                                {mv.ingredient?.unit ?? ''}
                              </span>
                            </div>
                          </td>

                          {/* Linked Order ID */}
                          <td className="px-4 py-4">
                            {hasLinkedOrder && mv.reference_order_id ? (
                              <button
                                onClick={() => openOrderDrawer(mv.reference_order_id!)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 text-xs font-mono font-medium text-sky-300 hover:bg-sky-500/20 transition"
                                title="Click to view full order details"
                              >
                                <Receipt className="size-3 text-sky-400" />
                                <span>Order #{orderNum ?? mv.reference_order_id.slice(0, 8)}</span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                <Layers className="size-3" />
                                <span>Direct Manual Entry</span>
                              </span>
                            )}
                          </td>

                          {/* Audit Note / Context */}
                          <td className="px-5 py-4 max-w-xs truncate text-slate-300">
                            {mv.note ? (
                              <span>{mv.note}</span>
                            ) : hasLinkedOrder ? (
                              <span className="text-slate-500 italic">Deducted automatically via prepare_order</span>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add New Ingredient Modal */}
      <AddIngredientModal
        isOpen={isAddIngredientOpen}
        onClose={() => setIsAddIngredientOpen(false)}
        onCreated={() => void loadData(true)}
      />

      {/* Record Movement / Restock Modal */}
      <RecordMovementModal
        isOpen={isRecordModalOpen}
        onClose={() => setIsRecordModalOpen(false)}
        ingredients={normalizedInventory.map((i) => ({
          id: i.ingredient_id,
          name: i.name,
          unit: i.unit,
          current_stock: i.current_stock,
        }))}
        preselectedIngredientId={restockTargetIngredientId}
        onMovementRecorded={handleMovementRecorded}
      />

      {/* Linked Order Details Drawer */}
      <OrderDetailsDrawer
        orderId={selectedOrderId}
        isOpen={isOrderDrawerOpen}
        onClose={() => setIsOrderDrawerOpen(false)}
        onOrderUpdated={() => loadData(true)}
      />
    </div>
  );
}
