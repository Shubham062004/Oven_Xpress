import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { OrderStatus } from '@prisma/client';
import { getSetting } from '@/lib/settings/settings-service';
import { getPublicBusinessInfo } from '@/lib/settings/business-info';
import { ensureInvoiceSchema } from './invoice-schema-ensure';
import {
  computeGstInvoiceBreakdownFromStoredOrder,
  deriveBranchInvoicePrefix,
  extractGstInvoiceSequence,
  formatGstInvoiceNumber,
  getIndianFinancialYearLabel,
  type GstCsvExportRow,
} from './invoice-core';

export interface PrintableGstInvoiceData {
  invoice: {
    id: string;
    invoiceNumber: string;
    financialYear: string;
    issuedAt: string;
    sacCode: string;
    buyerName: string;
    buyerGstin: string | null;
    taxableValue: number;
    cgst: number;
    sgst: number;
    igst: number;
    roundOff: number;
    total: number;
  };
  seller: {
    brandName: string;
    legalName: string | null;
    gstin: string | null;
    fssai: string | null;
    address: string;
    state: string;
    phone: string | null;
    email: string | null;
  };
  order: {
    id: string;
    orderNumber: string;
    orderType: string;
    status: OrderStatus;
    createdAt: string;
    subtotal: number;
    discountAmount: number;
    packagingCharge: number;
    deliveryCharge: number;
    taxAmount: number;
    totalAmount: number;
    couponCode: string | null;
    paymentMethod: string;
    paymentStatus: string;
    items: {
      id: string;
      itemName: string;
      variantName: string | null;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
    }[];
  };
  branch: {
    id: string;
    name: string;
    code: string;
    address: string;
    city: string;
    state: string | null;
    phone: string | null;
  };
}

/**
 * Generates (idempotently) a sequential GST invoice for an eligible order inside an
 * advisory-locked transaction. Uses only the stored Order amounts.
 * Returns null if GST_INVOICES_ENABLED is OFF or order is cancelled/unpaid-pending.
 */
