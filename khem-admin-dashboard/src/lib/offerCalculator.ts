import { formatCurrency } from './format';
import type { MenuItem, OrderSource, SpecialOffer } from '../types/database';

export interface OfferLineInput {
  menuItemId: string;
  category?: string | null;
  unitPrice: number;
  quantity: number;
  isComplimentary?: boolean;
}

export interface OfferEvaluationResult {
  eligible: boolean;
  reason?: string;
  discountAmount: number;
  waivesDelivery: boolean;
  eligibleSubtotal: number;
  matchedItemCount: number;
}

export const DAY_LABELS = [
  { id: 0, short: 'Sun' },
  { id: 1, short: 'Mon' },
  { id: 2, short: 'Tue' },
  { id: 3, short: 'Wed' },
  { id: 4, short: 'Thu' },
  { id: 5, short: 'Fri' },
  { id: 6, short: 'Sat' },
] as const;

export const CHANNEL_OPTIONS: Array<{ id: OrderSource; label: string }> = [
  { id: 'telegram', label: 'Telegram AI' },
  { id: 'admin', label: 'Admin' },
  { id: 'phone', label: 'Phone' },
  { id: 'walk_in', label: 'Walk-in' },
];

export function resolveOfferScope(offer: SpecialOffer): {
  scope: 'entire_order' | 'categories' | 'dishes';
  dishIds: string[];
  categories: string[];
} {
  const dishIds =
    offer.target_menu_item_ids && offer.target_menu_item_ids.length > 0
      ? offer.target_menu_item_ids
      : offer.menu_item_id
        ? [offer.menu_item_id]
        : [];
  const categories =
    offer.target_categories && offer.target_categories.length > 0
      ? offer.target_categories
      : offer.category
        ? [offer.category]
        : [];

  if (offer.target_scope === 'dishes' || (offer.target_scope === undefined && dishIds.length > 0)) {
    return { scope: 'dishes', dishIds, categories };
  }
  if (offer.target_scope === 'categories' || (offer.target_scope === undefined && categories.length > 0)) {
    return { scope: 'categories', dishIds, categories };
  }
  return { scope: 'entire_order', dishIds, categories };
}

export function isOfferCurrentlyLive(offer: SpecialOffer, now: Date = new Date()): boolean {
  if (!offer.is_active) return false;
  if (offer.max_uses !== null && offer.max_uses !== undefined && offer.max_uses > 0 && offer.usage_count >= offer.max_uses) {
    return false;
  }
  if (offer.schedule_mode === 'manual') return true;
  const nowMs = now.getTime();
  if (offer.starts_at && new Date(offer.starts_at).getTime() > nowMs) return false;
  if (offer.ends_at && new Date(offer.ends_at).getTime() < nowMs) return false;

  if (offer.active_days && offer.active_days.length > 0 && offer.active_days.length < 7) {
    if (!offer.active_days.includes(now.getDay())) return false;
  }

  if (offer.happy_hour_start && offer.happy_hour_end) {
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const cur = `${hh}:${mm}`;
    if (cur < offer.happy_hour_start || cur > offer.happy_hour_end) return false;
  }

  return true;
}

export function formatOfferBenefit(offer: SpecialOffer, menuItems?: MenuItem[]): string {
  const { scope, dishIds, categories } = resolveOfferScope(offer);
  const dishNames = dishIds
    .map((id) => menuItems?.find((m) => m.id === id)?.name)
    .filter((n): n is string => Boolean(n));

  const targetTag =
    scope === 'dishes' && dishNames.length > 0
      ? dishNames.length === 1
        ? ` on ${dishNames[0]}`
        : ` on ${dishNames.length} dishes`
      : scope === 'categories' && categories.length > 0
        ? ` on ${categories.join(', ')}`
        : '';

  if (offer.offer_type === 'free_item') {
    if (dishNames.length === 1) return `Free ${dishNames[0]} (EGP 0)`;
    if (dishNames.length > 1) return `Free choice of ${dishNames.length} dishes (EGP 0)`;
    return 'Free Complimentary Dish (EGP 0)';
  }
  if (offer.offer_type === 'free_delivery') return 'Free Delivery (EGP 0)';
  if (offer.offer_type === 'bogo') {
    const buyQty = Math.max(1, Number(offer.buy_quantity ?? 1));
    const getQty = Math.max(1, Number(offer.get_quantity ?? 1));
    const reward = offer.reward_menu_item_id
      ? menuItems?.find((m) => m.id === offer.reward_menu_item_id)?.name
      : null;
    return reward
      ? `Buy ${buyQty}${targetTag}, Get ${getQty} Free ${reward}`
      : `Buy ${buyQty} Get ${getQty} Free${targetTag}`;
  }
  if (offer.offer_type === 'percent_discount') {
    const cap = offer.max_discount_amount ? ` (max ${formatCurrency(offer.max_discount_amount)})` : '';
    return `${offer.discount_value}% Off${targetTag}${cap}`;
  }
  return `${formatCurrency(offer.discount_value)} Off${targetTag}`;
}

