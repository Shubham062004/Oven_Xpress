/**
 * Format a whole-rupee amount as Indian Rupees (INR) without decimal places.
 */
export function formatCurrency(amount: number | string | null | undefined): string {
  const parsed = typeof amount === 'string' ? Number(amount) : (amount ?? 0);
  const safe = Number.isFinite(parsed) ? Math.round(parsed) : 0;

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(safe);
}

/**
 * Normalize a numeric input or price string to a non-negative integer whole-rupee amount.
 */
export function toWholeRupees(value: number | string | null | undefined): number {
  const parsed = typeof value === 'string' ? Number(value) : (value ?? 0);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.round(parsed));
}
