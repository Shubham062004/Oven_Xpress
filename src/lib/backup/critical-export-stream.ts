import type { PrismaClient } from '@prisma/client';
import {
  DEFAULT_EXPORT_BATCH_SIZE,
  getCsvHeaderRow,
  serializeEmployeeRow,
  serializeInvoiceRow,
  serializeOrderRow,
  serializeStockTransactionRow,
  streamCsvChunksWithCursor,
  type CriticalBackupDataset,
  type EmployeeExportRecord,
  type InvoiceExportRecord,
  type OrderExportRecord,
  type StockTransactionExportRecord,
} from './critical-export-core';

export interface CriticalBackupStreamOptions {
  dataset: CriticalBackupDataset;
  branchId?: string | null;
  batchSize?: number;
  includeUtf8Bom?: boolean;
}

/**
 * Yields CSV chunks for the requested critical dataset using Prisma cursor pagination.
 * Each batch (default 250 rows) is serialized and discarded before fetching the next page,
 * keeping server/CLI memory bounded regardless of total historical table size.
 */
export async function* streamCriticalBackupCsv(
  db: Pick<PrismaClient, 'order' | 'invoice' | 'employee' | 'stockTransaction'>,
  options: CriticalBackupStreamOptions
): AsyncGenerator<string, void, unknown> {
  const batchSize = options.batchSize ?? DEFAULT_EXPORT_BATCH_SIZE;
  const branchFilter = options.branchId ? { branchId: options.branchId } : {};

  switch (options.dataset) {
    case 'orders': {
      yield* streamCsvChunksWithCursor<OrderExportRecord>({
        headerRow: getCsvHeaderRow('orders'),
        batchSize,
        includeUtf8Bom: options.includeUtf8Bom,
        serializeRow: serializeOrderRow,
        fetchPage: (cursor, take) =>
          db.order.findMany({
            where: branchFilter,
            take,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            orderBy: { id: 'asc' },
            select: {
              id: true,
              orderNumber: true,
              orderType: true,
              status: true,
              customerName: true,
              customerPhone: true,
              subtotal: true,
              discountAmount: true,
              taxAmount: true,
              packagingCharge: true,
              deliveryCharge: true,
              totalAmount: true,
              couponCode: true,
              loyaltyPointsRedeemed: true,
              loyaltyDiscountAmount: true,
              createdAt: true,
              completedAt: true,
              cancelledAt: true,
              cancellationReason: true,
              branch: { select: { code: true, name: true } },
            },
          }),
      });
      return;
    }

    case 'invoices': {
      yield* streamCsvChunksWithCursor<InvoiceExportRecord>({
        headerRow: getCsvHeaderRow('invoices'),
        batchSize,
        includeUtf8Bom: options.includeUtf8Bom,
        serializeRow: serializeInvoiceRow,
        fetchPage: (cursor, take) =>
          db.invoice.findMany({
            where: branchFilter,
            take,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            orderBy: { id: 'asc' },
            select: {
              id: true,
              invoiceNumber: true,
              financialYear: true,
              orderId: true,
              buyerName: true,
              buyerGstin: true,
              sacCode: true,
              taxableValue: true,
              cgst: true,
              sgst: true,
              igst: true,
              roundOff: true,
              total: true,
              issuedAt: true,
              branch: { select: { code: true, name: true } },
              order: { select: { orderNumber: true } },
            },
          }),
      });
      return;
    }

    case 'employees': {
      yield* streamCsvChunksWithCursor<EmployeeExportRecord>({
        headerRow: getCsvHeaderRow('employees'),
        batchSize,
        includeUtf8Bom: options.includeUtf8Bom,
        serializeRow: serializeEmployeeRow,
        fetchPage: (cursor, take) =>
          db.employee.findMany({
            where: branchFilter,
            take,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            orderBy: { id: 'asc' },
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
              designation: true,
              employmentStatus: true,
              phone: true,
              email: true,
              salary: true,
              salaryType: true,
              joiningDate: true,
              userId: true,
              createdAt: true,
              branch: { select: { code: true, name: true } },
              user: { select: { isActive: true, role: { select: { name: true } } } },
            },
          }),
      });
      return;
    }

    case 'inventory_ledger': {
      yield* streamCsvChunksWithCursor<StockTransactionExportRecord>({
        headerRow: getCsvHeaderRow('inventory_ledger'),
        batchSize,
        includeUtf8Bom: options.includeUtf8Bom,
        serializeRow: serializeStockTransactionRow,
        fetchPage: (cursor, take) =>
          db.stockTransaction.findMany({
            where: branchFilter,
            take,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            orderBy: { id: 'asc' },
            select: {
              id: true,
              createdAt: true,
              ingredientId: true,
              type: true,
              quantity: true,
              unit: true,
              referenceId: true,
              reason: true,
              note: true,
              performedBy: true,
              branch: { select: { code: true, name: true } },
              ingredient: { select: { name: true } },
            },
          }),
      });
      return;
    }
  }
}
