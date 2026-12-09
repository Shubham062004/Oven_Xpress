'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  ShoppingBag,
  MapPin,
  ChevronDown,
  User,
  Search,
  Heart,
} from 'lucide-react';
import { useCart } from '@/context/cart-context';
import { useWishlist } from '@/context/wishlist-context';
import { ThemeToggle } from '@/components/theme-toggle';
import { BranchSelectorModal } from './branch-selector-modal';
import type { PublicBranch } from '@/lib/customer/branch-service';

interface CustomerHeaderProps {
  branches: PublicBranch[];
  user?: {
    id: string;
    name: string;
    email: string;
    role?: string;
    avatarUrl?: string | null;
  } | null;
}

export function CustomerHeader({ branches, user }: CustomerHeaderProps) {
  const {
    branch,
    itemCount,
    orderType,
    setOrderType,
    pricingConfig,
  } = useCart();
  const { wishlistCount, sessionUser } = useWishlist();
  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false);
  const [clientFetchedBranches, setClientFetchedBranches] = useState<PublicBranch[]>([]);
  const effectiveUser = user !== undefined ? user : sessionUser;
  const effectiveBranches = branches.length > 0 ? branches : clientFetchedBranches;

  useEffect(() => {
    if (branches.length > 0) return;

    const controller = new AbortController();
    fetch('/api/storefront/branches', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (payload?.success && Array.isArray(payload.data) && payload.data.length > 0) {
          setClientFetchedBranches(payload.data);
        }
      })
      .catch(() => {
        // Non-fatal fallback; branch modal shows empty state if request fails
      });

    return () => controller.abort();
  }, [branches.length]);

  // If no branch selected yet, default to first active branch (Food Square LPU)
  const fallbackBranch = effectiveBranches[0]
    ? {
        id: effectiveBranches[0].id,
        slug: effectiveBranches[0].slug,
        name: effectiveBranches[0].name,
        address: effectiveBranches[0].address,
        city: effectiveBranches[0].city,
        phone: effectiveBranches[0].phone || undefined,
        deliveryEnabled: effectiveBranches[0].deliveryEnabled,
        pickupEnabled: effectiveBranches[0].pickupEnabled,
        deliveryFee: effectiveBranches[0].deliveryFee,
        freeDeliveryAbove: effectiveBranches[0].freeDeliveryAbove,
        minOrderValue: effectiveBranches[0].minOrderValue,
        serviceArea: effectiveBranches[0].serviceArea,
        estimatedPickupMinutes: effectiveBranches[0].estimatedPickupMinutes,
        estimatedDeliveryMinutes: effectiveBranches[0].estimatedDeliveryMinutes,
        openingTime: effectiveBranches[0].openingTime,
        closingTime: effectiveBranches[0].closingTime,
        isOpenNow: effectiveBranches[0].isOpenNow,
      }
    : null;
  const activeBranch = branch || fallbackBranch;

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-border/60 bg-background/95 backdrop-blur-md supports-[backdrop-filter]:bg-background/80 transition-all">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-2 sm:gap-4">
            {/* Left: Brand & Branch Picker */}
            <div className="flex items-center gap-3 sm:gap-5 min-w-0">
              <Link href="/" className="group flex items-center gap-2.5 shrink-0">
                <div className="relative size-9 sm:size-10 rounded-xl overflow-hidden shadow-md shadow-orange-500/20 group-hover:scale-105 transition-transform bg-white/90 dark:bg-zinc-900 border border-border/40 flex items-center justify-center">
                  <Image
                    src="/logo.png"
                    alt="Oven Xpress"
                    fill
                    sizes="40px"
                    className="object-contain p-0.5"
                    priority
                  />
                </div>
                <div className="hidden xs:block">
                  <span className="font-extrabold text-base sm:text-lg tracking-tight text-foreground flex items-center gap-1">
                    Oven<span className="text-primary font-black">Xpress</span>
                  </span>
                  <span className="block text-[10px] text-muted-foreground uppercase tracking-widest -mt-1 font-semibold">
                    Artisanal Kitchen
                  </span>
                </div>
              </Link>

              {/* Branch Selector Pill */}
              <button
                type="button"
                onClick={() => setIsBranchModalOpen(true)}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-muted/60 hover:bg-muted text-xs font-medium border border-border/60 transition-colors max-w-[110px] xs:max-w-[170px] sm:max-w-xs truncate"
              >
                <MapPin className="size-3.5 text-primary shrink-0" />
                <span className="truncate text-foreground">
                  {activeBranch ? activeBranch.name : 'Select Branch'}
                </span>
                <ChevronDown className="size-3 text-muted-foreground shrink-0" />
              </button>
            </div>

            {/* Center: Order Mode Toggle (Desktop & Tablet) */}
            <div
              className="hidden md:flex items-center bg-muted/70 p-1 rounded-full border border-border/60 text-xs font-bold"
              role="group"
              aria-label="Order fulfillment mode"
            >
              <button
                type="button"
                disabled={!pricingConfig.pickupEnabled}
                onClick={() => setOrderType('TAKEAWAY')}
                aria-pressed={orderType !== 'DELIVERY'}
                title={
                  pricingConfig.pickupEnabled
                    ? `Counter Pickup • Ready in ~${activeBranch?.estimatedPickupMinutes ?? 15} mins`
                    : 'Pickup unavailable at this branch'
                }
                className={`px-3.5 py-1.5 rounded-full transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  orderType !== 'DELIVERY'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Pickup (~{activeBranch?.estimatedPickupMinutes ?? 15}m)
              </button>
              <button
                type="button"
                disabled={!pricingConfig.deliveryEnabled}
                onClick={() => setOrderType('DELIVERY')}
                aria-pressed={orderType === 'DELIVERY'}
                title={
                  pricingConfig.deliveryEnabled
                    ? `Campus Delivery • ~${activeBranch?.estimatedDeliveryMinutes ?? 30} mins`
                    : 'Delivery unavailable at this branch'
                }
                className={`px-3.5 py-1.5 rounded-full transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  orderType === 'DELIVERY'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {pricingConfig.deliveryEnabled
                  ? `Delivery (~${activeBranch?.estimatedDeliveryMinutes ?? 30}m)`
                  : 'Delivery Off'}
              </button>
            </div>

            {/* Right: Actions */}
            <div className="flex items-center gap-2 sm:gap-3">
              {/* Menu link */}
              {activeBranch && (
                <Link
                  href={`/b/${activeBranch.slug}/menu`}
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-muted/80 text-foreground transition-colors"
                >
                  <Search className="size-3.5 text-muted-foreground" />
                  <span>Browse Menu</span>
                </Link>
              )}

              <ThemeToggle />

              {/* Wishlist Button */}
              <Link
                href="/account/wishlist"
                className="relative flex items-center justify-center size-9 sm:size-10 rounded-xl bg-card hover:bg-muted/80 text-muted-foreground hover:text-amber-500 border border-border/70 hover:border-amber-500/30 transition-all shadow-xs"
                aria-label="View Wishlist"
              >
                <Heart className="size-4 sm:size-5" />
                {wishlistCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 size-5 rounded-full bg-amber-500 text-white font-bold text-[10px] flex items-center justify-center shadow-xs animate-in zoom-in-75">
                    {wishlistCount}
                  </span>
                )}
              </Link>

              {/* Cart Button */}
              <Link
                href="/cart"
                className="relative flex items-center justify-center size-9 sm:size-10 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 transition-all"
                aria-label="View Shopping Cart"
              >
                <ShoppingBag className="size-4 sm:size-5" />
                {itemCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 size-5 rounded-full bg-primary text-primary-foreground font-bold text-[10px] flex items-center justify-center shadow-xs animate-in zoom-in-75">
                    {itemCount}
                  </span>
                )}
              </Link>

              {/* User Account / Login */}
              {effectiveUser ? (
                <Link
                  href="/account"
                  className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border border-border/80 hover:bg-muted/60 transition-colors"
                >
                  {effectiveUser.avatarUrl ? (
                    <div className="relative size-6 sm:size-7 rounded-full overflow-hidden border border-border/80 shrink-0">
                      <Image
                        src={effectiveUser.avatarUrl}
                        alt={effectiveUser.name}
                        fill
                        sizes="28px"
                        className="object-cover"
                      />
                    </div>
                  ) : (
                    <div className="size-6 sm:size-7 rounded-full bg-gradient-to-br from-primary to-orange-500 text-white flex items-center justify-center text-xs font-bold shrink-0">
                      {effectiveUser.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <span className="hidden md:inline text-xs font-semibold max-w-[90px] truncate">
                    {effectiveUser.name}
                  </span>
                </Link>
              ) : (
                <Link
                  href="/login"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 shadow-xs transition-opacity"
                >
                  <User className="size-3.5" />
                  <span>Sign In</span>
                </Link>
              )}
            </div>
          </div>

          {/* Mobile Compact Order Mode Strip */}
          <div className="md:hidden border-t border-border/40 py-1.5 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-muted-foreground font-medium truncate">
              {orderType === 'DELIVERY' && pricingConfig.deliveryEnabled
                ? `Campus Delivery • ~${activeBranch?.estimatedDeliveryMinutes ?? 30}m`
                : `Counter Pickup • Ready in ~${activeBranch?.estimatedPickupMinutes ?? 15}m`}
            </span>
            <div
              className="flex items-center bg-muted/70 p-0.5 rounded-full border border-border/60 font-bold shrink-0"
              role="group"
              aria-label="Mobile order mode"
            >
              <button
                type="button"
                disabled={!pricingConfig.pickupEnabled}
                onClick={() => setOrderType('TAKEAWAY')}
                aria-pressed={orderType !== 'DELIVERY'}
                className={`px-2.5 py-1 rounded-full transition-all cursor-pointer disabled:opacity-40 ${
                  orderType !== 'DELIVERY'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground'
                }`}
              >
                Pickup
              </button>
              <button
                type="button"
                disabled={!pricingConfig.deliveryEnabled}
                onClick={() => setOrderType('DELIVERY')}
                aria-pressed={orderType === 'DELIVERY'}
                className={`px-2.5 py-1 rounded-full transition-all cursor-pointer disabled:opacity-40 ${
                  orderType === 'DELIVERY'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground'
                }`}
              >
                Delivery
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Branch selector drawer/modal */}
      <BranchSelectorModal
        branches={effectiveBranches}
        isOpen={isBranchModalOpen}
        onClose={() => setIsBranchModalOpen(false)}
      />
    </>
  );
}
