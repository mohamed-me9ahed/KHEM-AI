import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Check, CheckCircle2, Coins, PackagePlus, Plus, Scale, Truck, X } from 'lucide-react';
import { khemApi, getErrorMessage, resolveStockStatus } from '../../services/khemApi';
import type { Ingredient, Supplier } from '../../types/database';
import { CustomSelect } from '../ui/CustomSelect';
import { useToast } from '../ui/Toast';

interface AddIngredientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (ingredient: Ingredient) => void;
}

const UNIT_OPTIONS = [
  { value: 'kg', label: 'Kilograms (kg)', description: 'Meats, produce, cheese, bulk dry goods', badge: 'kg' },
  { value: 'g', label: 'Grams (g)', description: 'Spices, herbs, sauces, small portions', badge: 'g' },
  { value: 'liters', label: 'Liters (liters)', description: 'Milk, oils, syrups, sauces', badge: 'L' },
  { value: 'ml', label: 'Milliliters (ml)', description: 'Concentrates, dressings, essences', badge: 'ml' },
  { value: 'pcs', label: 'Pieces (pcs)', description: 'Burger buns, patties, eggs, slices, wraps', badge: 'pcs' },
  { value: 'pack', label: 'Packs (pack)', description: 'Pre-portioned packs or bags', badge: 'pack' },
  { value: 'box', label: 'Boxes / Crates (box)', description: 'Cases or wholesale cartons', badge: 'box' },
  { value: 'bottle', label: 'Bottles (bottle)', description: 'Bottled beverages or condiments', badge: 'btl' },
  { value: '__custom__', label: 'Custom unit...', description: 'Type your own unit of measure' },
];

