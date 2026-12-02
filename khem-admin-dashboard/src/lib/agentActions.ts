import { khemApi } from '../services/khemApi';
import { formatCurrency, formatNumber } from './format';
import type {
  AiInsight,
  AiVerificationNote,
  MenuItem,
  OfferScheduleMode,
  OrderVerificationFix,
  ProposedAction,
  SpecialOfferType,
  UUID,
} from '../types/database';

export function extractSuggestedFixes(notes?: AiVerificationNote[] | null): OrderVerificationFix[] {
  if (!Array.isArray(notes)) return [];
  const out: OrderVerificationFix[] = [];
  for (const note of notes) {
    if (Array.isArray(note?.suggested_fixes)) {
      for (const fix of note.suggested_fixes) {
        if (fix && typeof fix === 'object' && typeof fix.fix_type === 'string' && typeof fix.label === 'string') {
          out.push(fix);
        }
      }
    }
  }
  return out;
}

export async function applyOrderFixesAndPrep(
  orderId: UUID,
  fixes: OrderVerificationFix[],
): Promise<{
  orderNumber: number;
  appliedCount: number;
  passedToPrep: boolean;
  prepError?: string | null;
}> {
  const details = await khemApi.getOrderDetails(orderId);
  let menuCatalog: MenuItem[] | null = null;
  const ensureMenu = async () => {
    if (!menuCatalog) menuCatalog = await khemApi.listMenuItems();
    return menuCatalog;
  };

  let appliedCount = 0;
  const orderPatch: { delivery_address?: string | null; customer_notes?: string | null } = {};
  const extraCustomerNotes: string[] = [];

  for (const fix of fixes) {
    if (fix.fix_type === 'add_item') {
      let menuItemId = fix.menu_item_id || null;
      if (!menuItemId && fix.item_name) {
        const menu = await ensureMenu();
        const target = fix.item_name.toLowerCase().trim();
        const match =
          menu.find((m) => m.name.toLowerCase().trim() === target) ??
          menu.find((m) => m.name.toLowerCase().includes(target) || target.includes(m.name.toLowerCase()));
        menuItemId = match?.id ?? null;
      }
      if (menuItemId) {
        const qty = Math.max(1, Math.round(Number(fix.quantity ?? 1) || 1));
        await khemApi.addOrderItem({
          orderId,
          menuItemId,
          quantity: qty,
          notes: fix.note ?? null,
        });
        appliedCount += 1;
      }
    } else if (fix.fix_type === 'update_quantity') {
      const targetItem =
        details.items.find((it) => fix.order_item_id && it.id === fix.order_item_id) ??
        details.items.find(
          (it) =>
            fix.item_name &&
            (it.menu_item?.name ?? '').toLowerCase().includes(fix.item_name.toLowerCase().trim()),
        );
      const qty = Math.max(1, Math.round(Number(fix.quantity ?? 1) || 1));
      if (targetItem) {
        await khemApi.updateOrderItem(targetItem.id, orderId, { quantity: qty });
        appliedCount += 1;
      }
    } else if (fix.fix_type === 'update_item_note') {
      const noteText = (fix.note ?? '').trim();
      if (!noteText) continue;
      const targetItem =
        details.items.find((it) => fix.order_item_id && it.id === fix.order_item_id) ??
        details.items.find(
          (it) =>
            fix.item_name &&
            (it.menu_item?.name ?? '').toLowerCase().includes(fix.item_name.toLowerCase().trim()),
        ) ??
        details.items[0];
      if (targetItem) {
        const merged = targetItem.notes?.trim()
          ? targetItem.notes.toLowerCase().includes(noteText.toLowerCase())
            ? targetItem.notes
            : `${targetItem.notes} · ${noteText}`
          : noteText;
        await khemApi.updateOrderItem(targetItem.id, orderId, { notes: merged });
        appliedCount += 1;
      } else {
        extraCustomerNotes.push(noteText);
      }
    } else if (fix.fix_type === 'update_customer_notes') {
      const noteText = (fix.note ?? '').trim();
      if (noteText) {
        extraCustomerNotes.push(noteText);
        appliedCount += 1;
      }
    } else if (fix.fix_type === 'update_address') {
      const addr = (fix.address ?? '').trim();
      if (addr) {
        orderPatch.delivery_address = addr;
        appliedCount += 1;
      }
    }
  }

  if (extraCustomerNotes.length > 0) {
    const existing = (details.customer_notes ?? '').trim();
    const toAppend = extraCustomerNotes.filter((n) => !existing.toLowerCase().includes(n.toLowerCase()));
    if (toAppend.length > 0) {
      orderPatch.customer_notes = existing ? `${existing} · ${toAppend.join(' · ')}` : toAppend.join(' · ');
    }
  }

  const fixSummaryNote: AiVerificationNote = {
    type: 'verified',
    severity: 'info',
    message:
      appliedCount > 0
        ? `1-Click Applied ${appliedCount} AI fix${appliedCount === 1 ? '' : 'es'} & confirmed order.`
        : 'Reviewed & confirmed order.',
  };

  await khemApi.updateOrderInfo(orderId, {
    ...orderPatch,
    ai_confidence_score: 100,
    ai_verification_notes: [fixSummaryNote],
  });

  try {
    await khemApi.calculateOrderTotal(orderId);
  } catch {
    /* non-fatal */
  }

  const refreshed = await khemApi.getOrderDetails(orderId);
  if (refreshed.status === 'pending') {
    await khemApi.confirmOrder(orderId);
  }

  return {
    orderNumber: details.order_number,
    appliedCount,
    passedToPrep: false,
    prepError: null,
  };
}

