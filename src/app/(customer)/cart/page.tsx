'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  ShoppingBag,
  Trash2,
  Plus,
  Minus,
  ArrowRight,
  Tag,
  Check,
  MapPin,
  Sparkles,
  Bike,
  PackageCheck,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useCart } from '@/context/cart-context';
import { isItemVeg } from '@/lib/customer/menu-utils';
import { formatCurrency } from '@/lib/utils/currency';

export default function CartPage() {
  const {
    items,
    branch,
    orderType,
    setOrderType,
    appliedCoupon,
    pricingConfig,
    itemCount,
    subtotal,
    tax,
    gstPercent,
    packagingCharge,
    deliveryFee,
    amountForFreeDelivery,
    meetsMinOrder,
    minOrderShortfall,
    discount,
    total,
    updateQuantity,
    removeItem,
    clearCart,
    applyCoupon,
    setCouponInstruction,
    removeCoupon,
  } = useCart();

  const router = useRouter();
  const [couponInput, setCouponInput] = useState('');
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [couponMessage, setCouponMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [groupCartEnabled, setGroupCartEnabled] = useState(false);
  const [creatingGroupCart, setCreatingGroupCart] = useState(false);

  useEffect(() => {
    const slug = branch?.slug || 'fs-lpu';
    fetch(`/api/storefront/config?branchSlug=${encodeURIComponent(slug)}`)
      .then((r) => r.json())
      .then((res) => {
        if (res?.success && res?.data?.features?.groupCartEnabled) {
          setGroupCartEnabled(true);
        }
      })
      .catch(() => {});
  }, [branch?.slug]);

  const handleStartGroupCart = async () => {
    if (!branch?.id || items.length === 0) return;
    const hostNameInput = window.prompt('Enter your name for the group cart:', 'Host') || '';
    if (!hostNameInput.trim()) return;
    setCreatingGroupCart(true);
    try {
      const res = await fetch('/api/group-cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: branch.id,
          hostName: hostNameInput.trim(),
          title: `${hostNameInput.trim()}'s ${branch.name} Group Order`,
          orderType,
          initialItems: items.map((i) => ({
            menuItemId: i.menuItemId || i.id.split('::')[0],
            quantity: i.quantity,
            variantName: i.variantName,
            addOnIds: (i.addOns || []).map((a) => a.id),
          })),
        }),
      });
      const data = await res.json();
      if (data?.success && data.code) {
        if (data.hostToken) localStorage.setItem(`ox_gc_host_${data.code}`, data.hostToken);
        if (data.participantToken) localStorage.setItem(`ox_gc_part_${data.code}`, data.participantToken);
        localStorage.setItem('ox_gc_display_name', hostNameInput.trim());
        router.push(`/g/${data.code}`);
      } else {
        toast.error(data?.error || 'Could not start group cart link.');
      }
    } catch {
      toast.error('Network error while creating group cart link.');
    } finally {
      setCreatingGroupCart(false);
    }
  };

  const handleApplyCoupon = async (codeToApply?: string) => {
    const code = codeToApply || couponInput;
    if (!code.trim()) return;
    setIsApplyingCoupon(true);
    setCouponMessage(null);
    try {
      const result = await applyCoupon(code);
      if (result.success) {
        setCouponMessage({ type: 'success', text: result.message });
        setCouponInput('');
      } else {
        setCouponMessage({ type: 'error', text: result.message });
      }
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  const freeDeliveryThreshold = pricingConfig.freeDeliveryAbove || 499;

  if (items.length === 0) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center space-y-5">
        <div className="size-20 mx-auto rounded-3xl bg-muted/60 flex items-center justify-center text-muted-foreground">
          <ShoppingBag className="size-10 stroke-[1.5]" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-black text-foreground">Your Cart is Empty</h1>
          <p className="text-xs text-muted-foreground">
            Looks like you haven&apos;t added any delicious pizzas or oven bakes yet.
          </p>
        </div>
        <Link
          href={branch ? `/b/${branch.slug}/menu` : '/'}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-primary text-primary-foreground font-bold text-xs shadow-md shadow-primary/20 hover:opacity-90 transition-opacity"
        >
          <span>Explore Menu</span>
          <ArrowRight className="size-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12 space-y-6">
      {/* Title */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground">
            Shopping Cart
          </h1>
          <p className="text-xs text-muted-foreground">
            {itemCount} {itemCount === 1 ? 'item' : 'items'} in your order
          </p>
        </div>

        <button
          type="button"
          onClick={clearCart}
          className="text-xs font-semibold text-muted-foreground hover:text-destructive transition-colors cursor-pointer px-2 py-1 rounded-md hover:bg-muted/60"
        >
          Clear Cart
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Items & Order Mode */}
        <div className="lg:col-span-7 space-y-5">
          {/* Active Branch and Mode */}
          <div className="bg-card rounded-2xl border border-border/70 p-4 space-y-4 shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-border/50 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="size-4 text-primary shrink-0" />
                <span className="font-semibold text-foreground truncate">
                  Ordering from: {branch?.name || 'Selected Kitchen'}
                </span>
              </div>
              <Link
                href="/"
                className="text-primary font-bold hover:underline shrink-0 pl-2"
              >
                Change
              </Link>
            </div>

            {/* Order Mode Toggle: Pickup vs Delivery */}
            <div className="grid grid-cols-2 gap-2 bg-muted/60 p-1.5 rounded-2xl text-xs font-bold border border-border/70">
              <button
                type="button"
                disabled={!pricingConfig.pickupEnabled}
                onClick={() => setOrderType('TAKEAWAY')}
                className={`py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  orderType !== 'DELIVERY'
                    ? 'bg-background text-primary shadow-sm font-black border border-primary/25 ring-1 ring-primary/15'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <PackageCheck className={`size-4 shrink-0 ${orderType !== 'DELIVERY' ? 'text-primary' : 'text-muted-foreground'}`} />
                <span>Pickup (~{branch?.estimatedPickupMinutes ?? 15}m)</span>
              </button>
              <button
                type="button"
                disabled={!pricingConfig.deliveryEnabled}
                onClick={() => setOrderType('DELIVERY')}
                className={`py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  orderType === 'DELIVERY'
                    ? 'bg-background text-primary shadow-sm font-black border border-primary/25 ring-1 ring-primary/15'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Bike className={`size-4 shrink-0 ${orderType === 'DELIVERY' ? 'text-primary' : 'text-muted-foreground'}`} />
                <span>
                  {pricingConfig.deliveryEnabled
                    ? `Delivery (~${branch?.estimatedDeliveryMinutes ?? 30}m)`
                    : 'Delivery Off'}
                </span>
              </button>
            </div>

            {orderType !== 'DELIVERY' ? (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 space-y-0.5">
                <p className="font-bold">
                  Ready in ~{branch?.estimatedPickupMinutes ?? 15} mins — Counter Pickup
                </p>
                <p className="text-[11px] opacity-90">
                  Show your order number at the {branch?.name || 'Food Square'} express counter when status updates to Ready.
                </p>
              </div>
            ) : (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-300 space-y-0.5">
                <p className="font-bold">
                  Hostel &amp; Block Delivery (~{branch?.estimatedDeliveryMinutes ?? 30} mins)
                </p>
                <p className="text-[11px] opacity-90">
                  Fee: {formatCurrency(pricingConfig.deliveryFee)} (FREE above {formatCurrency(freeDeliveryThreshold)}) • Min order: {formatCurrency(pricingConfig.minOrderValue)}
                  {branch?.serviceArea ? ` • Area: ${branch.serviceArea}` : ''}
                </p>
              </div>
            )}
          </div>

          {/* Cart Items List */}
          <div className="space-y-3">
            {items.map((item) => {
              const isVeg = isItemVeg({ name: item.name, description: item.description });

              return (
                <div
                  key={item.id}
                  className="p-3.5 sm:p-4 rounded-2xl bg-card border border-border/70 hover:border-border transition-all shadow-xs space-y-3"
                >
                  <div className="flex items-start gap-3">
                    {/* Thumbnail with Veg/Non-Veg indicator */}
                    <div className="relative size-16 sm:size-18 rounded-xl overflow-hidden bg-muted shrink-0 border border-border/60">
                      {item.imageUrl ? (
                        <Image
                          src={item.imageUrl}
                          alt={item.name}
                          fill
                          sizes="72px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="size-full flex items-center justify-center text-muted-foreground text-[10px]">
                          No image
                        </div>
                      )}

                      {/* Veg / Non-Veg badge on image corner */}
                      <div className="absolute top-1.5 left-1.5 bg-background/90 backdrop-blur-xs p-0.5 rounded-sm shadow-xs">
                        <div
                          className={`size-2.5 rounded-xs border-2 flex items-center justify-center ${
                            isVeg ? 'border-emerald-600' : 'border-rose-600'
                          }`}
                        >
                          <div
                            className={`size-1 rounded-full ${
                              isVeg ? 'bg-emerald-600' : 'bg-rose-600'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Title & Info */}
                    <div className="flex-1 min-w-0 pr-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm sm:text-base text-foreground leading-snug line-clamp-2">
                            {item.name}
                          </h3>
                          {item.category && (
                            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mt-0.5">
                              {item.category}
                            </span>
                          )}
                        </div>

                        {/* Delete item button */}
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          className="size-7 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 flex items-center justify-center transition-colors shrink-0 -mr-1 -mt-0.5 cursor-pointer"
                          aria-label={`Remove ${item.name}`}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-border/40">
                        {/* Unit price */}
                        <div className="text-xs text-muted-foreground font-medium">
                          <span>{formatCurrency(item.price)} each</span>
                          {item.variantName && (
                            <span className="ml-1.5 text-[11px] text-foreground/80">
                              • {item.variantName}
                            </span>
                          )}
                          {item.addOns && item.addOns.length > 0 && (
                            <div className="text-[10px] text-muted-foreground mt-0.5">
                              + {item.addOns.map((a) => a.name).join(', ')}
                            </div>
                          )}
                        </div>

                        {/* Stepper + Item Total Price */}
                        <div className="flex items-center gap-3">
                          {/* Stepper */}
                          <div className="flex items-center bg-muted/80 rounded-xl p-0.5 border border-border/60">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.id, -1)}
                              className="size-6 rounded-lg hover:bg-background flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="size-3" />
                            </button>
                            <span className="w-6 text-center text-xs font-bold text-foreground">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.id, 1)}
                              className="size-6 rounded-lg hover:bg-background flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                              aria-label="Increase quantity"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>

                          {/* Line Total */}
                          <span className="font-black text-sm text-foreground min-w-16 text-right">
                            {formatCurrency(item.price * item.quantity)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add more items prompt */}
          <Link
            href={branch ? `/b/${branch.slug}/menu` : '/'}
            className="flex items-center justify-center gap-2 p-3.5 rounded-2xl border border-dashed border-border/80 hover:border-primary/60 hover:bg-primary/5 text-xs font-bold text-primary transition-all group cursor-pointer shadow-xs"
          >
            <Plus className="size-4 group-hover:scale-110 transition-transform" />
            <span>Add more items from menu</span>
          </Link>
        </div>

        {/* Right Column: Coupon & Bill Summary */}
        <div className="lg:col-span-5 space-y-5">
          {/* Free Delivery Bar — Tuscan Honeycomb Accent */}
          {orderType === 'DELIVERY' && (
            <div className="bg-linear-to-r from-amber-500/10 via-amber-500/5 to-amber-500/10 border border-amber-500/25 rounded-2xl p-4 text-xs shadow-xs space-y-2.5">
              {amountForFreeDelivery > 0 ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground flex items-center gap-1.5">
                      <Bike className="size-4 text-amber-500 shrink-0" />
                      <span>
                        Add <strong className="text-amber-600 dark:text-amber-400">{formatCurrency(amountForFreeDelivery)}</strong> more for FREE Delivery!
                      </span>
                    </span>
                    <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
                      {formatCurrency(freeDeliveryThreshold)} Goal
                    </span>
                  </div>
                  <div className="w-full bg-amber-500/15 h-2 rounded-full overflow-hidden p-0.5">
                    <div
                      className="bg-linear-to-r from-amber-500 to-amber-400 h-full rounded-full transition-all duration-500 ease-out shadow-xs shadow-amber-500/30"
                      style={{ width: `${Math.min(100, (subtotal / freeDeliveryThreshold) * 100)}%` }}
                    />
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold">
                  <div className="size-6 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0">
                    <Check className="size-3.5" />
                  </div>
                  <span>Congratulations! You unlocked FREE Delivery on this order!</span>
                </div>
              )}
            </div>
          )}

          {/* Promo Code Section */}
          <div className="bg-card rounded-2xl border border-border/70 p-4 space-y-3 shadow-xs">
            <h3 className="font-bold text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Tag className="size-3.5 text-primary" />
              <span>Offers & Coupons</span>
            </h3>

            {appliedCoupon ? (
              <div className="space-y-3 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-lg bg-emerald-500/20 flex items-center justify-center shrink-0">
                      <Sparkles className="size-4 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div>
                      <span className="font-black text-xs tracking-wider uppercase block">
                        {appliedCoupon.code}
                      </span>
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                        {appliedCoupon.freeItemName
                          ? `Free Gift: ${appliedCoupon.freeItemName}`
                          : appliedCoupon.discountType === 'percentage'
                          ? `${appliedCoupon.percentage ?? appliedCoupon.discount}% discount applied`
                          : appliedCoupon.discountType === 'bill_fixed'
                          ? `${formatCurrency(discount)} full-bill discount applied`
                          : `${formatCurrency(discount)} discount applied`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={removeCoupon}
                    className="text-xs font-bold text-destructive hover:underline cursor-pointer px-2 py-1"
                  >
                    Remove
                  </button>
                </div>

                {/* Birthday Cake Name Instruction Input */}
                {(appliedCoupon.requiresInstruction || appliedCoupon.code === 'BIRTHDAY') && (
                  <div className="pt-2 border-t border-emerald-500/20 space-y-1.5">
                    <label className="block text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                      🎂 {appliedCoupon.instructionPrompt || 'Name / Message to write on Birthday Cake'}:
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Happy Birthday Rahul!"
                      value={appliedCoupon.instruction || ''}
                      onChange={(e) => setCouponInstruction(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-background border border-emerald-500/40 rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Enter coupon code"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      className="w-full pl-8 pr-3 py-2.5 text-xs bg-muted/40 border border-border/80 rounded-xl uppercase tracking-wider font-bold focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isApplyingCoupon}
                    onClick={() => handleApplyCoupon()}
                    className="px-4 py-2.5 rounded-xl bg-linear-to-r from-[#E15227] to-[#EE7832] hover:from-[#EB5C30] hover:to-[#F58642] text-white font-bold text-xs shadow-md shadow-[#E15227]/25 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isApplyingCoupon ? 'Checking...' : 'Apply'}
                  </button>
                </div>

                {couponMessage && (
                  <p
                    className={`text-xs font-semibold ${
                      couponMessage.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-destructive'
                    }`}
                  >
                    {couponMessage.text}
                  </p>
                )}

                {/* Quick select coupons */}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleApplyCoupon('FIRST50')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-amber-500/40 hover:border-amber-500 bg-amber-500/8 hover:bg-amber-500/15 text-xs font-bold text-amber-600 dark:text-amber-400 transition-all cursor-pointer"
                  >
                    <span className="font-extrabold uppercase tracking-wider">FIRST50</span>
                    <span className="text-[10px] opacity-80">(₹50 OFF • 1st Order &gt; ₹150)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyCoupon('BIRTHDAY')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-pink-500/40 hover:border-pink-500 bg-pink-500/8 hover:bg-pink-500/15 text-xs font-bold text-pink-600 dark:text-pink-400 transition-all cursor-pointer"
                  >
                    <span className="font-extrabold uppercase tracking-wider">🎂 BIRTHDAY</span>
                    <span className="text-[10px] opacity-80">(FREE Cake &gt; ₹1500)</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bill Summary */}
          <div className="bg-card rounded-2xl border border-border/70 p-4 sm:p-5 space-y-4 shadow-xs">
            <h3 className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
              Bill Summary
            </h3>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Item Subtotal ({itemCount} {itemCount === 1 ? 'item' : 'items'})</span>
                <span className="font-semibold text-foreground">{formatCurrency(subtotal)}</span>
              </div>

              {discount > 0 && (
                <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 font-bold">
                  <span>
                    Coupon Discount ({appliedCoupon?.code}
                    {appliedCoupon?.discountType === 'bill_fixed' ? ' · Full Bill' : ''})
                  </span>
                  <span>-{formatCurrency(discount)}</span>
                </div>
              )}

              <div className="flex items-center justify-between text-muted-foreground">
                <span>Packaging Charge</span>
                <span className="font-semibold text-foreground">
                  {packagingCharge === 0 ? 'FREE' : formatCurrency(packagingCharge)}
                </span>
              </div>

              <div className="flex items-center justify-between text-muted-foreground">
                <span>GST ({gstPercent}%)</span>
                <span className="font-semibold text-foreground">{formatCurrency(tax)}</span>
              </div>

              {orderType === 'DELIVERY' && (
                <div className="flex items-center justify-between text-muted-foreground pt-1 border-t border-dashed border-border/60">
                  <span>Delivery Charge</span>
                  <span className="font-semibold text-foreground">
                    {deliveryFee === 0 ? (
                      <span className="text-emerald-600 font-bold">FREE</span>
                    ) : (
                      formatCurrency(deliveryFee)
                    )}
                  </span>
                </div>
              )}
            </div>

            {orderType === 'DELIVERY' && !meetsMinOrder && (
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                Add {formatCurrency(minOrderShortfall)} more to meet the {formatCurrency(pricingConfig.minOrderValue)} minimum for Delivery, or switch to Pickup.
              </div>
            )}

            <div className="pt-3 border-t border-border/60 flex items-center justify-between">
              <div>
                <span className="block font-black text-base text-foreground">Grand Total</span>
                <span className="text-[10px] text-muted-foreground">Includes packaging &amp; GST</span>
              </div>
              <span className="text-2xl font-black text-foreground">
                {formatCurrency(total)}
              </span>
            </div>

            {/* Checkout Button */}
            <Link
              href="/checkout"
              className="w-full py-3.5 rounded-xl bg-linear-to-r from-[#E15227] via-[#EA632B] to-[#F17E34] hover:from-[#EB5C30] hover:to-[#F58642] text-white font-black text-sm shadow-xl shadow-[#E15227]/30 hover:shadow-2xl hover:shadow-[#E15227]/40 flex items-center justify-center gap-2 transition-all active:scale-98 cursor-pointer"
            >
              <span>Proceed to Checkout</span>
              <ArrowRight className="size-4" />
            </Link>

            {groupCartEnabled && (
              <button
                type="button"
                disabled={creatingGroupCart}
                onClick={() => void handleStartGroupCart()}
                className="w-full py-2.5 rounded-xl border border-primary/40 bg-primary/5 hover:bg-primary/10 text-primary font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Users className="size-4" />
                <span>{creatingGroupCart ? 'Creating Link...' : 'Start Group Cart Link (Split w/ Friends)'}</span>
              </button>
            )}

            <p className="text-center text-[10px] text-muted-foreground flex items-center justify-center gap-1 pt-1">
              <ShieldCheck className="size-3 text-emerald-500" />
              <span>Safe & Secure Checkout Guaranteed</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
