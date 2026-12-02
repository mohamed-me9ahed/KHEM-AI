import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  Check,
  Clock3,
  Edit2,
  Gift,
  Layers,
  Percent,
  Plus,
  Search,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  Truck,
  UtensilsCrossed,
  X,
  Zap,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { formatCurrency } from '../../lib/format';
import { computeOfferScheduleWindow } from '../../lib/agentActions';
import {
  CHANNEL_OPTIONS,
  DAY_LABELS,
  formatOfferBenefit,
  isOfferCurrentlyLive,
  resolveOfferScope,
} from '../../lib/offerCalculator';
import { CustomSelect } from '../ui/CustomSelect';
import { useToast } from '../ui/Toast';
import type {
  MenuItem,
  OfferScheduleMode,
  OfferTargetScope,
  OrderSource,
  SpecialOffer,
  SpecialOfferType,
} from '../../types/database';

export { formatOfferBenefit, isOfferCurrentlyLive } from '../../lib/offerCalculator';

interface OffersManagerProps {
  menuItems: MenuItem[];
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const ALL_CHANNELS: OrderSource[] = ['telegram', 'admin', 'phone', 'walk_in'];

export function OffersManager({ menuItems }: OffersManagerProps) {
  const toast = useToast();
  const [offers, setOffers] = useState<SpecialOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Builder state (supports Create & Edit)
  const [showForm, setShowForm] = useState(false);
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [offerType, setOfferType] = useState<SpecialOfferType>('percent_discount');
  const [discountValue, setDiscountValue] = useState('15');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [targetScope, setTargetScope] = useState<OfferTargetScope>('entire_order');
  const [selectedDishIds, setSelectedDishIds] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [dishSearch, setDishSearch] = useState('');
  const [buyQuantity, setBuyQuantity] = useState('2');
  const [getQuantity, setGetQuantity] = useState('1');
  const [rewardMenuItemId, setRewardMenuItemId] = useState('');
  const [minOrderAmount, setMinOrderAmount] = useState('0');
  const [maxUses, setMaxUses] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [scheduleMode, setScheduleMode] = useState<OfferScheduleMode>('manual');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [activeDays, setActiveDays] = useState<number[]>(ALL_DAYS);
  const [happyHourStart, setHappyHourStart] = useState('');
  const [happyHourEnd, setHappyHourEnd] = useState('');
  const [applicableChannels, setApplicableChannels] = useState<OrderSource[]>(ALL_CHANNELS);
  const [autoApply, setAutoApply] = useState(false);

  const loadOffers = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const list = await khemApi.listSpecialOffers();
      setOffers(list);
    } catch (err) {
      if (!silent) toast.error('Could not load special offers', getErrorMessage(err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadOffers();
  }, [loadOffers]);

  useRealtimeSync(['special_offers'], () => {
    void loadOffers(true);
  });

  const categories = useMemo(
    () => Array.from(new Set(menuItems.map((m) => m.category).filter(Boolean))).sort(),
    [menuItems],
  );

  const filteredDishes = useMemo(() => {
    const q = dishSearch.trim().toLowerCase();
    if (!q) return menuItems;
    return menuItems.filter(
      (m) => m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q),
    );
  }, [menuItems, dishSearch]);

  const stats = useMemo(() => {
    const activeScheduled = offers.filter(
      (o) => o.is_active && o.schedule_mode !== 'manual' && isOfferCurrentlyLive(o),
    ).length;
    const manualPresets = offers.filter((o) => o.is_active && o.schedule_mode === 'manual').length;
    const totalRedemptions = offers.reduce((s, o) => s + Number(o.usage_count ?? 0), 0);
    return { total: offers.length, activeScheduled, manualPresets, totalRedemptions };
  }, [offers]);

  const resetForm = () => {
    setEditingOfferId(null);
    setName('');
    setDescription('');
    setOfferType('percent_discount');
    setDiscountValue('15');
    setMaxDiscountAmount('');
    setTargetScope('entire_order');
    setSelectedDishIds([]);
    setSelectedCategories([]);
    setDishSearch('');
    setBuyQuantity('2');
    setGetQuantity('1');
    setRewardMenuItemId('');
    setMinOrderAmount('0');
    setMaxUses('');
    setPromoCode('');
    setScheduleMode('manual');
    setCustomStart('');
    setCustomEnd('');
    setActiveDays(ALL_DAYS);
    setHappyHourStart('');
    setHappyHourEnd('');
    setApplicableChannels(ALL_CHANNELS);
    setAutoApply(false);
  };

