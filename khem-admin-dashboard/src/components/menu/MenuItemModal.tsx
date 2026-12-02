import { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  UtensilsCrossed,
  Plus,
  Clock,
  DollarSign,
  Tag,
  FileText,
  Check,
  AlertCircle,
  Loader2,
  ChefHat,
  Trash2,
  Scale,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react';
import type { Ingredient, MenuItem, RecipeWithIngredient, UUID } from '../../types/database';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import { formatCurrency } from '../../lib/format';
import { useToast } from '../ui/Toast';
import { CustomSelect } from '../ui/CustomSelect';

interface RecipeDraftRow {
  /** Existing recipe row ID in DB, if already saved */
  recipeId?: UUID;
  ingredientId: UUID;
  quantityRequired: string;
}

interface MenuItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (savedItem: MenuItem, isNew: boolean) => void;
  itemToEdit?: MenuItem | null;
  existingCategories: string[];
  /** When true, smoothly scrolls the modal to the Recipe Builder section on open */
  focusRecipeSection?: boolean;
}

export function MenuItemModal({
  isOpen,
  onClose,
  onSuccess,
  itemToEdit,
  existingCategories,
  focusRecipeSection = false,
}: MenuItemModalProps) {
  const toast = useToast();
  const recipeSectionRef = useRef<HTMLDivElement | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [price, setPrice] = useState<string>('');
  const [prepTimeMinutes, setPrepTimeMinutes] = useState<string>('');
  const [description, setDescription] = useState('');
  const [isAvailable, setIsAvailable] = useState(true);

  // Integrated Recipe BOM Builder state
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [loadingRecipeData, setLoadingRecipeData] = useState(false);
  const [initialRecipes, setInitialRecipes] = useState<RecipeWithIngredient[]>([]);
  const [recipeRows, setRecipeRows] = useState<RecipeDraftRow[]>([]);
  const [newIngId, setNewIngId] = useState<string>('');
  const [newIngQty, setNewIngQty] = useState<string>('1');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Sync dish fields & load ingredients + existing recipe whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    if (itemToEdit) {
      setName(itemToEdit.name);
      setCategory(itemToEdit.category);
      setPrice(String(itemToEdit.price));
      setPrepTimeMinutes(
        itemToEdit.prep_time_minutes !== null && itemToEdit.prep_time_minutes !== undefined
          ? String(itemToEdit.prep_time_minutes)
          : '15',
      );
      setDescription(itemToEdit.description ?? '');
      setIsAvailable(itemToEdit.is_available);
    } else {
      setName('');
      setCategory(existingCategories[0] || 'Mains');
      setPrice('');
      setPrepTimeMinutes('15');
      setDescription('');
      setIsAvailable(true);
    }
    setFormError(null);
    setNewIngQty('1');
    setLoadingRecipeData(true);

    Promise.all([
      khemApi.listIngredients(),
      itemToEdit ? khemApi.listRecipes(itemToEdit.id) : Promise.resolve([] as RecipeWithIngredient[]),
    ])
      .then(([ingList, existingRecs]) => {
        if (cancelled) return;
        setIngredients(ingList);
        setInitialRecipes(existingRecs);
        setRecipeRows(
          existingRecs.map((r) => ({
            recipeId: r.id,
            ingredientId: r.ingredient_id,
            quantityRequired: String(r.quantity_required),
          })),
        );
        const usedIds = new Set(existingRecs.map((r) => r.ingredient_id));
        const firstUnused = ingList.find((i) => !usedIds.has(i.id));
        setNewIngId(firstUnused?.id ?? '');
      })
      .catch(() => {
        /* non-fatal — dish can still be saved even if ingredient catalog fails to load */
      })
      .finally(() => {
        if (!cancelled) setLoadingRecipeData(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, itemToEdit, existingCategories]);

  // Smooth scroll to Recipe Builder when opened via "Recipe" button
  useEffect(() => {
    if (isOpen && focusRecipeSection && !loadingRecipeData) {
      setTimeout(() => {
        recipeSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
  }, [isOpen, focusRecipeSection, loadingRecipeData]);

  const ingredientById = useMemo(() => {
    const map = new Map<UUID, Ingredient>();
    for (const ing of ingredients) map.set(ing.id, ing);
    return map;
  }, [ingredients]);

  const unusedIngredients = useMemo(() => {
    const used = new Set(recipeRows.map((r) => r.ingredientId));
    return ingredients.filter((i) => !used.has(i.id));
  }, [ingredients, recipeRows]);

  // Keep selected dropdown pointing to a valid unused ingredient
  useEffect(() => {
    if (!newIngId || !unusedIngredients.some((i) => i.id === newIngId)) {
      setNewIngId(unusedIngredients[0]?.id ?? '');
    }
  }, [unusedIngredients, newIngId]);

  // Live COGS & Gross Profit Margin calculation
  const economics = useMemo(() => {
    const parsedPrice = parseFloat(price);
    let cogs = 0;
    for (const row of recipeRows) {
      const ing = ingredientById.get(row.ingredientId);
      const qty = parseFloat(row.quantityRequired);
      if (ing && Number.isFinite(qty) && qty > 0 && ing.cost_per_unit) {
        cogs += Number(ing.cost_per_unit) * qty;
      }
    }
    cogs = Math.round(cogs * 100) / 100;
    const validPrice = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 0;
    const profit = Math.round((validPrice - cogs) * 100) / 100;
    const marginPct = validPrice > 0 && cogs > 0 ? Math.round(((validPrice - cogs) / validPrice) * 1000) / 10 : null;
    return { cogs, profit, marginPct, validPrice };
  }, [price, recipeRows, ingredientById]);

  if (!isOpen) return null;

  const isEditing = Boolean(itemToEdit);

  const handleAddRecipeRow = () => {
    if (!newIngId) return;
    const qtyNum = parseFloat(newIngQty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setFormError('Ingredient quantity must be greater than 0.');
      return;
    }
    setFormError(null);
    setRecipeRows((prev) => [...prev, { ingredientId: newIngId, quantityRequired: String(qtyNum) }]);
    setNewIngQty('1');
  };

  const handleUpdateRowQty = (ingredientId: UUID, val: string) => {
    setRecipeRows((prev) =>
      prev.map((r) => (r.ingredientId === ingredientId ? { ...r, quantityRequired: val } : r)),
    );
  };

  const handleRemoveRow = (ingredientId: UUID) => {
    setRecipeRows((prev) => prev.filter((r) => r.ingredientId !== ingredientId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    const trimmedCategory = category.trim();
    const parsedPrice = parseFloat(price);
    const parsedPrepTime = prepTimeMinutes !== '' ? parseInt(prepTimeMinutes, 10) : 15;

    if (!trimmedName) {
      setFormError('Please enter a dish name.');
      return;
    }
    if (!trimmedCategory) {
      setFormError('Please select or specify a category.');
      return;
    }
    if (isNaN(parsedPrice) || parsedPrice <= 0) {
      setFormError('Please enter a valid positive price in EGP.');
      return;
    }
    if (isNaN(parsedPrepTime) || parsedPrepTime < 0) {
      setFormError('Prep time must be a non-negative number of minutes.');
      return;
    }

    // Validate every recipe row quantity before writing
    const validatedRecipeRows: Array<{ recipeId?: UUID; ingredientId: UUID; qty: number }> = [];
    for (const row of recipeRows) {
      const q = parseFloat(row.quantityRequired);
      if (!Number.isFinite(q) || q <= 0) {
        const ingName = ingredientById.get(row.ingredientId)?.name ?? 'ingredient';
        setFormError(`Quantity for "${ingName}" must be a positive number.`);
        return;
      }
      validatedRecipeRows.push({ recipeId: row.recipeId, ingredientId: row.ingredientId, qty: q });
    }

    try {
      setSubmitting(true);
      let savedDish: MenuItem;

      if (isEditing && itemToEdit) {
        savedDish = await khemApi.updateMenuItem(itemToEdit.id, {
          name: trimmedName,
          category: trimmedCategory,
          price: parsedPrice,
          prep_time_minutes: parsedPrepTime,
          description: description.trim() || null,
          is_available: isAvailable,
        });
      } else {
        savedDish = await khemApi.createMenuItem({
          name: trimmedName,
          category: trimmedCategory,
          price: parsedPrice,
          prep_time_minutes: parsedPrepTime,
          description: description.trim() || null,
          is_available: isAvailable,
        });
      }

      // Sync Recipe Bill of Materials directly to Supabase `recipes` table
      const initialByIngredient = new Map<UUID, RecipeWithIngredient>();
      for (const rec of initialRecipes) initialByIngredient.set(rec.ingredient_id, rec);

      const finalIngredientIds = new Set(validatedRecipeRows.map((r) => r.ingredientId));

      // 1. Delete removed recipe ingredients
      const deletions = initialRecipes
        .filter((rec) => !finalIngredientIds.has(rec.ingredient_id))
        .map((rec) => khemApi.deleteRecipeIngredient(rec.id));

      // 2. Add new or update changed recipe ingredients
      const upserts = validatedRecipeRows.map((row) => {
        const existing = initialByIngredient.get(row.ingredientId);
        if (existing) {
          if (Math.abs(Number(existing.quantity_required) - row.qty) > 0.0001) {
            return khemApi.updateRecipeIngredient(existing.id, row.qty);
          }
          return Promise.resolve();
        }
        return khemApi.addRecipeIngredient({
          menuItemId: savedDish.id,
          ingredientId: row.ingredientId,
          quantityRequired: row.qty,
        });
      });

      await Promise.all([...deletions, ...upserts]);

      const recipeNote =
        validatedRecipeRows.length > 0
          ? ` with ${validatedRecipeRows.length} recipe ingredient${validatedRecipeRows.length === 1 ? '' : 's'} synced to DB`
          : ' (add its recipe ingredients to enable auto stock deduction)';

      toast.success(
        isEditing ? 'Menu item & recipe updated' : 'Menu item created & synced!',
        `"${trimmedName}" saved${recipeNote}.`,
      );
      onSuccess(savedDish, !isEditing);
      onClose();
    } catch (err) {
      const msg = getErrorMessage(err);
      setFormError(msg);
      toast.error(isEditing ? 'Failed to update item' : 'Failed to create item', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-900/90 to-brand-950/30">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-brand-500/12 border border-brand-500/25 text-brand-400">
              {isEditing ? <UtensilsCrossed className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white tracking-tight">
                {isEditing ? 'Edit Menu Item & Recipe' : 'Add New Menu Item & Recipe'}
              </h2>
              <p className="text-xs text-slate-400">
                {isEditing
                  ? `Update "${itemToEdit?.name}" details, prep time, and recipe ingredients in Supabase`
                  : 'Create a dish + its recipe BOM — instantly live in Telegram Bot, Kitchen & Analytics'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {formError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{formError}</div>
            </div>
          )}

          {/* Dish Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
              Dish Name <span className="text-brand-400">*</span>
            </label>
            <div className="relative">
              <UtensilsCrossed className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Truffle Mushroom Burger"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500/50 focus:border-brand-500 text-sm transition-all"
              />
            </div>
          </div>

          {/* Category & Price grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                Category <span className="text-brand-400">*</span>
              </label>
              <div className="relative">
                <Tag className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  list="category-suggestions"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g. Burgers, Egyptian Mains"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500/50 focus:border-brand-500 text-sm transition-all"
                />
                <datalist id="category-suggestions">
                  {existingCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                  <option value="Burgers" />
                  <option value="Egyptian Mains" />
                  <option value="Chicken" />
                  <option value="Sides" />
                  <option value="Drinks" />
                  <option value="Desserts" />
                </datalist>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                Price (EGP) <span className="text-brand-400">*</span>
              </label>
              <div className="relative">
                <DollarSign className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  required
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="145.00"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500/50 focus:border-brand-500 text-sm transition-all font-mono"
                />
              </div>
            </div>
          </div>

          {/* Prep Time & Availability */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                Prep Time (minutes) <span className="text-[10px] font-normal text-slate-400 normal-case">· Powers Kitchen SLA</span>
              </label>
              <div className="relative">
                <Clock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={prepTimeMinutes}
                  onChange={(e) => setPrepTimeMinutes(e.target.value)}
                  placeholder="15"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500/50 focus:border-brand-500 text-sm transition-all font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                Live Kitchen Availability
              </label>
              <button
                type="button"
                onClick={() => setIsAvailable((prev) => !prev)}
                className={`w-full py-2.5 px-4 rounded-xl border text-sm font-medium flex items-center justify-between transition-all ${
                  isAvailable
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/15'
                    : 'bg-slate-800/80 border-slate-700/80 text-slate-400 hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      isAvailable ? 'bg-emerald-400 shadow-sm shadow-emerald-400' : 'bg-slate-500'
                    }`}
                  />
                  {isAvailable ? 'Available to Order' : 'Sold Out / Hidden'}
                </span>
                <span
                  className={`w-10 h-5 rounded-full relative transition-colors ${
                    isAvailable ? 'bg-emerald-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                      isAvailable ? 'left-5' : 'left-0.5'
                    }`}
                  />
                </span>
              </button>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
              Description (Shown on Live Telegram Menu)
            </label>
            <div className="relative">
              <FileText className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none" />
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Flame-grilled beef patty with caramelized mushrooms, melted cheddar, and house truffle aioli..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500/50 focus:border-brand-500 text-sm transition-all resize-none"
              />
            </div>
          </div>

          {/* INTEGRATED RECIPE BUILDER (BILL OF MATERIALS) */}
          <div
            ref={recipeSectionRef}
            className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-lg bg-brand-500/15 text-brand-400">
                  <ChefHat className="size-4" />
                </span>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-100">
                    Recipe & Ingredients (Bill of Materials)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Auto-saved to <code className="text-slate-300">recipes</code> for stock deduction, Telegram availability & COGS profit tracking
                  </p>
                </div>
              </div>
              <span className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300">
                {recipeRows.length} ingredient{recipeRows.length === 1 ? '' : 's'}
              </span>
            </div>

            {/* Live Economics Preview (COGS & Gross Margin) */}
            {recipeRows.length > 0 && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-2 rounded-xl border border-slate-800/90 bg-slate-900/90 p-3 sm:p-2.5 text-xs">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">Est. Food Cost</p>
                  <p className="font-mono font-bold text-slate-200">{formatCurrency(economics.cogs)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">Gross Profit</p>
                  <p className={`font-mono font-bold ${economics.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {economics.validPrice > 0 ? formatCurrency(economics.profit) : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <TrendingUp className="size-3 text-brand-400" /> Margin %
                  </p>
                  <p
                    className={`font-mono font-bold ${
                      economics.marginPct === null
                        ? 'text-slate-400'
                        : economics.marginPct >= 60
                          ? 'text-emerald-400'
                          : economics.marginPct >= 40
                            ? 'text-amber-400'
                            : 'text-rose-400'
                    }`}
                  >
                    {economics.marginPct !== null ? `${economics.marginPct}%` : '—'}
                  </p>
                </div>
              </div>
            )}

            {loadingRecipeData ? (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-slate-400">
                <Loader2 className="size-4 animate-spin text-brand-400" />
                Loading inventory ingredients...
              </div>
            ) : (
              <>
                {/* Existing / Draft Recipe Rows */}
                {recipeRows.length > 0 ? (
                  <div className="space-y-2">
                    {recipeRows.map((row) => {
                      const ing = ingredientById.get(row.ingredientId);
                      const qtyNum = parseFloat(row.quantityRequired);
                      const rowCost =
                        ing?.cost_per_unit && Number.isFinite(qtyNum) && qtyNum > 0
                          ? Number(ing.cost_per_unit) * qtyNum
                          : null;

                      return (
                        <div
                          key={row.ingredientId}
                          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-slate-100">
                              {ing?.name ?? 'Ingredient'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Stock: {ing ? `${ing.current_stock} ${ing.unit}` : '—'}
                              {rowCost !== null ? ` · Cost: ${formatCurrency(rowCost)}` : ''}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                step="any"
                                min="0.001"
                                value={row.quantityRequired}
                                onChange={(e) => handleUpdateRowQty(row.ingredientId, e.target.value)}
                                className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-right font-mono text-xs text-white focus:border-brand-500 focus:outline-none"
                                aria-label={`Quantity for ${ing?.name ?? 'ingredient'}`}
                              />
                              <span className="w-8 text-[11px] font-mono text-slate-400">
                                {ing?.unit ?? ''}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveRow(row.ingredientId)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 transition-colors"
                              title="Remove ingredient"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-3 text-xs text-amber-200/90">
                    <AlertTriangle className="size-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      No recipe ingredients mapped yet. Add ingredients below so KHEM can automatically check live stock and deduct inventory when orders start preparing.
                    </span>
                  </div>
                )}

                {/* Add Ingredient Inline Bar */}
                {unusedIngredients.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_100px_auto] gap-2 pt-1">
                    <CustomSelect
                      variant="sm"
                      value={newIngId}
                      onChange={setNewIngId}
                      placeholder="Select ingredient..."
                      options={unusedIngredients.map((ing) => ({
                        value: ing.id,
                        label: ing.name,
                        badge: `${ing.current_stock} ${ing.unit}`,
                      }))}
                    />

                    <div className="relative">
                      <Scale className="size-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="number"
                        step="any"
                        min="0.001"
                        value={newIngQty}
                        onChange={(e) => setNewIngQty(e.target.value)}
                        placeholder="Qty"
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-900 pl-8 pr-2.5 py-2 font-mono text-xs text-white focus:border-brand-500 focus:outline-none"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleAddRecipeRow}
                      className="btn-secondary px-3 py-2 text-xs font-semibold shrink-0"
                    >
                      <Plus className="size-3.5 text-brand-400" />
                      <span>Add to Recipe</span>
                    </button>
                  </div>
                ) : ingredients.length > 0 ? (
                  <p className="text-[11px] text-slate-500 text-center pt-1">
                    All catalog ingredients are already mapped to this dish.
                  </p>
                ) : null}
              </>
            )}
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl border border-slate-700/80 text-slate-300 hover:bg-slate-800 transition-colors text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary px-5 py-2.5 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving to DB...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>{isEditing ? 'Save Dish & Recipe' : 'Create Dish & Save Recipe'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
