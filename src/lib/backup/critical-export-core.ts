import { sanitizeCsvCell } from '@/lib/security/input-sanitizer';

export const CRITICAL_BACKUP_DATASETS = [
  'orders',
  'invoices',
  'employees',
  'inventory_ledger',
] as const;

export type CriticalBackupDataset = (typeof CRITICAL_BACKUP_DATASETS)[number];

export const DEFAULT_EXPORT_BATCH_SIZE = 250;

export function isCriticalBackupDataset(value: string): value is CriticalBackupDataset {
  return (CRITICAL_BACKUP_DATASETS as readonly string[]).includes(value);
}

export function formatCsvRow(values: readonly unknown[]): string {
  return values.map((val) => sanitizeCsvCell(val)).join(',') + '\r\n';
}

export function getCsvHeaderRow(dataset: CriticalBackupDataset): string {
  switch (dataset) {
    case 'orders':
      return formatCsvRow([
        'orderId',
        'orderNumber',
        'branchCode',
        'branchName',
        'orderType',
        'status',
        'customerName',
        'customerPhone',
        'subtotalInr',
        'discountInr',
        'taxInr',
        'packagingInr',
        'deliveryInr',
        'totalInr',
        'couponCode',
        'loyaltyPointsRedeemed',
        'loyaltyDiscountInr',
        'createdAtIso',
        'completedAtIso',
        'cancelledAtIso',
        'cancellationReason',
      ]);
    case 'invoices':
      return formatCsvRow([
        'invoiceId',
        'invoiceNumber',
        'financialYear',
        'branchCode',
        'branchName',
        'orderId',
        'orderNumber',
        'buyerName',
        'buyerGstin',
        'sacCode',
        'taxableValueInr',
        'cgstInr',
        'sgstInr',
        'igstInr',
        'roundOffInr',
        'totalInr',
        'issuedAtIso',
      ]);
    case 'employees':
      return formatCsvRow([
        'employeeId',
        'employeeCode',
        'firstName',
        'lastName',
        'designation',
        'employmentStatus',
        'branchCode',
        'branchName',
        'phone',
        'email',
        'salaryInr',
        'salaryType',
        'joiningDateIso',
        'userId',
        'userRole',
        'userActive',
        'createdAtIso',
      ]);
    case 'inventory_ledger':
      return formatCsvRow([
        'transactionId',
        'createdAtIso',
        'branchCode',
        'branchName',
        'ingredientId',
        'ingredientName',
        'type',
        'quantity',
        'unit',
        'referenceId',
        'reason',
        'note',
        'performedBy',
      ]);
  }
}

export interface OrderExportRecord {
  id: string;
  orderNumber: string;
  orderType: string;
  status: string;
  customerName: string | null;
  customerPhone: string | null;
  subtotal: { toString(): string } | number | string;
  discountAmount: { toString(): string } | number | string;
  taxAmount: { toString(): string } | number | string;
  packagingCharge: { toString(): string } | number | string;
  deliveryCharge: { toString(): string } | number | string;
  totalAmount: { toString(): string } | number | string;
  couponCode: string | null;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountAmount: { toString(): string } | number | string;
  createdAt: Date;
  completedAt: Date | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  branch: { code: string; name: string };
}

export interface InvoiceExportRecord {
  id: string;
  invoiceNumber: string;
  financialYear: string;
  orderId: string;
  buyerName: string;
  buyerGstin: string | null;
  sacCode: string;
  taxableValue: { toString(): string } | number | string;
  cgst: { toString(): string } | number | string;
  sgst: { toString(): string } | number | string;
  igst: { toString(): string } | number | string;
  roundOff: { toString(): string } | number | string;
  total: { toString(): string } | number | string;
  issuedAt: Date;
  branch: { code: string; name: string };
  order: { orderNumber: string };
}

export interface EmployeeExportRecord {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string;
  employmentStatus: string;
  phone: string;
  email: string | null;
  salary: { toString(): string } | number | string;
  salaryType: string;
  joiningDate: Date;
  userId: string | null;
  createdAt: Date;
  branch: { code: string; name: string } | null;
  user: { role: string | { name: string }; isActive: boolean } | null;
}

export interface StockTransactionExportRecord {
  id: string;
  createdAt: Date;
  ingredientId: string;
  type: string;
  quantity: { toString(): string } | number | string;
  unit: string;
  referenceId: string | null;
  reason: string | null;
  note: string | null;
  performedBy: string;
  branch: { code: string; name: string };
  ingredient: { name: string };
}