  const openEditOffer = (offer: SpecialOffer) => {
    const { scope, dishIds, categories: cats } = resolveOfferScope(offer);
    setEditingOfferId(offer.id);
    setName(offer.name);
    setDescription(offer.description ?? '');
    setOfferType(offer.offer_type);
    setDiscountValue(String(offer.discount_value ?? 0));
    setMaxDiscountAmount(offer.max_discount_amount ? String(offer.max_discount_amount) : '');
    setTargetScope(scope);
    setSelectedDishIds(dishIds);
    setSelectedCategories(cats);
    setDishSearch('');
    setBuyQuantity(String(offer.buy_quantity ?? 2));
    setGetQuantity(String(offer.get_quantity ?? 1));
    setRewardMenuItemId(offer.reward_menu_item_id ?? '');
    setMinOrderAmount(String(offer.min_order_amount ?? 0));
    setMaxUses(offer.max_uses ? String(offer.max_uses) : '');
    setPromoCode(offer.promo_code ?? '');
    setScheduleMode(offer.schedule_mode);
    setCustomStart(offer.starts_at ? offer.starts_at.slice(0, 16) : '');
    setCustomEnd(offer.ends_at ? offer.ends_at.slice(0, 16) : '');
    setActiveDays(offer.active_days && offer.active_days.length > 0 ? offer.active_days : ALL_DAYS);
    setHappyHourStart(offer.happy_hour_start ?? '');
    setHappyHourEnd(offer.happy_hour_end ?? '');
    setApplicableChannels(
      offer.applicable_channels && offer.applicable_channels.length > 0 ? offer.applicable_channels : ALL_CHANNELS,
    );
    setAutoApply(Boolean(offer.auto_apply));
    setShowForm(true);
  };

