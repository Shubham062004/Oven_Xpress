import React from 'react';

interface DietarySymbolProps {
  isVeg: boolean;
  isEgg?: boolean;
  size?: 'sm' | 'md';
  showLabel?: boolean;
}

export function DietarySymbol({
  isVeg,
  isEgg = false,
  size = 'sm',
  showLabel = false,
}: DietarySymbolProps) {
  const boxSize = size === 'sm' ? 'size-3.5' : 'size-4';
  const dotSize = size === 'sm' ? 'size-1.5' : 'size-2';

  const variant = isEgg
    ? {
        border: 'border-amber-800 dark:border-amber-600',
        bg: 'bg-amber-800 dark:bg-amber-600',
        label: 'Contains Egg',
      }
    : isVeg
    ? {
        border: 'border-emerald-600',
        bg: 'bg-emerald-600',
        label: 'Vegetarian',
      }
    : {
        border: 'border-rose-600',
        bg: 'bg-rose-600',
        label: 'Non-Vegetarian',
      };

  return (
    <span className="inline-flex items-center gap-1.5" title={variant.label}>
      <span
        role="img"
        className={`${boxSize} rounded-xs border-2 ${variant.border} flex items-center justify-center shrink-0 bg-background`}
        aria-label={variant.label}
      >
        <span className={`${dotSize} rounded-full ${variant.bg}`} />
      </span>
      {showLabel && (
        <span className="text-[11px] font-semibold text-muted-foreground">
          {variant.label}
        </span>
      )}
    </span>
  );
}
