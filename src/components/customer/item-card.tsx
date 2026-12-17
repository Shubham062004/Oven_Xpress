'use client';

import React, { memo, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { Plus, Minus, Clock, Star, Flame, Sparkles, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { useCart, buildCartLineKey } from '@/context/cart-context';
import { WishlistButton } from './wishlist-button';
import { DietarySymbol } from './dietary-symbol';
import { formatCurrency } from '@/lib/utils/currency';
import { isItemVeg, type PublicMenuItem } from '@/lib/customer/menu-utils';

const ItemCustomizeModal = dynamic(
  () => import('./item-customize-modal').then((m) => m.ItemCustomizeModal),
  { ssr: false }
);

const CARD_BLUR_DATA_URL =
  'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAiIGhlaWdodD0iMjUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjQwIiBoZWlnaHQ9IjI1IiBmaWxsPSIjMjYxODI0Ii8+PC9zdmc+';

interface ItemCardProps {
  item: PublicMenuItem;
  priority?: boolean;
}

function ItemCardComponent({ item, priority = false }: ItemCardProps) {
  const { items, addItem, updateQuantity } = useCart();
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const matchingCartLines = items.filter(
    (i) => (i.menuItemId || i.id.split('::')[0]) === item.id
  );
  const inCartQty = matchingCartLines.reduce((acc, i) => acc + i.quantity, 0);
  const lastLineKey = matchingCartLines[matchingCartLines.length - 1]?.id ?? item.id;

  const hasCustomization = item.variants.length > 0 || item.addOns.length > 0;
  const isBlockedByDaypart = Boolean(item.daypartUnavailableReason);
  const canOrderNow = item.isAvailable && !isBlockedByDaypart;
  const displayPrice =
    item.variants.length > 0
      ? Math.min(...item.variants.map((v) => v.price))
      : item.price;

  const isVeg = isItemVeg(item);

  const handleQuickAdd = () => {
    if (!canOrderNow) return;
    if (hasCustomization) {
      setCustomizeOpen(true);
      return;
    }

    addItem({
      id: item.id,
      menuItemId: item.id,
      name: item.name,
      price: item.price,
      description: item.description || undefined,
      imageUrl: item.imageUrl,
      category: item.categoryName,
      quantity: 1,
    });
    toast.success(`Added ${item.name} to cart`);
  };

  const handleConfirmCustomize = (selection: {
    variantName?: string;
    unitPrice: number;
    addOns: { id: string; name: string; price: number }[];
    quantity: number;
  }) => {
    const lineKey = buildCartLineKey(
      item.id,
      selection.variantName,
      selection.addOns.map((a) => a.id)
    );
    addItem({
      id: lineKey,
      menuItemId: item.id,
      name: item.name,
      price: selection.unitPrice,
      variantName: selection.variantName,
      addOns: selection.addOns,
      description: item.description || undefined,
      imageUrl: item.imageUrl,
      category: item.categoryName,
      quantity: selection.quantity,
    });
    toast.success(
      `Added ${selection.quantity}× ${item.name}${selection.variantName ? ` (${selection.variantName})` : ''} to cart`
    );
  };

  return (
    <>
      <article
        className={`group relative bg-card rounded-2xl border overflow-hidden transition-all duration-200 flex flex-col justify-between ${
          item.isAvailable
            ? 'border-border/80 hover:border-primary/40 hover:shadow-xl hover:shadow-black/15 dark:hover:shadow-black/40'
            : 'border-border/50 opacity-75'
        }`}
      >
        {/* Image container */}
        <div className="relative aspect-16/10 w-full overflow-hidden bg-muted">
          {item.imageUrl ? (
            <Image
              src={item.imageUrl}
              alt={`${item.name} — Oven Xpress ${item.categoryName}`}
              fill
              priority={priority}
              sizes="(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 380px"
              placeholder="blur"
              blurDataURL={CARD_BLUR_DATA_URL}
              className={`object-cover transition-transform duration-300 ${
                item.isAvailable
                  ? 'group-hover:scale-105'
                  : 'grayscale opacity-65'
              }`}
            />
          ) : (
            <div className="size-full flex items-center justify-center bg-muted/60 text-muted-foreground text-xs">
              No image available
            </div>
          )}

          {/* Top Left Badges: Veg/Non-Veg/Egg + Bestseller / Spicy */}
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 z-10">
            <div className="bg-background/95 p-1 rounded-md shadow-xs">
              <DietarySymbol isVeg={isVeg} isEgg={item.isEgg} />
            </div>
            {item.isBestseller && (
              <span className="inline-flex items-center gap-1 bg-amber-500 text-stone-950 text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs">
                <Sparkles className="size-2.5" aria-hidden="true" />
                <span>Bestseller</span>
              </span>
            )}
            {item.spiceLevel >= 2 && (
              <span
                className="inline-flex items-center gap-0.5 bg-rose-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-xs"
                title={`Spice level ${item.spiceLevel}/3`}
              >
                <Flame className="size-2.5" aria-hidden="true" />
                <span>{item.spiceLevel === 3 ? 'Hot' : 'Spicy'}</span>
              </span>
            )}
          </div>

          {/* Wishlist Heart Button */}
          <WishlistButton
            menuItemId={item.id}
            size="sm"
            className="absolute top-2.5 right-2.5 z-10"
          />

          {/* Prep time or Sold Out badge */}
          {!item.isAvailable ? (
            <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
              <span className="px-3.5 py-1.5 rounded-full bg-zinc-900/95 text-white text-xs font-extrabold uppercase tracking-wider border border-white/20">
                Sold Out
              </span>
            </div>
          ) : isBlockedByDaypart ? (
            <div className="absolute inset-0 bg-black/55 flex items-center justify-center p-2 text-center">
              <span className="px-3 py-1 rounded-full bg-zinc-900/95 text-amber-300 text-[11px] font-bold border border-amber-400/30">
                {item.daypartBadge || 'Scheduled Window'}
              </span>
            </div>
          ) : (
            <div className="absolute bottom-2.5 right-2.5 flex flex-col items-end gap-1">
              {item.happyHourBadge && (
                <div className="bg-emerald-600 text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-full shadow-xs">
                  {item.happyHourBadge}
                </div>
              )}
              {item.prepTimeMinutes > 0 && (
                <div className="bg-black/80 text-white text-[10px] font-semibold px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-xs">
                  <Clock className="size-2.5" aria-hidden="true" />
                  <span>Ready in ~{item.prepTimeMinutes} min</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Details */}
        <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between space-y-3">
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-bold text-sm sm:text-base leading-snug text-foreground group-hover:text-primary transition-colors">
                {item.name}
              </h3>
              {item.averageRating !== null && (
                <span
                  className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-400 shrink-0 bg-amber-500/10 px-1.5 py-0.5 rounded-md"
                  title={`${item.reviewCount} verified rating(s)`}
                >
                  <Star className="size-3 fill-amber-500 text-amber-500" aria-hidden="true" />
                  <span>{item.averageRating}</span>
                </span>
              )}
            </div>
            {item.description && (
              <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                {item.description}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] text-muted-foreground">
              {item.isJain && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold">
                  Jain Option
                </span>
              )}
              {hasCustomization && (
                <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                  <SlidersHorizontal className="size-2.5" aria-hidden="true" />
                  <span>Customizable</span>
                </span>
              )}
              {item.allergens.length > 0 && (
                <>
                  {item.allergens.slice(0, 2).map((allergen) => (
                    <span
                      key={allergen}
                      className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20 font-medium"
                      title={`Contains ${allergen}`}
                    >
                      {allergen}
                    </span>
                  ))}
                  {item.allergens.length > 2 && (
                    <span className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                      +{item.allergens.length - 2} allergen{item.allergens.length - 2 > 1 ? 's' : ''}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Price & Cart Actions */}
          <div className="pt-2 flex items-center justify-between gap-2 border-t border-border/40">
            <div className="flex flex-col">
              <div className="flex items-baseline gap-1.5">
                {item.variants.length > 0 && (
                  <span className="text-[10px] text-muted-foreground font-semibold">
                    From
                  </span>
                )}
                <span className="text-base sm:text-lg font-black text-foreground">
                  {formatCurrency(displayPrice)}
                </span>
                {item.originalPrice && item.originalPrice > item.price && (
                  <span className="text-xs text-muted-foreground line-through">
                    {formatCurrency(item.originalPrice)}
                  </span>
                )}
              </div>
            </div>

            <div>
              {!item.isAvailable ? (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="text-[11px] font-semibold text-muted-foreground bg-muted px-3 py-1.5 rounded-xl cursor-not-allowed"
                >
                  Sold out
                </button>
              ) : isBlockedByDaypart ? (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  title={item.daypartUnavailableReason}
                  className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 rounded-xl cursor-not-allowed"
                >
                  Timed Menu
                </button>
              ) : inCartQty > 0 ? (
                <div className="flex items-center gap-1 bg-primary text-primary-foreground rounded-xl p-1 shadow-xs">
                  <button
                    type="button"
                    onClick={() => updateQuantity(lastLineKey, -1)}
                    className="size-7 rounded-lg hover:bg-black/15 flex items-center justify-center transition-colors cursor-pointer"
                    aria-label={`Remove one ${item.name}`}
                  >
                    <Minus className="size-3.5" />
                  </button>
                  <span className="min-w-6 text-center text-xs font-extrabold">
                    {inCartQty}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      hasCustomization
                        ? setCustomizeOpen(true)
                        : addItem({
                            id: item.id,
                            menuItemId: item.id,
                            name: item.name,
                            price: item.price,
                            description: item.description || undefined,
                            imageUrl: item.imageUrl,
                            category: item.categoryName,
                            quantity: 1,
                          })
                    }
                    className="size-7 rounded-lg hover:bg-black/15 flex items-center justify-center transition-colors cursor-pointer"
                    aria-label={`Add one more ${item.name}`}
                  >
                    <Plus className="size-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleQuickAdd}
                  className="px-3.5 py-2 rounded-xl bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground font-extrabold text-xs border border-primary/25 transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                  aria-label={`Add ${item.name} to cart`}
                >
                  <Plus className="size-3.5" />
                  <span>ADD</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </article>

      {hasCustomization && customizeOpen && (
        <ItemCustomizeModal
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          item={item}
          onConfirm={handleConfirmCustomize}
        />
      )}
    </>
  );
}

export const ItemCard = memo(ItemCardComponent);