export interface ActionPresentation {
  buttonLabel: string;
  badgeLabel: string;
  sourceLabel: string;
  preview: string;
  canExecute: boolean;
  tone: 'brand' | 'emerald' | 'amber' | 'rose';
}

export function extractProposedAction(insight?: AiInsight | null): ProposedAction | null {
  if (!insight?.payload || typeof insight.payload !== 'object') return null;
  const raw = (insight.payload as Record<string, unknown>).proposed_action;
  if (!raw || typeof raw !== 'object') return null;
  const action = raw as ProposedAction;
  if (!action.type || typeof action.type !== 'string') return null;
  return action;
}

export function extractSourceAgent(insight?: AiInsight | null): string {
  const src = String((insight?.payload as Record<string, unknown> | null)?.source_agent ?? '');
  if (src === 'owner_bot') return 'Owner Executive AI';
  if (src === 'customer_bot') return 'Customer Telegram AI';
  if (src === 'stock_guardian') return 'Stock Guardian AI';
  return 'KHEM AI Agent';
}

export function describeProposedAction(action: ProposedAction, sourceLabel = 'KHEM AI Agent'): ActionPresentation {
  switch (action.type) {
    case 'confirm_order': {
      const ordLabel = action.order_number ? `#${action.order_number}` : 'Order';
      const isGift = Boolean(action.is_complimentary);
      return {
        buttonLabel: isGift ? `Confirm Free Gift ${ordLabel}` : `Confirm Order ${ordLabel}`,
        badgeLabel: isGift ? 'Complimentary Gift' : 'Order Action',
        sourceLabel,
        preview: action.items_summary
          ? `${action.items_summary}${isGift ? ' · EGP 0 (stock deducted on prep)' : ''}`
          : `Confirm pending order ${ordLabel}`,
        canExecute: Boolean(action.order_id),
        tone: isGift ? 'amber' : 'emerald',
      };
    }
    case 'cancel_order': {
      const ordLabel = action.order_number ? `#${action.order_number}` : 'Order';
      return {
        buttonLabel: `Cancel Order ${ordLabel}`,
        badgeLabel: 'Cancel Order',
        sourceLabel,
        preview: `Cancel ${ordLabel} and exclude from revenue`,
        canExecute: Boolean(action.order_id),
        tone: 'rose',
      };
    }
    case 'apply_order_fixes_and_prep': {
      const ordLabel = action.order_number ? `#${action.order_number}` : 'Order';
      const fixes = Array.isArray(action.suggested_fixes) ? action.suggested_fixes : [];
      const fixLabels = fixes.map((f) => f.label).filter(Boolean);
      return {
        buttonLabel: `Apply ${fixes.length || ''} Fix${fixes.length === 1 ? '' : 'es'} & Confirm`.replace('  ', ' '),
        badgeLabel: `AI Fix · ${ordLabel}`,
        sourceLabel,
        preview: fixLabels.length > 0 ? fixLabels.join(' · ') : `Fix & confirm ${ordLabel} in 1 click`,
        canExecute: Boolean(action.order_id) && fixes.length > 0,
        tone: 'amber',
      };
    }
    case 'update_menu_price': {
      const itemName = String(action.item_name || 'Menu Item');
      const newPrice = Number(action.new_price);
      const oldPrice = action.old_price !== undefined ? Number(action.old_price) : null;
      const valid = Boolean(action.menu_item_id) && Number.isFinite(newPrice) && newPrice > 0;
      const deltaStr =
        oldPrice !== null && Number.isFinite(oldPrice)
          ? `${formatCurrency(oldPrice)} → ${formatCurrency(newPrice)}`
          : formatCurrency(newPrice || 0);
      return {
        buttonLabel: `Apply Price (${formatCurrency(newPrice || 0)})`,
        badgeLabel: 'Menu Price',
        sourceLabel,
        preview: `${itemName}: ${deltaStr}`,
        canExecute: valid,
        tone: 'brand',
      };
    }
    case 'toggle_menu_availability': {
      const itemName = String(action.item_name || 'Dish');
      const nextAvail = Boolean(action.is_available);
      return {
        buttonLabel: nextAvail ? `Enable ${itemName}` : `Mark ${itemName} Sold Out`,
        badgeLabel: 'Menu Availability',
        sourceLabel,
        preview: nextAvail ? `Re-enable ${itemName} on live menu & bot` : `Pause ${itemName} across menu & bot`,
        canExecute: Boolean(action.menu_item_id),
        tone: nextAvail ? 'emerald' : 'amber',
      };
    }
    case 'restock_ingredient': {
      const ingName = String(action.ingredient_name || 'Ingredient');
      const qty = Math.max(0, Number(action.quantity ?? 0));
      const unit = String(action.unit || 'units');
      return {
        buttonLabel: `Restock +${formatNumber(qty)} ${unit}`,
        badgeLabel: 'Stock Restock',
        sourceLabel,
        preview: `Add +${formatNumber(qty)} ${unit} to ${ingName}`,
        canExecute: Boolean(action.ingredient_id) && qty > 0,
        tone: 'emerald',
      };
    }
    case 'create_offer': {
      const offerName = String(action.offer_name || 'Special Offer');
      const sched = String(action.schedule_mode || 'today');
      return {
        buttonLabel: `Activate "${offerName}"`,
        badgeLabel: 'Special Offer',
        sourceLabel,
        preview: `Launch offer (${sched}) & sync live to orders/bot`,
        canExecute: Boolean(offerName.trim()),
        tone: 'brand',
      };
    }
    case 'toggle_offer': {
      const offerName = String(action.offer_name || 'Offer');
      const nextActive = Boolean(action.is_active);
      return {
        buttonLabel: nextActive ? `Enable "${offerName}"` : `Pause "${offerName}"`,
        badgeLabel: 'Offer Status',
        sourceLabel,
        preview: `${nextActive ? 'Enable' : 'Pause'} ${offerName}`,
        canExecute: Boolean(action.offer_id),
        tone: nextActive ? 'emerald' : 'amber',
      };
    }
    case 'update_bot_settings': {
      const parts: string[] = [];
      if (action.delivery_fee_default !== undefined) {
        parts.push(`Delivery fee → ${formatCurrency(Number(action.delivery_fee_default))}`);
      }
      if (action.active_announcement !== undefined) {
        parts.push('Update promo announcement');
      }
      if (action.opening_hours !== undefined) {
        parts.push('Update opening hours');
      }
      return {
        buttonLabel: 'Apply Bot Settings',
        badgeLabel: 'Bot Config',
        sourceLabel,
        preview: parts.join(' · ') || 'Update live restaurant bot settings',
        canExecute: parts.length > 0,
        tone: 'brand',
      };
    }
    default:
      return {
        buttonLabel: 'Apply Action',
        badgeLabel: 'AI Action',
        sourceLabel,
        preview: 'Execute proposed action',
        canExecute: false,
        tone: 'brand',
      };
  }
}

