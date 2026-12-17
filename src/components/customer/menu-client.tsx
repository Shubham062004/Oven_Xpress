'use client';

import React, { Suspense, useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Search,
  MapPin,
  Clock,
  Phone,
  Flame,
  Check,
  ChevronDown,
  X,
  UtensilsCrossed,
  ArrowUpDown,
  Info,
} from 'lucide-react';
import { useCart } from '@/context/cart-context';
import { formatCurrency } from '@/lib/utils/currency';
import {
  formatIndianPhone,
  formatTime12Hour,
  toTelHref,
} from '@/lib/customer/branch-utils';
import { ItemCard } from './item-card';
import { DietarySymbol } from './dietary-symbol';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import {
  extractAvailableAllergens,
  isItemVeg,
  matchesAllergenExclusions,
  type BranchMenuData,
  type PublicMenuItem,
} from '@/lib/customer/menu-utils';
import type { BranchLiveEtaInfo } from '@/lib/customer/capacity-utils';
import { trackFunnelEvent } from '@/lib/analytics/events';
import { evaluateItemScheduleAndHappyHour } from '@/lib/menu/schedule-core';

interface MenuClientProps {
  data: BranchMenuData;
  initialCategorySlug?: string;
}

function MenuCategoryUrlSync({
  onCategorySlug,
}: {
  onCategorySlug: (slug: string | undefined) => void;
}) {
  const searchParams = useSearchParams();
  const category = searchParams.get('category') ?? undefined;

  useEffect(() => {
    onCategorySlug(category);
  }, [category, onCategorySlug]);

  return null;
}

export type DietaryFilter = 'ALL' | 'VEG' | 'EGG' | 'NON_VEG';
export type MenuSortOption = 'popular' | 'price_asc' | 'price_desc' | 'prep_asc';

function toCategorySlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function getEffectiveItemPrice(item: PublicMenuItem): number {
  if (item.variants && item.variants.length > 0) {
    return Math.min(...item.variants.map((v) => v.price));
  }
  return item.price;
}

function sortMenuItems(items: PublicMenuItem[], sortBy: MenuSortOption): PublicMenuItem[] {
  const list = [...items];
  switch (sortBy) {
    case 'price_asc':
      return list.sort((a, b) => getEffectiveItemPrice(a) - getEffectiveItemPrice(b));
    case 'price_desc':
      return list.sort((a, b) => getEffectiveItemPrice(b) - getEffectiveItemPrice(a));
    case 'prep_asc':
      return list.sort((a, b) => a.prepTimeMinutes - b.prepTimeMinutes);
    case 'popular':
    default:
      return list.sort((a, b) => {
        if (a.isBestseller !== b.isBestseller) return a.isBestseller ? -1 : 1;
        return 0;
      });
  }
}

function matchesDietaryFilter(item: PublicMenuItem, filter: DietaryFilter): boolean {
  const veg = isItemVeg(item);
  if (filter === 'ALL') return true;
  if (filter === 'VEG') return veg && !item.isEgg;
  if (filter === 'EGG') return Boolean(item.isEgg);
  return !veg && !item.isEgg;
}

