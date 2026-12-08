'use client';

import React, { useState, useMemo } from 'react';
import { Plus, Minus, Flame, Sparkles, Check } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { DietarySymbol } from './dietary-symbol';
import { formatCurrency } from '@/lib/utils/currency';
import type { PublicMenuItem } from '@/lib/customer/menu-utils';

interface ItemCustomizeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: PublicMenuItem;
  onConfirm: (selection: {
    variantName?: string;
    unitPrice: number;
    addOns: { id: string; name: string; price: number }[];
    quantity: number;
  }) => void;
}

export function ItemCustomizeModal({
  open,
  onOpenChange,
  item,
  onConfirm,
}: ItemCustomizeModalProps) {
  const defaultVariant =
    item.variants.find((v) => v.isDefault) || item.variants[0] || null;

  const [selectedVariantName, setSelectedVariantName] = useState<string>(
    defaultVariant?.name ?? ''
  );
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);

  const [prevOpen, setPrevOpen] = useState(open);
  const [prevItemId, setPrevItemId] = useState(item.id);

  if (open !== prevOpen || item.id !== prevItemId) {
    setPrevOpen(open);
    setPrevItemId(item.id);
    if (open) {
      const def = item.variants.find((v) => v.isDefault) || item.variants[0] || null;
      setSelectedVariantName(def?.name ?? '');
      setSelectedAddOnIds([]);
      setQuantity(1);
    }
  }

  const activeVariant =
    item.variants.find((v) => v.name === selectedVariantName) || defaultVariant;
  const baseUnitPrice = activeVariant ? activeVariant.price : item.price;

  const chosenAddOns = useMemo(
    () => item.addOns.filter((a) => selectedAddOnIds.includes(a.id)),
    [item.addOns, selectedAddOnIds]
  );

  const addOnsTotal = chosenAddOns.reduce((sum, a) => sum + a.price, 0);
  const unitPrice = baseUnitPrice + addOnsTotal;
  const lineTotal = unitPrice * quantity;

  const toggleAddOn = (id: string) => {
    setSelectedAddOnIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[88vh] overflow-y-auto p-5 sm:p-6">
        <DialogHeader className="text-left space-y-1.5">
          <div className="flex items-center gap-2">
            <DietarySymbol isVeg={item.isVeg} isEgg={item.isEgg} />
            {item.isBestseller && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">
                <Sparkles className="size-2.5" />
                Bestseller
              </span>
            )}
            {item.spiceLevel >= 2 && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600">
                <Flame className="size-2.5" />
                Spicy
              </span>
            )}
          </div>
          <DialogTitle className="text-lg font-black text-foreground">
            Customize {item.name}
          </DialogTitle>
          {item.description && (
            <DialogDescription className="text-xs leading-relaxed">
              {item.description}
            </DialogDescription>
          )}
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Size / Variants */}
          {item.variants.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                Select Size / Option
              </legend>
              <div className="space-y-2">
                {item.variants.map((variant) => {
                  const selected = variant.name === (activeVariant?.name ?? '');
                  return (
                    <label
                      key={variant.id}
                      className={`flex items-center justify-between p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                        selected
                          ? 'bg-primary/10 border-primary font-bold shadow-xs'
                          : 'bg-card border-border/70 hover:bg-muted/40'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name={`variant-${item.id}`}
                          checked={selected}
                          onChange={() => setSelectedVariantName(variant.name)}
                          className="accent-primary"
                        />
                        <span className="text-foreground">{variant.name}</span>
                      </span>
                      <span className="font-mono font-bold text-foreground">
                        {formatCurrency(variant.price)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}

          {/* Add-ons */}
          {item.addOns.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                Extra Toppings &amp; Dips (Optional)
              </legend>
              <div className="space-y-2">
                {item.addOns.map((addon) => {
                  const checked = selectedAddOnIds.includes(addon.id);
                  return (
                    <label
                      key={addon.id}
                      className={`flex items-center justify-between p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                        checked
                          ? 'bg-primary/10 border-primary font-semibold'
                          : 'bg-card border-border/70 hover:bg-muted/40'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className={`size-4 rounded border flex items-center justify-center ${
                            checked
                              ? 'bg-primary border-primary text-primary-foreground'
                              : 'border-border bg-background'
                          }`}
                        >
                          {checked && <Check className="size-3" />}
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAddOn(addon.id)}
                          className="sr-only"
                        />
                        <span className="text-foreground">{addon.name}</span>
                      </span>
                      <span className="font-mono font-bold text-foreground">
                        +{formatCurrency(addon.price)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}

          {/* Allergens / Calories footer */}
          {(item.allergens.length > 0 || item.calories !== null) && (
            <div className="rounded-xl bg-muted/40 border border-border/60 p-3 text-[11px] text-muted-foreground space-y-1.5">
              {item.allergens.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <strong className="text-foreground mr-0.5">Allergens:</strong>
                  {item.allergens.map((allergen) => (
                    <span
                      key={allergen}
                      className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25 font-semibold text-[10px]"
                    >
                      {allergen}
                    </span>
                  ))}
                </div>
              )}
              {item.calories !== null && (
                <p>
                  <strong className="text-foreground">Approx. Energy:</strong>{' '}
                  {item.calories} kcal
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-3 pt-2 border-t border-border/60">
          <div className="flex items-center bg-muted rounded-xl p-1 border border-border/60">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="size-8 rounded-lg hover:bg-background flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Decrease quantity"
            >
              <Minus className="size-3.5" />
            </button>
            <span className="w-8 text-center text-xs font-black">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              className="size-8 rounded-lg hover:bg-background flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Increase quantity"
            >
              <Plus className="size-3.5" />
            </button>
          </div>

          <Button
            type="button"
            className="flex-1 font-bold"
            onClick={() => {
              onConfirm({
                variantName: activeVariant?.name,
                unitPrice,
                addOns: chosenAddOns.map((a) => ({
                  id: a.id,
                  name: a.name,
                  price: a.price,
                })),
                quantity,
              });
              onOpenChange(false);
            }}
          >
            Add Item • {formatCurrency(lineTotal)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
