import { useState, useEffect } from 'react';
import { X, PackagePlus, AlertCircle, ArrowUpRight, ArrowDownRight, RefreshCw, Check } from 'lucide-react';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import type { MovementType, UUID } from '../../types/database';
import { useToast } from '../ui/Toast';
import { CustomSelect } from '../ui/CustomSelect';

interface IngredientOption {
  id: UUID;
  name: string;
  unit: string;
  current_stock: number;
}

interface RecordMovementModalProps {
  isOpen: boolean;
  onClose: () => void;
  ingredients: IngredientOption[];
  preselectedIngredientId?: UUID | null;
  onMovementRecorded: (ingredientId?: UUID, newStock?: number) => void;
}

export function RecordMovementModal({
  isOpen,
  onClose,
  ingredients,
  preselectedIngredientId,
  onMovementRecorded,
}: RecordMovementModalProps) {
  const toast = useToast();
  const [ingredientId, setIngredientId] = useState<UUID>(
    () => preselectedIngredientId || (ingredients[0]?.id ?? ('' as UUID)),
  );
  const [prevPreselected, setPrevPreselected] = useState(preselectedIngredientId);
  if (preselectedIngredientId !== prevPreselected) {
    setPrevPreselected(preselectedIngredientId);
    if (preselectedIngredientId) {
      setIngredientId(preselectedIngredientId);
    }
  }

  const [movementType, setMovementType] = useState<MovementType>('purchase');
  const [quantity, setQuantity] = useState<string>('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectedIngredient = ingredients.find((i) => i.id === ingredientId) ?? ingredients[0];
  const numQty = parseFloat(quantity) || 0;
  const isDeduction = movementType === 'consumption' || movementType === 'waste';
  const effectiveQty = isDeduction ? -Math.abs(numQty) : Math.abs(numQty);
  const projectedStock = selectedIngredient
    ? Math.max(0, Math.round((Number(selectedIngredient.current_stock) + effectiveQty) * 100) / 100)
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ingredientId) {
      setError('Please select an ingredient.');
      return;
    }
    if (numQty <= 0) {
      setError('Please enter a valid quantity greater than 0.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await khemApi.recordInventoryMovement({
        ingredientId,
        movementType,
        quantity: numQty,
        note: note.trim() || null,
      });

      toast.success(
        'Inventory movement recorded',
        `${selectedIngredient?.name ?? 'Ingredient'} stock updated by ${isDeduction ? `-${numQty}` : `+${numQty}`} ${selectedIngredient?.unit ?? ''}.`,
      );
      onMovementRecorded(ingredientId, projectedStock);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Dialog */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-movement-title"
        className="animate-fade-up relative w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900/95 p-6 shadow-2xl shadow-black/60 backdrop-blur-xl sm:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-brand-500/20 to-brand-500/5 text-brand-400 ring-1 ring-brand-500/25">
              <PackagePlus className="size-5" />
            </div>
            <div>
              <h2 id="record-movement-title" className="text-lg font-bold tracking-tight text-slate-100">
                Record Stock Movement
              </h2>
              <p className="text-xs text-slate-400">Restock shipment, report waste, or correct inventory</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition"
            aria-label="Close modal"
          >
            <X className="size-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
            <AlertCircle className="size-4 shrink-0 text-rose-400" />
            <p>{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {/* Ingredient Select */}
          <div>
            <label htmlFor="movement-ingredient-select" className="block text-xs font-medium text-slate-300 mb-1.5">
              Select Ingredient
            </label>
            <CustomSelect
              id="movement-ingredient-select"
              value={ingredientId}
              onChange={(v) => setIngredientId(v as UUID)}
              placeholder="Choose an ingredient..."
              options={ingredients.map((ing) => ({
                value: ing.id,
                label: ing.name,
                badge: `${ing.current_stock} ${ing.unit}`,
              }))}
            />
          </div>

          {/* Movement Type Radio Grid */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-2">Movement Type</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setMovementType('purchase')}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-2.5 text-xs font-medium transition ${
                  movementType === 'purchase'
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-300'
                }`}
              >
                <ArrowUpRight className="size-4 text-emerald-400" />
                <span>Restock In</span>
              </button>

              <button
                type="button"
                onClick={() => setMovementType('waste')}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-2.5 text-xs font-medium transition ${
                  movementType === 'waste'
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-300'
                }`}
              >
                <ArrowDownRight className="size-4 text-rose-400" />
                <span>Waste Out</span>
              </button>

              <button
                type="button"
                onClick={() => setMovementType('adjustment')}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-2.5 text-xs font-medium transition ${
                  movementType === 'adjustment'
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-300'
                }`}
              >
                <RefreshCw className="size-4 text-amber-400" />
                <span>Adjustment</span>
              </button>
            </div>
          </div>

          {/* Quantity Input */}
          <div>
            <label htmlFor="movement-quantity-input" className="block text-xs font-medium text-slate-300">
              Quantity ({selectedIngredient?.unit ?? 'units'})
            </label>
            <div className="relative mt-1.5">
              <input
                id="movement-quantity-input"
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="e.g. 25"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 pr-14 text-sm text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-500">
                {selectedIngredient?.unit ?? ''}
              </span>
            </div>
          </div>

          {/* Notes Input */}
          <div>
            <label htmlFor="movement-note-input" className="block text-xs font-medium text-slate-300">
              Audit Note / Reason <span className="text-slate-500 font-normal">(Optional)</span>
            </label>
            <input
              id="movement-note-input"
              type="text"
              placeholder="e.g. Weekly vendor delivery from Obour Market"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>

          {/* Stock Impact Summary Preview */}
          {selectedIngredient && numQty > 0 && (
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3.5 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <span>Current Stock:</span>
                <span className="font-mono text-slate-300">
                  {selectedIngredient.current_stock} {selectedIngredient.unit}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-400 mt-1">
                <span>Stock Change:</span>
                <span
                  className={`font-mono font-medium ${effectiveQty > 0 ? 'text-emerald-400' : 'text-rose-400'}`}
                >
                  {effectiveQty > 0 ? `+${effectiveQty}` : effectiveQty} {selectedIngredient.unit}
                </span>
              </div>
              <div className="border-t border-slate-800/80 mt-2 pt-2 flex items-center justify-between font-semibold">
                <span className="text-slate-200">New Projected Stock:</span>
                <span className="font-mono text-brand-300">
                  {projectedStock} {selectedIngredient.unit}
                </span>
              </div>
            </div>
          )}

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-3 pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="btn-ghost px-4 py-2 text-xs"
            >
              Cancel
            </button>
            <button
              id="submit-record-movement-btn"
              type="submit"
              disabled={submitting}
              className="btn-primary px-5 py-2 text-xs font-semibold"
            >
              {submitting ? (
                <>
                  <RefreshCw className="size-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Check className="size-3.5" />
                  Confirm Movement
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
