import { useState, useMemo, useEffect, useCallback } from 'react';
import {
  ChefHat,
  Search,
  Plus,
  RefreshCw,
  Scale,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Edit2,
  Trash2,
  Layers,
  SlidersHorizontal,
  Loader2,
  PackageCheck,
  PackageX,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../services/khemApi';
import type {
  MenuItem,
  RecipeWithIngredient,
  Ingredient,
  UUID,
} from '../types/database';
import { formatCurrency, formatNumber } from '../lib/format';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { RecipeIngredientModal } from '../components/recipes/RecipeIngredientModal';
import { MenuItemModal } from '../components/menu/MenuItemModal';
import { useToast } from '../components/ui/Toast';
import { CustomSelect } from '../components/ui/CustomSelect';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

type SufficiencyFilter = 'all' | 'ready' | 'deficit' | 'unmapped';

interface DishWithRecipeCalculations {
  item: MenuItem;
  recipes: RecipeWithIngredient[];
  isConfigured: boolean;
  canPrepare: boolean;
  maxServings: number;
  deficitIngredientsCount: number;
}

export function RecipesPage() {
  const toast = useToast();

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [recipes, setRecipes] = useState<RecipeWithIngredient[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [sufficiencyFilter, setSufficiencyFilter] = useState<SufficiencyFilter>('all');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [targetMenuItem, setTargetMenuItem] = useState<MenuItem | null>(null);
  const [recipeToEdit, setRecipeToEdit] = useState<RecipeWithIngredient | null>(null);

  // Add / Edit Menu Item Modal State
  const [isDishModalOpen, setIsDishModalOpen] = useState(false);
  const [dishToEdit, setDishToEdit] = useState<MenuItem | null>(null);

  // Delete Ingredient Confirmation
  const [recipeToDelete, setRecipeToDelete] = useState<{
    recipe: RecipeWithIngredient;
    dishName: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Load all recipes, menu items, and ingredients
  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [mItems, rList, ingList] = await Promise.all([
        khemApi.listMenuItems(),
        khemApi.listRecipes(),
        khemApi.listIngredients(),
      ]);

      setMenuItems(mItems);
      setRecipes(rList);
      setIngredients(ingList);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useRealtimeSync(['recipes', 'menu_items', 'ingredients', 'inventory_status'], () => {
    void loadData(true);
  });

  // Extract unique categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    menuItems.forEach((m) => {
      if (m.category) set.add(m.category);
    });
    return Array.from(set).sort();
  }, [menuItems]);

  // Calculate sufficiency and capacity per dish
  const dishesWithCalculations = useMemo((): DishWithRecipeCalculations[] => {
    // Group recipes by menu_item_id
    const recipeMap = new Map<UUID, RecipeWithIngredient[]>();
    recipes.forEach((r) => {
      const list = recipeMap.get(r.menu_item_id) || [];
      list.push(r);
      recipeMap.set(r.menu_item_id, list);
    });

    return menuItems.map((item) => {
      const itemRecipes = recipeMap.get(item.id) || [];
      const isConfigured = itemRecipes.length > 0;

      let canPrepare = isConfigured;
      let maxServings = isConfigured ? Infinity : 0;
      let deficitIngredientsCount = 0;

      if (!isConfigured) {
        maxServings = 0;
        canPrepare = false;
      } else {
        for (const r of itemRecipes) {
          const currentStock = Number(r.ingredient?.current_stock ?? 0);
          const req = Number(r.quantity_required);

          if (req > 0) {
            const possible = Math.floor(currentStock / req);
            if (possible < maxServings) {
              maxServings = possible;
            }
            if (currentStock < req) {
              canPrepare = false;
              deficitIngredientsCount++;
            }
          }
        }
        if (maxServings === Infinity) maxServings = 0;
      }

      return {
        item,
        recipes: itemRecipes,
        isConfigured,
        canPrepare,
        maxServings,
        deficitIngredientsCount,
      };
    });
  }, [menuItems, recipes]);

  // Summary Metrics
  const summary = useMemo(() => {
    const totalDishes = dishesWithCalculations.length;
    const configured = dishesWithCalculations.filter((d) => d.isConfigured).length;
    const ready = dishesWithCalculations.filter((d) => d.canPrepare && d.maxServings > 0).length;
    const deficit = dishesWithCalculations.filter(
      (d) => d.isConfigured && (!d.canPrepare || d.maxServings === 0)
    ).length;
    const unmapped = totalDishes - configured;
    const totalRecipesMapped = recipes.length;

    return { totalDishes, configured, ready, deficit, unmapped, totalRecipesMapped };
  }, [dishesWithCalculations, recipes]);

  // Filtered Dishes
  const filteredDishes = useMemo(() => {
    return dishesWithCalculations.filter((d) => {
      // Category filter
      if (selectedCategory !== 'All' && d.item.category !== selectedCategory) {
        return false;
      }

      // Sufficiency filter
      if (sufficiencyFilter === 'ready' && (!d.canPrepare || d.maxServings === 0)) {
        return false;
      }
      if (sufficiencyFilter === 'deficit' && (!d.isConfigured || d.canPrepare)) {
        return false;
      }
      if (sufficiencyFilter === 'unmapped' && d.isConfigured) {
        return false;
      }

      // Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchDish = d.item.name.toLowerCase().includes(q);
        const matchCat = d.item.category.toLowerCase().includes(q);
        const matchIng = d.recipes.some(
          (r) => r.ingredient?.name.toLowerCase().includes(q)
        );
        if (!matchDish && !matchCat && !matchIng) return false;
      }

      return true;
    });
  }, [dishesWithCalculations, selectedCategory, sufficiencyFilter, searchQuery]);

  // Open Add Ingredient modal for a specific dish
  const handleOpenAddIngredient = (dish: MenuItem) => {
    setTargetMenuItem(dish);
    setRecipeToEdit(null);
    setIsModalOpen(true);
  };

  // Open Edit Ingredient modal
  const handleOpenEditIngredient = (dish: MenuItem, recipe: RecipeWithIngredient) => {
    setTargetMenuItem(dish);
    setRecipeToEdit(recipe);
    setIsModalOpen(true);
  };

  // Handle Save (Add or Update)
  const handleRecipeSaved = (saved: RecipeWithIngredient, isNew: boolean) => {
    if (isNew) {
      setRecipes((prev) => [...prev, saved]);
    } else {
      setRecipes((prev) => prev.map((r) => (r.id === saved.id ? saved : r)));
    }
  };

  // Confirm and Execute Deletion of an ingredient requirement
  const handleDeleteRecipeIngredient = async () => {
    if (!recipeToDelete) return;
    try {
      setDeleting(true);
      await khemApi.deleteRecipeIngredient(recipeToDelete.recipe.id);
      setRecipes((prev) => prev.filter((r) => r.id !== recipeToDelete.recipe.id));
      toast.success(
        'Ingredient removed from recipe',
        `Removed from ${recipeToDelete.dishName}.`,
      );
      setRecipeToDelete(null);
    } catch (err) {
      toast.error('Failed to delete recipe requirement', getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Title & Top Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-3">
            <span className="p-2 rounded-xl bg-brand-500/12 border border-brand-500/20 text-brand-400">
              <ChefHat className="w-5 h-5" />
            </span>
            Recipes & Bill of Materials
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Map menu items to raw inventory ingredients, audit preparation capacity, and verify stock sufficiency.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing || loading}
            className="btn-secondary p-2.5"
            title="Refresh recipes & stock levels"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-brand-400' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setDishToEdit(null);
              setIsDishModalOpen(true);
            }}
            className="btn-primary px-4 py-2.5 text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Menu Item</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Configured Recipes */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Configured Recipes</span>
            <Layers className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {formatNumber(summary.configured)}{' '}
            <span className="text-sm font-normal text-slate-500">/ {summary.totalDishes}</span>
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {summary.unmapped > 0 ? `${summary.unmapped} unmapped dishes` : 'All dishes mapped'}
          </div>
        </div>

        {/* Ready to Prepare */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Ready to Prepare</span>
            <PackageCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-emerald-400 tracking-tight">
            {formatNumber(summary.ready)}
          </div>
          <div className="text-xs text-emerald-400/80 mt-1 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>100% ingredients in stock</span>
          </div>
        </div>

        {/* Stock Constrained */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Stock Constrained</span>
            <PackageX className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-rose-400 tracking-tight">
            {formatNumber(summary.deficit)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {summary.deficit > 0 ? 'Requires immediate restock' : 'Zero inventory shortages'}
          </div>
        </div>

        {/* Total Mapped Links */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Ingredient Links</span>
            <Scale className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {formatNumber(summary.totalRecipesMapped)}
          </div>
          <div className="text-xs text-slate-400 mt-1">Bill of materials links</div>
        </div>
      </div>

      {/* Filter and Control Bar */}
      <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by dish name, ingredient (e.g. Minced Beef), or category..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500 text-sm transition-all"
            />
          </div>

          {/* Sufficiency Filter */}
          <div className="w-56">
            <CustomSelect
              variant="sm"
              searchable={false}
              value={sufficiencyFilter}
              onChange={(v) => setSufficiencyFilter(v as SufficiencyFilter)}
              icon={<SlidersHorizontal className="size-3.5" />}
              options={[
                { value: 'all', label: `All Dishes (${dishesWithCalculations.length})` },
                { value: 'ready', label: `Ready to Prepare (${summary.ready})` },
                { value: 'deficit', label: `Stock Deficit (${summary.deficit})` },
                { value: 'unmapped', label: `Unmapped / No Recipe (${summary.unmapped})` },
              ]}
            />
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
            All Categories ({menuItems.length})
          </button>
          {categories.map((cat) => {
            const count = menuItems.filter((i) => i.category === cat).length;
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

      {/* Main Content: Dishes & Recipe BOM */}
      {loading ? (
        <LoadingSkeleton variant="cards" count={4} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Failed to load recipes"
          onRetry={() => loadData()}
        />
      ) : filteredDishes.length === 0 ? (
        <EmptyState
          title="No recipes found"
          description={
            searchQuery || selectedCategory !== 'All' || sufficiencyFilter !== 'all'
              ? 'No dishes or ingredients match your active filters. Try clearing your search.'
              : 'No dishes are registered in your menu catalog.'
          }
          icon={ChefHat}
          action={
            searchQuery || selectedCategory !== 'All' || sufficiencyFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('All');
                  setSufficiencyFilter('all');
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
              >
                Reset All Filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-5">
          {filteredDishes.map((dish) => {
            const { item, recipes: dishRecipes, isConfigured, canPrepare, maxServings, deficitIngredientsCount } = dish;

            return (
              <div
                key={item.id}
                className="rounded-2xl bg-slate-900/80 border border-slate-800 overflow-hidden shadow-lg transition-all"
              >
                {/* Dish Header Strip */}
                <div className="p-5 bg-gradient-to-r from-slate-900 via-slate-900/90 to-slate-950 border-b border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="flex items-start sm:items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-brand-500/12 border border-brand-500/20 text-brand-400 shrink-0">
                      <ChefHat className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-base font-bold text-slate-100 tracking-tight">
                          {item.name}
                        </h3>
                        <span className="px-2.5 py-0.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-xs font-medium">
                          {item.category}
                        </span>
                        <span className="font-mono text-sm font-semibold text-brand-400">
                          {formatCurrency(item.price)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        {dishRecipes.length} mapped ingredient{dishRecipes.length === 1 ? '' : 's'} in recipe
                      </p>
                    </div>
                  </div>

                  {/* Stock Status Badge & Add Ingredient Button */}
                  <div className="flex items-center gap-3 self-end md:self-auto">
                    {/* Status Pill */}
                    {!isConfigured ? (
                      <span className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-400 text-xs font-medium flex items-center gap-1.5">
                        <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                        <span>No Recipe Configured</span>
                      </span>
                    ) : canPrepare && maxServings > 0 ? (
                      <span className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-medium flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Ready ({maxServings} Portions Available)</span>
                      </span>
                    ) : (
                      <span className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-medium flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                        <span>
                          Stock Deficit ({deficitIngredientsCount} item{deficitIngredientsCount === 1 ? '' : 's'} low)
                        </span>
                      </span>
                    )}

                    {/* Edit Dish Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setDishToEdit(item);
                        setIsDishModalOpen(true);
                      }}
                      className="btn-secondary px-2.5 py-1.5 text-xs"
                      title="Edit dish price, prep time & recipe"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-slate-400" />
                      <span>Edit Dish</span>
                    </button>

                    {/* Add Ingredient Button */}
                    <button
                      type="button"
                      onClick={() => handleOpenAddIngredient(item)}
                      className="btn-secondary px-3.5 py-1.5 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5 text-brand-400" />
                      <span>Add Ingredient</span>
                    </button>
                  </div>
                </div>

                {/* Bill of Materials (BOM) Body */}
                <div className="p-5">
                  {dishRecipes.length === 0 ? (
                    <div className="py-8 text-center bg-slate-950/40 rounded-xl border border-slate-800/60 p-6 space-y-3">
                      <Scale className="w-8 h-8 text-slate-600 mx-auto" />
                      <div className="text-sm font-medium text-slate-300">
                        No ingredients mapped to "{item.name}" yet
                      </div>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        Map the required ingredients and portion sizes so the kitchen can track preparation capacity and automatically deduct inventory when orders are prepared.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleOpenAddIngredient(item)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 hover:bg-amber-500/20 text-xs font-semibold transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Map First Ingredient</span>
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm text-slate-300">
                        <thead className="text-xs uppercase font-semibold text-slate-400 tracking-wider border-b border-slate-800/80">
                          <tr>
                            <th className="py-2.5 px-3">Ingredient</th>
                            <th className="py-2.5 px-3">Required per Portion</th>
                            <th className="py-2.5 px-3">Current Stock</th>
                            <th className="py-2.5 px-3">Portion Capacity</th>
                            <th className="py-2.5 px-3">Stock Sufficiency</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {dishRecipes.map((recipe) => {
                            const ing = recipe.ingredient;
                            const currentStock = Number(ing?.current_stock ?? 0);
                            const reqQty = Number(recipe.quantity_required);
                            const isSufficient = currentStock >= reqQty;
                            const possiblePortions =
                              reqQty > 0 ? Math.floor(currentStock / reqQty) : 0;
                            const deficit = Math.max(0, reqQty - currentStock);

                            return (
                              <tr
                                key={recipe.id}
                                className={`hover:bg-slate-800/30 transition-colors ${
                                  !isSufficient ? 'bg-rose-950/10' : ''
                                }`}
                              >
                                {/* Ingredient Name */}
                                <td className="py-3 px-3">
                                  <div className="font-semibold text-white">
                                    {ing?.name || 'Unknown Ingredient'}
                                  </div>
                                  <div className="text-xs text-slate-500 font-mono">
                                    Unit: {ing?.unit || '—'}
                                  </div>
                                </td>

                                {/* Required per Portion */}
                                <td className="py-3 px-3 font-mono font-medium text-slate-200">
                                  {formatNumber(reqQty)} {ing?.unit}
                                </td>

                                {/* Current Stock */}
                                <td className="py-3 px-3 font-mono">
                                  <span
                                    className={`font-semibold ${
                                      isSufficient ? 'text-slate-200' : 'text-rose-400'
                                    }`}
                                  >
                                    {formatNumber(currentStock)} {ing?.unit}
                                  </span>
                                  {!isSufficient && (
                                    <div className="text-xs text-rose-400/80 mt-0.5">
                                      Deficit: -{formatNumber(deficit)} {ing?.unit}
                                    </div>
                                  )}
                                </td>

                                {/* Portion Capacity */}
                                <td className="py-3 px-3 font-mono">
                                  <span
                                    className={`px-2 py-0.5 rounded text-xs font-semibold ${
                                      possiblePortions > 5
                                        ? 'bg-emerald-500/10 text-emerald-400'
                                        : possiblePortions > 0
                                        ? 'bg-amber-500/10 text-amber-400'
                                        : 'bg-rose-500/10 text-rose-400'
                                    }`}
                                  >
                                    {possiblePortions} portion{possiblePortions === 1 ? '' : 's'}
                                  </span>
                                </td>

                                {/* Status */}
                                <td className="py-3 px-3">
                                  {isSufficient ? (
                                    <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-medium">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Sufficient</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5 text-xs text-rose-400 font-medium">
                                      <AlertTriangle className="w-3.5 h-3.5" />
                                      <span>Insufficient Stock</span>
                                    </span>
                                  )}
                                </td>

                                {/* Actions */}
                                <td className="py-3 px-3 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditIngredient(item, recipe)}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                                      title="Edit requirement quantity"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRecipeToDelete({
                                          recipe,
                                          dishName: item.name,
                                        })
                                      }
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                                      title="Remove ingredient from recipe"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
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
            );
          })}
        </div>
      )}

      {/* Add / Edit Recipe Ingredient Modal */}
      {targetMenuItem && (
        <RecipeIngredientModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setTargetMenuItem(null);
            setRecipeToEdit(null);
          }}
          onSuccess={handleRecipeSaved}
          menuItemId={targetMenuItem.id}
          menuItemName={targetMenuItem.name}
          existingRecipesForDish={recipes.filter(
            (r) => r.menu_item_id === targetMenuItem.id
          )}
          availableIngredients={ingredients}
          recipeToEdit={recipeToEdit}
        />
      )}

      {/* Add / Edit Menu Item + Recipe Builder Modal */}
      <MenuItemModal
        isOpen={isDishModalOpen}
        onClose={() => {
          setIsDishModalOpen(false);
          setDishToEdit(null);
        }}
        onSuccess={() => {
          void loadData(true);
        }}
        itemToEdit={dishToEdit}
        existingCategories={categories}
      />

      {/* Delete Ingredient Confirmation Modal */}
      {recipeToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-white">Remove Recipe Ingredient</h3>
                <p className="text-xs text-slate-400">Bill of Materials Update</p>
              </div>
            </div>

            <p className="text-sm text-slate-300">
              Are you sure you want to remove{' '}
              <strong className="text-white">
                "{recipeToDelete.recipe.ingredient?.name || 'this ingredient'}"
              </strong>{' '}
              from the recipe for <strong className="text-white">"{recipeToDelete.dishName}"</strong>?
            </p>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setRecipeToDelete(null)}
                disabled={deleting}
                className="px-4 py-2 rounded-xl border border-slate-800 text-slate-300 hover:bg-slate-800 text-xs font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteRecipeIngredient}
                disabled={deleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs transition-colors flex items-center gap-2 shadow-lg shadow-rose-600/20"
              >
                {deleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Removing...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove Requirement</span>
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
