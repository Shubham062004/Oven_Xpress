'use client';

import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { validateCustomerCouponAction } from '@/lib/coupons/coupon-actions';
import {
  calculateOrderPricingBreakdown,
  DEFAULT_PRICING_CONFIG,
  type PricingSettingsConfig,
} from '@/lib/customer/pricing';
import { DEFAULT_BRANCH_SLUG } from '@/lib/customer/branch-utils';
import { computeCouponDiscount } from '@/lib/coupons/coupon-math';
import { trackFunnelEvent } from '@/lib/analytics/events';

export interface CartItemAddOn {
  id: string;
  name: string;
  price: number;
}

export interface CartItem {
  id: string; // Unique cart line key (supports item+variant+addOns)
  menuItemId?: string;
  name: string;
  price: number; // Unit price in whole rupees (variant + add-ons)
  variantName?: string;
  addOns?: CartItemAddOn[];
  description?: string;
  imageUrl?: string | null;
  category?: string;
  quantity: number;
  notes?: string;
}

export type OrderType = 'DELIVERY' | 'TAKEAWAY' | 'DINE_IN';

export interface BranchInfo {
  id: string;
  slug?: string | null;
  name: string;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  deliveryEnabled?: boolean;
  pickupEnabled?: boolean;
  deliveryFee?: number;
  freeDeliveryAbove?: number;
  minOrderValue?: number;
  serviceArea?: string | null;
  estimatedPickupMinutes?: number;
  estimatedDeliveryMinutes?: number;
  openingTime?: string | null;
  closingTime?: string | null;
  isOpenNow?: boolean;
}

export interface AppliedCoupon {
  code: string;
  title?: string;
  /** Server-calculated rupee discount amount */
  discount: number;
  /** Configured flat/bill value for dynamic clamping when Pickup/Delivery mode switches */
  discountValue?: number;
  discountType: 'percentage' | 'fixed' | 'bill_fixed' | 'free_item';
  percentage?: number;
  maxDiscountAmount?: number | null;
  freeItemName?: string;
  requiresInstruction?: boolean;
  instructionPrompt?: string;
  instruction?: string;
}

export function buildCartLineKey(
  menuItemId: string,
  variantName?: string,
  addOnIds?: string[]
): string {
  const cleanAddOns = addOnIds && addOnIds.length > 0 ? [...addOnIds].sort().join(',') : '';
  if (!variantName && !cleanAddOns) return menuItemId;
  return `${menuItemId}::${variantName || 'base'}::${cleanAddOns}`;
}

