/**
 * Sales & Financial Reporting — Constants & Utilities
 *
 * Revenue Calculation Definitions:
 * ────────────────────────────────
 * Gross Sales     = SUM(order.totalAmount) WHERE order.status IN ('COMPLETED', 'REFUNDED')
 * Discounts       = SUM(order.discountAmount) for the same orders
 * Tax Collected   = SUM(order.taxAmount) for the same orders
 * Delivery Charges= SUM(order.deliveryCharge) for the same orders
 * Refunds         = SUM(refund.amount) WHERE refund.status = 'SUCCESS'
 * Net Revenue     = Gross Sales - Discounts - Refunds
 *
 * Payment Aggregation:
 * ────────────────────
 * Successful Payments = SUM(payment.amount) WHERE payment.status = 'SUCCESS'
 * Failed Payments     = SUM(payment.amount) WHERE payment.status = 'FAILED'
 * Refunded Amounts    = SUM(refund.amount) WHERE refund.status = 'SUCCESS'
 *
 * Excluded from revenue:
 * ──────────────────────
 * - Orders with status = 'CANCELLED' (counted separately)
 * - Orders with status = 'PENDING', 'CONFIRMED', 'PREPARING', 'READY' (not yet completed)
 * - Payments with status = 'FAILED' or 'CANCELLED'
 * - Refunds with status = 'FAILED' or 'CANCELLED'
 *
 * Operating Result:
 * ─────────────────
 * Operating Result = Net Revenue - Approved Operating Expenses - Approved Salary Costs
 *
 * Approved Expenses  = SUM(expense.amount) WHERE expense.status = 'APPROVED'
 * Approved Salary    = SUM(salaryRecord.grossAmount) WHERE salaryRecord.status IN ('APPROVED', 'PAID')
 *                      and salaryRecord period overlaps the selected date range
 *
 * Purchase Treatment:
 * ───────────────────
 * Purchases are displayed separately and NOT included in the Operating Result calculation.
 * Inventory purchases and operating expenses are tracked as different concepts.
 *
 * IMPORTANT: This is an operational management calculation, NOT a statutory accounting profit.
 */

import type { DateRangePreset, ReportDateRange } from './types';
import { sanitizeCsvCell } from '@/lib/security/input-sanitizer';
import {
  formatDateIST,
  getISTDayBoundsUTC,
  shiftISTDateStr,
} from './ist-date-utils';

// ─── Order statuses that count as "completed" for revenue ───────────────────

/** Orders counted towards settled financial reporting */
export const REVENUE_ORDER_STATUSES = ['COMPLETED', 'REFUNDED'] as const;

/** All placed/active/completed orders counted in live operational performance */
export const PLACED_ORDER_STATUSES = [
  'CONFIRMED',
  'PREPARING',
  'READY',
  'COMPLETED',
  'REFUNDED',
] as const;

/** Orders counted as cancelled */
export const CANCELLED_ORDER_STATUS = 'CANCELLED' as const;

// ─── Payment/refund statuses ────────────────────────────────────────────────

/** Payments counted as successful revenue */
export const SUCCESSFUL_PAYMENT_STATUS = 'SUCCESS' as const;

/** Payments counted as failed */
export const FAILED_PAYMENT_STATUS = 'FAILED' as const;

/** Refunds counted towards deductions */
export const SUCCESSFUL_REFUND_STATUS = 'SUCCESS' as const;

// ─── Expense/salary statuses ────────────────────────────────────────────────

/** Expenses included in operating costs */
export const APPROVED_EXPENSE_STATUS = 'APPROVED' as const;

/** Salary records included in operating costs */
export const SALARY_COST_STATUSES = ['APPROVED', 'PAID'] as const;

// ─── Date Utilities ─────────────────────────────────────────────────────────

/**
 * Returns the start and end date for a given preset, based on today's date.
 * All dates are in YYYY-MM-DD format.
 */
export function getDateRangeFromPreset(preset: DateRangePreset): ReportDateRange {
  const today = formatDateIST(new Date());

  switch (preset) {
    case 'today':
      return { startDate: today, endDate: today };

    case 'yesterday': {
      const yesterdayStr = shiftISTDateStr(today, -1);
      return { startDate: yesterdayStr, endDate: yesterdayStr };
    }

    case 'week': {
      const [y, m, d] = today.split('-').map(Number);
      const dayOfWeek = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
      // Monday as start of week
      const diff = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      return { startDate: shiftISTDateStr(today, -diff), endDate: today };
    }

    case 'month': {
      return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
    }

    case 'custom':
      // Custom range must be provided externally
      return { startDate: today, endDate: today };
  }
}

/**
 * Format a Date object to YYYY-MM-DD in Asia/Kolkata (IST).
 */
export function formatDateLocal(date: Date): string {
  return formatDateIST(date);
}

/**
 * Parse a YYYY-MM-DD range into exact UTC bounds matching 00:00:00–23:59:59.999 IST.
 */
export function parseDateRange(range: ReportDateRange): {
  startDateTime: Date;
  endDateTime: Date;
} {
  const { startDateTime } = getISTDayBoundsUTC(range.startDate);
  const { endDateTime } = getISTDayBoundsUTC(range.endDate);
  return { startDateTime, endDateTime };
}

// ─── Safe Division ──────────────────────────────────────────────────────────

/**
 * Divide numerator by denominator, returning 0 if denominator is zero.
 * Prevents NaN/Infinity in report calculations.
 */
export function safeDivide(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return numerator / denominator;
}

// ─── Currency Formatting ────────────────────────────────────────────────────

import { formatCurrency as sharedFormatCurrency } from '@/lib/utils/currency';

/**
 * Format a whole-rupee number as Indian Rupees for display.
 * Only used at the presentation layer.
 */
export function formatCurrency(amount: number): string {
  return sharedFormatCurrency(amount);
}

/**
 * Format a number with commas (no currency symbol).
 */
export function formatNumber(value: number, fractionDigits?: number): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: fractionDigits !== undefined ? fractionDigits : 0,
    maximumFractionDigits: fractionDigits !== undefined ? fractionDigits : 2,
  }).format(value);
}

/**
 * Format a percentage value.
 */
export function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`;
}

// ─── CSV Export ──────────────────────────────────────────────────────────────

/**
 * Convert an array of objects to a CSV string.
 * Uses the keys from the first object as headers.
 */
export function toCSV<T extends object>(
  data: T[],
  columns: { key: keyof T; header: string }[]
): string {
  if (data.length === 0) return '';

  const headers = columns.map((col) => escapeCSV(col.header)).join(',');
  const rows = data.map((row) =>
    columns
      .map((col) => {
        const value = (row as Record<string, unknown>)[col.key as string];
        if (value === null || value === undefined) return '';
        return escapeCSV(String(value));
      })
      .join(',')
  );

  return [headers, ...rows].join('\n');
}

export function escapeCSV(value: string): string {
  return sanitizeCsvCell(value);
}

/**
 * Trigger a CSV file download on the client.
 */
export function downloadCSV(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ─── Hour Formatting ────────────────────────────────────────────────────────

/**
 * Format a 24-hour number (0-23) to a display string like "12 PM".
 */
export function formatHour(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour === 12) return '12 PM';
  if (hour < 12) return `${hour} AM`;
  return `${hour - 12} PM`;
}
