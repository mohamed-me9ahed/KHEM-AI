import { useState, type FormEvent } from 'react';
import {
  Building2,
  Check,
  Pencil,
  Plus,
  Power,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import { formatCurrency } from '../../lib/format';
import { getExpenseDailyRate, toLocalDateKey } from '../../lib/earningsEngine';
import { CustomSelect } from '../ui/CustomSelect';
import { useToast } from '../ui/Toast';
import type {
  OperatingExpense,
  OperatingExpenseCadence,
  OperatingExpenseCategory,
} from '../../types/database';

interface OperatingExpensesPanelProps {
  expenses: OperatingExpense[];
  periodDays: number;
  startDate: string;
  endDate: string;
  onChanged: () => void;
}

const CATEGORY_OPTIONS: Array<{ value: OperatingExpenseCategory; label: string }> = [
  { value: 'rent', label: 'Rent & Lease' },
  { value: 'staff', label: 'Staff Payroll' },
  { value: 'utilities', label: 'Utilities (Power / Gas / Water)' },
  { value: 'packaging', label: 'Packaging & Supplies' },
  { value: 'marketing', label: 'Marketing & Ads' },
  { value: 'maintenance', label: 'Equipment & Maintenance' },
  { value: 'other', label: 'Other Overhead' },
];

const CADENCE_OPTIONS: Array<{ value: OperatingExpenseCadence; label: string }> = [
  { value: 'monthly', label: 'Monthly (÷ 30 / day)' },
  { value: 'weekly', label: 'Weekly (÷ 7 / day)' },
  { value: 'daily', label: 'Daily Fixed' },
  { value: 'one_time', label: 'One-Time Expense' },
];

const CATEGORY_LABELS: Record<OperatingExpenseCategory, string> = {
  rent: 'Rent',
  staff: 'Staff',
  utilities: 'Utilities',
  packaging: 'Packaging',
  marketing: 'Marketing',
  maintenance: 'Maintenance',
  other: 'Other',
};

export function OperatingExpensesPanel({
  expenses,
  periodDays,
  startDate,
  endDate,
  onChanged,
}: OperatingExpensesPanelProps) {
  const toast = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<OperatingExpenseCategory>('rent');
  const [cadence, setCadence] = useState<OperatingExpenseCadence>('monthly');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(toLocalDateKey(new Date()));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setCategory('rent');
    setCadence('monthly');
    setAmount('');
    setExpenseDate(toLocalDateKey(new Date()));
    setNotes('');
    setFormOpen(false);
  };

  const startEdit = (exp: OperatingExpense) => {
    setEditingId(exp.id);
    setName(exp.name);
    setCategory(exp.category);
    setCadence(exp.cadence);
    setAmount(String(exp.amount));
    setExpenseDate(exp.expense_date || toLocalDateKey(new Date()));
    setNotes(exp.notes || '');
    setFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const numericAmt = Number(amount);
    if (!cleanName) {
      toast.warning('Expense name required', 'Enter a clear name such as "Kitchen Rent" or "Staff Payroll".');
      return;
    }
    if (!Number.isFinite(numericAmt) || numericAmt < 0) {
      toast.warning('Invalid amount', 'Enter a valid non-negative EGP amount.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: cleanName,
        category,
        cadence,
        amount: Math.round(numericAmt * 100) / 100,
        expense_date: cadence === 'one_time' ? expenseDate : null,
        is_active: true,
        notes: notes.trim() || null,
      };
      if (editingId) {
        await khemApi.updateOperatingExpense(editingId, payload);
        toast.success('Operating Expense Updated', `${cleanName} saved to P&L ledger.`);
      } else {
        await khemApi.createOperatingExpense(payload);
        toast.success('Operating Expense Added', `${cleanName} is now factored into Real Net Profit.`);
      }
      resetForm();
      onChanged();
    } catch (err) {
      toast.error('Could not save expense', getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (exp: OperatingExpense) => {
    setBusyId(exp.id);
    try {
      await khemApi.updateOperatingExpense(exp.id, { is_active: !exp.is_active });
      onChanged();
    } catch (err) {
      toast.error('Could not toggle expense', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (exp: OperatingExpense) => {
    setBusyId(exp.id);
    try {
      await khemApi.deleteOperatingExpense(exp.id);
      toast.success('Expense Deleted', `"${exp.name}" removed from operating overhead.`);
      onChanged();
    } catch (err) {
      toast.error('Could not delete expense', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const activeExpenses = expenses.filter((e) => e.is_active);
  const dailyRecurringBurn = activeExpenses.reduce((s, e) => s + getExpenseDailyRate(e), 0);
  const totalAllocated = activeExpenses.reduce((sum, exp) => {
    if (exp.cadence === 'one_time') {
      return sum + (exp.expense_date && exp.expense_date >= startDate && exp.expense_date <= endDate ? Number(exp.amount) : 0);
    }
    return sum + getExpenseDailyRate(exp) * periodDays;
  }, 0);

  return (
    <section className="card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-800 bg-slate-950 text-brand-400">
            <Building2 className="size-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100">Fixed &amp; Operating Expenses</h2>
            <p className="text-xs text-slate-400">
              Rent, staff payroll, utilities, packaging &amp; one-time costs prorated automatically across your selected date range.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-right whitespace-nowrap">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Daily Burn Rate
            </p>
            <p className="font-mono text-xs font-bold text-slate-100 tabular-nums">
              {formatCurrency(dailyRecurringBurn)} / day
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-right whitespace-nowrap">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Allocated ({periodDays}d)
            </p>
            <p className="font-mono text-xs font-bold text-rose-400 tabular-nums">
              -{formatCurrency(totalAllocated)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => (formOpen ? resetForm() : setFormOpen(true))}
            className={`${formOpen ? 'btn-secondary py-2 px-3' : 'btn-primary py-2 px-3.5'} text-xs whitespace-nowrap`}
          >
            {formOpen ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
            <span>{formOpen ? 'Cancel' : 'Add Expense'}</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Expense Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-800 bg-slate-950/75 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              {editingId ? 'Edit Operating Expense' : 'New Operating Expense'}
            </h3>
            <span className="text-[11px] text-slate-500">Auto-prorates daily/weekly/monthly into Net Profit</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Expense Name *</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Kitchen Rent, Staff Payroll"
                className="input w-full text-xs"
                required
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Category</span>
              <CustomSelect
                value={category}
                onChange={(val) => setCategory(val as OperatingExpenseCategory)}
                options={CATEGORY_OPTIONS}
              />
            </div>

            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Billing Cadence</span>
              <CustomSelect
                value={cadence}
                onChange={(val) => setCadence(val as OperatingExpenseCadence)}
                options={CADENCE_OPTIONS}
              />
            </div>

            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Amount (EGP) *</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 18000"
                className="input w-full font-mono text-xs tabular-nums"
                required
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {cadence === 'one_time' && (
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-400">Expense Date</span>
                <input
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="input w-full font-mono text-xs tabular-nums"
                />
              </label>
            )}
            <label className={`space-y-1 ${cadence === 'one_time' ? 'sm:col-span-2' : 'sm:col-span-3'}`}>
              <span className="text-[11px] font-semibold text-slate-400">Notes (Optional)</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Vendor, invoice ref, or payroll breakdown..."
                className="input w-full text-xs"
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={resetForm} className="btn-secondary py-1.5 px-3 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary py-1.5 px-4 text-xs">
              <Check className="size-3.5" />
              <span>{saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add to Overhead'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Expenses List */}
      {expenses.length === 0 ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-slate-800 bg-slate-950/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-slate-800 bg-slate-900 text-slate-400">
              <Wallet className="size-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-200">No operating expenses added yet</p>
              <p className="text-[11px] text-slate-500">
                Add recurring overhead (rent, salaries, utilities, packaging) to deduct daily burn from Real Net Profit.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { label: '+ Kitchen Rent', cat: 'rent' as const, cad: 'monthly' as const },
                { label: '+ Staff Payroll', cat: 'staff' as const, cad: 'monthly' as const },
                { label: '+ Utilities', cat: 'utilities' as const, cad: 'monthly' as const },
                { label: '+ Packaging', cat: 'packaging' as const, cad: 'weekly' as const },
              ]
            ).map((presetItem) => (
              <button
                key={presetItem.cat}
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setName(presetItem.label.replace('+ ', ''));
                  setCategory(presetItem.cat);
                  setCadence(presetItem.cad);
                  setFormOpen(true);
                }}
                className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-brand-500/40 hover:text-brand-400 whitespace-nowrap"
              >
                {presetItem.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-800/90">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/70 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2.5">Expense</th>
                <th className="px-3 py-2.5">Category</th>
                <th className="px-3 py-2.5">Cadence</th>
                <th className="px-3 py-2.5 text-right">Base Amount</th>
                <th className="px-3 py-2.5 text-right">Allocated ({periodDays}d)</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {expenses.map((exp) => {
                const allocated = !exp.is_active
                  ? 0
                  : exp.cadence === 'one_time'
                    ? exp.expense_date && exp.expense_date >= startDate && exp.expense_date <= endDate
                      ? Number(exp.amount)
                      : 0
                    : getExpenseDailyRate(exp) * periodDays;
                const isBusy = busyId === exp.id;
                return (
                  <tr
                    key={exp.id}
                    className={`transition hover:bg-slate-800/25 ${exp.is_active ? '' : 'opacity-50'}`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-100">{exp.name}</p>
                      {exp.notes && <p className="text-[11px] text-slate-500">{exp.notes}</p>}
                    </td>
                    <td className="px-3 py-3">
                      <span className="rounded-lg border border-slate-800 bg-slate-950 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                        {CATEGORY_LABELS[exp.category] ?? exp.category}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-slate-400 capitalize">
                      {exp.cadence === 'one_time' ? `One-time (${exp.expense_date || '—'})` : exp.cadence}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-slate-200 tabular-nums">
                      {formatCurrency(exp.amount)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold text-rose-400 tabular-nums">
                      {exp.is_active ? `-${formatCurrency(allocated)}` : 'Paused'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => startEdit(exp)}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                          title="Edit expense"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleActive(exp)}
                          className={`rounded-lg p-1.5 transition hover:bg-slate-800 ${
                            exp.is_active ? 'text-emerald-400' : 'text-slate-500'
                          }`}
                          title={exp.is_active ? 'Pause expense' : 'Reactivate expense'}
                        >
                          <Power className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(exp)}
                          className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-400"
                          title="Delete expense"
                        >
                          <Trash2 className="size-3.5" />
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
    </section>
  );
}
