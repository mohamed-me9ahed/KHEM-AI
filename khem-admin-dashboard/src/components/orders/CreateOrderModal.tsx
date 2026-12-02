import { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Trash2,
  Receipt,
  User,
  ShoppingBag,
  Sparkles,
  Search,
  Check,
  Gift,
  Tag,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import type { Customer, MenuItem, Order, OrderSource, SpecialOffer } from '../../types/database';
import { formatCurrency } from '../../lib/format';
import {
  evaluateOfferOnLines,
  formatOfferBenefit,
  isOfferCurrentlyLive,
  resolveOfferScope,
} from '../../lib/offerCalculator';
import { useToast } from '../ui/Toast';
import { CustomSelect } from '../ui/CustomSelect';

interface CreateOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOrderCreated: (order: Order) => void;
}

interface OrderDraftLine {
  menuItemId: string;
  menuItem: MenuItem;
  quantity: number;
  notes: string;
  isComplimentary?: boolean;
  offerLabel?: string | null;
}

export function CreateOrderModal({ isOpen, onClose, onOrderCreated }: CreateOrderModalProps) {
  const toast = useToast();

  // Reference data
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [offers, setOffers] = useState<SpecialOffer[]>([]);
  const [selectedOfferId, setSelectedOfferId] = useState<string>('');

  // Form state
  const [customerMode, setCustomerMode] = useState<'new' | 'existing'>('new');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [defaultDeliveryFee, setDefaultDeliveryFee] = useState<number>(25);
  const [deliveryFee, setDeliveryFee] = useState<number>(25);
  const [customerNotes, setCustomerNotes] = useState('');
  const [source, setSource] = useState<OrderSource>('admin');

  // Items draft
  const [orderLines, setOrderLines] = useState<OrderDraftLine[]>([]);
  const [selectedMenuItemId, setSelectedMenuItemId] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [lineQuantity, setLineQuantity] = useState(1);
  const [lineNotes, setLineNotes] = useState('');
  const [lineIsFreeGift, setLineIsFreeGift] = useState(false);

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [submitStep, setSubmitStep] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;

    let active = true;
    Promise.all([
      khemApi.listMenuItems(),
      khemApi.listCustomers(),
      khemApi.getBotSettings().catch(() => null),
      khemApi.listSpecialOffers().catch(() => [] as SpecialOffer[]),
    ])
      .then(([items, custs, settings, offerList]) => {
        if (!active) return;
        setMenuItems(items);
        setCustomers(custs);
        const liveOffers = offerList.filter((o) => isOfferCurrentlyLive(o));
        setOffers(liveOffers);
        const auto = liveOffers.find((o) => o.auto_apply && o.schedule_mode !== 'manual');
        if (auto && !selectedOfferId) setSelectedOfferId(auto.id);
        const cfgFee = Number(settings?.delivery_fee_default ?? 25);
        const safeDefault = Number.isFinite(cfgFee) && cfgFee >= 0 ? cfgFee : 25;
        setDefaultDeliveryFee(safeDefault);
        setDeliveryFee((prev) => (source === 'walk_in' ? 0 : prev === 25 ? safeDefault : prev));
      })
      .catch((err) => {
        if (!active) return;
        toast.error('Could not load menu items', getErrorMessage(err));
      });

    return () => {
      active = false;
    };
  }, [isOpen, toast, source]);

  const handleSourceChange = (nextSource: OrderSource) => {
    setSource(nextSource);
    if (nextSource === 'walk_in') {
      setDeliveryFee(0);
    } else if (source === 'walk_in') {
      setDeliveryFee(defaultDeliveryFee);
    }
  };

  // When customer selection changes in 'existing' mode
  const handleExistingCustomerChange = (id: string) => {
    setSelectedCustomerId(id);
    const found = customers.find((c) => c.id === id);
    if (found) {
      setCustomerName(found.full_name);
      setPhone(found.phone ?? '');
      setDeliveryAddress(found.default_address ?? '');
    }
  };

  // Add line to order
  const handleAddLine = () => {
    if (!selectedMenuItemId) return;
    const item = menuItems.find((m) => m.id === selectedMenuItemId);
    if (!item) return;

    setOrderLines((prev) => {
      const existingIndex = prev.findIndex(
        (l) => l.menuItemId === item.id && Boolean(l.isComplimentary) === lineIsFreeGift,
      );
      if (existingIndex >= 0) {
        const updated = [...prev];
        updated[existingIndex].quantity += lineQuantity;
        if (lineNotes) {
          updated[existingIndex].notes = updated[existingIndex].notes
            ? `${updated[existingIndex].notes}, ${lineNotes}`
            : lineNotes;
        }
        return updated;
      }
      return [
        ...prev,
        {
          menuItemId: item.id,
          menuItem: item,
          quantity: lineQuantity,
          notes: lineNotes,
          isComplimentary: lineIsFreeGift,
          offerLabel: lineIsFreeGift ? 'Complimentary Gift' : null,
        },
      ];
    });

    // Reset line input
    setSelectedMenuItemId('');
    setLineQuantity(1);
    setLineNotes('');
    setLineIsFreeGift(false);
  };

  const handleToggleLineComplimentary = (index: number) => {
    setOrderLines((prev) =>
      prev.map((line, i) =>
        i === index
          ? {
              ...line,
              isComplimentary: !line.isComplimentary,
              offerLabel: !line.isComplimentary ? 'Complimentary Gift' : null,
            }
          : line,
      ),
    );
  };

  const handleApplyOfferChip = (offer: SpecialOffer) => {
    if (selectedOfferId === offer.id) {
      setSelectedOfferId('');
      if (offer.offer_type === 'free_delivery' && source !== 'walk_in') {
        setDeliveryFee(defaultDeliveryFee);
      }
      return;
    }
    setSelectedOfferId(offer.id);
    if (offer.offer_type === 'free_delivery') {
      setDeliveryFee(0);
    } else if (offer.offer_type === 'free_item') {
      const { dishIds } = resolveOfferScope(offer);
      const targetDishes = dishIds
        .map((id) => menuItems.find((m) => m.id === id))
        .filter((m): m is MenuItem => Boolean(m));

      if (targetDishes.length > 0) {
        setOrderLines((prev) => [
          ...prev,
          ...targetDishes.map((targetDish) => ({
            menuItemId: targetDish.id,
            menuItem: targetDish,
            quantity: 1,
            notes: '',
            isComplimentary: true,
            offerLabel: offer.name,
          })),
        ]);
        toast.success(
          `Added Free ${targetDishes.map((d) => d.name).join(' + ')}`,
          'EGP 0 — ingredients will still deduct from stock.',
        );
      } else {
        setLineIsFreeGift(true);
        toast.info('Free Gift Mode Active', 'Select any dish below and click Add — it will be EGP 0.');
      }
    }
  };

  const handleRemoveLine = (index: number) => {
    setOrderLines((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateLineQty = (index: number, newQty: number) => {
    if (newQty <= 0) {
      handleRemoveLine(index);
      return;
    }
    setOrderLines((prev) => {
      const copy = [...prev];
      copy[index].quantity = newQty;
      return copy;
    });
  };

  // Calculations (respects single/multiple dish targeting, category scope, caps, BOGO & channels)
  const isWalkIn = source === 'walk_in';
  const activeOffer = offers.find((o) => o.id === selectedOfferId) ?? null;
  const allItemsComplimentary = orderLines.length > 0 && orderLines.every((l) => Boolean(l.isComplimentary));
  const subtotal = orderLines.reduce((acc, l) => acc + (l.isComplimentary ? 0 : l.menuItem.price * l.quantity), 0);
  const offerEval = activeOffer
    ? evaluateOfferOnLines(
        activeOffer,
        orderLines.map((l) => ({
          menuItemId: l.menuItemId,
          category: l.menuItem.category,
          unitPrice: l.menuItem.price,
          quantity: l.quantity,
          isComplimentary: l.isComplimentary,
        })),
        source,
      )
    : null;
  const discountAmount = offerEval?.eligible ? offerEval.discountAmount : 0;
  const effectiveDeliveryFee =
    isWalkIn || allItemsComplimentary || Boolean(offerEval?.eligible && offerEval.waivesDelivery)
      ? 0
      : Math.max(0, Number(deliveryFee) || 0);
  const total = Math.max(0, Math.round((subtotal - discountAmount + effectiveDeliveryFee) * 100) / 100);

  // Form submission: wires up crypto.randomUUID() idempotency_key, createCustomerOrder, and addOrderItem
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (customerMode === 'new' && !customerName.trim()) {
      toast.warning('Customer name required', 'Please provide a customer name.');
      return;
    }
    if (customerMode === 'existing' && !selectedCustomerId) {
      toast.warning('Select customer', 'Please choose an existing customer.');
      return;
    }
    if (orderLines.length === 0) {
      toast.warning('No items added', 'Please add at least one menu item to the order.');
      return;
    }

    setSubmitting(true);
    setSubmitStep('Generating idempotency key and creating order header...');

    try {
      // 1. Generate client-side idempotency key
      const idempotencyKey = crypto.randomUUID();

      // 2. Call createCustomerOrder RPC
      const createdOrder = await khemApi.createCustomerOrder({
        customerId: customerMode === 'existing' ? selectedCustomerId : undefined,
        customerName: customerName.trim(),
        phone: phone.trim() || undefined,
        deliveryAddress: isWalkIn ? undefined : (deliveryAddress.trim() || undefined),
        deliveryFee: effectiveDeliveryFee,
        discountAmount,
        isComplimentary: allItemsComplimentary,
        appliedOfferId: activeOffer?.id ?? null,
        appliedOfferName: activeOffer?.name ?? (allItemsComplimentary ? 'Complimentary Gift' : null),
        customerNotes: customerNotes.trim() || undefined,
        source,
        idempotencyKey,
      });

      // 3. Sequentially add items via addOrderItem RPC (supports EGP 0 complimentary items!)
      for (let i = 0; i < orderLines.length; i++) {
        const line = orderLines[i];
        setSubmitStep(`Adding item ${i + 1} of ${orderLines.length} (${line.menuItem.name})...`);
        await khemApi.addOrderItem({
          orderId: createdOrder.id,
          menuItemId: line.menuItemId,
          quantity: line.quantity,
          notes: line.notes || undefined,
          isComplimentary: Boolean(line.isComplimentary),
          offerLabel: line.offerLabel ?? (line.isComplimentary ? 'Complimentary Gift' : null),
        });
      }

      // 4. Calculate authoritative order total from DB
      setSubmitStep('Verifying authoritative total with calculate_order_total RPC...');
      await khemApi.calculateOrderTotal(createdOrder.id);

      toast.success(
        `Order #${createdOrder.order_number} created`,
        allItemsComplimentary
          ? `Complimentary gift order created (EGP 0 — ingredients will deduct when prepared).`
          : `Successfully placed manual order with ${orderLines.length} items.`,
      );

      onOrderCreated(createdOrder);
      onClose();
    } catch (err) {
      toast.error('Order creation failed', getErrorMessage(err));
    } finally {
      setSubmitting(false);
      setSubmitStep('');
    }
  };

  const filteredMenuItems = menuItems.filter(
    (m) =>
      m.is_available &&
      (m.name.toLowerCase().includes(itemSearch.toLowerCase()) ||
        m.category.toLowerCase().includes(itemSearch.toLowerCase())),
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity animate-fade-in"
        onClick={submitting ? undefined : onClose}
        aria-hidden="true"
      />

      {/* Modal Dialog */}
      <div
        id="create-manual-order-modal"
        className="relative z-10 w-full max-w-3xl rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl transition-all duration-300 animate-scale-in max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/25">
              <Receipt className="size-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-100">Create Manual Order</h2>
              <p className="text-xs text-slate-400">
                Idempotent RPC submission with atomic order header & line item addition
              </p>
            </div>
          </div>

          <button
            id="close-create-order-modal"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors disabled:opacity-50"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto pr-1 space-y-6">
          {/* Customer Selection Section */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                <User className="size-4 text-brand-400" />
                <span>Customer Information</span>
              </div>

              {/* Mode switch */}
              <div className="flex rounded-lg bg-slate-800 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setCustomerMode('new')}
                  className={`rounded-md px-3 py-1 font-medium transition-colors ${
                    customerMode === 'new'
                      ? 'bg-brand-500 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  New Customer
                </button>
                <button
                  type="button"
                  onClick={() => setCustomerMode('existing')}
                  className={`rounded-md px-3 py-1 font-medium transition-colors ${
                    customerMode === 'existing'
                      ? 'bg-brand-500 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Existing Customer
                </button>
              </div>
            </div>

            {customerMode === 'existing' ? (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Select Registered Customer
                </label>
                <CustomSelect
                  variant="sm"
                  value={selectedCustomerId}
                  onChange={handleExistingCustomerChange}
                  placeholder="Choose a registered customer..."
                  options={[
                    { value: '', label: '-- Choose customer --' },
                    ...customers.map((c) => ({
                      value: c.id,
                      label: c.full_name,
                      description: c.phone || undefined,
                    })),
                  ]}
                />
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Full Name <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Tarek Mansour"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-200 focus:border-brand-500 focus:outline-none placeholder:text-slate-600"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +20 100 123 4567"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-200 focus:border-brand-500 focus:outline-none placeholder:text-slate-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Delivery Address {isWalkIn && <span className="text-emerald-400">(Not needed for Walk-in)</span>}
                </label>
                <input
                  type="text"
                  value={isWalkIn ? '' : deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  disabled={isWalkIn}
                  placeholder={isWalkIn ? 'Walk-in pickup at counter' : 'Street, Building, Floor, Apt'}
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-200 focus:border-brand-500 focus:outline-none placeholder:text-slate-600 disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Delivery Fee (EGP)
                </label>
                {isWalkIn ? (
                  <div className="flex h-[38px] items-center justify-between rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300">
                    <span>EGP 0</span>
                    <span className="text-[10px] uppercase tracking-wider text-emerald-400">Walk-in</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <input
                      type="number"
                      min="0"
                      step="5"
                      value={deliveryFee}
                      onChange={(e) => setDeliveryFee(Math.max(0, parseFloat(e.target.value) || 0))}
                      className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-200 focus:border-brand-500 focus:outline-none font-mono"
                    />
                    <div className="flex flex-wrap gap-1">
                      {[0, 15, 20, 25, 30].map((feePreset) => (
                        <button
                          key={feePreset}
                          type="button"
                          onClick={() => setDeliveryFee(feePreset)}
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition ${
                            deliveryFee === feePreset
                              ? 'bg-brand-500 text-white'
                              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {feePreset === 0 ? 'Free' : feePreset}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Order Source Channel
                </label>
                <CustomSelect
                  variant="sm"
                  searchable={false}
                  value={source}
                  onChange={(v) => handleSourceChange(v as OrderSource)}
                  options={[
                    { value: 'admin', label: 'Admin Manual Dashboard' },
                    { value: 'phone', label: 'Phone Call Order' },
                    { value: 'walk_in', label: 'Walk-in Customer', description: 'No delivery fee' },
                    { value: 'telegram', label: 'Telegram Bot' },
                  ]}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Special Customer Instructions
                </label>
                <input
                  type="text"
                  value={customerNotes}
                  onChange={(e) => setCustomerNotes(e.target.value)}
                  placeholder="e.g. Ring doorbell, no mayo"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-200 focus:border-brand-500 focus:outline-none placeholder:text-slate-600"
                />
              </div>
            </div>
          </div>

          {/* Menu Items Selector */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                <ShoppingBag className="size-4 text-brand-400" />
                <span>Select Menu Items</span>
              </div>
              <span className="text-xs text-slate-500">{orderLines.length} item(s) in draft</span>
            </div>

            {/* Line adder */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-6">
                  <div className="relative mb-1">
                    <Search className="absolute left-2.5 top-2.5 size-3.5 text-slate-500" />
                    <input
                      type="text"
                      placeholder="Search dishes or drinks..."
                      value={itemSearch}
                      onChange={(e) => setItemSearch(e.target.value)}
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-200 focus:border-brand-500 focus:outline-none placeholder:text-slate-600"
                    />
                  </div>
                  <CustomSelect
                    variant="sm"
                    value={selectedMenuItemId}
                    onChange={setSelectedMenuItemId}
                    placeholder={`Choose item (${filteredMenuItems.length} available)...`}
                    options={[
                      { value: '', label: `-- Choose item (${filteredMenuItems.length} available) --` },
                      ...filteredMenuItems.map((item) => ({
                        value: item.id,
                        label: item.name,
                        description: item.category,
                        badge: formatCurrency(item.price),
                      })),
                    ]}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    max="99"
                    value={lineQuantity}
                    onChange={(e) => setLineQuantity(parseInt(e.target.value) || 1)}
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 focus:border-brand-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[11px] text-slate-400 mb-1">Item Notes</label>
                  <input
                    type="text"
                    value={lineNotes}
                    onChange={(e) => setLineNotes(e.target.value)}
                    placeholder="e.g. Extra sauce"
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-300">
                  <input
                    type="checkbox"
                    checked={lineIsFreeGift}
                    onChange={(e) => setLineIsFreeGift(e.target.checked)}
                    className="size-3.5 rounded accent-amber-500"
                  />
                  <Gift className="size-3.5" />
                  <span>Add as Free Complimentary Gift (EGP 0 · Stock Still Deducted)</span>
                </label>

                <button
                  type="button"
                  onClick={handleAddLine}
                  disabled={!selectedMenuItemId}
                  className="btn-secondary py-1.5 px-3 text-xs font-medium disabled:opacity-40"
                >
                  <Plus className="size-3.5" /> {lineIsFreeGift ? 'Add Free Gift' : 'Add to Order'}
                </button>
              </div>
            </div>

            {/* 1-Click Special Offers Bar */}
            {offers.length > 0 && (
              <div className="rounded-lg border border-slate-800/90 bg-slate-900/50 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-300">
                    <Tag className="size-3.5 text-brand-400" />
                    <span>1-Click Special Offers &amp; Promos</span>
                  </span>
                  {activeOffer && (
                    <button
                      type="button"
                      onClick={() => setSelectedOfferId('')}
                      className="text-slate-400 hover:text-rose-400"
                    >
                      Clear offer
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {offers.map((offer) => {
                    const isSelected = selectedOfferId === offer.id;
                    return (
                      <button
                        key={offer.id}
                        type="button"
                        onClick={() => handleApplyOfferChip(offer)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                          isSelected
                            ? 'border-brand-500/50 bg-brand-500/15 text-brand-400'
                            : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                        }`}
                        title={offer.description || formatOfferBenefit(offer, menuItems)}
                      >
                        <Gift className="size-3" />
                        <span>{offer.name}</span>
                        <span className="font-mono text-[10px] opacity-80">({formatOfferBenefit(offer, menuItems)})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Added lines list */}
            {orderLines.length > 0 ? (
              <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-900/40">
                {orderLines.map((line, idx) => (
                  <div key={`${line.menuItemId}-${line.isComplimentary ? 'free' : 'paid'}-${idx}`} className="p-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-200 truncate">{line.menuItem.name}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                          {line.menuItem.category}
                        </span>
                        {line.isComplimentary && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-400">
                            <Gift className="size-2.5" /> FREE GIFT
                          </span>
                        )}
                      </div>
                      <p className="text-slate-400 mt-0.5">
                        {line.isComplimentary ? (
                          <span>
                            <span className="line-through opacity-60">{formatCurrency(line.menuItem.price)}</span>{' '}
                            <strong className="font-mono text-amber-400">EGP 0</strong> · Stock still deducted
                          </span>
                        ) : (
                          `${formatCurrency(line.menuItem.price)} each`
                        )}
                        {line.notes ? ` · Note: "${line.notes}"` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 sm:gap-3">
                      <button
                        type="button"
                        onClick={() => handleToggleLineComplimentary(idx)}
                        className={`rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition ${
                          line.isComplimentary
                            ? 'border-amber-500/40 bg-amber-500/15 text-amber-400'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-amber-300'
                        }`}
                        title="Toggle free complimentary gift (EGP 0)"
                      >
                        <Gift className="size-3" />
                      </button>

                      {/* Quantity Controls */}
                      <div className="flex items-center rounded-lg border border-slate-800 bg-slate-950">
                        <button
                          type="button"
                          onClick={() => handleUpdateLineQty(idx, line.quantity - 1)}
                          className="px-2 py-1 text-slate-400 hover:text-slate-200"
                        >
                          -
                        </button>
                        <span className="px-2 text-slate-200 tabular-nums">{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() => handleUpdateLineQty(idx, line.quantity + 1)}
                          className="px-2 py-1 text-slate-400 hover:text-slate-200"
                        >
                          +
                        </button>
                      </div>

                      <span className="font-bold text-slate-100 tabular-nums min-w-[70px] text-right">
                        {line.isComplimentary ? 'EGP 0' : formatCurrency(line.menuItem.price * line.quantity)}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleRemoveLine(idx)}
                        className="rounded p-1 text-slate-500 hover:text-rose-400 transition-colors"
                        title="Remove item"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-center py-4 text-xs text-slate-500 italic">
                No items added yet. Select an item above and click "Add to Order".
              </p>
            )}

            {/* Totals Summary */}
            <div className="border-t border-slate-800/80 pt-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Items Subtotal</span>
                <span className="tabular-nums text-slate-200">{formatCurrency(subtotal)}</span>
              </div>
              {discountAmount > 0 && activeOffer && (
                <div className="flex justify-between text-emerald-400">
                  <span>Offer ({activeOffer.name})</span>
                  <span className="tabular-nums font-bold">-{formatCurrency(discountAmount)}</span>
                </div>
              )}
              {activeOffer && offerEval && !offerEval.eligible && offerEval.reason && (
                <p className="text-[11px] text-amber-400">{offerEval.reason}</p>
              )}
              <div className="flex justify-between text-slate-400">
                <span>
                  Delivery Fee{' '}
                  {isWalkIn ? '(Walk-in)' : allItemsComplimentary ? '(Complimentary)' : activeOffer?.offer_type === 'free_delivery' ? `(${activeOffer.name})` : ''}
                </span>
                <span className="tabular-nums text-slate-200">
                  {effectiveDeliveryFee === 0 ? 'Free (EGP 0)' : formatCurrency(effectiveDeliveryFee)}
                </span>
              </div>
              <div className="flex justify-between items-baseline pt-2 border-t border-slate-800 text-sm font-bold">
                <span className="text-slate-100">
                  {allItemsComplimentary ? 'Complimentary Gift Total' : 'Estimated Total'}
                </span>
                <span className="text-brand-400 text-base tabular-nums">{formatCurrency(total)}</span>
              </div>
            </div>
          </div>

          {/* Submission status text if active */}
          {submitting && (
            <div className="rounded-lg border border-brand-500/30 bg-brand-500/10 p-3 flex items-center gap-2.5 text-xs text-brand-300 animate-pulse">
              <Sparkles className="size-4 animate-spin text-brand-400" />
              <span>{submitStep || 'Processing order...'}</span>
            </div>
          )}

          {/* Modal Footer */}
          <div className="flex items-center justify-between border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="btn-secondary py-2 px-4 text-xs"
            >
              Cancel
            </button>

            <button
              id="submit-create-order-btn"
              type="submit"
              disabled={submitting || orderLines.length === 0}
              className="btn-primary py-2 px-5 text-xs font-semibold shadow-lg shadow-brand-500/25 disabled:opacity-50"
            >
              <Check className="size-4" />
              {submitting ? 'Creating Order...' : `Create Order (${formatCurrency(total)})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