  const toggleDish = (id: string) => {
    setSelectedDishIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) => (prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat]));
  };

  const toggleDay = (day: number) => {
    setActiveDays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const toggleChannel = (ch: OrderSource) => {
    setApplicableChannels((prev) => {
      if (prev.includes(ch)) {
        return prev.length > 1 ? prev.filter((c) => c !== ch) : prev;
      }
      return [...prev, ch];
    });
  };

  const handleSaveOffer = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.warning('Offer name required', 'Give your offer a clear short name.');
      return;
    }
    const numericDiscount =
      offerType === 'percent_discount' || offerType === 'fixed_discount'
        ? Math.max(0, Number(discountValue) || 0)
        : 0;
    if ((offerType === 'percent_discount' || offerType === 'fixed_discount') && numericDiscount <= 0) {
      toast.warning('Discount value required', 'Enter a positive discount amount or percentage.');
      return;
    }
    if (targetScope === 'dishes' && selectedDishIds.length === 0) {
      toast.warning('Pick at least one dish', 'Select one or more specific dishes, or switch scope to Entire Order.');
      return;
    }
    if (targetScope === 'categories' && selectedCategories.length === 0) {
      toast.warning('Pick at least one category', 'Select one or more categories, or switch scope to Entire Order.');
      return;
    }

    const win = computeOfferScheduleWindow(scheduleMode, customStart || null, customEnd || null);
    const parsedCap = maxDiscountAmount.trim() ? Math.max(0, Number(maxDiscountAmount)) : null;
    const parsedMaxUses = maxUses.trim() ? Math.max(1, Math.round(Number(maxUses))) : null;

    const payload: Omit<SpecialOffer, 'id' | 'usage_count' | 'created_at' | 'updated_at'> = {
      name: name.trim(),
      description: description.trim() || null,
      offer_type: offerType,
      discount_value: numericDiscount,
      max_discount_amount: parsedCap && parsedCap > 0 ? parsedCap : null,
      target_scope: targetScope,
      target_menu_item_ids: targetScope === 'dishes' ? selectedDishIds : [],
      target_categories: targetScope === 'categories' ? selectedCategories : [],
      menu_item_id: targetScope === 'dishes' && selectedDishIds.length === 1 ? selectedDishIds[0] : null,
      category: targetScope === 'categories' && selectedCategories.length === 1 ? selectedCategories[0] : null,
      min_order_amount: Math.max(0, Number(minOrderAmount) || 0),
      max_uses: parsedMaxUses,
      applicable_channels: applicableChannels,
      active_days: activeDays,
      happy_hour_start: happyHourStart.trim() || null,
      happy_hour_end: happyHourEnd.trim() || null,
      promo_code: promoCode.trim() ? promoCode.trim().toUpperCase() : null,
      buy_quantity: Math.max(1, Math.round(Number(buyQuantity) || 1)),
      get_quantity: Math.max(1, Math.round(Number(getQuantity) || 1)),
      reward_menu_item_id: offerType === 'bogo' && rewardMenuItemId ? rewardMenuItemId : null,
      schedule_mode: scheduleMode,
      starts_at: win.starts_at,
      ends_at: win.ends_at,
      is_active: true,
      auto_apply: scheduleMode === 'manual' ? false : autoApply,
    };

    setSaving(true);
    try {
      if (editingOfferId) {
        const updated = await khemApi.updateSpecialOffer(editingOfferId, payload);
        setOffers((prev) => prev.map((o) => (o.id === editingOfferId ? updated : o)));
        toast.success('Special Offer Updated', `"${updated.name}" changes saved and synced live.`);
      } else {
        const created = await khemApi.createSpecialOffer(payload);
        setOffers((prev) => [created, ...prev]);
        toast.success('Special Offer Saved', `"${created.name}" is ready for 1-click apply & live scheduling.`);
      }
      resetForm();
      setShowForm(false);
    } catch (err) {
      toast.error('Failed to save offer', getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleQuickSchedule = async (offer: SpecialOffer, mode: OfferScheduleMode) => {
    setBusyId(offer.id);
    try {
      const win = computeOfferScheduleWindow(mode);
      const updated = await khemApi.updateSpecialOffer(offer.id, {
        schedule_mode: mode,
        starts_at: win.starts_at,
        ends_at: win.ends_at,
        is_active: true,
        auto_apply: mode !== 'manual',
      });
      setOffers((prev) => prev.map((o) => (o.id === offer.id ? updated : o)));
      const label =
        mode === 'today'
          ? 'for Today (auto-applied)'
          : mode === 'week'
            ? 'for This Week (auto-applied)'
            : 'as 1-Click Manual Preset';
      toast.success(`"${offer.name}" updated`, `Now active ${label}.`);
    } catch (err) {
      toast.error('Failed to update offer', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (offer: SpecialOffer) => {
    setBusyId(offer.id);
    try {
      const updated = await khemApi.updateSpecialOffer(offer.id, { is_active: !offer.is_active });
      setOffers((prev) => prev.map((o) => (o.id === offer.id ? updated : o)));
      toast.success(updated.is_active ? 'Offer Activated' : 'Offer Paused', updated.name);
    } catch (err) {
      toast.error('Could not toggle offer', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (offer: SpecialOffer) => {
    setBusyId(offer.id);
    try {
      await khemApi.deleteSpecialOffer(offer.id);
      setOffers((prev) => prev.filter((o) => o.id !== offer.id));
      toast.success('Offer deleted', `"${offer.name}" removed.`);
    } catch (err) {
      toast.error('Delete failed', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const showTargetingSection = offerType !== 'free_delivery';

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Saved Offers</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-slate-100 tabular-nums">{stats.total}</p>
          <p className="mt-1 text-xs text-slate-500">Reusable templates</p>
        </div>
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Live Scheduled</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-emerald-400 tabular-nums">{stats.activeScheduled}</p>
          <p className="mt-1 text-xs text-slate-500">Auto-synced to Bot &amp; Orders</p>
        </div>
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">1-Click Presets</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-brand-400 tabular-nums">{stats.manualPresets}</p>
          <p className="mt-1 text-xs text-slate-500">Ready on Order Builder</p>
        </div>
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Redemptions</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-slate-100 tabular-nums">{stats.totalRedemptions}</p>
          <p className="mt-1 text-xs text-slate-500">Stock always deducted on prep</p>
        </div>
      </div>

      {/* Header Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
            <Gift className="size-4 text-brand-400" />
            <span>Special Offers, Free Gifts &amp; Scheduled Promos</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Target a single dish, multiple dishes, categories, or entire orders — with max caps, usage limits, happy hours, channels, BOGO deals, and 1-click apply.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (showForm) {
              setShowForm(false);
              resetForm();
            } else {
              resetForm();
              setShowForm(true);
            }
          }}
          className="btn-primary px-4 py-2 text-xs"
        >
          {showForm ? <X className="size-4" /> : <Plus className="size-4" />}
          <span>{showForm ? 'Close Builder' : 'New Special Offer'}</span>
        </button>
      </div>

      {/* Create / Edit Offer Form */}
      {showForm && (
        <form
          onSubmit={handleSaveOffer}
          className="animate-fade-up rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                {editingOfferId ? 'Edit Special Offer' : 'Customize Reusable Offer'}
              </h3>
              <p className="text-[11px] text-slate-400">
                Complimentary gifts &amp; BOGO rewards charge EGP 0 while still deducting exact recipe ingredients from stock.
              </p>
            </div>
            {editingOfferId && (
              <span className="rounded-md bg-brand-500/15 px-2 py-0.5 text-[10.5px] font-bold text-brand-400">
                Editing Offer
              </span>
            )}
          </div>

          {/* Section 1: Core Offer Details */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Offer Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. 20% Off Signature Burgers"
                className="input py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Offer Type</label>
              <CustomSelect
                variant="sm"
                value={offerType}
                onChange={(v) => setOfferType(v as SpecialOfferType)}
                options={[
                  { value: 'percent_discount', label: '🏷️ Percentage Discount (% Off)' },
                  { value: 'fixed_discount', label: '💵 Fixed Discount (EGP Off)' },
                  { value: 'free_item', label: '🎁 Free / Complimentary Dish (EGP 0)' },
                  { value: 'bogo', label: '🔥 Buy X Get Y Free (BOGO / Combo)' },
                  { value: 'free_delivery', label: '🚚 Free Delivery (EGP 0 Fee)' },
                ]}
              />
            </div>

            {(offerType === 'percent_discount' || offerType === 'fixed_discount') && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  {offerType === 'percent_discount' ? 'Discount Percent (%)' : 'Discount Amount (EGP)'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={offerType === 'percent_discount' ? 100 : 10000}
                  step="any"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="input py-2 font-mono text-xs"
                />
              </div>
            )}

            {offerType === 'bogo' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">Buy Qty</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={buyQuantity}
                    onChange={(e) => setBuyQuantity(e.target.value)}
                    className="input py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">Get Free Qty</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={getQuantity}
                    onChange={(e) => setGetQuantity(e.target.value)}
                    className="input py-2 font-mono text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Target Scope (Entire Order / Specific Categories / Single or Multiple Dishes) */}
          {showTargetingSection && (
            <div className="rounded-xl border border-slate-800 bg-[var(--app-surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UtensilsCrossed className="size-3.5 text-brand-400" />
                  <span className="text-xs font-bold text-slate-100">Applies To (Dish / Category Targeting)</span>
                </div>

                <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/70 p-0.5 text-[11px] font-semibold">
                  {(
                    [
                      { id: 'entire_order', label: 'Entire Order' },
                      { id: 'categories', label: 'Category / Categories' },
                      { id: 'dishes', label: 'Single / Multiple Dishes' },
                    ] as Array<{ id: OfferTargetScope; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTargetScope(opt.id)}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        targetScope === opt.id
                          ? 'keep-white bg-brand-500 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {targetScope === 'categories' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-slate-400">
                    Click one or more categories — discount applies strictly to dishes in the selected categories:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((cat) => {
                      const active = selectedCategories.includes(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => toggleCategory(cat)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            active
                              ? 'border-brand-500/50 bg-brand-500/15 text-brand-400'
                              : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                          }`}
                        >
                          {active && <Check className="size-3" />}
                          <span>{cat}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {targetScope === 'dishes' && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        value={dishSearch}
                        onChange={(e) => setDishSearch(e.target.value)}
                        placeholder="Search dishes by name or category to include..."
                        className="input py-1.5 pl-8 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="font-mono font-bold text-brand-400">{selectedDishIds.length} selected</span>
                      {selectedDishIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedDishIds([])}
                          className="text-slate-400 hover:text-rose-400"
                        >
                          Clear all
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Selected Dish Pills */}
                  {selectedDishIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedDishIds.map((id) => {
                        const dish = menuItems.find((m) => m.id === id);
                        if (!dish) return null;
                        return (
                          <span
                            key={id}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-500/40 bg-brand-500/15 px-2.5 py-1 text-[11px] font-semibold text-brand-400"
                          >
                            <span>{dish.name}</span>
                            <span className="font-mono text-[10px] opacity-80">{formatCurrency(dish.price)}</span>
                            <button
                              type="button"
                              onClick={() => toggleDish(id)}
                              className="rounded hover:text-rose-400"
                              aria-label={`Remove ${dish.name}`}
                            >
                              <X className="size-3" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Multi-Select Dish Grid */}
                  <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredDishes.map((dish) => {
                      const active = selectedDishIds.includes(dish.id);
                      return (
                        <button
                          key={dish.id}
                          type="button"
                          onClick={() => toggleDish(dish.id)}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                            active
                              ? 'border-brand-500/50 bg-brand-500/12 text-slate-100'
                              : 'border-slate-800/80 bg-slate-950/50 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`grid size-4 shrink-0 place-items-center rounded border ${
                                active
                                  ? 'border-brand-500 bg-brand-500 text-white keep-white'
                                  : 'border-slate-700 bg-slate-900'
                              }`}
                            >
                              {active && <Check className="size-2.5" />}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold">{dish.name}</p>
                              <p className="truncate text-[10px] text-slate-500">{dish.category}</p>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] font-bold text-slate-400">
                            {formatCurrency(dish.price)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {offerType === 'bogo' && (
                <div className="border-t border-slate-800/80 pt-3">
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    Free Reward Dish (Optional — leave empty to discount the cheapest matching dish)
                  </label>
                  <CustomSelect
                    variant="sm"
                    value={rewardMenuItemId}
                    onChange={setRewardMenuItemId}
                    placeholder="Same / cheapest matching dish"
                    options={[
                      { value: '', label: 'Same / cheapest matching dish' },
                      ...menuItems.map((m) => ({
                        value: m.id,
                        label: m.name,
                        description: m.category,
                        badge: formatCurrency(m.price),
                      })),
                    ]}
                  />
                </div>
              )}
            </div>
          )}

          {/* Section 3: Guardrails, Caps, Usage Limit, Schedule & Promo Code */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Duration / Schedule</label>
              <CustomSelect
                variant="sm"
                value={scheduleMode}
                onChange={(v) => {
                  const next = v as OfferScheduleMode;
                  setScheduleMode(next);
                  setAutoApply(next !== 'manual');
                }}
                options={[
                  { value: 'manual', label: '⚡ 1-Click Manual Preset Only' },
                  { value: 'today', label: '📅 All Orders Today' },
                  { value: 'week', label: '🗓️ All Orders This Week (7 Days)' },
                  { value: 'custom', label: '⏱️ Custom Date Range' },
                  { value: 'always', label: '♾️ Always Active Until Paused' },
                ]}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Min. Order (EGP)</label>
              <input
                type="number"
                min={0}
                step={10}
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(e.target.value)}
                className="input py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Max Discount Cap (EGP)</label>
              <input
                type="number"
                min={0}
                step={10}
                value={maxDiscountAmount}
                onChange={(e) => setMaxDiscountAmount(e.target.value)}
                placeholder="No limit"
                className="input py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Max Uses / Redemptions</label>
              <input
                type="number"
                min={1}
                step={1}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Unlimited"
                className="input py-2 font-mono text-xs"
              />
            </div>
          </div>

          {/* Section 4: Days of Week, Happy Hour, Channels & Promo Code */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-800 bg-[var(--app-surface)] p-4 lg:grid-cols-3">
            {/* Active Days */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-400">Active Days of Week</label>
              <div className="flex flex-wrap gap-1">
                {DAY_LABELS.map((d) => {
                  const on = activeDays.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDay(d.id)}
                      className={`rounded-lg border px-2 py-1 font-mono text-[10.5px] font-bold transition ${
                        on
                          ? 'border-brand-500/50 bg-brand-500/15 text-brand-400'
                          : 'border-slate-800 bg-slate-950/60 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {d.short}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Happy Hour Time Window */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-400">
                Happy Hour Window (Optional, Cairo Time)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={happyHourStart}
                  onChange={(e) => setHappyHourStart(e.target.value)}
                  className="input py-1.5 font-mono text-xs"
                  aria-label="Happy hour start"
                />
                <input
                  type="time"
                  value={happyHourEnd}
                  onChange={(e) => setHappyHourEnd(e.target.value)}
                  className="input py-1.5 font-mono text-xs"
                  aria-label="Happy hour end"
                />
              </div>
            </div>

            {/* Channels + Optional Promo Code */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-400">Eligible Order Channels</label>
              <div className="flex flex-wrap gap-1">
                {CHANNEL_OPTIONS.map((ch) => {
                  const on = applicableChannels.includes(ch.id);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => toggleChannel(ch.id)}
                      className={`rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition ${
                        on
                          ? 'border-brand-500/50 bg-brand-500/15 text-brand-400'
                          : 'border-slate-800 bg-slate-950/60 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {ch.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {scheduleMode === 'custom' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">Starts At</label>
                <input
                  type="datetime-local"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="input py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">Ends At</label>
                <input
                  type="datetime-local"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="input py-2 text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[180px_1fr_auto] sm:items-end">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Promo Code (Optional)</label>
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="e.g. KHEM20"
                className="input py-2 font-mono text-xs uppercase"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Description / Customer Pitch</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short note shown to staff & Telegram AI bot..."
                className="input py-2 text-xs"
              />
            </div>

            {scheduleMode !== 'manual' && (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={autoApply}
                  onChange={(e) => setAutoApply(e.target.checked)}
                  className="size-3.5 rounded accent-brand-500"
                />
                <span>Auto-apply (Bot + Orders)</span>
              </label>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="btn-secondary px-3.5 py-2 text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary px-4 py-2 text-xs">
              <Check className="size-3.5" />
              <span>{saving ? 'Saving...' : editingOfferId ? 'Update Offer' : 'Save Special Offer'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Offer Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-2xl border border-slate-800 bg-slate-900/50 animate-pulse" />
          ))}
        </div>
      ) : offers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 p-10 text-center">
          <Gift className="mx-auto size-8 text-slate-500" />
          <p className="mt-2 text-sm font-bold text-slate-200">No special offers yet</p>
          <p className="mt-1 text-xs text-slate-400">
            Create your first dish-specific discount, free gift, BOGO deal, or weekly promo above.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {offers.map((offer) => {
            const live = isOfferCurrentlyLive(offer);
            const isBusy = busyId === offer.id;
            const { scope, dishIds, categories: targetCats } = resolveOfferScope(offer);
            const targetDishNames = dishIds
              .map((id) => menuItems.find((m) => m.id === id)?.name)
              .filter((n): n is string => Boolean(n));

            const TypeIcon =
              offer.offer_type === 'free_item'
                ? Gift
                : offer.offer_type === 'free_delivery'
                  ? Truck
                  : offer.offer_type === 'percent_discount'
                    ? Percent
                    : offer.offer_type === 'bogo'
                      ? Layers
                      : Tag;

            return (
              <div
                key={offer.id}
                className={`card flex flex-col justify-between p-5 transition ${
                  offer.is_active ? 'border-slate-800' : 'opacity-65 border-slate-800/60'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-brand-500/25 bg-brand-500/10 text-brand-400">
                        <TypeIcon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-slate-100">{offer.name}</h3>
                        <p className="font-mono text-xs font-bold text-brand-400">
                          {formatOfferBenefit(offer, menuItems)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleActive(offer)}
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold transition ${
                        live && offer.is_active
                          ? 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30'
                          : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {offer.is_active ? (offer.schedule_mode === 'manual' ? '1-Click Ready' : 'Active') : 'Paused'}
                    </button>
                  </div>

                  {offer.description && (
                    <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-400">{offer.description}</p>
                  )}

                  {/* Specific Targeted Dishes / Categories Chips */}
                  {scope === 'dishes' && targetDishNames.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {targetDishNames.slice(0, 4).map((dName) => (
                        <span
                          key={dName}
                          className="inline-flex items-center gap-1 rounded-md border border-brand-500/25 bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold text-brand-400"
                        >
                          <UtensilsCrossed className="size-2.5" />
                          <span>{dName}</span>
                        </span>
                      ))}
                      {targetDishNames.length > 4 && (
                        <span className="rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                          +{targetDishNames.length - 4} more
                        </span>
                      )}
                    </div>
                  )}

                  {scope === 'categories' && targetCats.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {targetCats.map((cat) => (
                        <span
                          key={cat}
                          className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10px] font-semibold text-slate-200"
                        >
                          {cat}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Rules & Metadata Badges */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950/70 px-2 py-0.5 text-slate-300">
                      <Calendar className="size-3 text-slate-400" />
                      <span className="capitalize">
                        {offer.schedule_mode === 'manual'
                          ? '1-Click Manual'
                          : offer.schedule_mode === 'today'
                            ? 'Today Only'
                            : offer.schedule_mode === 'week'
                              ? 'This Week'
                              : offer.schedule_mode === 'always'
                                ? 'Always On'
                                : 'Custom Window'}
                      </span>
                    </span>
                    {offer.auto_apply && offer.is_active && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-brand-500/15 px-2 py-0.5 font-semibold text-brand-400">
                        <Sparkles className="size-3" />
                        <span>Auto (Bot + Orders)</span>
                      </span>
                    )}
                    {offer.promo_code && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono font-bold text-slate-200">
                        <Ticket className="size-3 text-brand-400" />
                        <span>{offer.promo_code}</span>
                      </span>
                    )}
                    {offer.happy_hour_start && offer.happy_hour_end && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-0.5 font-mono text-amber-400">
                        <Clock3 className="size-3" />
                        <span>
                          {offer.happy_hour_start}–{offer.happy_hour_end}
                        </span>
                      </span>
                    )}
                    {offer.min_order_amount > 0 && (
                      <span className="rounded-md bg-slate-800/80 px-2 py-0.5 font-mono text-slate-300">
                        Min {formatCurrency(offer.min_order_amount)}
                      </span>
                    )}
                    {offer.max_uses && (
                      <span className="rounded-md bg-slate-800/80 px-2 py-0.5 font-mono text-slate-300">
                        {offer.usage_count}/{offer.max_uses} uses
                      </span>
                    )}
                  </div>
                </div>

                {/* Quick 1-Click Duration Switcher + Edit & Delete */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickSchedule(offer, 'today')}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition ${
                        offer.is_active && offer.schedule_mode === 'today'
                          ? 'border-brand-500/50 bg-brand-500/15 text-brand-400'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                      title="Apply automatically to all orders for Today"
                    >
                      <Clock3 className="size-3" />
                      <span>Today</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickSchedule(offer, 'week')}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition ${
                        offer.is_active && offer.schedule_mode === 'week'
                          ? 'border-brand-500/50 bg-brand-500/15 text-brand-400'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                      title="Apply automatically to all orders for 7 Days"
                    >
                      <Calendar className="size-3" />
                      <span>7 Days</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickSchedule(offer, 'manual')}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition ${
                        offer.is_active && offer.schedule_mode === 'manual'
                          ? 'border-brand-500/50 bg-brand-500/15 text-brand-400'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                      title="Keep as 1-Click Apply preset on Order Builder"
                    >
                      <Zap className="size-3" />
                      <span>1-Click</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditOffer(offer)}
                      className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-800 hover:text-slate-100"
                      title="Edit offer parameters"
                    >
                      <Edit2 className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(offer)}
                      className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-400"
                      title="Delete offer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
