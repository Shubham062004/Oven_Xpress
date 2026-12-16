import type * as React from 'react';

export type SemanticTone =
  | 'success'
  | 'warning'
  | 'destructive'
  | 'primary'
  | 'neutral';

/**
 * Opacity-safe semantic badge classes readable on both warm-dark (#130D0B)
 * and warm-light (#FFFFFF) surfaces without bare -300/-400 contrast failures.
 */
export const SEMANTIC_BADGE_STYLES: Record<SemanticTone, string> = {
  success:
    'border-emerald-600/25 bg-emerald-500/12 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400',
  warning:
    'border-amber-600/25 bg-amber-500/12 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-400',
  destructive:
    'border-red-600/25 bg-red-500/12 text-red-700 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-400',
  primary:
    'border-primary/30 bg-primary/12 text-primary dark:bg-primary/15',
  neutral:
    'border-border bg-secondary text-muted-foreground',
};

/**
 * Shared Recharts theme styling using valid CSS variables (never wrapping OKLCH in hsl()).
 */
export const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--popover)',
  borderColor: 'var(--border)',
  color: 'var(--popover-foreground)',
  borderRadius: '0.5rem',
  borderWidth: '1px',
  fontSize: '12px',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
};

export const CHART_TOOLTIP_ITEM_STYLE: React.CSSProperties = {
  color: 'var(--foreground)',
};

export const CHART_TOOLTIP_LABEL_STYLE: React.CSSProperties = {
  color: 'var(--muted-foreground)',
  marginBottom: '2px',
};

export const CHART_GRID_STROKE = 'var(--border)';
export const CHART_AXIS_STROKE = 'var(--muted-foreground)';
