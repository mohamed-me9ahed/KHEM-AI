import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Printer,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import { useAuth } from '../../context/AuthContext';
import { formatCurrency, formatDateTime } from '../../lib/format';
import {
  computePeriodFinancials,
  parseLocalDateEnd,
  parseLocalDateStart,
  printSingleShiftReport,
  toLocalDateKey,
} from '../../lib/earningsEngine';
import { CustomSelect } from '../ui/CustomSelect';
import { useToast } from '../ui/Toast';
import type {
  DailySalesGoalsConfig,
  Ingredient,
  InventoryMovementWithIngredient,
  MenuItem,
  OperatingExpense,
  OrderDetails,
  RecipeWithIngredient,
  ShiftReport,
} from '../../types/database';

interface ShiftClosingPanelProps {
  shiftReports: ShiftReport[];
  orders: OrderDetails[];
  menuItems: MenuItem[];
  recipes: RecipeWithIngredient[];
  ingredients: Ingredient[];
  movements: InventoryMovementWithIngredient[];
  expenses: OperatingExpense[];
  goalsConfig?: DailySalesGoalsConfig | null;
  treatDeliveryAsPassThrough: boolean;
  onChanged: () => void;
}

const SHIFT_LABEL_OPTIONS = [
  { value: 'Full Day Shift', label: 'Full Day Shift (All Day)' },
  { value: 'Morning / Lunch Shift', label: 'Morning / Lunch Shift' },
  { value: 'Evening / Dinner Shift', label: 'Evening / Dinner Shift' },
  { value: 'Weekend Rush Shift', label: 'Weekend Rush Shift' },
];