export function computeOfferScheduleWindow(
  mode: OfferScheduleMode,
  customStart?: string | null,
  customEnd?: string | null,
): { starts_at: string | null; ends_at: string | null } {
  const now = new Date();
  if (mode === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { starts_at: start.toISOString(), ends_at: end.toISOString() };
  }
  if (mode === 'week') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const end = new Date(start.getTime() + 7 * 86_400_000 - 1);
    return { starts_at: start.toISOString(), ends_at: end.toISOString() };
  }
  if (mode === 'custom') {
    return {
      starts_at: customStart ? new Date(customStart).toISOString() : null,
      ends_at: customEnd ? new Date(customEnd).toISOString() : null,
    };
  }
  return { starts_at: null, ends_at: null };
}

export async function executeProposedAction(
  action: ProposedAction,
): Promise<{ title: string; detail: string; openOrderId?: string }> {
  switch (action.type) {
    case 'confirm_order': {
      if (!action.order_id) throw new Error('Missing order_id on proposed action.');
      await khemApi.confirmOrder(action.order_id);
      const label = action.order_number ? `#${action.order_number}` : '';
      return {
        title: `Order ${label} Confirmed`.replace('  ', ' '),
        detail: action.is_complimentary
          ? 'Complimentary gift order confirmed — ready for kitchen prep & automatic stock deduction.'
          : 'Order confirmed and moved to kitchen queue.',
        openOrderId: action.order_id,
      };
    }
    case 'cancel_order': {
      if (!action.order_id) throw new Error('Missing order_id on proposed action.');
      await khemApi.updateOrderStatus(action.order_id, 'cancelled');
      const label = action.order_number ? `#${action.order_number}` : '';
      return {
        title: `Order ${label} Cancelled`.replace('  ', ' '),
        detail: 'Order cancelled and excluded from revenue totals.',
      };
    }
    case 'apply_order_fixes_and_prep': {
      if (!action.order_id) throw new Error('Missing order_id on proposed action.');
      const fixes = Array.isArray(action.suggested_fixes) ? action.suggested_fixes : [];
      const res = await applyOrderFixesAndPrep(action.order_id, fixes);
      return {
        title: `Order #${res.orderNumber} Fixed & Confirmed`,
        detail: `Applied ${res.appliedCount} fix${res.appliedCount === 1 ? '' : 'es'} and moved order from Pending → Confirmed.`,
        openOrderId: action.order_id,
      };
    }
    case 'update_menu_price': {
      if (!action.menu_item_id) throw new Error('Could not resolve menu item ID for price update.');
      const nextPrice = Math.round(Number(action.new_price) * 100) / 100;
      if (!Number.isFinite(nextPrice) || nextPrice <= 0) throw new Error('Invalid target price.');
      const updated = await khemApi.updateMenuItem(action.menu_item_id, { price: nextPrice });
      return {
        title: 'Menu Price Updated',
        detail: `${updated.name} is now ${formatCurrency(updated.price)} across Dashboard & Telegram Bot.`,
      };
    }
    case 'toggle_menu_availability': {
      if (!action.menu_item_id) throw new Error('Could not resolve menu item ID.');
      const nextAvail = Boolean(action.is_available);
      const updated = await khemApi.toggleMenuItemAvailability(action.menu_item_id, nextAvail);
      return {
        title: nextAvail ? 'Dish Enabled' : 'Dish Marked Sold Out',
        detail: `${updated.name} is now ${nextAvail ? 'live on menu' : 'paused / sold out'}.`,
      };
    }
    case 'restock_ingredient': {
      if (!action.ingredient_id) throw new Error('Could not resolve ingredient ID.');
      const qty = Number(action.quantity ?? 0);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error('Restock quantity must be positive.');
      await khemApi.recordInventoryMovement({
        ingredientId: action.ingredient_id,
        movementType: 'purchase',
        quantity: qty,
        note: String(action.note || '1-Click Restock applied from AI Agent proposal'),
      });
      return {
        title: 'Ingredient Restocked',
        detail: `Added +${formatNumber(qty)} ${action.unit || 'units'} to ${action.ingredient_name || 'ingredient'}.`,
      };
    }
    case 'create_offer': {
      const scheduleMode = (action.schedule_mode as OfferScheduleMode) || 'today';
      const win = computeOfferScheduleWindow(scheduleMode);
      const offer = await khemApi.createSpecialOffer({
        name: String(action.offer_name || 'Special Offer'),
        description: action.note ? String(action.note) : null,
        offer_type: (action.offer_type as SpecialOfferType) || 'percent_discount',
        discount_value: Math.max(0, Number(action.discount_value ?? 0)),
        menu_item_id: action.menu_item_id ?? null,
        category: typeof action.category === 'string' ? action.category : null,
        min_order_amount: Math.max(0, Number(action.min_order_amount ?? 0)),
        schedule_mode: scheduleMode,
        starts_at: win.starts_at,
        ends_at: win.ends_at,
        is_active: true,
        auto_apply: action.auto_apply !== undefined ? Boolean(action.auto_apply) : scheduleMode !== 'manual',
      });
      return {
        title: 'Special Offer Activated',
        detail: `"${offer.name}" is now live (${offer.schedule_mode}).`,
      };
    }
    case 'toggle_offer': {
      if (!action.offer_id) throw new Error('Missing offer_id.');
      const nextActive = Boolean(action.is_active);
      const updated = await khemApi.updateSpecialOffer(action.offer_id, { is_active: nextActive });
      return {
        title: nextActive ? 'Offer Activated' : 'Offer Paused',
        detail: `"${updated.name}" is now ${nextActive ? 'active' : 'paused'}.`,
      };
    }
    case 'update_bot_settings': {
      const updates: Record<string, unknown> = {};
      if (action.delivery_fee_default !== undefined) updates.delivery_fee_default = Number(action.delivery_fee_default);
      if (action.active_announcement !== undefined) updates.active_announcement = String(action.active_announcement);
      if (action.opening_hours !== undefined) updates.opening_hours = String(action.opening_hours);
      await khemApi.updateBotSettings(updates);
      return {
        title: 'Bot Settings Updated',
        detail: 'Live restaurant bot configuration synced immediately.',
      };
    }
    default:
      throw new Error(`Unsupported proposed action type: ${action.type}`);
  }
}