export function MenuClient({ data, initialCategorySlug }: MenuClientProps) {
  const { branch: selectedBranch, setBranch, orderType, setOrderType, pricingConfig } = useCart();

  const resolvedInitialCategoryId = (() => {
    if (!initialCategorySlug) return 'all';
    const target = toCategorySlug(initialCategorySlug);
    const match = data.categories.find((c) => {
      const s = toCategorySlug(c.name);
      return s === target || s.startsWith(target) || target.includes(s);
    });
    return match ? match.id : 'all';
  })();

  const [activeCategory, setActiveCategory] = useState<string>(resolvedInitialCategoryId);
  const [urlCategorySlug, setUrlCategorySlug] = useState<string | undefined>(initialCategorySlug);
  const [scrollActiveCategory, setScrollActiveCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dietaryFilter, setDietaryFilter] = useState<DietaryFilter>('ALL');
  const [excludedAllergens, setExcludedAllergens] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<MenuSortOption>('popular');
  const [liveEta, setLiveEta] = useState<BranchLiveEtaInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/storefront/slots?branchSlug=${encodeURIComponent(data.branch.slug)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!cancelled && payload?.success && payload?.data?.eta) {
          setLiveEta(payload.data.eta as BranchLiveEtaInfo);
        }
      })
      .catch(() => {
        // Keep cached baseline ETA when offline or transient failure
      });
    return () => {
      cancelled = true;
    };
  }, [data.branch.slug]);

  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Re-sync deep-linked ?category= filter & scroll cleanly into catalog view
  const effectiveCategorySlug = urlCategorySlug ?? initialCategorySlug;
  useEffect(() => {
    if (!effectiveCategorySlug) return;
    const target = toCategorySlug(effectiveCategorySlug);
    const match = data.categories.find((c) => {
      const s = toCategorySlug(c.name);
      return s === target || s.startsWith(target) || target.includes(s);
    });
    if (!match) return;

    const timer = setTimeout(() => {
      setActiveCategory(match.id);
      const el = document.getElementById('menu-catalog');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 0);

    return () => clearTimeout(timer);
  }, [effectiveCategorySlug, data.categories]);

  // Sync active branch into cart context and record consent-gated menu view
  useEffect(() => {
    void trackFunnelEvent('menu_viewed', {
      branchSlug: data.branch.slug,
      branchName: data.branch.name,
      categoryCount: data.categories.length,
    });
    if (selectedBranch?.id !== data.branch.id) {
      setBranch({
        id: data.branch.id,
        slug: data.branch.slug,
        name: data.branch.name,
        address: data.branch.address,
        city: data.branch.city,
        phone: data.branch.phone || undefined,
        deliveryEnabled: data.branch.deliveryEnabled,
        pickupEnabled: data.branch.pickupEnabled,
        deliveryFee: data.branch.deliveryFee,
        freeDeliveryAbove: data.branch.freeDeliveryAbove,
        minOrderValue: data.branch.minOrderValue,
        serviceArea: data.branch.serviceArea,
        estimatedPickupMinutes: data.branch.estimatedPickupMinutes,
        estimatedDeliveryMinutes: data.branch.estimatedDeliveryMinutes,
        openingTime: data.branch.openingTime,
        closingTime: data.branch.closingTime,
        isOpenNow: data.branch.isOpenNow,
      });
    }
  }, [data.branch, data.categories.length, selectedBranch?.id, setBranch]);

  // Live IST Day-part schedules & Happy Hour evaluation on top of cached branch catalog
  const evaluatedCategories = useMemo(() => {
    const schedules = data.schedules ?? [];
    const happyHourRules = data.happyHourRules ?? [];
    const daypartEnabled = Boolean(data.daypartMenusEnabled);
    const happyHourEnabled = Boolean(data.happyHourEnabled);

    if (!daypartEnabled && !happyHourEnabled) {
      return data.categories;
    }

    const now = new Date();
    return data.categories.map((cat) => ({
      ...cat,
      items: cat.items.map((item) => {
        const evalRes = evaluateItemScheduleAndHappyHour({
          item: {
            id: item.id,
            name: item.name,
            categoryId: item.categoryId,
            price: item.price,
          },
          schedules,
          happyHourRules,
          daypartEnabled,
          happyHourEnabled,
          now,
        });

        const hhRatio =
          evalRes.basePrice > 0 && evalRes.happyHourDiscountPerUnit > 0
            ? evalRes.happyHourPrice / evalRes.basePrice
            : 1;

        const adjustedVariants =
          hhRatio < 1
            ? item.variants.map((v) => ({
                ...v,
                price: Math.max(0, Math.round(v.price * hhRatio)),
              }))
            : item.variants;

        return {
          ...item,
          price: evalRes.happyHourPrice,
          originalPrice:
            evalRes.happyHourDiscountPerUnit > 0 ? evalRes.basePrice : item.originalPrice,
          variants: adjustedVariants,
          happyHourBadge: evalRes.happyHourBadgeText ?? undefined,
          daypartBadge: evalRes.daypartBadgeLabel ?? undefined,
          daypartUnavailableReason: evalRes.daypartUnavailableReason ?? undefined,
        };
      }),
    }));
  }, [
    data.categories,
    data.schedules,
    data.happyHourRules,
    data.daypartMenusEnabled,
    data.happyHourEnabled,
  ]);

  const activeHappyHourBadges = useMemo(() => {
    const badges = new Set<string>();
    for (const cat of evaluatedCategories) {
      for (const item of cat.items) {
        if (item.happyHourBadge) badges.add(item.happyHourBadge);
      }
    }
    return Array.from(badges);
  }, [evaluatedCategories]);

  // Flatten items for filtering
  const allItems = useMemo(
    () => evaluatedCategories.flatMap((cat) => cat.items),
    [evaluatedCategories]
  );

  const vegCount = useMemo(
    () => allItems.filter((i) => isItemVeg(i) && !i.isEgg).length,
    [allItems]
  );
  const eggCount = useMemo(
    () => allItems.filter((i) => Boolean(i.isEgg)).length,
    [allItems]
  );
  const nonVegCount = useMemo(
    () => allItems.filter((i) => !isItemVeg(i)).length,
    [allItems]
  );

  // Available canonical allergen tags across menu items
  const availableAllergens = useMemo(
    () => extractAvailableAllergens(allItems),
    [allItems]
  );

  const toggleExcludedAllergen = (allergen: string) => {
    setExcludedAllergens((prev) =>
      prev.includes(allergen)
        ? prev.filter((a) => a !== allergen)
        : [...prev, allergen]
    );
  };

  const filteredItems = useMemo(() => {
    const matched = allItems.filter((item) => {
      const matchesCategory =
        activeCategory === 'all' || item.categoryId === activeCategory;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q));

      return (
        matchesCategory &&
        matchesSearch &&
        matchesDietaryFilter(item, dietaryFilter) &&
        matchesAllergenExclusions(item, excludedAllergens)
      );
    });
    return sortMenuItems(matched, sortBy);
  }, [allItems, activeCategory, searchQuery, dietaryFilter, excludedAllergens, sortBy]);

  // Calculate dynamic counts per category matching the active dietary & allergen filters
  const getCategoryCount = (categoryId: string) => {
    const items =
      categoryId === 'all'
        ? allItems
        : evaluatedCategories.find((c) => c.id === categoryId)?.items || [];
    return items.filter(
      (item) =>
        matchesDietaryFilter(item, dietaryFilter) &&
        matchesAllergenExclusions(item, excludedAllergens)
    ).length;
  };

  // Grouped by Category with dietary & allergen filtering & sorting applied per section
  const categoriesWithFilteredItems = useMemo(() => {
    return evaluatedCategories
      .map((category) => ({
        ...category,
        items: sortMenuItems(
          category.items.filter(
            (item) =>
              matchesDietaryFilter(item, dietaryFilter) &&
              matchesAllergenExclusions(item, excludedAllergens)
          ),
          sortBy
        ),
      }))
      .filter((category) => category.items.length > 0);
  }, [evaluatedCategories, dietaryFilter, excludedAllergens, sortBy]);

  const showGroupedView = activeCategory === 'all' && !searchQuery.trim();

  // Scroll-tracking IntersectionObserver to highlight active section in sticky category tabs
  useEffect(() => {
    if (!showGroupedView || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) {
          const catId = visible[0].target.getAttribute('data-category-id');
          if (catId) setScrollActiveCategory(catId);
        }
      },
      {
        rootMargin: '-180px 0px -55% 0px',
        threshold: 0.05,
      }
    );

    Object.values(sectionRefs.current).forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [showGroupedView, categoriesWithFilteredItems]);

  const highlightedTab = showGroupedView
    ? scrollActiveCategory || 'all'
    : activeCategory;

  const handleCategoryTabClick = (categoryId: string) => {
    setActiveCategory(categoryId);
    if (categoryId === 'all') {
      setScrollActiveCategory(null);
    }
    const el = document.getElementById('menu-catalog');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const resetAllFilters = () => {
    setDietaryFilter('ALL');
    setExcludedAllergens([]);
    setSearchQuery('');
    setActiveCategory('all');
    setSortBy('popular');
  };

  const hasActiveFilter =
    dietaryFilter !== 'ALL' ||
    excludedAllergens.length > 0 ||
    Boolean(searchQuery.trim()) ||
    activeCategory !== 'all' ||
    sortBy !== 'popular';

  const sortLabels: Record<MenuSortOption, string> = {
    popular: 'Popular First',
    price_asc: 'Price: Low → High',
    price_desc: 'Price: High → Low',
    prep_asc: 'Fastest Ready',
  };

  return (
    <div className="space-y-5">
      {/* Branch Header Banner */}
      <div className="rounded-3xl bg-linear-to-r from-stone-900 to-neutral-900 text-white p-5 sm:p-7 shadow-lg border border-border/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-white">
                {data.branch.name}
              </h1>
              <span
                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                  data.branch.isOpenNow
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                    : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                }`}
              >
                {data.branch.isOpenNow
                  ? 'OPEN NOW'
                  : `CLOSED • Opens at ${formatTime12Hour(data.branch.openingTime)} IST`}
              </span>
            </div>

            <p className="text-xs text-neutral-300 flex items-center gap-1.5">
              <MapPin className="size-3.5 text-amber-400 shrink-0" />
              <span>
                {data.branch.address}, {data.branch.city}
              </span>
            </p>

            <div className="space-y-1 text-xs text-neutral-300 pt-1">
              {data.branch.openingTime && data.branch.closingTime && (
                <div className="flex items-center gap-1.5">
                  <Clock className="size-3.5 text-neutral-400 shrink-0" />
                  <span>
                    Hours: {formatTime12Hour(data.branch.openingTime)} –{' '}
                    {formatTime12Hour(data.branch.closingTime)} IST
                  </span>
                </div>
              )}
              {data.branch.phone && (
                <div className="flex items-center gap-1.5">
                  <Phone className="size-3.5 text-neutral-400 shrink-0" />
                  <a
                    href={toTelHref(data.branch.phone)}
                    className="hover:text-white underline-offset-2 hover:underline font-medium"
                  >
                    {formatIndianPhone(data.branch.phone)}
                  </a>
                </div>
              )}
              <div className="flex items-center gap-1.5 text-amber-400 font-semibold">
                <Flame className="size-3.5 shrink-0" />
                <span>Fresh Campus Kitchen • 100% Beef-Free</span>
              </div>
            </div>
          </div>

          <div className="shrink-0 flex flex-col sm:items-end gap-2">
            <div className="flex items-center gap-2 bg-white/10 px-4 py-2 rounded-2xl border border-white/10 text-xs">
              <Clock className="size-4 text-amber-400" />
              <div>
                {orderType === 'DELIVERY' && data.branch.deliveryEnabled ? (
                  <>
                    <span className="block text-[10px] text-white/70">
                      Campus Delivery • {data.branch.serviceArea || 'Hostels & Blocks'}
                    </span>
                    <span className="font-bold text-white">
                      ~{liveEta ? liveEta.liveDeliveryEtaMinutes : data.branch.estimatedDeliveryMinutes} mins • Fee{' '}
                      {formatCurrency(data.branch.deliveryFee)} (Min{' '}
                      {formatCurrency(data.branch.minOrderValue)})
                    </span>
                  </>
                ) : (
                  <>
                    <span className="block text-[10px] text-white/70">
                      Xpress Counter Pickup
                      {liveEta?.surgeAddedMinutes ? ` • High Rush (+${liveEta.surgeAddedMinutes}m)` : ''}
                    </span>
                    <span className="font-bold text-white">
                      Ready in ~{liveEta ? liveEta.livePickupEtaMinutes : data.branch.estimatedPickupMinutes} mins • Zero Queue
                    </span>
                  </>
                )}
              </div>
            </div>
            {data.branch.deliveryEnabled && data.branch.pickupEnabled && (
              <div className="flex items-center gap-1.5 text-[11px] text-white/80">
                <button
                  type="button"
                  onClick={() =>
                    setOrderType(orderType === 'DELIVERY' ? 'TAKEAWAY' : 'DELIVERY')
                  }
                  className="underline hover:text-white font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded"
                >
                  Switch to{' '}
                  {orderType === 'DELIVERY' ? 'Counter Pickup' : 'Hostel Delivery'}
                </button>
              </div>
            )}
            {!pricingConfig.deliveryEnabled && (
              <span className="text-[11px] text-amber-300 font-semibold">
                Pickup Only at {data.branch.name}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Active Happy Hour Live Banner */}
      {activeHappyHourBadges.length > 0 && (
        <div
          role="status"
          className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-300"
        >
          <div className="flex items-center gap-2 font-bold">
            <Flame className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              Happy Hour Live Now ({activeHappyHourBadges.join(' • ')}) — special prices automatically applied below!
            </span>
          </div>
        </div>
      )}

      {/* Closed Hours Notice */}
      {!data.branch.isOpenNow && (
        <div
          role="status"
          className="rounded-2xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300"
        >
          <div className="flex items-center gap-2 font-semibold">
            <Clock className="size-4 shrink-0" />
            <span>
              Kitchen is currently closed. Opens at{' '}
              {formatTime12Hour(data.branch.openingTime)} IST — you can browse and
              schedule an advance order for open hours at checkout.
            </span>
          </div>
        </div>
      )}

      {/* Sticky Search, Quick Filters, Sort & Category Navigation */}
      <div className="sticky top-[104px] md:top-16 z-30 bg-background/95 backdrop-blur-md pt-2.5 pb-3 border-b border-border/60 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 space-y-2.5">
        {/* Top Control Row: Search + Veg Toggle + Dietary Menu + Sort */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          {/* Search bar */}
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
            <input
              type="search"
              aria-label="Search menu dishes"
              placeholder="Search pizza, burgers, combos..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9.5 pr-8 py-2 text-xs sm:text-sm bg-muted/50 border border-border/80 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-all placeholder:text-muted-foreground/70"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground rounded-md transition-colors cursor-pointer"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
            {/* Quick Pure-Veg Toggle Button */}
            <button
              type="button"
              aria-pressed={dietaryFilter === 'VEG'}
              onClick={() =>
                setDietaryFilter(dietaryFilter === 'VEG' ? 'ALL' : 'VEG')
              }
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all shrink-0 cursor-pointer shadow-xs ${
                dietaryFilter === 'VEG'
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-muted/40 border-border/80 text-foreground hover:bg-muted/70'
              }`}
            >
              <DietarySymbol isVeg={true} />
              <span>Veg Only</span>
            </button>

            {/* Full Dietary Dropdown (All / Pure Veg / Egg / Non-Veg) */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold transition-all shrink-0 cursor-pointer shadow-xs ${
                      dietaryFilter !== 'ALL'
                        ? 'bg-primary/10 border-primary/40 text-primary'
                        : 'bg-muted/40 border-border/80 text-foreground hover:bg-muted/70'
                    }`}
                    aria-label="Dietary preference filter"
                  />
                }
              >
                <span>
                  {dietaryFilter === 'ALL'
                    ? 'Dietary'
                    : dietaryFilter === 'VEG'
                    ? 'Veg'
                    : dietaryFilter === 'EGG'
                    ? 'Egg'
                    : 'Non-Veg'}
                </span>
                <ChevronDown className="size-3.5 text-muted-foreground shrink-0" />
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-52 p-1.5 space-y-1">
                <DropdownMenuItem
                  onClick={() => setDietaryFilter('ALL')}
                  className={`flex items-center justify-between p-2 rounded-lg cursor-pointer ${
                    dietaryFilter === 'ALL' ? 'bg-accent font-semibold' : ''
                  }`}
                >
                  <div className="text-left">
                    <div className="text-xs font-bold">All Dishes</div>
                    <div className="text-[10px] text-muted-foreground">
                      Full menu ({allItems.length})
                    </div>
                  </div>
                  {dietaryFilter === 'ALL' && (
                    <Check className="size-3.5 text-primary shrink-0" />
                  )}
                </DropdownMenuItem>

                <DropdownMenuItem
                  onClick={() => setDietaryFilter('VEG')}
                  className={`flex items-center justify-between p-2 rounded-lg cursor-pointer ${
                    dietaryFilter === 'VEG' ? 'bg-emerald-500/10 font-semibold' : ''
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <DietarySymbol isVeg={true} />
                    <div className="text-left">
                      <div className="text-xs font-bold">Pure Veg</div>
                      <div className="text-[10px] text-muted-foreground">
                        Vegetarian ({vegCount})
                      </div>
                    </div>
                  </div>
                  {dietaryFilter === 'VEG' && (
                    <Check className="size-3.5 text-emerald-600 shrink-0" />
                  )}
                </DropdownMenuItem>

                {eggCount > 0 && (
                  <DropdownMenuItem
                    onClick={() => setDietaryFilter('EGG')}
                    className={`flex items-center justify-between p-2 rounded-lg cursor-pointer ${
                      dietaryFilter === 'EGG' ? 'bg-amber-900/10 font-semibold' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <DietarySymbol isVeg={false} isEgg={true} />
                      <div className="text-left">
                        <div className="text-xs font-bold">Contains Egg</div>
                        <div className="text-[10px] text-muted-foreground">
                          Egg dishes ({eggCount})
                        </div>
                      </div>
                    </div>
                    {dietaryFilter === 'EGG' && (
                      <Check className="size-3.5 text-amber-800 shrink-0" />
                    )}
                  </DropdownMenuItem>
                )}

                <DropdownMenuItem
                  onClick={() => setDietaryFilter('NON_VEG')}
                  className={`flex items-center justify-between p-2 rounded-lg cursor-pointer ${
                    dietaryFilter === 'NON_VEG' ? 'bg-rose-500/10 font-semibold' : ''
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <DietarySymbol isVeg={false} />
                    <div className="text-left">
                      <div className="text-xs font-bold">Chicken / Non-Veg</div>
                      <div className="text-[10px] text-muted-foreground">
                        Chicken items ({nonVegCount})
                      </div>
                    </div>
                  </div>
                  {dietaryFilter === 'NON_VEG' && (
                    <Check className="size-3.5 text-rose-600 shrink-0" />
                  )}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Sort Selector */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    aria-label="Sort menu items"
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border/80 bg-muted/40 hover:bg-muted/70 text-xs font-bold text-foreground transition-all shrink-0 cursor-pointer shadow-xs"
                  />
                }
              >
                <ArrowUpDown className="size-3.5 text-primary shrink-0" />
                <span className="hidden xs:inline">{sortLabels[sortBy]}</span>
                <span className="xs:hidden">Sort</span>
                <ChevronDown className="size-3.5 text-muted-foreground shrink-0" />
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-48 p-1.5 space-y-1">
                {(Object.keys(sortLabels) as MenuSortOption[]).map((key) => (
                  <DropdownMenuItem
                    key={key}
                    onClick={() => setSortBy(key)}
                    className={`flex items-center justify-between p-2 rounded-lg text-xs font-semibold cursor-pointer ${
                      sortBy === key ? 'bg-accent text-accent-foreground' : ''
                    }`}
                  >
                    <span>{sortLabels[key]}</span>
                    {sortBy === key && (
                      <Check className="size-3.5 text-primary shrink-0" />
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Allergen Exclusion Chips */}
        {availableAllergens.length > 0 && (
          <div
            role="group"
            aria-label="Exclude allergens"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          >
            <span className="text-[11px] font-bold text-muted-foreground shrink-0 mr-0.5">
              Allergen-Free:
            </span>
            {availableAllergens.map((allergen) => {
              const excluded = excludedAllergens.includes(allergen);
              return (
                <button
                  key={allergen}
                  type="button"
                  aria-pressed={excluded}
                  onClick={() => toggleExcludedAllergen(allergen)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap transition-all shrink-0 cursor-pointer ${
                    excluded
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-background border-border/80 text-muted-foreground hover:text-foreground hover:bg-muted/50'
                  }`}
                >
                  {excluded ? `✓ No ${allergen}` : `No ${allergen}`}
                </button>
              );
            })}
            {excludedAllergens.length > 0 && (
              <button
                type="button"
                onClick={() => setExcludedAllergens([])}
                className="text-[11px] font-bold text-primary hover:underline px-1.5 shrink-0 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        )}

        {/* Categories Horizontal Sticky Tabs */}
        <nav
          aria-label="Menu categories"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          <button
            type="button"
            onClick={() => handleCategoryTabClick('all')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all shrink-0 cursor-pointer ${
              highlightedTab === 'all'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            All Items ({getCategoryCount('all')})
          </button>

          {data.categories.map((cat) => {
            const count = getCategoryCount(cat.id);
            const isHighlighted = highlightedTab === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryTabClick(cat.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all shrink-0 cursor-pointer ${
                  isHighlighted
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {cat.name} ({count})
              </button>
            );
          })}
        </nav>
      </div>

      {/* Items Section */}
      <Suspense fallback={null}>
        <MenuCategoryUrlSync onCategorySlug={setUrlCategorySlug} />
      </Suspense>
      <div id="menu-catalog" className="scroll-mt-44 space-y-8">
        {filteredItems.length === 0 ? (
          <div className="py-14 text-center space-y-3 bg-card/50 rounded-2xl border border-dashed border-border/80">
            <div className="size-12 rounded-full bg-muted flex items-center justify-center mx-auto text-muted-foreground">
              <UtensilsCrossed className="size-6" />
            </div>
            <div className="space-y-1">
              <p className="font-bold text-base text-foreground">
                No items match your filters
              </p>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                Try clearing your search, switching off Veg-Only, or viewing all categories.
              </p>
            </div>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold transition-colors cursor-pointer"
              >
                Reset All Filters
              </button>
            )}
          </div>
        ) : showGroupedView ? (
          <div className="space-y-10">
            {categoriesWithFilteredItems.map((category, categoryIdx) => (
              <section
                key={category.id}
                ref={(el: HTMLDivElement | null) => {
                  sectionRefs.current[category.id] = el;
                }}
                data-category-id={category.id}
                id={`category-${toCategorySlug(category.name)}`}
                className={`space-y-4 scroll-mt-44 ${
                  categoryIdx > 0 ? '[content-visibility:auto] [contain-intrinsic-size:0_540px]' : ''
                }`}
              >
                <div className="border-b border-border/60 pb-2 flex items-baseline justify-between">
                  <div>
                    <h2 className="text-lg sm:text-xl font-black tracking-tight text-foreground">
                      {category.name}
                    </h2>
                    {category.description && (
                      <p className="text-xs text-muted-foreground">
                        {category.description}
                      </p>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground font-semibold">
                    {category.items.length}{' '}
                    {category.items.length === 1 ? 'item' : 'items'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {category.items.map((item, itemIdx) => (
                    <ItemCard
                      key={item.id}
                      item={item}
                      priority={categoryIdx === 0 && itemIdx < 2}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground border-b border-border/50 pb-2">
              <span>
                Showing <strong className="text-foreground">{filteredItems.length}</strong>{' '}
                {filteredItems.length === 1 ? 'dish' : 'dishes'}
                {activeCategory !== 'all' &&
                  ` in ${
                    data.categories.find((c) => c.id === activeCategory)?.name || ''
                  }`}
              </span>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-primary font-bold hover:underline cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredItems.map((item, idx) => (
                <ItemCard key={item.id} item={item} priority={idx < 2} />
              ))}
            </div>
          </div>
        )}

        {/* FSSAI Dietary Symbol Legend & Allergen Disclaimer */}
        <div className="rounded-2xl bg-muted/40 border border-border/70 p-4 space-y-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-4 font-semibold text-foreground">
            <DietarySymbol isVeg={true} showLabel />
            <DietarySymbol isVeg={false} isEgg={true} showLabel />
            <DietarySymbol isVeg={false} showLabel />
          </div>
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed">
            <Info className="size-3.5 text-primary shrink-0 mt-0.5" />
            <span>
              <strong className="text-foreground">Allergen &amp; Kitchen Notice:</strong>{' '}
              Oven Xpress is strictly beef-free. Dishes may contain wheat/gluten, dairy, soy, or traces of nuts prepared in a shared campus kitchen. Please check item customization allergen tags or add a kitchen note before checkout.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