export function ShiftClosingPanel({
  shiftReports,
  orders,
  menuItems,
  recipes,
  ingredients,
  movements,
  expenses,
  goalsConfig,
  treatDeliveryAsPassThrough,
  onChanged,
}: ShiftClosingPanelProps) {
  const { admin } = useAuth();
  const toast = useToast();

  const [composerOpen, setComposerOpen] = useState(false);
  const [shiftDate, setShiftDate] = useState(() => toLocalDateKey(new Date()));
  const [shiftLabel, setShiftLabel] = useState('Full Day Shift');
  const [cashCollected, setCashCollected] = useState('');
  const [cardCollected, setCardCollected] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Live financial snapshot for the chosen shift date
  const shiftPreview = useMemo(() => {
    const win = {
      startDate: shiftDate,
      endDate: shiftDate,
      startMs: parseLocalDateStart(shiftDate),
      endMs: parseLocalDateEnd(shiftDate),
      days: 1,
      label: shiftDate,
    };
    return computePeriodFinancials({
      window: win,
      orders,
      menuItems,
      recipes,
      ingredients,
      movements,
      expenses,
      goalsConfig,
      treatDeliveryAsPassThrough,
    });
  }, [shiftDate, orders, menuItems, recipes, ingredients, movements, expenses, goalsConfig, treatDeliveryAsPassThrough]);

  const expectedRevenue = shiftPreview.netCollectedRevenue;
  const cashNum = cashCollected.trim() === '' ? null : Number(cashCollected);
  const cardNum = cardCollected.trim() === '' ? null : Number(cardCollected);
  const hasCount = (cashNum !== null && Number.isFinite(cashNum)) || (cardNum !== null && Number.isFinite(cardNum));
  const totalCounted = hasCount ? Math.round(((cashNum || 0) + (cardNum || 0)) * 100) / 100 : null;
  const variance = totalCounted !== null ? Math.round((totalCounted - expectedRevenue) * 100) / 100 : null;

  const handleCloseShift = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const channelBreakdown: Record<string, { orders: number; revenue: number }> = {};
      for (const ch of shiftPreview.channels) {
        if (ch.orders > 0) {
          channelBreakdown[ch.source] = { orders: ch.orders, revenue: ch.revenue };
        }
      }

      const lowStockSnapshot = ingredients
        .filter((i) => Number(i.current_stock) <= Number(i.reorder_level ?? 0))
        .slice(0, 10)
        .map((i) => ({
          name: i.name,
          current_stock: Number(i.current_stock),
          minimum_stock: Number(i.reorder_level ?? 0),
          unit: String(i.unit),
        }));

      const created = await khemApi.createShiftReport({
        shift_date: shiftDate,
        shift_label: shiftLabel,
        closed_by: admin?.user_id ?? null,
        closed_by_name: admin?.full_name || admin?.email || 'Admin',
        total_orders: shiftPreview.billableOrders + shiftPreview.cancelledOrders,
        delivered_orders: shiftPreview.deliveredOrders,
        cancelled_orders: shiftPreview.cancelledOrders,
        gross_sales: shiftPreview.grossMenuValue,
        total_discounts: shiftPreview.offerDiscounts,
        complimentary_cost: shiftPreview.complimentaryFoodCost,
        delivery_fees_collected: shiftPreview.deliveryFeesCollected,
        total_revenue: shiftPreview.netCollectedRevenue,
        total_food_cost: shiftPreview.totalFoodCost,
        total_waste_cost: shiftPreview.wasteCost,
        operating_expenses_allocated: shiftPreview.operatingExpensesAllocated,
        net_profit: shiftPreview.netProfit,
        expected_revenue: expectedRevenue,
        cash_collected: cashNum !== null && Number.isFinite(cashNum) ? Math.round(cashNum * 100) / 100 : null,
        card_collected: cardNum !== null && Number.isFinite(cardNum) ? Math.round(cardNum * 100) / 100 : null,
        cash_variance: variance,
        channel_breakdown: channelBreakdown,
        top_dishes: shiftPreview.topDishes.slice(0, 5).map((d) => ({
          name: d.name,
          quantity: d.quantity,
          revenue: d.revenue,
        })),
        low_stock_snapshot: lowStockSnapshot,
        notes: notes.trim() || null,
      });

      toast.success(
        `Shift Closed (${created.shift_date})`,
        `Z-Report saved · Net Profit ${formatCurrency(created.net_profit ?? shiftPreview.netProfit)}. Ready to print.`,
      );
      setCashCollected('');
      setCardCollected('');
      setNotes('');
      setComposerOpen(false);
      onChanged();
    } catch (err) {
      toast.error('Could not close shift', getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintShift = (report: ShiftReport) => {
    const ok = printSingleShiftReport(report);
    if (!ok) {
      toast.warning('Pop-up blocked', 'Allow pop-ups in your browser to print the Shift Z-Report.');
    }
  };

  const handleDeleteShift = async (report: ShiftReport) => {
    setDeletingId(report.id);
    try {
      await khemApi.deleteShiftReport(report.id);
      toast.success('Shift Report Removed', `Deleted shift closing record for ${report.shift_date}.`);
      onChanged();
    } catch (err) {
      toast.error('Could not delete shift report', getErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-800 bg-slate-950 text-brand-400">
            <ClipboardCheck className="size-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100">
              Shift Closing &amp; Cash Reconciliation Ledger
            </h2>
            <p className="text-xs text-slate-400">
              Close out each shift against expected system revenue, record cash vs. card drawer variance, and print signed Z-Reports.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setComposerOpen((v) => !v)}
          className={composerOpen ? 'btn-secondary py-2 px-3.5 text-xs' : 'btn-primary py-2 px-4 text-xs'}
        >
          {composerOpen ? <X className="size-3.5" /> : <Scale className="size-3.5" />}
          <span>{composerOpen ? 'Cancel Closing' : 'Close Shift / New Z-Report'}</span>
        </button>
      </div>

      {/* Close Shift Reconciliation Composer */}
      {composerOpen && (
        <form
          onSubmit={handleCloseShift}
          className="rounded-2xl border border-slate-800 bg-slate-950/80 p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-100">
                End-of-Shift Z-Report Reconciliation
              </h3>
              <p className="text-[11px] text-slate-500">
                Cancelled orders ({shiftPreview.cancelledOrders}) are automatically excluded from expected cash/card collection.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCashCollected(String(expectedRevenue));
                setCardCollected('0');
              }}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-brand-500/40 hover:text-brand-400"
            >
              Auto-Fill Exact Expected ({formatCurrency(expectedRevenue)})
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Shift Date</span>
              <input
                type="date"
                value={shiftDate}
                onChange={(e) => setShiftDate(e.target.value)}
                className="input w-full font-mono text-xs tabular-nums"
                required
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Shift Label</span>
              <CustomSelect
                value={shiftLabel}
                onChange={setShiftLabel}
                options={SHIFT_LABEL_OPTIONS}
              />
            </div>

            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Cash Counted (EGP)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={cashCollected}
                onChange={(e) => setCashCollected(e.target.value)}
                placeholder="0"
                className="input w-full font-mono text-xs tabular-nums"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Card / Instapay (EGP)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={cardCollected}
                onChange={(e) => setCardCollected(e.target.value)}
                placeholder="0"
                className="input w-full font-mono text-xs tabular-nums"
              />
            </label>
          </div>

          {/* Live Auto-Computed Shift Snapshot Strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="rounded-xl border border-slate-800 bg-slate-900/75 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Expected Rev</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-slate-100 tabular-nums">
                {formatCurrency(expectedRevenue)}
              </p>
              <p className="text-[10px] text-slate-500 tabular-nums">
                {shiftPreview.billableOrders} valid · {shiftPreview.cancelledOrders} canc.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/75 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Food + Waste</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-rose-400 tabular-nums">
                -{formatCurrency(shiftPreview.totalFoodCost + shiftPreview.wasteCost)}
              </p>
              <p className="text-[10px] text-slate-500 tabular-nums">
                COGS {formatCurrency(shiftPreview.totalFoodCost)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/75 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Daily Overhead</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-slate-200 tabular-nums">
                -{formatCurrency(shiftPreview.operatingExpensesAllocated)}
              </p>
              <p className="text-[10px] text-slate-500">Prorated 1 day</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/75 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Shift Net Profit</p>
              <p
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  shiftPreview.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatCurrency(shiftPreview.netProfit)}
              </p>
              <p className="text-[10px] text-slate-500 tabular-nums">{shiftPreview.netMarginPct}% margin</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/75 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Drawer Variance</p>
              <p
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  variance === null
                    ? 'text-slate-400'
                    : Math.abs(variance) < 0.01
                      ? 'text-emerald-400'
                      : variance > 0
                        ? 'text-amber-300'
                        : 'text-rose-400'
                }`}
              >
                {variance === null
                  ? 'Enter count'
                  : Math.abs(variance) < 0.01
                    ? 'EGP 0 ✓'
                    : `${variance > 0 ? '+' : ''}${formatCurrency(variance)}`}
              </p>
              <p className="text-[10px] text-slate-500 tabular-nums">
                {totalCounted !== null ? `Counted ${formatCurrency(totalCounted)}` : 'Cash + Card'}
              </p>
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-slate-400">Manager Handover Notes (Optional)</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Petty cash notes, spoilage explanations, shift observations for the owner..."
              className="input w-full text-xs resize-none"
            />
          </label>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="btn-secondary py-1.5 px-3 text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary py-2 px-4 text-xs">
              <CheckCircle2 className="size-3.5" />
              <span>{submitting ? 'Saving Shift Report...' : 'Save & Close Shift'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Closed Shifts Archive Table */}
      {shiftReports.length === 0 ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-slate-800 bg-slate-950/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-slate-800 bg-slate-900 text-slate-400">
              <ClipboardCheck className="size-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-200">No shift closing reports recorded yet</p>
              <p className="text-[11px] text-slate-500">
                Close out each shift to reconcile cash/card drawer variance and print signed A4 handover sheets.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-brand-500/40 hover:text-brand-400 whitespace-nowrap"
          >
            + Start First Z-Report
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-800/90">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/70 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2.5">Shift &amp; Date</th>
                <th className="px-3 py-2.5 text-right">Orders</th>
                <th className="px-3 py-2.5 text-right">Expected Rev</th>
                <th className="px-3 py-2.5 text-right">Cash + Card</th>
                <th className="px-3 py-2.5 text-right">Variance</th>
                <th className="px-3 py-2.5 text-right">COGS + Waste</th>
                <th className="px-3 py-2.5 text-right">Net Profit</th>
                <th className="px-4 py-2.5 text-right">Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {shiftReports.map((rep) => {
                const expected = Number(rep.expected_revenue ?? rep.total_revenue ?? 0);
                const hasCashOrCard =
                  (rep.cash_collected !== null && rep.cash_collected !== undefined) ||
                  (rep.card_collected !== null && rep.card_collected !== undefined);
                const counted = hasCashOrCard
                  ? Number(rep.cash_collected ?? 0) + Number(rep.card_collected ?? 0)
                  : null;
                const repVariance =
                  rep.cash_variance !== null && rep.cash_variance !== undefined
                    ? Number(rep.cash_variance)
                    : counted !== null
                      ? counted - expected
                      : null;
                const repNet =
                  rep.net_profit !== undefined && rep.net_profit !== null
                    ? Number(rep.net_profit)
                    : Number(rep.total_revenue ?? 0) -
                      Number(rep.total_food_cost ?? 0) -
                      Number(rep.total_waste_cost ?? 0) -
                      Number(rep.operating_expenses_allocated ?? 0);

                return (
                  <tr key={rep.id} className="transition hover:bg-slate-800/25">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-100 tabular-nums">{rep.shift_date}</span>
                        <span className="rounded-md border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
                          {rep.shift_label || 'Shift'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {rep.closed_by_name || 'Admin'} · {formatDateTime(rep.created_at)}
                      </p>
                      {rep.notes && (
                        <p className="mt-1 line-clamp-1 max-w-xs text-[11px] italic text-slate-400">
                          “{rep.notes}”
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-200">
                      <div>{rep.total_orders}</div>
                      {rep.cancelled_orders > 0 && (
                        <div className="text-[10px] text-rose-400">{rep.cancelled_orders} canc.</div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-slate-100 tabular-nums">
                      {formatCurrency(expected)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-300">
                      {counted !== null ? (
                        <div>
                          <div className="font-semibold text-slate-100">{formatCurrency(counted)}</div>
                          <div className="text-[10px] text-slate-500">
                            C:{formatCurrency(rep.cash_collected ?? 0)} / P:{formatCurrency(rep.card_collected ?? 0)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {repVariance === null ? (
                        <span className="text-slate-500">—</span>
                      ) : Math.abs(repVariance) < 0.01 ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-bold text-emerald-400 ring-1 ring-emerald-500/30">
                          Balanced
                        </span>
                      ) : (
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-bold ring-1 ${
                            repVariance > 0
                              ? 'bg-amber-500/15 text-amber-300 ring-amber-500/30'
                              : 'bg-rose-500/15 text-rose-400 ring-rose-500/35'
                          }`}
                        >
                          {repVariance > 0 ? '+' : ''}
                          {formatCurrency(repVariance)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-rose-400 tabular-nums">
                      -{formatCurrency(Number(rep.total_food_cost ?? 0) + Number(rep.total_waste_cost ?? 0))}
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-mono font-bold tabular-nums ${
                        repNet >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatCurrency(repNet)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handlePrintShift(rep)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-brand-500/40 hover:text-brand-400"
                          title="Print signed Shift Closing Z-Report"
                        >
                          <Printer className="size-3.5" />
                          <span>Print</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === rep.id}
                          onClick={() => void handleDeleteShift(rep)}
                          className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40"
                          title="Delete shift record"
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
