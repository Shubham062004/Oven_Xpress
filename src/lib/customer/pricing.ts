export type CheckoutOrderMode = 'DELIVERY' | 'TAKEAWAY';

export interface PricingSettingsConfig {
  gstPercent: number;
  packagingCharge: number;
  deliveryFee: number;
  freeDeliveryAbove: number;
  minOrderValue: number;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  allowPayAtCounter: boolean;
}

export const DEFAULT_PRICING_CONFIG: PricingSettingsConfig = {
  gstPercent: 5,
  packagingCharge: 15,
  deliveryFee: 30,
  freeDeliveryAbove: 499,
  minOrderValue: 99,
  deliveryEnabled: true,
  pickupEnabled: true,
  allowPayAtCounter: true,
};

export interface OrderPricingBreakdown {
  subtotal: number;
  discount: number;
  taxableAmount: number;
  gstPercent: number;
  gstAmount: number;
  packagingCharge: number;
  deliveryFee: number;
  amountForFreeDelivery: number;
  total: number;
  meetsMinOrder: boolean;
  minOrderShortfall: number;
}

/**
 * Computes consistent whole-rupee pricing breakdown shared across
 * Cart UI, Checkout UI, Server Order Creation, and Razorpay Initialization.
 */
export function calculateOrderPricingBreakdown(params: {
  subtotal: number;
  discountAmount?: number;
  orderType: CheckoutOrderMode;
  config?: Partial<PricingSettingsConfig>;
}): OrderPricingBreakdown {
  const config: PricingSettingsConfig = {
    ...DEFAULT_PRICING_CONFIG,
    ...params.config,
  };

  const subtotal = Math.max(0, Math.round(params.subtotal));
  const rawDiscount = Math.max(0, Math.round(params.discountAmount ?? 0));
  const discount = Math.min(subtotal, rawDiscount);
  const taxableAmount = Math.max(0, subtotal - discount);

  const gstPercent = Math.max(0, Number(config.gstPercent) || 0);
  const gstAmount = subtotal > 0 ? Math.round((taxableAmount * gstPercent) / 100) : 0;

  const packagingCharge =
    subtotal > 0 ? Math.max(0, Math.round(config.packagingCharge)) : 0;

  const isDelivery = params.orderType === 'DELIVERY';
  const freeThreshold = Math.max(0, Math.round(config.freeDeliveryAbove));
  const baseDeliveryFee = Math.max(0, Math.round(config.deliveryFee));

  const isFreeDelivery =
    subtotal === 0 || (freeThreshold > 0 && subtotal >= freeThreshold);

  const deliveryFee = isDelivery ? (isFreeDelivery ? 0 : baseDeliveryFee) : 0;
  const amountForFreeDelivery =
    isDelivery && freeThreshold > 0 && subtotal > 0 && subtotal < freeThreshold
      ? freeThreshold - subtotal
      : 0;

  const minOrderValue = isDelivery ? Math.max(0, Math.round(config.minOrderValue)) : 0;
  const meetsMinOrder = subtotal >= minOrderValue;
  const minOrderShortfall = meetsMinOrder ? 0 : minOrderValue - subtotal;

  const total = Math.max(
    0,
    taxableAmount + gstAmount + packagingCharge + deliveryFee
  );

  return {
    subtotal,
    discount,
    taxableAmount,
    gstPercent,
    gstAmount,
    packagingCharge,
    deliveryFee,
    amountForFreeDelivery,
    total,
    meetsMinOrder,
    minOrderShortfall,
  };
}