export function evaluateOfferOnLines(
  offer: SpecialOffer,
  lines: OfferLineInput[],
  channel?: OrderSource,
): OfferEvaluationResult {
  if (
    channel &&
    offer.applicable_channels &&
    offer.applicable_channels.length > 0 &&
    !offer.applicable_channels.includes(channel)
  ) {
    return {
      eligible: false,
      reason: `Offer applies only to ${offer.applicable_channels.join(', ')}`,
      discountAmount: 0,
      waivesDelivery: false,
      eligibleSubtotal: 0,
      matchedItemCount: 0,
    };
  }

  const paidLines = lines.filter((l) => !l.isComplimentary && l.quantity > 0 && l.unitPrice > 0);
  const fullSubtotal = paidLines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);

  if (offer.min_order_amount > 0 && fullSubtotal < offer.min_order_amount) {
    return {
      eligible: false,
      reason: `Requires minimum order of ${formatCurrency(offer.min_order_amount)}`,
      discountAmount: 0,
      waivesDelivery: false,
      eligibleSubtotal: 0,
      matchedItemCount: 0,
    };
  }

  const { scope, dishIds, categories } = resolveOfferScope(offer);
  const matchingLines = paidLines.filter((l) => {
    if (scope === 'dishes' && dishIds.length > 0) return dishIds.includes(l.menuItemId);
    if (scope === 'categories' && categories.length > 0) {
      return Boolean(l.category && categories.includes(l.category));
    }
    return true;
  });

  const eligibleSubtotal = matchingLines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const matchedItemCount = matchingLines.reduce((s, l) => s + l.quantity, 0);

  if (offer.offer_type === 'free_delivery') {
    return { eligible: true, discountAmount: 0, waivesDelivery: true, eligibleSubtotal: fullSubtotal, matchedItemCount };
  }

  if (offer.offer_type === 'free_item') {
    return { eligible: true, discountAmount: 0, waivesDelivery: false, eligibleSubtotal, matchedItemCount };
  }

  if (matchingLines.length === 0) {
    return {
      eligible: false,
      reason:
        scope === 'dishes'
          ? 'Add one of the offer’s selected dishes to apply this discount'
          : scope === 'categories'
            ? `Add a dish from ${categories.join(', ')} to apply`
            : 'Add items to apply this offer',
      discountAmount: 0,
      waivesDelivery: false,
      eligibleSubtotal: 0,
      matchedItemCount: 0,
    };
  }

  if (offer.offer_type === 'bogo') {
    const buyQty = Math.max(1, Number(offer.buy_quantity ?? 1));
    const getQty = Math.max(1, Number(offer.get_quantity ?? 1));
    const unitPrices: number[] = [];
    for (const l of matchingLines) {
      for (let i = 0; i < l.quantity; i += 1) unitPrices.push(l.unitPrice);
    }
    if (unitPrices.length < buyQty + getQty) {
      return {
        eligible: false,
        reason: `Add at least ${buyQty + getQty} matching items (Buy ${buyQty} Get ${getQty} Free)`,
        discountAmount: 0,
        waivesDelivery: false,
        eligibleSubtotal,
        matchedItemCount,
      };
    }
    unitPrices.sort((a, b) => a - b);
    const sets = Math.floor(unitPrices.length / (buyQty + getQty));
    const freeUnits = sets * getQty;
    let rawDisc = unitPrices.slice(0, freeUnits).reduce((s, p) => s + p, 0);
    if (offer.max_discount_amount && offer.max_discount_amount > 0) {
      rawDisc = Math.min(rawDisc, offer.max_discount_amount);
    }
    return {
      eligible: rawDisc > 0,
      discountAmount: Math.round(rawDisc * 100) / 100,
      waivesDelivery: false,
      eligibleSubtotal,
      matchedItemCount,
    };
  }

  if (offer.offer_type === 'percent_discount') {
    let rawDisc = Math.round(eligibleSubtotal * (Number(offer.discount_value) / 100) * 100) / 100;
    if (offer.max_discount_amount && offer.max_discount_amount > 0) {
      rawDisc = Math.min(rawDisc, offer.max_discount_amount);
    }
    return {
      eligible: rawDisc > 0,
      discountAmount: Math.min(eligibleSubtotal, rawDisc),
      waivesDelivery: false,
      eligibleSubtotal,
      matchedItemCount,
    };
  }

  // fixed_discount
  const fixedDisc = Math.min(eligibleSubtotal, Math.max(0, Number(offer.discount_value) || 0));
  return {
    eligible: fixedDisc > 0,
    discountAmount: Math.round(fixedDisc * 100) / 100,
    waivesDelivery: false,
    eligibleSubtotal,
    matchedItemCount,
  };
}