export async function ensureOrderInvoice(
  orderId: string,
  deps?: { bypassFeatureFlag?: boolean }
) {
  try {
    const enabled =
      deps?.bypassFeatureFlag || Boolean(await getSetting<boolean>('GST_INVOICES_ENABLED'));
    if (!enabled) {
      return null;
    }

    await ensureInvoiceSchema();

    const existing = await prisma.invoice.findUnique({
      where: { orderId },
    });
    if (existing) {
      return existing;
    }

    const businessInfo = await getPublicBusinessInfo();

    return await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          branch: {
            select: {
              id: true,
              code: true,
              name: true,
              state: true,
            },
          },
        },
      });

      if (!order) return null;
      if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.REFUNDED) {
        return null;
      }

      const fyLabel = getIndianFinancialYearLabel(order.completedAt ?? order.createdAt);
      const lockKey = `ox_inv:${order.branchId}:${fyLabel}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

      const recheck = await tx.invoice.findUnique({ where: { orderId: order.id } });
      if (recheck) return recheck;

      const branchInvoicesInFy = await tx.invoice.findMany({
        where: {
          branchId: order.branchId,
          financialYear: fyLabel,
        },
        orderBy: { issuedAt: 'desc' },
        take: 100,
        select: { invoiceNumber: true },
      });

      let maxSeq = 0;
      for (const inv of branchInvoicesInFy) {
        const seq = extractGstInvoiceSequence(inv.invoiceNumber, fyLabel);
        if (seq > maxSeq) maxSeq = seq;
      }

      const prefix = deriveBranchInvoicePrefix(order.branch.code, order.branch.name);
      const invoiceNumber = formatGstInvoiceNumber(prefix, fyLabel, maxSeq + 1);

      const sellerState = (businessInfo.state || 'Punjab').trim().toLowerCase();
      const branchState = (order.branch.state || sellerState).trim().toLowerCase();
      const isIntraState = sellerState === branchState;

      const breakdown = computeGstInvoiceBreakdownFromStoredOrder({
        subtotal: Number(order.subtotal),
        discountAmount: Number(order.discountAmount),
        packagingCharge: Number(order.packagingCharge ?? 0),
        deliveryCharge: Number(order.deliveryCharge ?? 0),
        taxAmount: Number(order.taxAmount),
        totalAmount: Number(order.totalAmount),
        isIntraState,
      });

      // // TODO(payments): generate Credit Note adjustment document if a post-payment Razorpay refund occurs after invoice issuance

      return await tx.invoice.create({
        data: {
          invoiceNumber,
          financialYear: fyLabel,
          branchId: order.branchId,
          orderId: order.id,
          buyerName: (order.customerName || 'Walk-in / Guest Customer').trim(),
          buyerGstin: order.buyerGstin || null,
          sacCode: businessInfo.sacCode || '996331',
          taxableValue: breakdown.taxableValue,
          cgst: breakdown.cgst,
          sgst: breakdown.sgst,
          igst: breakdown.igst,
          roundOff: breakdown.roundOff,
          total: breakdown.total,
          issuedAt: order.completedAt ?? new Date(),
        },
      });
    });
  } catch (err) {
    console.error('[Invoice] Non-blocking invoice issuance failed:', err);
    return null;
  }
}

export async function getPrintableInvoiceForOrder(params: {
  orderIdOrNumber: string;
  allowAutoIssue?: boolean;
}): Promise<PrintableGstInvoiceData | null> {
  const enabled = Boolean(await getSetting<boolean>('GST_INVOICES_ENABLED'));
  if (!enabled) {
    return null;
  }

  await ensureInvoiceSchema();

  const order = await prisma.order.findFirst({
    where: {
      OR: [{ id: params.orderIdOrNumber }, { orderNumber: params.orderIdOrNumber }],
    },
    include: {
      branch: {
        select: {
          id: true,
          name: true,
          code: true,
          address: true,
          city: true,
          state: true,
          phone: true,
        },
      },
      items: {
        select: {
          id: true,
          itemName: true,
          variantName: true,
          quantity: true,
          unitPrice: true,
          totalPrice: true,
        },
      },
      payments: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { method: true, status: true },
      },
      invoice: true,
    },
  });

  if (!order) return null;

  let invoiceRecord = order.invoice;
  if (!invoiceRecord && params.allowAutoIssue !== false) {
    invoiceRecord = await ensureOrderInvoice(order.id);
  }
  if (!invoiceRecord) return null;

  const businessInfo = await getPublicBusinessInfo();
  const sellerAddress =
    businessInfo.fullAddress || `${order.branch.address}, ${order.branch.city}`;

  return {
    invoice: {
      id: invoiceRecord.id,
      invoiceNumber: invoiceRecord.invoiceNumber,
      financialYear: invoiceRecord.financialYear,
      issuedAt: invoiceRecord.issuedAt.toISOString(),
      sacCode: invoiceRecord.sacCode,
      buyerName: invoiceRecord.buyerName,
      buyerGstin: invoiceRecord.buyerGstin,
      taxableValue: Number(invoiceRecord.taxableValue),
      cgst: Number(invoiceRecord.cgst),
      sgst: Number(invoiceRecord.sgst),
      igst: Number(invoiceRecord.igst),
      roundOff: Number(invoiceRecord.roundOff),
      total: Number(invoiceRecord.total),
    },
    seller: {
      brandName: businessInfo.brandName,
      legalName: businessInfo.legalName,
      gstin: businessInfo.gstin,
      fssai: businessInfo.fssai,
      address: sellerAddress,
      state: businessInfo.state || order.branch.state || 'Punjab',
      phone: businessInfo.supportPhone || order.branch.phone,
      email: businessInfo.supportEmail,
    },
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      status: order.status,
      createdAt: order.createdAt.toISOString(),
      subtotal: Number(order.subtotal),
      discountAmount: Number(order.discountAmount),
      packagingCharge: Number(order.packagingCharge ?? 0),
      deliveryCharge: Number(order.deliveryCharge),
      taxAmount: Number(order.taxAmount),
      totalAmount: Number(order.totalAmount),
      couponCode: order.couponCode,
      paymentMethod: order.payments[0]?.method || 'CASH',
      paymentStatus: order.payments[0]?.status || 'PENDING',
      items: order.items.map((it) => ({
        id: it.id,
        itemName: it.itemName,
        variantName: it.variantName,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice),
        totalPrice: Number(it.totalPrice),
      })),
    },
    branch: order.branch,
  };
}

export async function getMonthlyInvoicesForCsvExport(params: {
  year: number;
  month: number; // 1..12
  branchId?: string | null;
}): Promise<GstCsvExportRow[]> {
  await ensureInvoiceSchema();

  const mm = String(Math.max(1, Math.min(12, Math.floor(params.month)))).padStart(2, '0');
  const startIst = new Date(`${params.year}-${mm}-01T00:00:00+05:30`);
  const nextMonthYear = params.month === 12 ? params.year + 1 : params.year;
  const nextMm = String(params.month === 12 ? 1 : params.month + 1).padStart(2, '0');
  const endIst = new Date(`${nextMonthYear}-${nextMm}-01T00:00:00+05:30`);

  const rows = await prisma.invoice.findMany({
    where: {
      ...(params.branchId ? { branchId: params.branchId } : {}),
      issuedAt: {
        gte: startIst,
        lt: endIst,
      },
    },
    orderBy: [{ issuedAt: 'asc' }, { invoiceNumber: 'asc' }],
    include: {
      branch: { select: { name: true } },
      order: { select: { orderNumber: true } },
    },
  });

  return rows.map((row) => ({
    invoiceNumber: row.invoiceNumber,
    financialYear: row.financialYear,
    issuedAtIso: row.issuedAt.toISOString(),
    orderNumber: row.order.orderNumber,
    branchName: row.branch.name,
    buyerName: row.buyerName,
    buyerGstin: row.buyerGstin,
    sacCode: row.sacCode,
    taxableValue: Number(row.taxableValue),
    cgst: Number(row.cgst),
    sgst: Number(row.sgst),
    igst: Number(row.igst),
    roundOff: Number(row.roundOff),
    total: Number(row.total),
  }));
}