interface CartContextType {
  items: CartItem[];
  branch: BranchInfo | null;
  orderType: OrderType;
  tableNumber: string;
  appliedCoupon: AppliedCoupon | null;
  pricingConfig: PricingSettingsConfig;
  itemCount: number;
  subtotal: number;
  tax: number;
  gstPercent: number;
  packagingCharge: number;
  deliveryFee: number;
  amountForFreeDelivery: number;
  minOrderValue: number;
  meetsMinOrder: boolean;
  minOrderShortfall: number;
  discount: number;
  total: number;
  addItem: (item: Omit<CartItem, 'quantity'> & { quantity?: number }) => void;
  removeItem: (id: string) => void;
  updateQuantity: (id: string, deltaOrQuantity: number, isDirectSet?: boolean) => void;
  clearCart: () => void;
  setBranch: (branch: BranchInfo) => void;
  setOrderType: (type: OrderType) => void;
  setTableNumber: (table: string) => void;
  applyCoupon: (
    code: string,
    instruction?: string
  ) => Promise<{
    success: boolean;
    message: string;
    requiresInstruction?: boolean;
    prompt?: string;
  }>;
  setCouponInstruction: (instruction: string) => void;
  removeCoupon: () => void;
  reorderItems: (
    items: {
      id: string;
      name: string;
      price: number;
      imageUrl?: string | null;
      quantity: number;
      description?: string;
      variantName?: string;
      addOns?: CartItemAddOn[];
    }[],
    branch?: BranchInfo | null,
    orderType?: OrderType
  ) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const CART_STORAGE_KEY = 'ox_customer_cart_v1';
const ORDER_MODE_COOKIE = 'ox_order_mode';
const BRANCH_SLUG_COOKIE = 'ox_branch_slug';

function setBrowserCookie(name: string, value: string) {
  if (typeof document === 'undefined') return;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=2592000; SameSite=Lax`;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [branch, setBranchState] = useState<BranchInfo | null>(null);
  const [orderType, setOrderTypeState] = useState<OrderType>('TAKEAWAY');
  const [tableNumber, setTableNumber] = useState<string>('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [pricingConfig, setPricingConfig] = useState<PricingSettingsConfig>(
    DEFAULT_PRICING_CONFIG
  );
  const [isLoaded, setIsLoaded] = useState(false);

  // Load cart + persisted mode from localStorage on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem(CART_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed.items)) setItems(parsed.items);
          if (parsed.branch) setBranchState(parsed.branch);
          if (parsed.orderType) setOrderTypeState(parsed.orderType);
          if (parsed.tableNumber) setTableNumber(parsed.tableNumber);
          if (parsed.appliedCoupon) setAppliedCoupon(parsed.appliedCoupon);
        } else {
          // Hydrate mode from cookie if cart localStorage is fresh
          const match = document.cookie.match(/(?:^|;\s*)ox_order_mode=([^;]+)/);
          if (match && (match[1] === 'DELIVERY' || match[1] === 'TAKEAWAY')) {
            setOrderTypeState(match[1]);
          }
        }
      } catch (e) {
        console.warn('Failed to parse stored cart state:', e);
      } finally {
        setIsLoaded(true);
      }
    }, 0);

    return () => clearTimeout(timer);
  }, []);

  // Fetch authoritative branch & pricing config from server settings + branch overrides
  const activeBranchSlug = branch?.slug || DEFAULT_BRANCH_SLUG;
  useEffect(() => {
    if (!isLoaded) return;
    let cancelled = false;

    fetch(`/api/storefront/config?branchSlug=${encodeURIComponent(activeBranchSlug)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !json?.success || !json.data) return;
        const { branch: remoteBranch, pricing } = json.data;
        if (pricing) {
          setPricingConfig(pricing);
          // Auto-switch away from disabled order mode cleanly
          setOrderTypeState((prev) => {
            if (prev === 'DELIVERY' && !pricing.deliveryEnabled && pricing.pickupEnabled) {
              return 'TAKEAWAY';
            }
            if (prev === 'TAKEAWAY' && !pricing.pickupEnabled && pricing.deliveryEnabled) {
              return 'DELIVERY';
            }
            return prev;
          });
        }
        if (remoteBranch) {
          setBranchState((prev) => {
            if (prev && prev.slug !== remoteBranch.slug) {
              return prev;
            }
            return {
              ...(prev || {}),
              ...remoteBranch,
              deliveryEnabled: pricing?.deliveryEnabled ?? prev?.deliveryEnabled ?? true,
              pickupEnabled: pricing?.pickupEnabled ?? prev?.pickupEnabled ?? true,
              deliveryFee: pricing?.deliveryFee ?? prev?.deliveryFee ?? 30,
              freeDeliveryAbove: pricing?.freeDeliveryAbove ?? prev?.freeDeliveryAbove ?? 499,
              minOrderValue: pricing?.minOrderValue ?? prev?.minOrderValue ?? 99,
            };
          });
          if (remoteBranch.slug) {
            setBrowserCookie(BRANCH_SLUG_COOKIE, remoteBranch.slug);
          }
        }
      })
      .catch(() => {
        // Non-blocking fallback to default pricing config
      });

    return () => {
      cancelled = true;
    };
  }, [isLoaded, activeBranchSlug]);

  // Persist cart & order mode to localStorage + cookie
  useEffect(() => {
    if (!isLoaded) return;
    try {
      localStorage.setItem(
        CART_STORAGE_KEY,
        JSON.stringify({
          items,
          branch,
          orderType,
          tableNumber,
          appliedCoupon,
        })
      );
      setBrowserCookie(ORDER_MODE_COOKIE, orderType);
      if (branch?.slug) {
        setBrowserCookie(BRANCH_SLUG_COOKIE, branch.slug);
      }
    } catch (e) {
      console.warn('Failed to save cart to localStorage:', e);
    }
  }, [items, branch, orderType, tableNumber, appliedCoupon, isLoaded]);

  const setOrderType = (type: OrderType) => {
    if (type === 'DELIVERY' && !pricingConfig.deliveryEnabled && pricingConfig.pickupEnabled) {
      return;
    }
    if (type === 'TAKEAWAY' && !pricingConfig.pickupEnabled && pricingConfig.deliveryEnabled) {
      return;
    }
    setOrderTypeState(type);
    setBrowserCookie(ORDER_MODE_COOKIE, type);
  };

  const addItem = (newItem: Omit<CartItem, 'quantity'> & { quantity?: number }) => {
    const lineKey = newItem.id;
    const menuItemId = newItem.menuItemId || newItem.id.split('::')[0];
    void trackFunnelEvent('item_added', {
      branchSlug: branch?.slug || DEFAULT_BRANCH_SLUG,
      category: newItem.category || 'Menu',
      quantity: Math.max(1, newItem.quantity || 1),
      orderType,
    });
    setItems((prev) => {
      const existing = prev.find((i) => i.id === lineKey);
      const addQty = Math.max(1, newItem.quantity || 1);
      if (existing) {
        return prev.map((i) =>
          i.id === lineKey ? { ...i, quantity: i.quantity + addQty } : i
        );
      }
      return [
        ...prev,
        {
          ...newItem,
          id: lineKey,
          menuItemId,
          price: Math.round(newItem.price),
          quantity: addQty,
        },
      ];
    });
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  const updateQuantity = (id: string, value: number, isDirectSet: boolean = false) => {
    setItems((prev) => {
      return prev
        .map((i) => {
          if (i.id !== id) return i;
          const newQty = isDirectSet ? value : i.quantity + value;
          return { ...i, quantity: newQty };
        })
        .filter((i) => i.quantity > 0);
    });
  };

  const clearCart = () => {
    setItems([]);
    setAppliedCoupon(null);
  };

  const setBranch = (newBranch: BranchInfo) => {
    setBranchState(newBranch);
    if (newBranch.slug) {
      setBrowserCookie(BRANCH_SLUG_COOKIE, newBranch.slug);
    }
  };

  const itemCount = useMemo(() => items.reduce((acc, i) => acc + i.quantity, 0), [items]);
  const subtotal = useMemo(
    () => items.reduce((acc, i) => acc + Math.round(i.price) * i.quantity, 0),
    [items]
  );

  // Coupon discount calculation — trusts server-computed rules and scopes
  const rawDiscount = useMemo(() => {
    if (!appliedCoupon || subtotal === 0) return 0;
    if (appliedCoupon.discountType === 'free_item') {
      return 0;
    }
    if (appliedCoupon.discountType === 'percentage' && typeof appliedCoupon.percentage === 'number') {
      return Math.round(
        computeCouponDiscount({
          discountType: 'percentage',
          discountValue: appliedCoupon.percentage,
          maxDiscountAmount: appliedCoupon.maxDiscountAmount,
          subtotal,
        })
      );
    }
    if (appliedCoupon.discountType === 'bill_fixed') {
      const preDiscountBill = calculateOrderPricingBreakdown({
        subtotal,
        discountAmount: 0,
        discountScope: 'BILL',
        orderType: orderType === 'DELIVERY' ? 'DELIVERY' : 'TAKEAWAY',
        config: pricingConfig,
      }).total;
      return Math.round(
        computeCouponDiscount({
          discountType: 'bill_fixed',
          discountValue: appliedCoupon.discountValue ?? appliedCoupon.discount,
          subtotal,
          billTotal: preDiscountBill,
        })
      );
    }
    return Math.min(Math.round(appliedCoupon.discount), subtotal);
  }, [appliedCoupon, subtotal, orderType, pricingConfig]);

  // Re-validate applied coupon on the server whenever cart subtotal, order mode, or branch changes
  const activeCouponCode = appliedCoupon?.code;
  const activeCouponInstruction = appliedCoupon?.instruction;
  useEffect(() => {
    if (!isLoaded || !activeCouponCode || subtotal <= 0) return;
    let cancelled = false;

    const timer = setTimeout(async () => {
      try {
        const res = await validateCustomerCouponAction({
          code: activeCouponCode,
          subtotal,
          branchId: branch?.id,
          orderType: orderType === 'DELIVERY' ? 'DELIVERY' : 'TAKEAWAY',
          instruction: activeCouponInstruction,
        });
        if (cancelled) return;

        if (!res.valid) {
          setAppliedCoupon(null);
          return;
        }

        const nextDiscount = Math.round(res.discountAmount || 0);
        setAppliedCoupon((prev) => {
          if (!prev || prev.code !== activeCouponCode) return prev;
          if (
            prev.discount === nextDiscount &&
            (prev.discountValue ?? null) === (res.discountValue ?? null) &&
            prev.discountType === (res.discountType || 'fixed') &&
            prev.percentage === res.percentage &&
            (prev.maxDiscountAmount ?? null) === (res.maxDiscountAmount ?? null)
          ) {
            return prev;
          }
          return {
            ...prev,
            discount: nextDiscount,
            discountValue: res.discountValue,
            discountType: res.discountType || 'fixed',
            percentage: res.percentage,
            maxDiscountAmount: res.maxDiscountAmount ?? null,
          };
        });
      } catch {
        // Keep current coupon state on transient network failure
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isLoaded, activeCouponCode, activeCouponInstruction, subtotal, orderType, branch?.id]);

  const breakdown = useMemo(
    () =>
      calculateOrderPricingBreakdown({
        subtotal,
        discountAmount: rawDiscount,
        discountScope: appliedCoupon?.discountType === 'bill_fixed' ? 'BILL' : 'ITEM',
        orderType: orderType === 'DELIVERY' ? 'DELIVERY' : 'TAKEAWAY',
        config: pricingConfig,
      }),
    [subtotal, rawDiscount, appliedCoupon?.discountType, orderType, pricingConfig]
  );

  const applyCoupon = async (
    rawCode: string,
    instruction?: string
  ): Promise<{
    success: boolean;
    message: string;
    requiresInstruction?: boolean;
    prompt?: string;
  }> => {
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      return { success: false, message: 'Please enter a coupon code' };
    }

    try {
      const res = await validateCustomerCouponAction({
        code,
        subtotal,
        branchId: branch?.id,
        orderType: orderType === 'DELIVERY' ? 'DELIVERY' : 'TAKEAWAY',
        instruction,
      });

      if (!res.valid) {
        return { success: false, message: res.message };
      }

      setAppliedCoupon({
        code: res.code || code,
        title: res.title,
        discount: Math.round(res.discountAmount || 0),
        discountValue: res.discountValue,
        discountType: res.discountType || 'fixed',
        percentage: res.percentage,
        maxDiscountAmount: res.maxDiscountAmount ?? null,
        freeItemName: res.freeItemName,
        requiresInstruction: res.requiresInstruction,
        instructionPrompt: res.instructionPrompt,
        instruction: instruction || undefined,
      });

      return {
        success: true,
        message: res.message,
        requiresInstruction: res.requiresInstruction,
        prompt: res.instructionPrompt,
      };
    } catch {
      return { success: false, message: 'Failed to validate coupon' };
    }
  };

  const setCouponInstruction = (instruction: string) => {
    setAppliedCoupon((prev) => (prev ? { ...prev, instruction } : null));
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
  };

  const reorderItems = (
    newItems: {
      id: string;
      name: string;
      price: number;
      imageUrl?: string | null;
      quantity: number;
      description?: string;
      variantName?: string;
      addOns?: CartItemAddOn[];
    }[],
    newBranch?: BranchInfo | null,
    newOrderType?: OrderType
  ) => {
    if (newBranch) {
      setBranchState(newBranch);
    }
    if (newOrderType) {
      setOrderType(newOrderType);
    }
    setItems((prev) => {
      const updated = [...prev];
      for (const item of newItems) {
        const key = buildCartLineKey(
          item.id,
          item.variantName,
          item.addOns?.map((a) => a.id)
        );
        const existingIdx = updated.findIndex((i) => i.id === key);
        const addQty = Math.max(1, item.quantity || 1);
        if (existingIdx >= 0) {
          updated[existingIdx] = {
            ...updated[existingIdx],
            quantity: updated[existingIdx].quantity + addQty,
          };
        } else {
          updated.push({
            id: key,
            menuItemId: item.id,
            name: item.name,
            price: Math.round(item.price),
            variantName: item.variantName,
            addOns: item.addOns,
            imageUrl: item.imageUrl,
            description: item.description,
            quantity: addQty,
          });
        }
      }
      return updated;
    });
  };

  return (
    <CartContext.Provider
      value={{
        items,
        branch,
        orderType,
        tableNumber,
        appliedCoupon,
        pricingConfig,
        itemCount,
        subtotal: breakdown.subtotal,
        tax: breakdown.gstAmount,
        gstPercent: breakdown.gstPercent,
        packagingCharge: breakdown.packagingCharge,
        deliveryFee: breakdown.deliveryFee,
        amountForFreeDelivery: breakdown.amountForFreeDelivery,
        minOrderValue: pricingConfig.minOrderValue,
        meetsMinOrder: breakdown.meetsMinOrder,
        minOrderShortfall: breakdown.minOrderShortfall,
        discount: breakdown.discount,
        total: breakdown.total,
        addItem,
        removeItem,
        updateQuantity,
        clearCart,
        setBranch,
        setOrderType,
        setTableNumber,
        applyCoupon,
        setCouponInstruction,
        removeCoupon,
        reorderItems,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