function toFixedMoney(value: { toString(): string } | number | string): string {
  const num = Number(typeof value === 'object' ? value.toString() : value);
  return Number.isFinite(num) ? num.toFixed(2) : '0.00';
}

function toFixedQty(value: { toString(): string } | number | string): string {
  const num = Number(typeof value === 'object' ? value.toString() : value);
  return Number.isFinite(num) ? num.toFixed(3) : '0.000';
}

export function serializeOrderRow(row: OrderExportRecord): string {
  return formatCsvRow([
    row.id,
    row.orderNumber,
    row.branch.code,
    row.branch.name,
    row.orderType,
    row.status,
    row.customerName ?? '',
    row.customerPhone ?? '',
    toFixedMoney(row.subtotal),
    toFixedMoney(row.discountAmount),
    toFixedMoney(row.taxAmount),
    toFixedMoney(row.packagingCharge),
    toFixedMoney(row.deliveryCharge),
    toFixedMoney(row.totalAmount),
    row.couponCode ?? '',
    row.loyaltyPointsRedeemed,
    toFixedMoney(row.loyaltyDiscountAmount),
    row.createdAt.toISOString(),
    row.completedAt ? row.completedAt.toISOString() : '',
    row.cancelledAt ? row.cancelledAt.toISOString() : '',
    row.cancellationReason ?? '',
  ]);
}

export function serializeInvoiceRow(row: InvoiceExportRecord): string {
  return formatCsvRow([
    row.id,
    row.invoiceNumber,
    row.financialYear,
    row.branch.code,
    row.branch.name,
    row.orderId,
    row.order.orderNumber,
    row.buyerName,
    row.buyerGstin ?? '',
    row.sacCode,
    toFixedMoney(row.taxableValue),
    toFixedMoney(row.cgst),
    toFixedMoney(row.sgst),
    toFixedMoney(row.igst),
    toFixedMoney(row.roundOff),
    toFixedMoney(row.total),
    row.issuedAt.toISOString(),
  ]);
}

export function serializeEmployeeRow(row: EmployeeExportRecord): string {
  return formatCsvRow([
    row.id,
    row.employeeCode,
    row.firstName,
    row.lastName,
    row.designation,
    row.employmentStatus,
    row.branch?.code ?? '',
    row.branch?.name ?? '',
    row.phone,
    row.email ?? '',
    toFixedMoney(row.salary),
    row.salaryType,
    row.joiningDate.toISOString(),
    row.userId ?? '',
    row.user ? (typeof row.user.role === 'string' ? row.user.role : row.user.role.name) : '',
    row.user ? (row.user.isActive ? 'ACTIVE' : 'DISABLED') : '',
    row.createdAt.toISOString(),
  ]);
}

export function serializeStockTransactionRow(row: StockTransactionExportRecord): string {
  return formatCsvRow([
    row.id,
    row.createdAt.toISOString(),
    row.branch.code,
    row.branch.name,
    row.ingredientId,
    row.ingredient.name,
    row.type,
    toFixedQty(row.quantity),
    row.unit,
    row.referenceId ?? '',
    row.reason ?? '',
    row.note ?? '',
    row.performedBy,
  ]);
}

/**
 * Pure cursor-paginated CSV chunk generator usable in unit tests, CLI scripts, and
 * Next.js ReadableStream responses without ever materializing all database rows in memory.
 */
export async function* streamCsvChunksWithCursor<T extends { id: string }>(options: {
  headerRow: string;
  batchSize?: number;
  fetchPage: (cursor: string | undefined, take: number) => Promise<T[]>;
  serializeRow: (item: T) => string;
  includeUtf8Bom?: boolean;
}): AsyncGenerator<string, void, unknown> {
  const batchSize = Math.max(1, Math.min(options.batchSize ?? DEFAULT_EXPORT_BATCH_SIZE, 1000));
  const prefix = options.includeUtf8Bom ? '\uFEFF' : '';
  yield `${prefix}${options.headerRow}`;

  let cursor: string | undefined = undefined;
  while (true) {
    const rows = await options.fetchPage(cursor, batchSize);
    if (rows.length === 0) {
      break;
    }

    let chunk = '';
    for (const row of rows) {
      chunk += options.serializeRow(row);
    }
    yield chunk;

    if (rows.length < batchSize) {
      break;
    }
    cursor = rows[rows.length - 1]?.id;
    if (!cursor) {
      break;
    }
  }
}
