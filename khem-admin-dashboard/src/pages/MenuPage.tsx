import { useState, useMemo, useEffect, useCallback } from 'react';
import {
  UtensilsCrossed,
  Search,
  Plus,
  RefreshCw,
  LayoutGrid,
  List,
  Clock,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  SlidersHorizontal,
  TrendingUp,
  Percent,
  AlertTriangle,
  Loader2,
  ChefHat,
  Gift,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { khemApi, getErrorMessage } from '../services/khemApi';
import type { MenuItem, RecipeWithIngredient, UUID } from '../types/database';
import { formatCurrency, formatNumber } from '../lib/format';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { MenuItemModal } from '../components/menu/MenuItemModal';
import { OffersManager } from '../components/menu/OffersManager';
import { useToast } from '../components/ui/Toast';
import { CustomSelect } from '../components/ui/CustomSelect';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

type ViewMode = 'grid' | 'table';
type AvailabilityFilter = 'all' | 'available' | 'sold_out';
type SortOption = 'name_asc' | 'name_desc' | 'price_asc' | 'price_desc' | 'prep_asc';

export function MenuPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [items, setItems] = useState<MenuItem[]>([]);
  const [recipes, setRecipes] = useState<RecipeWithIngredient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Filters & layout
  const [activeTab, setActiveTab] = useState<'catalog' | 'offers'>(() =>
    searchParams.get('tab') === 'offers' ? 'offers' : 'catalog',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('name_asc');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');

  // Modals state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [itemToEdit, setItemToEdit] = useState<MenuItem | null>(null);
  const [focusRecipeOnOpen, setFocusRecipeOnOpen] = useState(false);

  // Delete confirmation modal state
  const [itemToDelete, setItemToDelete] = useState<MenuItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Optimistic toggling tracker
  const [togglingIds, setTogglingIds] = useState<Set<UUID>>(new Set());

  // Load menu items & recipe BOM counts
  const loadMenu = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [data, recipeList] = await Promise.all([
        khemApi.listMenuItems(),
        khemApi.listRecipes(),
      ]);
      setItems(data);
      setRecipes(recipeList);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  useRealtimeSync(['menu_items', 'recipes'], () => {
    void loadMenu(true);
  });

  // Command Palette deep-link: ?edit=<menuItemId>&q=<name>
  useEffect(() => {
    const editId = searchParams.get('edit');
    const q = searchParams.get('q');
    if (!editId && !q) return;
    if (q) setSearchQuery(q);
    if (editId) {
      if (items.length === 0) return;
      const found = items.find((it) => it.id === editId);
      if (found) {
        setItemToEdit(found);
        setFocusRecipeOnOpen(false);
        setIsModalOpen(true);
      }
    }
    setSearchParams({}, { replace: true });
  }, [searchParams, items, setSearchParams]);

  // Recipe count per dish
  const recipeCountByDish = useMemo(() => {
    const map = new Map<UUID, number>();
    for (const r of recipes) {
      map.set(r.menu_item_id, (map.get(r.menu_item_id) ?? 0) + 1);
    }
    return map;
  }, [recipes]);

  // Extract unique categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      if (it.category) set.add(it.category);
    });
    return Array.from(set).sort();
  }, [items]);

  // Calculate top KPI statistics
  const stats = useMemo(() => {
    const total = items.length;
    const available = items.filter((i) => i.is_available).length;
    const soldOut = total - available;
    const avgPrice =
      total > 0
        ? items.reduce((acc, curr) => acc + Number(curr.price || 0), 0) / total
        : 0;
    const availabilityRate = total > 0 ? Math.round((available / total) * 100) : 0;

    return { total, available, soldOut, avgPrice, availabilityRate };
  }, [items]);

  // Filter & sort items
  const filteredItems = useMemo(() => {
    return items
      .filter((item) => {
        // Category filter
        if (selectedCategory !== 'All' && item.category !== selectedCategory) {
          return false;
        }

        // Availability filter
        if (availabilityFilter === 'available' && !item.is_available) {
          return false;
        }
        if (availabilityFilter === 'sold_out' && item.is_available) {
          return false;
        }

        // Search query
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchName = item.name.toLowerCase().includes(q);
          const matchDesc = item.description?.toLowerCase().includes(q) ?? false;
          const matchCat = item.category.toLowerCase().includes(q);
          if (!matchName && !matchDesc && !matchCat) return false;
        }

        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'name_asc':
            return a.name.localeCompare(b.name);
          case 'name_desc':
            return b.name.localeCompare(a.name);
          case 'price_asc':
            return Number(a.price) - Number(b.price);
          case 'price_desc':
            return Number(b.price) - Number(a.price);
          case 'prep_asc':
            return (a.prep_time_minutes ?? 999) - (b.prep_time_minutes ?? 999);
          default:
            return 0;
        }
      });
  }, [items, selectedCategory, availabilityFilter, searchQuery, sortBy]);

  // Instant Availability Toggle with Optimistic UI
  const handleToggleAvailability = async (item: MenuItem) => {
    const targetState = !item.is_available;
    const itemId = item.id;

    // Track toggling state
    setTogglingIds((prev) => new Set(prev).add(itemId));

    // Optimistically update
    setItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, is_available: targetState } : i))
    );

    try {
      await khemApi.toggleMenuItemAvailability(itemId, targetState);
      toast.success(
        targetState ? 'Dish is now Available' : 'Dish marked Sold Out',
        `"${item.name}" availability updated.`,
      );
    } catch (err) {
      // Rollback on failure
      setItems((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, is_available: !targetState } : i))
      );
      toast.error('Failed to update availability', getErrorMessage(err));
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (item: MenuItem, focusRecipe = false) => {
    setItemToEdit(item);
    setFocusRecipeOnOpen(focusRecipe);
    setIsModalOpen(true);
  };

  // Open Create Modal
  const handleOpenCreate = () => {
    setItemToEdit(null);
    setFocusRecipeOnOpen(false);
    setIsModalOpen(true);
  };

  // Callback when item saved (created or updated)
  const handleItemSaved = (saved: MenuItem, isNew: boolean) => {
    if (isNew) {
      setItems((prev) => [saved, ...prev]);
    } else {
      setItems((prev) => prev.map((i) => (i.id === saved.id ? saved : i)));
    }
    void loadMenu(true);
  };

  // Delete Action
  const handleDeleteConfirm = async () => {
    if (!itemToDelete) return;
    try {
      setDeleting(true);
      await khemApi.deleteMenuItem(itemToDelete.id);
      setItems((prev) => prev.filter((i) => i.id !== itemToDelete.id));
      toast.success('Menu item deleted', `"${itemToDelete.name}" was removed from the catalog.`);
      setItemToDelete(null);
    } catch (err) {
      toast.error('Failed to delete dish', getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Title & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-3">
            <span className="p-2 rounded-xl bg-brand-500/12 border border-brand-500/20 text-brand-400">
              <UtensilsCrossed className="w-5 h-5" />
            </span>
            Menu Management
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Manage your dishes, pricing, preparation times, and instant kitchen availability.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/recipes"
            className="btn-secondary px-3.5 py-2.5 text-xs font-semibold"
            title="Open full Recipes & Bill of Materials matrix"
          >
            <ChefHat className="w-4 h-4 text-brand-400" />
            <span>Recipes Matrix</span>
          </Link>

          <button
            type="button"
            onClick={() => loadMenu(true)}
            disabled={refreshing || loading}
            className="btn-secondary p-2.5"
            title="Refresh menu catalog"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-brand-400' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleOpenCreate}
            className="btn-primary px-4 py-2.5 text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>Add Menu Item</span>
          </button>
        </div>
      </div>

      {/* Top Segmented Tab Switcher: Menu Catalog vs Special Offers & Promos */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/70 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'catalog'
                ? 'keep-white bg-brand-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <UtensilsCrossed className="size-3.5" />
            <span>Menu Catalog</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('offers')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'offers'
                ? 'keep-white bg-brand-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Gift className="size-3.5" />
            <span>Special Offers &amp; Free Gifts</span>
          </button>
        </div>
      </div>

      {activeTab === 'offers' ? (
        <OffersManager menuItems={items} />
      ) : (
        <>
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Dishes */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Dishes</span>
            <UtensilsCrossed className="w-4 h-4 text-slate-400" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-extrabold text-white tracking-tight tabular-nums">
            {formatNumber(stats.total)}
          </div>
          <div className="text-xs text-slate-400 mt-1 flex items-center gap-1.5">
            <span>Across</span>
            <span className="font-mono font-semibold text-slate-200">{categories.length}</span>
            <span>categories</span>
          </div>
        </div>

        {/* Available to Order */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Available Now</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-extrabold text-emerald-400 tracking-tight tabular-nums">
            {formatNumber(stats.available)}
          </div>
          <div className="text-xs text-emerald-400/80 mt-1 flex items-center gap-1">
            <Percent className="w-3.5 h-3.5" />
            <span><span className="font-mono font-semibold">{stats.availabilityRate}%</span> of catalog active</span>
          </div>
        </div>

        {/* Sold Out / Inactive */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Sold Out / Hidden</span>
            <XCircle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-extrabold text-rose-400 tracking-tight tabular-nums">
            {formatNumber(stats.soldOut)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {stats.soldOut > 0 ? 'Blocked on Telegram & Web' : 'All dishes in stock'}
          </div>
        </div>

        {/* Average Dish Price */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Average Price</span>
            <TrendingUp className="w-4 h-4 text-amber-400" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-extrabold text-white tracking-tight tabular-nums">
            {formatCurrency(stats.avgPrice)}
          </div>
          <div className="text-xs text-slate-400 mt-1">Authorized menu average</div>
        </div>
      </div>

      {/* Filter and Control Bar */}
      <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4">
        {/* Top row: Search, Dropdowns, View Switch */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search dishes by name, description, or category..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500 text-sm transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Availability filter */}
            <div className="w-40">
              <CustomSelect
                variant="sm"
                searchable={false}
                value={availabilityFilter}
                onChange={(v) => setAvailabilityFilter(v as AvailabilityFilter)}
                icon={<SlidersHorizontal className="size-3.5" />}
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'available', label: 'Available Only' },
                  { value: 'sold_out', label: 'Sold Out Only' },
                ]}
              />
            </div>

            {/* Sort Dropdown */}
            <div className="w-44">
              <CustomSelect
                variant="sm"
                searchable={false}
                value={sortBy}
                onChange={(v) => setSortBy(v as SortOption)}
                icon={<SlidersHorizontal className="size-3.5" />}
                options={[
                  { value: 'name_asc', label: 'Name (A-Z)' },
                  { value: 'name_desc', label: 'Name (Z-A)' },
                  { value: 'price_asc', label: 'Price (Low to High)' },
                  { value: 'price_desc', label: 'Price (High to Low)' },
                  { value: 'prep_asc', label: 'Prep Time (Fastest)' },
                ]}
              />
            </div>

            {/* View Mode Toggle Buttons */}
            <div className="flex items-center p-1 rounded-xl bg-slate-950/70 border border-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'grid'
                    ? 'keep-white bg-brand-500 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Grid view"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'table'
                    ? 'keep-white bg-brand-500 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Table view"
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1 scrollbar-thin">
          <button
            type="button"
            onClick={() => setSelectedCategory('All')}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-all ${
              selectedCategory === 'All'
                ? 'keep-white bg-brand-500 text-white font-semibold shadow-xs'
                : 'bg-slate-950/60 text-slate-400 hover:text-slate-100 hover:bg-slate-800 border border-slate-800/80'
            }`}
          >
            All Categories ({items.length})
          </button>
          {categories.map((cat) => {
            const count = items.filter((i) => i.category === cat).length;
            const isSelected = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-all ${
                  isSelected
                    ? 'keep-white bg-brand-500 text-white font-semibold shadow-xs'
                    : 'bg-slate-950/60 text-slate-400 hover:text-slate-100 hover:bg-slate-800 border border-slate-800/80'
                }`}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Area */}
      {loading ? (
        <LoadingSkeleton variant={viewMode === 'grid' ? 'cards' : 'table'} count={viewMode === 'grid' ? 6 : 8} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Failed to load menu items"
          onRetry={() => loadMenu()}
        />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          title="No menu items found"
          description={
            searchQuery || selectedCategory !== 'All' || availabilityFilter !== 'all'
              ? 'No dishes match your active filters. Try clearing the search or switching categories.'
              : 'Your menu catalog is currently empty. Click "Add Menu Item" above to create your first dish.'
          }
          icon={UtensilsCrossed}
          action={
            searchQuery || selectedCategory !== 'All' || availabilityFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('All');
                  setAvailabilityFilter('all');
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
              >
                Reset All Filters
              </button>
            ) : undefined
          }
        />
      ) : viewMode === 'grid' ? (
        /* Grid Cards View */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredItems.map((item) => {
            const isToggling = togglingIds.has(item.id);
            return (
              <div
                key={item.id}
                className="group rounded-2xl bg-slate-900/80 border border-slate-800 hover:border-slate-700/80 transition-all duration-200 flex flex-col justify-between overflow-hidden shadow-lg hover:shadow-amber-500/5"
              >
                {/* Card Top: Category, Prep Time, Actions */}
                <div className="p-5 pb-3">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="px-2.5 py-1 rounded-lg bg-brand-500/12 border border-brand-500/20 text-brand-400 text-xs font-semibold">
                      {item.category}
                    </span>
                    <div className="flex items-center gap-1.5 opacity-90 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item, true)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          (recipeCountByDish.get(item.id) ?? 0) > 0
                            ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 border border-amber-500/25'
                        }`}
                        title="Edit recipe ingredients (BOM)"
                      >
                        <ChefHat className="w-3.5 h-3.5" />
                        <span>
                          {(recipeCountByDish.get(item.id) ?? 0) > 0
                            ? `${recipeCountByDish.get(item.id)} ing.`
                            : 'Add Recipe'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item, false)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                        title="Edit dish"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setItemToDelete(item)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        title="Delete dish"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Name and Price */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-slate-100 text-base leading-snug group-hover:text-brand-400 transition-colors">
                        {item.name}
                      </h3>
                      {!item.is_available && item.auto_86_disabled && (
                        <span
                          className="mt-1 inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-300"
                          title={item.auto_86_reason || 'Automatically paused by Stock Guardian due to depleted ingredient stock'}
                        >
                          <AlertTriangle className="w-3 h-3 text-rose-400" />
                          <span>{item.auto_86_reason || 'Auto-86 (Out of Stock)'}</span>
                        </span>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-base font-bold text-white font-mono">
                        {formatCurrency(item.price)}
                      </span>
                    </div>
                  </div>

                  {/* Description */}
                  <p className="text-xs text-slate-400 mt-2 line-clamp-2 leading-relaxed min-h-[2rem]">
                    {item.description || 'No detailed recipe description provided.'}
                  </p>
                </div>

                {/* Card Bottom: Prep Time & Availability Switch */}
                <div className="px-5 py-3.5 bg-slate-950/40 border-t border-slate-800/80 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    <span>{item.prep_time_minutes ? `${item.prep_time_minutes} min prep` : 'Instant'}</span>
                  </div>

                  {/* Availability Toggle Switch */}
                  <button
                    type="button"
                    disabled={isToggling}
                    onClick={() => handleToggleAvailability(item)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all ${
                      item.is_available
                        ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20'
                        : 'bg-rose-500/10 border-rose-500/20 text-rose-400 hover:bg-rose-500/20'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        item.is_available ? 'bg-emerald-400 shadow-sm shadow-emerald-400' : 'bg-rose-400'
                      }`}
                    />
                    <span>{isToggling ? 'Updating...' : item.is_available ? 'Available' : 'Sold Out'}</span>
                    <span
                      className={`w-7 h-4 rounded-full relative transition-colors ml-1 ${
                        item.is_available ? 'bg-emerald-600' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${
                          item.is_available ? 'left-3.5' : 'left-0.5'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Table View */
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-950/60 border-b border-slate-800 text-xs uppercase font-semibold text-slate-400 tracking-wider">
                <tr>
                  <th className="py-3.5 px-4">Dish Name</th>
                  <th className="py-3.5 px-4">Category</th>
                  <th className="py-3.5 px-4">Price</th>
                  <th className="py-3.5 px-4">Prep Time</th>
                  <th className="py-3.5 px-4">Availability</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredItems.map((item) => {
                  const isToggling = togglingIds.has(item.id);
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-800/40 transition-colors group"
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white group-hover:text-amber-300 transition-colors">
                            {item.name}
                          </span>
                          {!item.is_available && item.auto_86_disabled && (
                            <span
                              className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-300"
                              title={item.auto_86_reason || 'Auto-86 paused by Stock Guardian'}
                            >
                              <AlertTriangle className="w-2.5 h-2.5 text-rose-400" />
                              Auto-86
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <div className="text-xs text-slate-400 truncate max-w-xs mt-0.5">
                            {item.description}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700/80 text-slate-300 text-xs font-medium">
                          {item.category}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-white">
                        {formatCurrency(item.price)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-400">
                        {item.prep_time_minutes ? `${item.prep_time_minutes} mins` : '—'}
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          disabled={isToggling}
                          onClick={() => handleToggleAvailability(item)}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all ${
                            item.is_available
                              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20'
                              : 'bg-rose-500/10 border-rose-500/20 text-rose-400 hover:bg-rose-500/20'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              item.is_available ? 'bg-emerald-400 shadow-sm shadow-emerald-400' : 'bg-rose-400'
                            }`}
                          />
                          <span>{isToggling ? 'Updating...' : item.is_available ? 'Available' : 'Sold Out'}</span>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item, true)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                              (recipeCountByDish.get(item.id) ?? 0) > 0
                                ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                            }`}
                            title="Edit recipe ingredients"
                          >
                            <ChefHat className="w-3.5 h-3.5" />
                            <span>{(recipeCountByDish.get(item.id) ?? 0) > 0 ? `${recipeCountByDish.get(item.id)}` : 'Recipe'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item, false)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                            title="Edit dish"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setItemToDelete(item)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="Delete dish"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

        </>
      )}

      {/* Add / Edit Menu Item + Recipe Modal */}
      <MenuItemModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={handleItemSaved}
        itemToEdit={itemToEdit}
        existingCategories={categories}
        focusRecipeSection={focusRecipeOnOpen}
      />

      {/* Delete Confirmation Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-white">Delete Menu Item</h3>
                <p className="text-xs text-slate-400">This action cannot be undone.</p>
              </div>
            </div>

            <p className="text-sm text-slate-300">
              Are you sure you want to delete{' '}
              <strong className="text-white">"{itemToDelete.name}"</strong>? It will be removed
              from the menu catalog and online ordering channels.
            </p>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                disabled={deleting}
                className="px-4 py-2 rounded-xl border border-slate-800 text-slate-300 hover:bg-slate-800 text-xs font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={deleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs transition-colors flex items-center gap-2 shadow-lg shadow-rose-600/20"
              >
                {deleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Dish</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
