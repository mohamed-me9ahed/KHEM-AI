import { useEffect, useState, useCallback, useRef } from 'react';
import {
  X,
  Phone,
  MapPin,
  Clock,
  Send,
  User,
  AlertCircle,
  CheckCircle2,
  Calculator,
  ChefHat,
  Check,
  Mic,
  Truck,
  RotateCcw,
  Receipt,
  FileText,
  Pencil,
  Plus,
  Minus,
  Trash2,
  MessageSquareQuote,
  Save,
  ShieldCheck,
  Timer,
  Flame,
  AlertTriangle,
  ListOrdered,
  Gift,
  Tag,
  Sparkles,
  Zap,
} from 'lucide-react';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import type { MenuItem, OrderDetails, OrderStatus, OrderVerificationFix, SpecialOffer, UUID } from '../../types/database';
import { applyOrderFixesAndPrep, extractSuggestedFixes } from '../../lib/agentActions';
import { formatCurrency, formatDateTime, formatRelativeTime } from '../../lib/format';
import {
  evaluateOfferOnLines,
  formatOfferBenefit,
  isOfferCurrentlyLive,
  resolveOfferScope,
} from '../../lib/offerCalculator';
import { evaluateOrderSla } from '../../lib/kitchenSla';
import { OrderStatusBadge, OrderSourceBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/Toast';
import { CustomSelect } from '../ui/CustomSelect';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { useKitchenSla } from '../../context/KitchenSlaContext';

interface OrderDetailsDrawerProps {
  orderId: UUID | null;
  isOpen: boolean;
  onClose: () => void;
  onOrderUpdated?: () => void;
}

const ANIMATION_MS = 240;

export function OrderDetailsDrawer({ orderId, isOpen, onClose, onOrderUpdated }: OrderDetailsDrawerProps) {
  const toast = useToast();
  const { nowMs, byOrderId, extendOrderPrep, refreshQueue } = useKitchenSla();

  // Mount + slide animation state (supports smooth enter AND exit)
  const [mounted, setMounted] = useState(isOpen);
  const [visible, setVisible] = useState(false);

  const [details, setDetails] = useState<OrderDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Authoritative DB total verification state
  const [verifiedTotal, setVerifiedTotal] = useState<number | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyingAi, setVerifyingAi] = useState(false);
  const autoVerifiedRef = useRef<Set<string>>(new Set());

  // Edit mode state (verify & fix bot-placed order before confirming)
  const [isEditing, setIsEditing] = useState(false);
  const [menuCatalog, setMenuCatalog] = useState<MenuItem[]>([]);
  const [availableOffers, setAvailableOffers] = useState<SpecialOffer[]>([]);
  const [addMenuItemId, setAddMenuItemId] = useState<string>('');
  const [addQuantity, setAddQuantity] = useState<number>(1);
  const [addNote, setAddNote] = useState<string>('');
  const [addIsComplimentary, setAddIsComplimentary] = useState<boolean>(false);
  const [editAddress, setEditAddress] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [editDeliveryFee, setEditDeliveryFee] = useState<string>('0');
  const [itemNoteDrafts, setItemNoteDrafts] = useState<Record<string, string>>({});

  /* ---------------- Enter / Exit Animation Lifecycle ---------------- */
  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      let raf1 = 0;
      let raf2 = 0;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    } else {
      setVisible(false);
      const timer = setTimeout(() => {
        setMounted(false);
        setIsEditing(false);
      }, ANIMATION_MS);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  const syncEditFields = useCallback((data: OrderDetails) => {
    setEditAddress(data.delivery_address ?? '');
    setEditNotes(data.customer_notes ?? '');
    setEditDeliveryFee(String(data.source === 'walk_in' ? 0 : Number(data.delivery_fee ?? 0)));
    const drafts: Record<string, string> = {};
    for (const item of data.items ?? []) {
      drafts[item.id] = item.notes ?? '';
    }
    setItemNoteDrafts(drafts);
  }, []);

  const refetchDetails = useCallback(
    async (id: UUID) => {
      try {
        const data = await khemApi.getOrderDetails(id);
        setDetails(data);
        syncEditFields(data);
      } catch (err) {
        setError(getErrorMessage(err));
      }
    },
    [syncEditFields],
  );

  useEffect(() => {
    if (!isOpen || !orderId) return;
    let cancelled = false;

    Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);
      setVerifiedTotal(null);
      setIsEditing(false);
    });

    khemApi.getOrderDetails(orderId).then(
      (data) => {
        if (!cancelled) {
          setDetails(data);
          syncEditFields(data);
          setLoading(false);
        }
      },
      (err) => {
        if (!cancelled) {
          setError(getErrorMessage(err));
          setLoading(false);
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [isOpen, orderId, syncEditFields]);

  // Automatically run AI verification on any unscored pending order when opened (no manual click needed)
  useEffect(() => {
    if (
      !isOpen ||
      !details ||
      details.status !== 'pending' ||
      details.ai_confidence_score !== null ||
      details.items.length === 0 ||
      verifyingAi ||
      autoVerifiedRef.current.has(details.id)
    ) {
      return;
    }
    autoVerifiedRef.current.add(details.id);
    let cancelled = false;
    setVerifyingAi(true);
    void khemApi
      .verifyOrderWithAi(details.id, { tryAutoConfirm: true })
      .then(async () => {
        if (cancelled) return;
        await refetchDetails(details.id);
        void refreshQueue();
        onOrderUpdated?.();
      })
      .catch(() => {
        /* non-fatal — admin can click Re-Verify if needed */
      })
      .finally(() => {
        if (!cancelled) setVerifyingAi(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, details, verifyingAi, refetchDetails, refreshQueue, onOrderUpdated]);

  // Keep the open order drawer live-synced if orders or order_items change in Supabase
  useRealtimeSync(['orders', 'order_items'], () => {
    if (isOpen && orderId && !isEditing) {
      void refetchDetails(orderId);
    }
  });

  // Load menu items & active offers when drawer is open on a pending order
  useEffect(() => {
    if (!isOpen || !orderId) return;
    khemApi
      .listSpecialOffers()
      .then((list) => setAvailableOffers(list.filter((o) => isOfferCurrentlyLive(o))))
      .catch(() => {
        /* non-fatal */
      });
  }, [isOpen, orderId]);

  // Load menu items lazily when edit mode is toggled on
  useEffect(() => {
    if (!isEditing || menuCatalog.length > 0) return;
    khemApi
      .listMenuItems()
      .then((items) => {
        const available = items.filter((m) => m.is_available);
        setMenuCatalog(available.length ? available : items);
        if (available[0]) setAddMenuItemId(available[0].id);
        else if (items[0]) setAddMenuItemId(items[0].id);
      })
      .catch(() => {
        /* non-fatal */
      });
  }, [isEditing, menuCatalog.length]);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Prevent background body scroll when drawer is open
  useEffect(() => {
    if (mounted) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mounted]);

  if (!mounted) return null;

  /* ---------------- Order Editing Handlers ---------------- */

  const handleUpdateQty = async (itemId: UUID, nextQty: number) => {
    if (!details || nextQty < 1) return;
    setBusyAction(`qty-${itemId}`);
    try {
      await khemApi.updateOrderItem(itemId, details.id, { quantity: nextQty });
      await refetchDetails(details.id);
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Could not update quantity', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveItemNote = async (itemId: UUID) => {
    if (!details) return;
    setBusyAction(`note-${itemId}`);
    try {
      const noteVal = (itemNoteDrafts[itemId] ?? '').trim() || null;
      await khemApi.updateOrderItem(itemId, details.id, { notes: noteVal });
      await refetchDetails(details.id);
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Could not save item note', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveItem = async (itemId: UUID, _itemName: string) => {
    if (!details) return;
    setBusyAction(`del-${itemId}`);
    try {
      await khemApi.deleteOrderItem(itemId, details.id);
      await refetchDetails(details.id);
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Could not remove item', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddItem = async () => {
    if (!details || !addMenuItemId || addQuantity < 1) return;
    setBusyAction('add-item');
    try {
      await khemApi.addOrderItem({
        orderId: details.id,
        menuItemId: addMenuItemId,
        quantity: addQuantity,
        notes: addNote.trim() || null,
        isComplimentary: addIsComplimentary,
        offerLabel: addIsComplimentary ? 'Complimentary Gift' : null,
      });
      setAddQuantity(1);
      setAddNote('');
      setAddIsComplimentary(false);
      await refetchDetails(details.id);
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Could not add item', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyOfferToOrder = async (offer: SpecialOffer) => {
    if (!details) return;
    setBusyAction(`offer-${offer.id}`);
    try {
      if (offer.offer_type === 'free_item') {
        const { dishIds } = resolveOfferScope(offer);
        if (dishIds.length > 0) {
          for (const dishId of dishIds) {
            await khemApi.addOrderItem({
              orderId: details.id,
              menuItemId: dishId,
              quantity: 1,
              isComplimentary: true,
              offerLabel: offer.name,
            });
          }
        } else {
          setIsEditing(true);
          setAddIsComplimentary(true);
          return;
        }
      } else {
        const evalResult = evaluateOfferOnLines(
          offer,
          details.items.map((it) => ({
            menuItemId: it.menu_item_id,
            category: it.menu_item?.category ?? null,
            unitPrice: it.unit_price,
            quantity: it.quantity,
            isComplimentary: it.is_complimentary,
          })),
          details.source,
        );
        if (!evalResult.eligible) {
          toast.warning('Offer not eligible for this order', evalResult.reason || 'Order items do not match offer rules.');
          return;
        }
        if (evalResult.waivesDelivery) {
          await khemApi.updateOrderInfo(details.id, {
            delivery_fee: 0,
            applied_offer_id: offer.id,
            applied_offer_name: offer.name,
          });
        } else {
          await khemApi.updateOrderInfo(details.id, {
            discount_amount: evalResult.discountAmount,
            applied_offer_id: offer.id,
            applied_offer_name: offer.name,
          });
        }
      }
      await refetchDetails(details.id);
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Could not apply offer', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveOrderInfo = async () => {
    if (!details) return;
    setBusyAction('save-info');
    try {
      const parsedFee = details.source === 'walk_in' ? 0 : Math.max(0, Math.round(parseFloat(editDeliveryFee) || 0));
      await khemApi.updateOrderInfo(details.id, {
        delivery_address: details.source === 'walk_in' ? null : (editAddress.trim() || null),
        customer_notes: editNotes.trim() || null,
        delivery_fee: parsedFee,
      });
      await refetchDetails(details.id);
      void refreshQueue();
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Could not update order details', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickDeliveryFee = async (fee: number) => {
    if (!details || details.source === 'walk_in') return;
    setBusyAction(`fee-${fee}`);
    try {
      const safeFee = Math.max(0, Math.round(fee));
      setEditDeliveryFee(String(safeFee));
      await khemApi.updateOrderInfo(details.id, { delivery_fee: safeFee });
      await refetchDetails(details.id);
      void refreshQueue();
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Could not update delivery fee', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  /* ---------------- Lifecycle Actions ---------------- */

  const handleConfirmOrder = async () => {
    if (!details) return;
    setBusyAction('confirm');
    try {
      // Save any pending delivery/note edits before confirming
      if (isEditing) {
        const parsedFee = details.source === 'walk_in' ? 0 : Math.max(0, Math.round(parseFloat(editDeliveryFee) || 0));
        await khemApi.updateOrderInfo(details.id, {
          delivery_address: details.source === 'walk_in' ? null : (editAddress.trim() || null),
          customer_notes: editNotes.trim() || null,
          delivery_fee: parsedFee,
        });
        setIsEditing(false);
      }
      await khemApi.confirmOrder(details.id);
      await refetchDetails(details.id);
      void refreshQueue();
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Failed to confirm order', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrepareOrder = async () => {
    if (!details) return;
    setBusyAction('prepare');
    try {
      await khemApi.prepareOrder(details.id);
      await refetchDetails(details.id);
      void refreshQueue();
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Insufficient Stock', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyTotal = async () => {
    if (!details) return;
    setIsVerifying(true);
    try {
      const authoritative = await khemApi.calculateOrderTotal(details.id);
      setVerifiedTotal(authoritative);
      if (Math.abs(authoritative - details.total_amount) >= 0.01) {
        toast.warning(
          'Total Discrepancy Found',
          `DB computed ${formatCurrency(authoritative)} (recorded: ${formatCurrency(details.total_amount)}). Updating display.`,
        );
        await refetchDetails(details.id);
        onOrderUpdated?.();
      }
    } catch (err) {
      toast.error('Could not verify total', getErrorMessage(err));
    } finally {
      setIsVerifying(false);
    }
  };

  const handleStatusChange = async (nextStatus: OrderStatus) => {
    if (!details) return;
    setBusyAction(`status-${nextStatus}`);
    try {
      await khemApi.updateOrderStatus(details.id, nextStatus);
      if (nextStatus === 'out_for_delivery') {
        const notify = await khemApi.notifyCustomerDispatch(details.id);
        if (
          !notify.notified &&
          notify.reason !== 'walk_in_order' &&
          notify.reason !== 'no_telegram_chat' &&
          notify.reason !== 'already_notified'
        ) {
          toast.warning(
            `Order #${details.order_number} Out for Delivery`,
            `Rider dispatched, but Telegram alert could not be delivered (${notify.reason.replace(/_/g, ' ')}).`,
          );
        }
      }
      await refetchDetails(details.id);
      void refreshQueue();
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Failed to update status', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleResendDispatchAlert = async () => {
    if (!details) return;
    setBusyAction('resend-dispatch');
    try {
      const notify = await khemApi.notifyCustomerDispatch(details.id, true);
      if (notify.notified) {
        await refetchDetails(details.id);
      } else {
        toast.warning('Telegram alert skipped', notify.message || `Reason: ${notify.reason.replace(/_/g, ' ')}`);
      }
    } catch (err) {
      toast.error('Could not send Telegram alert', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleExtendPrep = async (addMinutes: number) => {
    if (!details) return;
    setBusyAction(`extend-${addMinutes}`);
    try {
      await extendOrderPrep(details.id, addMinutes);
      await refetchDetails(details.id);
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Could not extend prep ETA', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunAiVerification = async () => {
    if (!details) return;
    setVerifyingAi(true);
    try {
      await khemApi.verifyOrderWithAi(details.id, { tryAutoConfirm: true });
      await refetchDetails(details.id);
      void refreshQueue();
      onOrderUpdated?.();
    } catch (err) {
      toast.error('AI Verification Failed', getErrorMessage(err));
    } finally {
      setVerifyingAi(false);
    }
  };

  const handleApplyFixesAndPrep = async (fixes: OrderVerificationFix[]) => {
    if (!details) return;
    setBusyAction('apply-fixes-prep');
    try {
      await applyOrderFixesAndPrep(details.id, fixes);
      await refetchDetails(details.id);
      void refreshQueue();
      onOrderUpdated?.();
    } catch (err) {
      toast.error('Failed to apply AI fixes', getErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const customerName = details?.customer?.full_name ?? 'Guest Customer';
  const customerPhone = details?.customer?.phone;
  const isPending = details?.status === 'pending';
  const isConfirmed = details?.status === 'confirmed';
  const isPreparing = details?.status === 'preparing';
  const isReady = details?.status === 'ready';
  const canEditOrder = details?.status === 'pending' || details?.status === 'confirmed';
  const rawTelegramMessage =
    details?.telegram_raw_message || (details?.source === 'telegram' ? details?.customer_notes : null);
  const isVoiceOrder = Boolean(rawTelegramMessage && rawTelegramMessage.includes('🎤 [Voice Note]'));
  const telegramMessage = rawTelegramMessage
    ? rawTelegramMessage.replace(/🎤 \[Voice Note\]\s*/g, '').trim()
    : null;
  const queueSnap = details ? byOrderId.get(details.id) : undefined;
  const sla = details
    ? evaluateOrderSla(details, nowMs, {
        queuePosition: queueSnap?.queuePosition ?? null,
        ordersAhead: queueSnap?.ordersAhead ?? 0,
      })
    : null;

  return (
    <div className="fixed inset-0 z-[70] flex justify-end">
      {/* Animated Backdrop */}
      <div
        className={`fixed inset-0 bg-slate-950/70 backdrop-blur-sm transition-opacity duration-[240ms] ease-out ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Animated Right Slide-Over Drawer Panel */}
      <aside
        id="order-details-drawer"
        className={`relative z-10 flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-slate-800 bg-slate-900 shadow-2xl transition-transform duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          visible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-4 py-3.5 sm:px-6 sm:py-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-brand-500/12 text-brand-400 ring-1 ring-brand-500/25">
              <Receipt className="size-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold tracking-tight text-slate-100">
                  {details ? `Order #${details.order_number}` : 'Order Details'}
                </h2>
                {details && <OrderStatusBadge status={details.status} />}
              </div>
              <p className="text-xs text-slate-500">
                {details ? `Placed ${formatDateTime(details.created_at)}` : 'Loading information...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {details && canEditOrder && (
              <button
                type="button"
                id="drawer-toggle-edit-btn"
                onClick={() => setIsEditing((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${
                  isEditing
                    ? 'keep-white bg-brand-500 text-white shadow-sm'
                    : 'border border-slate-800 bg-slate-950 text-slate-200 hover:border-brand-500/50 hover:text-brand-400'
                }`}
              >
                <Pencil className="size-3.5" />
                <span>{isEditing ? 'Editing Order' : 'Edit Order'}</span>
              </button>
            )}

            <button
              id="close-order-drawer"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
              title="Close drawer (Esc)"
            >
              <X className="size-5" />
            </button>
          </div>
        </header>

        {/* Content Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {loading ? (
            <div className="animate-pulse space-y-5">
              <div className="h-32 rounded-2xl bg-slate-800/60" />
              <div className="h-44 rounded-2xl bg-slate-800/60" />
              <div className="h-28 rounded-2xl bg-slate-800/60" />
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 p-5 text-rose-300">
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 size-5 shrink-0 text-rose-400" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-rose-200">Unable to load order details</p>
                  <p className="text-xs text-rose-300/80">{error}</p>
                  <button
                    onClick={() => orderId && refetchDetails(orderId)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/30"
                  >
                    <RotateCcw className="size-3.5" /> Retry
                  </button>
                </div>
              </div>
            </div>
          ) : details ? (
            <>
              {/* LIVE KITCHEN PREP SLA TIMER & QUEUE TRACKER */}
              {sla && details.status !== 'cancelled' && (
                <div
                  className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                    sla.urgency === 'overdue'
                      ? 'border-rose-500/45 bg-rose-500/[0.08]'
                      : sla.urgency === 'due_soon'
                        ? 'border-amber-500/35 bg-amber-500/[0.07]'
                        : sla.urgency === 'completed'
                          ? 'border-slate-800 bg-slate-950/50'
                          : 'border-emerald-500/30 bg-emerald-500/[0.05]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`grid size-9 shrink-0 place-items-center rounded-xl ${
                          sla.urgency === 'overdue'
                            ? 'bg-rose-500/20 text-rose-400 animate-pulse'
                            : sla.urgency === 'due_soon'
                              ? 'bg-amber-500/20 text-amber-400'
                              : sla.urgency === 'completed'
                                ? 'bg-slate-800 text-slate-400'
                                : 'bg-emerald-500/15 text-emerald-400'
                        }`}
                      >
                        {sla.urgency === 'overdue' ? (
                          <AlertTriangle className="size-4.5" />
                        ) : (
                          <Timer className="size-4.5" />
                        )}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                            {isPreparing
                              ? 'Live Kitchen Prep Timer'
                              : isPending
                                ? 'Confirmation & Prep ETA'
                                : isConfirmed
                                  ? 'Kitchen Queue & Prep ETA'
                                  : 'Kitchen Prep Summary'}
                          </span>
                          {sla.queuePosition !== null && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-slate-200">
                              <ListOrdered className="size-2.5 text-brand-400" />
                              Queue #{sla.queuePosition}
                              {sla.ordersAhead > 0 ? ` (${sla.ordersAhead} ahead)` : ' (Next up)'}
                            </span>
                          )}
                        </div>
                        <p
                          className={`mt-0.5 font-mono text-xl font-extrabold tracking-tight tabular-nums ${
                            sla.urgency === 'overdue'
                              ? 'text-rose-400'
                              : sla.urgency === 'due_soon'
                                ? 'text-amber-300'
                                : sla.urgency === 'completed'
                                  ? 'text-slate-200'
                                  : 'text-emerald-400'
                          }`}
                        >
                          {sla.headline}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isPreparing && (
                        <button
                          type="button"
                          onClick={() => handleExtendPrep(5)}
                          disabled={busyAction !== null}
                          className="rounded-xl border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50"
                          title="Add 5 minutes rush-hour buffer to this order's prep ETA"
                        >
                          {busyAction === 'extend-5' ? 'Adding...' : '+5m Buffer'}
                        </button>
                      )}
                      <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-right">
                        <p className="text-[10px] uppercase tracking-wider text-slate-500">Target Prep</p>
                        <p className="font-mono text-xs font-bold text-slate-100">
                          {sla.estimate.expectedPrepMinutes} min
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Animated SLA Progress Bar */}
                  {sla.urgency !== 'completed' && (
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900/90 ring-1 ring-inset ring-slate-800">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            sla.urgency === 'overdue'
                              ? 'bg-rose-500 animate-pulse'
                              : sla.urgency === 'due_soon'
                                ? 'bg-amber-400'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.max(4, sla.progressPct)}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span>{sla.subLabel}</span>
                        <span className="font-mono text-slate-500">
                          Base {sla.estimate.baseMinutes}m
                          {sla.estimate.batchBufferMinutes > 0 ? ` + ${sla.estimate.batchBufferMinutes}m load` : ''}
                          {sla.estimate.extraPrepMinutes > 0 ? ` + ${sla.estimate.extraPrepMinutes}m buffer` : ''}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Per-Dish Prep Time Breakdown */}
                  {sla.estimate.breakdown.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {sla.estimate.breakdown.map((dish) => (
                        <span
                          key={dish.itemId}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium ${
                            dish.isBottleneck
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                              : 'border-slate-800 bg-slate-900/70 text-slate-300'
                          }`}
                          title={dish.isBottleneck ? 'Slowest dish setting this order’s station pace' : undefined}
                        >
                          {dish.isBottleneck && <Flame className="size-3 text-amber-400" />}
                          <span>
                            {dish.quantity}× {dish.name}
                          </span>
                          <span className="font-mono text-[10px] opacity-80">({dish.prepMinutes}m)</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ORIGINAL CUSTOMER TELEGRAM MESSAGE + AI SEMANTIC VERIFICATION & CONFIDENCE SCORE */}
              {(details.source === 'telegram' ||
                details.ai_confidence_score !== null ||
                (details.ai_verification_notes && details.ai_verification_notes.length > 0)) && (() => {
                const score =
                  details.ai_confidence_score !== null && details.ai_confidence_score !== undefined
                    ? Math.round(Number(details.ai_confidence_score))
                    : null;
                const notes = Array.isArray(details.ai_verification_notes) ? details.ai_verification_notes : [];
                const mismatches = notes.filter((n) => n.type !== 'verified');
                const verifiedNotes = notes.filter((n) => n.type === 'verified');
                const suggestedFixes = extractSuggestedFixes(notes);
                const hasCritical = mismatches.some((n) => n.severity === 'critical');
                const hasWarning = mismatches.length > 0 || (score !== null && score < 85);
                const wasAutoConfirmed = verifiedNotes.some((n) => n.message.toLowerCase().includes('auto-confirmed'));

                const containerTone = hasCritical
                  ? 'border-rose-500/40 bg-rose-500/[0.06]'
                  : hasWarning
                    ? 'border-amber-500/35 bg-amber-500/[0.06]'
                    : 'border-brand-500/30 bg-brand-500/[0.05]';

                return (
                  <div className={`rounded-2xl border p-4 space-y-3 ${containerTone}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`grid size-7 place-items-center rounded-lg ${
                            hasCritical
                              ? 'bg-rose-500/15 text-rose-400'
                              : hasWarning
                                ? 'bg-amber-500/15 text-amber-400'
                                : 'bg-sky-500/15 text-sky-400'
                          }`}
                        >
                          <Sparkles className="size-3.5" />
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-xs font-bold text-slate-100">
                              {details.source === 'telegram'
                                ? 'AI Order Verification & Telegram Transcript'
                                : 'AI Semantic Order Verification'}
                            </p>
                            {isVoiceOrder && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-300 ring-1 ring-sky-500/30">
                                <Mic className="size-2.5" />
                                Voice Order
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Sent by {customerName} · {formatRelativeTime(details.created_at)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {score !== null && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ring-1 ${
                              score >= 90 && !hasWarning
                                ? 'bg-emerald-500/15 text-emerald-400 ring-emerald-500/30'
                                : score >= 75 && !hasCritical
                                  ? 'bg-amber-500/15 text-amber-400 ring-amber-500/30'
                                  : 'bg-rose-500/15 text-rose-400 ring-rose-500/35'
                            }`}
                          >
                            {score >= 90 && !hasWarning ? (
                              <ShieldCheck className="size-3" />
                            ) : (
                              <AlertTriangle className="size-3" />
                            )}
                            <span>{score}% Confidence</span>
                          </span>
                        )}

                        {wasAutoConfirmed && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-brand-500/15 px-2 py-0.5 text-[10.5px] font-bold text-brand-400 ring-1 ring-brand-500/30">
                            <Zap className="size-3" />
                            <span>Auto-Confirmed</span>
                          </span>
                        )}

                        <button
                          type="button"
                          disabled={verifyingAi}
                          onClick={() => void handleRunAiVerification()}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-brand-500/50 hover:text-brand-400 disabled:opacity-50"
                          title="Re-run live NLP semantic comparison between raw message and parsed order items"
                        >
                          <Sparkles className={`size-3 ${verifyingAi ? 'animate-spin text-brand-400' : ''}`} />
                          <span>{verifyingAi ? 'Auto-Verifying...' : 'Re-Verify'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Chat Bubble with Exact Raw Message */}
                    {details.source === 'telegram' && (
                      <div className="relative rounded-2xl rounded-tl-sm border border-slate-800 bg-slate-900 px-4 py-3.5 shadow-xs">
                        <MessageSquareQuote className="absolute top-3 right-3 size-4 text-slate-600/50" />
                        <p className="pr-6 text-[13.5px] leading-relaxed font-medium text-slate-100">
                          {telegramMessage
                            ? `“${telegramMessage}”`
                            : 'No raw Telegram transcript was recorded for this order.'}
                        </p>
                      </div>
                    )}

                    {/* Auto-Highlighted Discrepancy Findings (Red / Amber) */}
                    {mismatches.length > 0 && (
                      <div className="space-y-2">
                        {mismatches.map((note, idx) => {
                          const isCrit = note.severity === 'critical';
                          const typeLabel =
                            note.type === 'missing_item'
                              ? 'Missing Item'
                              : note.type === 'quantity_mismatch'
                                ? 'Quantity Mismatch'
                                : note.type === 'note_mismatch'
                                  ? 'Note Mismatch'
                                  : 'Address Check';
                          return (
                            <div
                              key={`${note.type}-${idx}`}
                              className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
                                isCrit
                                  ? 'border-rose-500/40 bg-rose-500/12 text-rose-200'
                                  : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                              }`}
                            >
                              {isCrit ? (
                                <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-400" />
                              ) : (
                                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
                              )}
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                    isCrit ? 'bg-rose-500/25 text-rose-300' : 'bg-amber-500/20 text-amber-300'
                                  }`}
                                >
                                  {typeLabel}
                                </span>
                                <p className="leading-relaxed">{note.message}</p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* 1-Click AI Suggested Fixes & Pass Directly to Kitchen Prep */}
                    {canEditOrder && suggestedFixes.length > 0 && (
                      <div className="rounded-xl border border-amber-500/35 bg-slate-950/80 p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                            <Zap className="size-3.5 text-amber-400" />
                            AI Suggested Fixes ({suggestedFixes.length})
                          </span>
                          <span className="text-[10.5px] text-slate-400">
                            Applies fixes &amp; moves order to Confirmed
                          </span>
                        </div>
                        <ul className="flex flex-wrap gap-1.5">
                          {suggestedFixes.map((fix, fIdx) => (
                            <li
                              key={`${fix.fix_type}-${fIdx}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-1 text-[11.5px] font-semibold text-amber-200"
                            >
                              <Check className="size-3 text-amber-400 shrink-0" />
                              <span>{fix.label}</span>
                            </li>
                          ))}
                        </ul>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleApplyFixesAndPrep(suggestedFixes)}
                          className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2.5 text-xs font-extrabold text-slate-950 shadow-sm shadow-amber-500/20 transition hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50"
                        >
                          <Check className="size-4 stroke-[2.5] shrink-0" />
                          <span>
                            {busyAction === 'apply-fixes-prep'
                              ? 'Applying Fixes & Confirming Order...'
                              : `1-Click Apply ${suggestedFixes.length} Fix${suggestedFixes.length === 1 ? '' : 'es'} & Confirm`}
                          </span>
                        </button>
                      </div>
                    )}

                    {/* Clean Verified / Auto-Confirm Banner */}
                    {mismatches.length === 0 && verifiedNotes.length > 0 && (
                      <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
                        <p className="leading-relaxed">{verifiedNotes[0].message}</p>
                      </div>
                    )}

                    {isPending && !isEditing && (
                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11.5px] text-slate-400">
                        <span>
                          {suggestedFixes.length > 0
                            ? 'Or adjust order items manually before confirming:'
                            : mismatches.length > 0
                              ? 'Fix flagged items or notes before confirming:'
                              : 'Spot a missing dish or wrong quantity compared to the message?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsEditing(true)}
                          className="shrink-0 font-bold text-brand-400 underline-offset-2 hover:underline"
                        >
                          Edit order items →
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Customer & Delivery Card */}
              <div className="rounded-2xl border border-slate-800 bg-slate-950/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="grid size-9 place-items-center rounded-xl bg-slate-800 text-slate-300">
                      <User className="size-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-slate-100">{customerName}</p>
                        <OrderSourceBadge source={details.source} />
                      </div>
                      <p className="flex items-center gap-1 text-xs text-slate-500">
                        <Clock className="size-3" /> {formatRelativeTime(details.created_at)}
                      </p>
                    </div>
                  </div>

                  {customerPhone && (
                    <a
                      href={`tel:${customerPhone}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-brand-500/40"
                    >
                      <Phone className="size-3 text-brand-400" />
                      {customerPhone}
                    </a>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-3 pt-1">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                        Delivery Address
                      </label>
                      <input
                        type="text"
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                        placeholder="Enter delivery address..."
                        className="input py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                        Kitchen / Delivery Notes
                      </label>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Extra spice, ring bell, etc..."
                        className="input py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                        Delivery Fee (EGP)
                      </label>
                      {details.source === 'walk_in' ? (
                        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300">
                          Walk-in order — Delivery fee is automatically EGP 0
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            step={5}
                            value={editDeliveryFee}
                            onChange={(e) => setEditDeliveryFee(e.target.value)}
                            className="input w-28 py-2 font-mono text-xs"
                          />
                          <div className="flex flex-wrap items-center gap-1">
                            {[0, 15, 20, 25, 30, 40].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setEditDeliveryFee(String(preset))}
                                className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                                  Number(editDeliveryFee) === preset
                                    ? 'bg-brand-500 text-white'
                                    : 'border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-100'
                                }`}
                              >
                                {preset === 0 ? 'Free' : `${preset} EGP`}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleSaveOrderInfo}
                        disabled={busyAction === 'save-info'}
                        className="btn-secondary py-1.5 px-3 text-xs"
                      >
                        <Save className="size-3.5 text-brand-400" />
                        <span>{busyAction === 'save-info' ? 'Saving...' : 'Save Delivery Info'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {details.delivery_address && (
                      <div className="flex items-start gap-2 text-xs text-slate-300">
                        <MapPin className="mt-0.5 size-3.5 shrink-0 text-slate-500" />
                        <span>{details.delivery_address}</span>
                      </div>
                    )}

                    {details.customer_notes && (
                      <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs text-slate-300">
                        <p className="mb-0.5 flex items-center gap-1 font-semibold text-slate-400">
                          <FileText className="size-3" /> Kitchen Notes:
                        </p>
                        <p className="italic text-slate-200">“{details.customer_notes}”</p>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Order Items Card (View & Inline Edit Mode) */}
              <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/50">
                <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/70 px-4 py-3">
                  <h3 className="text-xs font-bold tracking-wider text-slate-400 uppercase">
                    Bot-Placed Order Items ({details.items?.length ?? 0})
                  </h3>
                  {canEditOrder && (
                    <button
                      type="button"
                      onClick={() => setIsEditing((prev) => !prev)}
                      className="text-xs font-semibold text-brand-400 hover:underline"
                    >
                      {isEditing ? 'Done editing' : 'Modify items'}
                    </button>
                  )}
                </div>

                <div className="divide-y divide-slate-800/70">
                  {details.items && details.items.length > 0 ? (
                    details.items.map((item) => {
                      const isRowBusy =
                        busyAction === `qty-${item.id}` ||
                        busyAction === `del-${item.id}` ||
                        busyAction === `note-${item.id}`;

                      return (
                        <div key={item.id} className="space-y-2.5 p-4 transition-colors hover:bg-slate-900/40">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-slate-100">
                                  {item.menu_item?.name ?? 'Menu Item'}
                                </span>
                                {item.menu_item?.category && (
                                  <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
                                    {item.menu_item.category}
                                  </span>
                                )}
                                {item.is_complimentary && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-400">
                                    <Gift className="size-2.5" />
                                    {item.offer_label || 'FREE GIFT'}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500">
                                {item.is_complimentary
                                  ? `Complimentary (EGP 0) × ${item.quantity} · Stock deducted on prep`
                                  : `${formatCurrency(item.unit_price)} × ${item.quantity}`}
                              </p>
                              {!isEditing && item.notes && (
                                <p className="text-[11.5px] italic text-amber-400">Note: {item.notes}</p>
                              )}
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              {isEditing && (
                                <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-0.5">
                                  <button
                                    type="button"
                                    disabled={isRowBusy || item.quantity <= 1}
                                    onClick={() => handleUpdateQty(item.id, item.quantity - 1)}
                                    className="grid size-6 place-items-center rounded-lg text-slate-300 transition hover:bg-slate-800 disabled:opacity-40"
                                    aria-label="Decrease quantity"
                                  >
                                    <Minus className="size-3" />
                                  </button>
                                  <span className="w-6 text-center font-mono text-xs font-bold text-slate-100">
                                    {item.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={isRowBusy}
                                    onClick={() => handleUpdateQty(item.id, item.quantity + 1)}
                                    className="grid size-6 place-items-center rounded-lg text-slate-300 transition hover:bg-slate-800 disabled:opacity-40"
                                    aria-label="Increase quantity"
                                  >
                                    <Plus className="size-3" />
                                  </button>
                                </div>
                              )}

                              <p className="min-w-[74px] text-right font-mono text-sm font-bold text-slate-100 tabular-nums">
                                {formatCurrency(item.line_total)}
                              </p>

                              {isEditing && (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => handleRemoveItem(item.id, item.menu_item?.name ?? 'Item')}
                                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40"
                                  title="Remove item from order"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Editable item note row */}
                          {isEditing && (
                            <div className="flex items-center gap-2 pt-0.5">
                              <input
                                type="text"
                                value={itemNoteDrafts[item.id] ?? ''}
                                onChange={(e) =>
                                  setItemNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                                placeholder="Add item note (e.g. no onions, extra spicy)..."
                                className="input py-1.5 text-xs"
                              />
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => handleSaveItemNote(item.id)}
                                className="btn-secondary shrink-0 py-1.5 px-2.5 text-[11px]"
                              >
                                Save Note
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-6 text-center text-xs text-slate-500">No order items found.</div>
                  )}
                </div>

                {/* Add Missing Item Form (Visible in Edit Mode) */}
                {isEditing && (
                  <div className="border-t border-slate-800 bg-brand-500/[0.04] p-4 space-y-2.5">
                    <p className="text-[11px] font-bold tracking-wider text-brand-400 uppercase">
                      + Add Missing Dish to Order
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_76px_auto]">
                      <CustomSelect
                        variant="sm"
                        value={addMenuItemId}
                        onChange={setAddMenuItemId}
                        placeholder="Select dish to add..."
                        options={menuCatalog.map((m) => ({
                          value: m.id,
                          label: m.name,
                          description: m.category,
                          badge: formatCurrency(m.price),
                        }))}
                      />

                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={addQuantity}
                        onChange={(e) => setAddQuantity(Math.max(1, Number(e.target.value)))}
                        className="input py-2 text-center font-mono text-xs"
                        aria-label="Quantity"
                      />

                      <button
                        type="button"
                        onClick={handleAddItem}
                        disabled={busyAction === 'add-item' || !addMenuItemId}
                        className="btn-primary py-2 px-3.5 text-xs"
                      >
                        <Plus className="size-3.5" />
                        <span>{busyAction === 'add-item' ? 'Adding...' : 'Add'}</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300">
                        <input
                          type="checkbox"
                          checked={addIsComplimentary}
                          onChange={(e) => setAddIsComplimentary(e.target.checked)}
                          className="size-3.5 rounded accent-amber-500"
                        />
                        <Gift className="size-3" />
                        <span>Free Complimentary Gift (EGP 0 · Stock Still Deducted)</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={addNote}
                      onChange={(e) => setAddNote(e.target.value)}
                      placeholder="Optional note for this dish..."
                      className="input py-1.5 text-xs"
                    />
                  </div>
                )}

                {/* 1-Click Special Offers Strip (Pending Orders Only) */}
                {canEditOrder && availableOffers.length > 0 && (
                  <div className="border-t border-slate-800/80 bg-slate-950/40 px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-300">
                        <Tag className="size-3 text-brand-400" />
                        <span>1-Click Apply Special Offer</span>
                      </span>
                      {details.applied_offer_name && (
                        <span className="rounded-md bg-brand-500/15 px-2 py-0.5 text-[10px] font-bold text-brand-400">
                          Active: {details.applied_offer_name}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {availableOffers.map((offer) => (
                        <button
                          key={offer.id}
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleApplyOfferToOrder(offer)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-brand-500/40 hover:text-brand-400 disabled:opacity-50"
                          title={offer.description || formatOfferBenefit(offer, menuCatalog)}
                        >
                          <Gift className="size-3" />
                          <span>{offer.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Subtotals & Verification */}
                <div className="space-y-2 border-t border-slate-800 bg-slate-900/70 p-4">
                  <div className="flex justify-between text-xs text-slate-400">
                    <span>Subtotal</span>
                    <span className="font-mono font-semibold text-slate-200 tabular-nums">
                      {formatCurrency(details.subtotal)}
                    </span>
                  </div>
                  {Number(details.discount_amount ?? 0) > 0 && (
                    <div className="flex justify-between text-xs text-emerald-400">
                      <span>Discount {details.applied_offer_name ? `(${details.applied_offer_name})` : ''}</span>
                      <span className="font-mono font-bold tabular-nums">
                        -{formatCurrency(Number(details.discount_amount ?? 0))}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <div className="flex items-center gap-2">
                      <span>Delivery Fee</span>
                      {details.source === 'walk_in' && (
                        <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                          Walk-in · Free
                        </span>
                      )}
                      {canEditOrder && details.source !== 'walk_in' && !isEditing && (
                        <div className="flex items-center gap-1">
                          {[0, 15, 25, 35].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleQuickDeliveryFee(preset)}
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                                Number(details.delivery_fee) === preset
                                  ? 'bg-brand-500/20 text-brand-300 ring-1 ring-brand-500/40'
                                  : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                              title={`Set delivery fee to EGP ${preset}`}
                            >
                              {preset === 0 ? 'Free' : `${preset}`}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="font-mono font-semibold text-slate-200 tabular-nums">
                      {details.source === 'walk_in' ? 'EGP 0' : formatCurrency(details.delivery_fee)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between border-t border-slate-800/80 pt-2">
                    <span className="text-sm font-bold text-slate-100">Total Amount</span>
                    <span className="font-mono text-lg font-extrabold text-brand-400 tabular-nums">
                      {formatCurrency(details.total_amount)}
                    </span>
                  </div>

                  {/* Authoritative DB Total Verification Button */}
                  <div className="pt-2">
                    <button
                      id="verify-db-total-btn"
                      onClick={handleVerifyTotal}
                      disabled={isVerifying}
                      className="btn-secondary w-full py-2 text-xs"
                    >
                      <Calculator className={`size-3.5 ${isVerifying ? 'animate-spin' : 'text-brand-400'}`} />
                      {isVerifying ? 'Running calculate_order_total RPC...' : 'Verify Total with Database (RPC)'}
                    </button>

                    {verifiedTotal !== null && (
                      <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-brand-500/25 bg-brand-500/10 p-2.5 text-xs font-medium text-brand-400">
                        <CheckCircle2 className="size-4 shrink-0" />
                        <span>Authoritative total verified from DB: {formatCurrency(verifiedTotal)}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Progress Milestones */}
              <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-950/50 p-4">
                <h4 className="text-xs font-bold tracking-wider text-slate-400 uppercase">
                  Lifecycle Timestamps
                </h4>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl border border-slate-800/70 bg-slate-900 p-2.5">
                    <p className="text-[11px] text-slate-500">Placed At</p>
                    <p className="font-semibold text-slate-200">{formatDateTime(details.created_at)}</p>
                  </div>
                  <div className="rounded-xl border border-slate-800/70 bg-slate-900 p-2.5">
                    <p className="text-[11px] text-slate-500">Confirmed At</p>
                    <p className="font-semibold text-slate-200">
                      {details.confirmed_at ? formatDateTime(details.confirmed_at) : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800/70 bg-slate-900 p-2.5">
                    <p className="text-[11px] text-slate-500">Prep Started</p>
                    <p className="font-semibold text-slate-200">
                      {details.prep_started_at ? formatDateTime(details.prep_started_at) : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800/70 bg-slate-900 p-2.5">
                    <p className="text-[11px] text-slate-500">Ready At</p>
                    <p className="font-semibold text-slate-200">
                      {details.prepared_at ? formatDateTime(details.prepared_at) : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800/70 bg-slate-900 p-2.5">
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-[11px] text-slate-500">Dispatched At</p>
                      {details.dispatch_notified_at && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30"
                          title={`Customer notified on Telegram at ${formatDateTime(details.dispatch_notified_at)}`}
                        >
                          <Send className="size-2.5" />
                          Notified
                        </span>
                      )}
                    </div>
                    <p className="font-semibold text-slate-200">
                      {details.dispatched_at ? formatDateTime(details.dispatched_at) : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800/70 bg-slate-900 p-2.5">
                    <p className="text-[11px] text-slate-500">Completed At</p>
                    <p className="font-semibold text-slate-200">
                      {details.completed_at ? formatDateTime(details.completed_at) : '—'}
                    </p>
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>

        {/* Footer Actions (Consistent RPC buttons) */}
        {details && (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/95 px-6 py-4">
            <div className="flex items-center gap-2">
              {details.status !== 'cancelled' && details.status !== 'delivered' && (
                <button
                  id="cancel-order-btn"
                  onClick={() => handleStatusChange('cancelled')}
                  disabled={busyAction !== null}
                  className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/20 disabled:opacity-50"
                >
                  Cancel Order
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {isPending && (
                <button
                  id="drawer-confirm-order-btn"
                  onClick={handleConfirmOrder}
                  disabled={busyAction !== null}
                  className="btn-primary py-2 px-4 text-xs"
                >
                  <Check className="size-4" />
                  {busyAction === 'confirm'
                    ? 'Confirming...'
                    : isEditing
                      ? 'Save & Confirm Order'
                      : 'Confirm Order'}
                </button>
              )}

              {isConfirmed && (
                <button
                  id="drawer-prepare-order-btn"
                  onClick={handlePrepareOrder}
                  disabled={busyAction !== null}
                  className="btn-primary py-2 px-4 text-xs"
                >
                  <ChefHat className="size-4" />
                  {busyAction === 'prepare' ? 'Deducting Stock...' : 'Prepare Order (Deduct Stock)'}
                </button>
              )}

              {isPreparing && (
                <button
                  id="drawer-ready-order-btn"
                  onClick={() => handleStatusChange('ready')}
                  disabled={busyAction !== null}
                  className="btn-primary py-2 px-4 text-xs"
                >
                  <CheckCircle2 className="size-4" />
                  {busyAction === 'status-ready' ? 'Updating...' : 'Mark Ready'}
                </button>
              )}

              {isReady && details.source !== 'walk_in' && (
                <button
                  id="drawer-dispatch-order-btn"
                  onClick={() => handleStatusChange('out_for_delivery')}
                  disabled={busyAction !== null}
                  className="btn-primary py-2 px-4 text-xs"
                >
                  <Truck className="size-4" />
                  {busyAction === 'status-out_for_delivery' ? 'Dispatching & Notifying...' : 'Dispatch Rider'}
                </button>
              )}

              {details.status === 'out_for_delivery' && details.source !== 'walk_in' && !details.dispatch_notified_at && (
                <button
                  id="drawer-resend-dispatch-btn"
                  onClick={handleResendDispatchAlert}
                  disabled={busyAction !== null}
                  className="btn-secondary py-2 px-3.5 text-xs text-sky-300 border-sky-500/30 hover:bg-sky-500/10"
                >
                  <Send className="size-3.5" />
                  {busyAction === 'resend-dispatch' ? 'Notifying...' : 'Notify on Telegram'}
                </button>
              )}

              {(isReady || details.status === 'out_for_delivery') && (
                <button
                  id="drawer-delivered-order-btn"
                  onClick={() => handleStatusChange('delivered')}
                  disabled={busyAction !== null}
                  className={isReady && details.source !== 'walk_in' ? 'btn-secondary py-2 px-3.5 text-xs' : 'btn-primary py-2 px-4 text-xs'}
                >
                  <CheckCircle2 className="size-4" />
                  {busyAction === 'status-delivered' ? 'Completing...' : 'Mark Delivered'}
                </button>
              )}

              <button onClick={onClose} className="btn-secondary py-2 px-3.5 text-xs">
                Close
              </button>
            </div>
          </footer>
        )}
      </aside>
    </div>
  );
}