export function AddIngredientModal({ isOpen, onClose, onCreated }: AddIngredientModalProps) {
  const toast = useToast();

  const [name, setName] = useState('');
  const [unitChoice, setUnitChoice] = useState('kg');
  const [customUnit, setCustomUnit] = useState('');
  const [currentStock, setCurrentStock] = useState('0');
  const [minimumStock, setMinimumStock] = useState('5');
  const [costPerUnit, setCostPerUnit] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Optional inline "Add New Supplier" sub-form state
  const [showNewSupplier, setShowNewSupplier] = useState(false);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supCategory, setSupCategory] = useState('');
  const [supLeadDays, setSupLeadDays] = useState('1');
  const [creatingSupplier, setCreatingSupplier] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setUnitChoice('kg');
    setCustomUnit('');
    setCurrentStock('0');
    setMinimumStock('5');
    setCostPerUnit('');
    setSupplierId('');
    setShowNewSupplier(false);
    setSupName('');
    setSupPhone('');
    setSupEmail('');
    setSupCategory('');
    setSupLeadDays('1');
    setError(null);
    void khemApi
      .listSuppliers()
      .then((list) => setSuppliers(list.filter((s) => s.is_active !== false)))
      .catch(() => setSuppliers([]));
  }, [isOpen]);

  if (!isOpen) return null;

  const resolvedUnit = (unitChoice === '__custom__' ? customUnit : unitChoice).trim();
  const parsedStock = Math.max(0, Number(currentStock) || 0);
  const parsedMin = Math.max(0, Number(minimumStock) || 0);
  const previewStatus = resolveStockStatus(parsedStock, parsedMin);

  const handleSupplierSelectChange = (val: string) => {
    if (val === '__new_supplier__') {
      setShowNewSupplier(true);
      return;
    }
    setSupplierId(val);
  };

  const handleCreateInlineSupplier = async () => {
    const cleanSupName = supName.trim();
    if (!cleanSupName) {
      setError('Enter a supplier / company name to add a new supplier, or click Cancel to leave supplier optional.');
      return;
    }
    setError(null);
    setCreatingSupplier(true);
    try {
      const created = await khemApi.createSupplier({
        name: cleanSupName,
        phone: supPhone.trim() || null,
        whatsapp: supPhone.trim() || null,
        email: supEmail.trim() || null,
        category: supCategory.trim() || null,
        lead_time_days: Math.max(1, Number(supLeadDays) || 1),
      });
      setSuppliers((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSupplierId(created.id);
      setShowNewSupplier(false);
      setSupName('');
      setSupPhone('');
      setSupEmail('');
      setSupCategory('');
      setSupLeadDays('1');
      toast.success('Supplier Added', `"${created.name}" was saved and linked to this ingredient.`);
    } catch (err) {
      const msg = getErrorMessage(err);
      setError(msg);
      toast.error('Could not add supplier', msg);
    } finally {
      setCreatingSupplier(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = name.trim();
    if (!cleanName) {
      setError('Ingredient name is required.');
      return;
    }
    if (!resolvedUnit) {
      setError('Please choose or type a unit of measure (e.g. kg, pcs, liters).');
      return;
    }

    const stockNum = Number(currentStock);
    const minNum = Number(minimumStock);
    if (!Number.isFinite(stockNum) || stockNum < 0) {
      setError('Initial stock must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(minNum) || minNum < 0) {
      setError('Minimum / reorder threshold must be 0 or greater.');
      return;
    }

    const parsedCost = costPerUnit.trim() === '' ? null : Number(costPerUnit);
    if (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
      setError('Cost per unit must be a valid non-negative EGP number.');
      return;
    }

    const selectedSupplier = suppliers.find((s) => s.id === supplierId) ?? null;

    setSubmitting(true);
    try {
      const created = await khemApi.createIngredient({
        name: cleanName,
        unit: resolvedUnit,
        current_stock: stockNum,
        minimum_stock: minNum,
        cost_per_unit: parsedCost,
        supplier_id: selectedSupplier?.id ?? null,
        supplier: selectedSupplier?.name ?? null,
      });

      toast.success(
        'Ingredient Added to Inventory',
        `${created.name} (${created.current_stock} ${created.unit}) is now live in Stock Control & Recipes.`,
      );
      onCreated(created);
      onClose();
    } catch (err) {
      const msg = getErrorMessage(err);
      setError(msg);
      toast.error('Failed to add ingredient', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const supplierOptions = [
    { value: '', label: 'No supplier assigned (Optional)', description: 'Leave unassigned for now' },
    ...suppliers.map((s) => ({
      value: s.id,
      label: s.name,
      description: s.category || s.phone || s.email || undefined,
      badge: `${s.lead_time_days}d`,
    })),
    {
      value: '__new_supplier__',
      label: '+ Add New Supplier...',
      description: 'Save a new verified supplier right here',
      badge: 'New',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm animate-fade-in overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-ingredient-title"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/50 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/30">
              <PackagePlus className="size-5" />
            </div>
            <div>
              <h3 id="add-ingredient-title" className="text-base font-bold text-slate-100">
                Add New Ingredient
              </h3>
              <p className="text-xs text-slate-400">
                Create a raw ingredient with unit, opening stock, reorder threshold &amp; unit cost
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Name */}
          <div>
            <label htmlFor="new-ing-name" className="block text-xs font-medium text-slate-300">
              Ingredient Name <span className="text-rose-400">*</span>
            </label>
            <input
              id="new-ing-name"
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Basmati Rice, Brioche Bun, Olive Oil"
              className="mt-1.5 w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          {/* Unit of Measure */}
          <div className={unitChoice === '__custom__' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
            <div>
              <label htmlFor="new-ing-unit" className="block text-xs font-medium text-slate-300 mb-1.5">
                Unit of Measure <span className="text-rose-400">*</span>
              </label>
              <CustomSelect
                id="new-ing-unit"
                value={unitChoice}
                onChange={setUnitChoice}
                options={UNIT_OPTIONS}
                icon={<Scale className="size-4" />}
              />
            </div>

            {unitChoice === '__custom__' && (
              <div>
                <label htmlFor="new-ing-custom-unit" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Custom Unit Name <span className="text-rose-400">*</span>
                </label>
                <input
                  id="new-ing-custom-unit"
                  type="text"
                  required
                  value={customUnit}
                  onChange={(e) => setCustomUnit(e.target.value)}
                  placeholder="e.g. tray, jar, dozen"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            )}
          </div>

          {/* Opening Stock & Minimum Reorder Level */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-ing-stock" className="block text-xs font-medium text-slate-300">
                Opening Stock ({resolvedUnit || 'unit'})
              </label>
              <input
                id="new-ing-stock"
                type="number"
                step="any"
                min="0"
                required
                value={currentStock}
                onChange={(e) => setCurrentStock(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-100 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>

            <div>
              <label htmlFor="new-ing-min" className="block text-xs font-medium text-slate-300">
                Low-Stock Alert Threshold ({resolvedUnit || 'unit'})
              </label>
              <input
                id="new-ing-min"
                type="number"
                step="any"
                min="0"
                required
                value={minimumStock}
                onChange={(e) => setMinimumStock(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-100 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
          </div>

          {/* Unit Cost & Optional Supplier */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-ing-cost" className="block text-xs font-medium text-slate-300">
                Cost per {resolvedUnit || 'unit'} (EGP)
              </label>
              <div className="relative mt-1.5">
                <Coins className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="new-ing-cost"
                  type="number"
                  step="any"
                  min="0"
                  value={costPerUnit}
                  onChange={(e) => setCostPerUnit(e.target.value)}
                  placeholder="Optional (for COGS)"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2.5 pr-3 pl-9 font-mono text-sm text-slate-100 placeholder:font-sans placeholder:text-slate-500 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="new-ing-supplier" className="block text-xs font-medium text-slate-300">
                  Supplier (Optional)
                </label>
                <button
                  type="button"
                  onClick={() => setShowNewSupplier((prev) => !prev)}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-brand-400 hover:text-brand-300 transition-colors"
                >
                  <Plus className="size-3" />
                  <span>{showNewSupplier ? 'Hide' : 'New Supplier'}</span>
                </button>
              </div>
              <CustomSelect
                id="new-ing-supplier"
                value={supplierId}
                onChange={handleSupplierSelectChange}
                options={supplierOptions}
                icon={<Truck className="size-4" />}
              />
            </div>
          </div>

          {/* Optional Inline New Supplier Mini-Card */}
          {showNewSupplier && (
            <div className="rounded-xl border border-brand-500/30 bg-brand-500/[0.05] p-3.5 space-y-2.5 animate-fade-up">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-300">
                  <Truck className="size-3.5" />
                  <span>Add Verified Supplier (Optional)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewSupplier(false)}
                  className="rounded p-0.5 text-slate-400 hover:text-slate-200"
                  aria-label="Close new supplier form"
                >
                  <X className="size-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="Supplier / Company Name *"
                  className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={supCategory}
                  onChange={(e) => setSupCategory(e.target.value)}
                  placeholder="Category (e.g. Dry Goods, Dairy)"
                  className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                />
                <input
                  type="tel"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="Phone / WhatsApp (optional)"
                  className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                />
                <input
                  type="email"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-2 text-[11px] text-slate-400">
                  <span>Lead time:</span>
                  <input
                    type="number"
                    min="1"
                    max="30"
                    value={supLeadDays}
                    onChange={(e) => setSupLeadDays(e.target.value)}
                    className="w-14 rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-center font-mono text-xs text-slate-100 focus:border-brand-500 focus:outline-none"
                  />
                  <span>day(s)</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowNewSupplier(false)}
                    className="btn-secondary px-2.5 py-1.5 text-[11px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={creatingSupplier || !supName.trim()}
                    onClick={() => void handleCreateInlineSupplier()}
                    className="btn-primary px-3 py-1.5 text-[11px] font-semibold"
                  >
                    <Check className="size-3.5" />
                    <span>{creatingSupplier ? 'Saving...' : 'Save Supplier'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Live Stock Preview Pill */}
          <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 text-xs">
            <span className="text-slate-400">Initial Status Preview:</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                previewStatus === 'out_of_stock'
                  ? 'bg-rose-500/15 text-rose-300 ring-rose-500/35'
                  : previewStatus === 'low_stock'
                    ? 'bg-amber-500/15 text-amber-300 ring-amber-500/35'
                    : 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'
              }`}
            >
              <CheckCircle2 className="size-3" />
              {previewStatus === 'out_of_stock'
                ? 'Out of Stock (0)'
                : previewStatus === 'low_stock'
                  ? `Low Stock (≤ ${parsedMin} ${resolvedUnit || ''})`
                  : `Healthy (${parsedStock} ${resolvedUnit || ''})`}
            </span>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 border-t border-slate-800 pt-4">
            <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary px-5 py-2 text-xs font-bold">
              <PackagePlus className="size-4" />
              <span>{submitting ? 'Creating...' : 'Create Ingredient'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
