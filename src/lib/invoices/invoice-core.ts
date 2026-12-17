import { getISTDateParts } from '@/lib/customer/branch-utils';

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes Indian Financial Year label (April 1 to March 31) in Asia/Kolkata timezone.
 * Example: 2026-12-17 -> "2026-27", 2027-02-15 -> "2026-27", 2027-04-01 -> "2027-28".
 */
export function getIndianFinancialYearLabel(date: Date = new Date()): string {
  const ist = getISTDateParts(date);
  const startYear = ist.month >= 4 ? ist.year : ist.year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function deriveBranchInvoicePrefix(branchCode?: string | null, branchName?: string | null): string {
  const raw = (branchCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (raw.length >= 2) {
    return raw.slice(0, 4);
  }
  const initials = (branchName || 'OX')
    .trim()
    .split(/\s+/)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('')
    .replace(/[^A-Z0-9]/g, '');
  return initials.slice(0, 4) || 'OX';
}

export function formatGstInvoiceNumber(
  branchPrefix: string,
  financialYear: string,
  sequence: number
): string {
  const safePrefix = branchPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OX';
  const seqStr = String(Math.max(1, Math.floor(sequence))).padStart(6, '0');
  return `${safePrefix}/${financialYear}/${seqStr}`;
}

export function extractGstInvoiceSequence(
  invoiceNumber: string,
  financialYear: string
): number {
  const parts = invoiceNumber.split('/');
  if (parts.length !== 3 || parts[1] !== financialYear) {
    return 0;
  }
  const parsed = Number.parseInt(parts[2], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export interface GstInvoiceBreakdown {
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
}

/**
 * Computes CGST/SGST (or IGST) invoice tax figures strictly from the Order's stored
 * amounts. Never recomputes from current catalog/menu prices.
 */
export function computeGstInvoiceBreakdownFromStoredOrder(params: {
  subtotal: number;
  discountAmount: number;
  packagingCharge: number;
  deliveryCharge: number;
  taxAmount: number;
  totalAmount: number;
  isIntraState?: boolean;
}): GstInvoiceBreakdown {
  const storedSubtotal = round2(Math.max(0, Number(params.subtotal) || 0));
  const storedDiscount = round2(Math.max(0, Number(params.discountAmount) || 0));
  const storedPackaging = round2(Math.max(0, Number(params.packagingCharge) || 0));
  const storedDelivery = round2(Math.max(0, Number(params.deliveryCharge) || 0));
  const storedTax = round2(Math.max(0, Number(params.taxAmount) || 0));
  const storedTotal = round2(Math.max(0, Number(params.totalAmount) || 0));

  const isIntraState = params.isIntraState !== false; // Default Punjab intra-state

  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (isIntraState) {
    // Exact paise-level split so cgst + sgst === storedTax even for odd paise totals
    cgst = Math.floor((storedTax * 100) / 2) / 100;
    sgst = round2(storedTax - cgst);
  } else {
    igst = storedTax;
  }

  const candidateTaxable = round2(
    Math.max(0, storedSubtotal - storedDiscount + storedPackaging + storedDelivery)
  );
  const directPreTax = round2(Math.max(0, storedTotal - storedTax));

  // If post-tax BILL discount brought total below item+fees taxable value, use exact pre-tax base
  const taxableValue =
    Math.abs(candidateTaxable - directPreTax) <= 1.01 ? candidateTaxable : directPreTax;

  const roundOff = round2(storedTotal - (taxableValue + cgst + sgst + igst));

  return {
    taxableValue,
    cgst,
    sgst,
    igst,
    roundOff,
    total: storedTotal,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  // Neutralize spreadsheet formula injection (=, +, -, @)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export interface GstCsvExportRow {
  invoiceNumber: string;
  financialYear: string;
  issuedAtIso: string;
  orderNumber: string;
  branchName: string;
  buyerName: string;
  buyerGstin: string | null;
  sacCode: string;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
}

export function formatMonthlyInvoicesCsv(rows: ReadonlyArray<GstCsvExportRow>): string {
  const header = [
    'Invoice Number',
    'Financial Year',
    'Issued At (IST)',
    'Order Number',
    'Branch',
    'Buyer Name',
    'Buyer GSTIN',
    'SAC Code',
    'Taxable Value (INR)',
    'CGST (INR)',
    'SGST (INR)',
    'IGST (INR)',
    'Round Off (INR)',
    'Invoice Total (INR)',
  ].join(',');

  const bodyLines = rows.map((row) =>
    [
      row.invoiceNumber,
      row.financialYear,
      new Date(row.issuedAtIso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      row.orderNumber,
      row.branchName,
      row.buyerName,
      row.buyerGstin || '',
      row.sacCode,
      row.taxableValue.toFixed(2),
      row.cgst.toFixed(2),
      row.sgst.toFixed(2),
      row.igst.toFixed(2),
      row.roundOff.toFixed(2),
      row.total.toFixed(2),
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header, ...bodyLines].join('\n');
}
