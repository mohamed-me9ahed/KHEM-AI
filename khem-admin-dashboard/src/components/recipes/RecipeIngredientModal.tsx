import { useState, useEffect, useMemo } from 'react';
import { X, Plus, Edit2, Scale, AlertCircle, Loader2, Check } from 'lucide-react';
import type { Ingredient, RecipeWithIngredient, UUID } from '../../types/database';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import { useToast } from '../ui/Toast';
import { CustomSelect } from '../ui/CustomSelect';

interface RecipeIngredientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (saved: RecipeWithIngredient, isNew: boolean) => void;
  menuItemId: UUID;
  menuItemName: string;
  existingRecipesForDish: RecipeWithIngredient[];
  availableIngredients: Ingredient[];
  recipeToEdit?: RecipeWithIngredient | null;
}

export function RecipeIngredientModal({
  isOpen,
  onClose,
  onSuccess,
  menuItemId,
  menuItemName,
  existingRecipesForDish,
  availableIngredients,
  recipeToEdit,
}: RecipeIngredientModalProps) {
  const toast = useToast();

  const isEditing = Boolean(recipeToEdit);

  const [ingredientId, setIngredientId] = useState<UUID>('');
  const [quantityRequired, setQuantityRequired] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Filter out ingredients already in the recipe when adding new
  const selectableIngredients = useMemo(() => {
    return availableIngredients.filter((ing) => {
      if (isEditing) return true;
      return !existingRecipesForDish.some((r) => r.ingredient_id === ing.id);
    });
  }, [availableIngredients, isEditing, existingRecipesForDish]);

  useEffect(() => {
    if (isOpen) {
      if (recipeToEdit) {
        setIngredientId(recipeToEdit.ingredient_id);
        setQuantityRequired(String(recipeToEdit.quantity_required));
      } else {
        const firstAvailable = selectableIngredients[0];
        setIngredientId(firstAvailable ? firstAvailable.id : '');
        setQuantityRequired('0.25');
      }
      setFormError(null);
    }
  }, [isOpen, recipeToEdit, selectableIngredients]);

  if (!isOpen) return null;

  const selectedIng = availableIngredients.find((i) => i.id === ingredientId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedQty = parseFloat(quantityRequired);
    if (!ingredientId) {
      setFormError('Please select an ingredient.');
      return;
    }
    if (isNaN(parsedQty) || parsedQty <= 0) {
      setFormError('Please enter a valid required quantity greater than 0.');
      return;
    }

    try {
      setSubmitting(true);
      if (isEditing && recipeToEdit) {
        const updated = await khemApi.updateRecipeIngredient(recipeToEdit.id, parsedQty);
        toast.success(
          'Recipe updated',
          `Requirement updated to ${parsedQty} ${selectedIng?.unit || ''}.`,
        );
        onSuccess(updated, false);
      } else {
        const created = await khemApi.addRecipeIngredient({
          menuItemId,
          ingredientId,
          quantityRequired: parsedQty,
        });
        toast.success(
          'Ingredient added to recipe',
          `${selectedIng?.name || 'Ingredient'} added to ${menuItemName}.`,
        );
        onSuccess(created, true);
      }
      onClose();
    } catch (err) {
      const msg = getErrorMessage(err);
      setFormError(msg);
      toast.error(isEditing ? 'Failed to update recipe' : 'Failed to add ingredient', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-800 flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-900/90 to-amber-950/20">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              {isEditing ? <Edit2 className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white tracking-tight">
                {isEditing ? 'Edit Ingredient Requirement' : 'Add Recipe Ingredient'}
              </h2>
              <p className="text-xs text-slate-400">
                Dish: <strong className="text-slate-200">{menuItemName}</strong>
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
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {formError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{formError}</div>
            </div>
          )}

          {/* Ingredient Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
              Select Raw Ingredient <span className="text-amber-400">*</span>
            </label>
            {isEditing ? (
              <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700/80 text-white font-medium flex items-center justify-between">
                <span>{selectedIng?.name || 'Unknown Ingredient'}</span>
                <span className="text-xs px-2 py-0.5 rounded bg-slate-700 text-slate-300 font-mono">
                  Unit: {selectedIng?.unit}
                </span>
              </div>
            ) : selectableIngredients.length === 0 ? (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs">
                All available ingredients are already mapped to this dish recipe.
              </div>
            ) : (
              <CustomSelect
                value={ingredientId}
                onChange={setIngredientId}
                placeholder="Choose raw ingredient..."
                options={selectableIngredients.map((ing) => ({
                  value: ing.id,
                  label: ing.name,
                  description: `Unit: ${ing.unit}`,
                  badge: `${ing.current_stock} ${ing.unit}`,
                }))}
              />
            )}
          </div>

          {/* Required Quantity */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
              Required Quantity per Portion ({selectedIng?.unit || 'unit'}){' '}
              <span className="text-amber-400">*</span>
            </label>
            <div className="relative">
              <Scale className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="number"
                step="0.001"
                min="0.001"
                required
                value={quantityRequired}
                onChange={(e) => setQuantityRequired(e.target.value)}
                placeholder="e.g. 0.25"
                className="w-full pl-10 pr-16 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/50 text-sm font-mono"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400">
                {selectedIng?.unit || ''}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1.5">
              Exact portion deducted from inventory during order preparation.
            </p>
          </div>

          {/* Current Stock Preview */}
          {selectedIng && (
            <div className="p-3.5 rounded-xl bg-slate-950/50 border border-slate-800/80 text-xs space-y-1.5">
              <div className="flex items-center justify-between text-slate-400">
                <span>Current Stock in Storage:</span>
                <span className="font-mono font-semibold text-slate-200">
                  {selectedIng.current_stock} {selectedIng.unit}
                </span>
              </div>
              {parseFloat(quantityRequired) > 0 && (
                <div className="flex items-center justify-between text-slate-400 pt-1 border-t border-slate-800/60">
                  <span>Theoretical Max Portions:</span>
                  <span
                    className={`font-mono font-bold ${
                      Number(selectedIng.current_stock) >= parseFloat(quantityRequired)
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {Math.floor(Number(selectedIng.current_stock) / parseFloat(quantityRequired))}{' '}
                    portions
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl border border-slate-700/80 text-slate-300 hover:bg-slate-800 text-xs font-medium transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || (!isEditing && selectableIngredients.length === 0)}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-semibold shadow-lg shadow-amber-500/20 text-xs transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{isEditing ? 'Save Requirement' : 'Add to Recipe'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
