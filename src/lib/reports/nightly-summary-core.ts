import { getISTDateParts } from '@/lib/customer/branch-utils';
import { formatDateIST, shiftISTDateStr } from './ist-date-utils';
import { formatCurrency } from '@/lib/utils/currency';
import type {
  AttendanceReportSummary,
  InventoryReportRow,
  InventoryReportSummary,
  OrdersReportSummary,
  ProductsReportRow,
  SalesReportSummary,
  WastageReportSummary,
} from './types';

export interface NightlyTenderSplitItem {
  method: string;
  count: number;
  amount: number;
}

export interface BranchNightlySummaryData {
  branchId: string;
  branchName: string;
  branchCode: string;
  reportDateIST: string;
  sales: {
    totalOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    grossSales: number;
    discounts: number;
    refunds: number;
    netRevenue: number;
    averageOrderValue: number;
  };
  tenders: NightlyTenderSplitItem[];
  topItems: Array<{
    name: string;
    quantitySold: number;
    netSales: number;
  }>;
  inventory: {
    lowStockCount: number;
    outOfStockCount: number;
    flaggedItems: Array<{
      name: string;
      currentStock: number;
      minStock: number;
      unit: string;
      status: string;
    }>;
  };
  wastage: {
    totalEvents: number;
    totalQuantity: number;
  };
  attendance: {
    totalRecords: number;
    presentCount: number;
    lateArrivalsCount: number;
    leaveCount: number;
    absentCount: number;
  };
}

export function parseNightlyScheduleTime(hhmm?: string | null): {
  hours: number;
  minutes: number;
} {
  const match = (hhmm || '').trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) {
    return { hours: 23, minutes: 30 };
  }
  return {
    hours: Number(match[1]),
    minutes: Number(match[2]),
  };
}

/**
 * Evaluates in explicit Asia/Kolkata (IST) time whether the nightly report window
 * has opened for today (or within the overnight grace window for yesterday if run just past midnight).
 */
export function shouldTriggerNightlyReportAtIST(params?: {
  now?: Date;
  scheduledTimeHHmm?: string | null;
  postMidnightGraceMinutes?: number;
}): {
  due: boolean;
  targetDateIST: string;
  istTimeLabel: string;
} {
  const now = params?.now ?? new Date();
  const istParts = getISTDateParts(now);
  const todayIST = formatDateIST(now);
  const istMinutes = istParts.hours * 60 + istParts.minutes;
  const scheduled = parseNightlyScheduleTime(params?.scheduledTimeHHmm);
  const scheduledMinutes = scheduled.hours * 60 + scheduled.minutes;
  const graceMinutes = Math.max(0, Math.min(180, params?.postMidnightGraceMinutes ?? 90));
  const istTimeLabel = `${String(istParts.hours).padStart(2, '0')}:${String(
    istParts.minutes
  ).padStart(2, '0')} IST`;

  if (istMinutes >= scheduledMinutes) {
    return {
      due: true,
      targetDateIST: todayIST,
      istTimeLabel,
    };
  }

  // Handle late cron triggers slightly after midnight IST for late-evening schedules (e.g. 23:30 IST cron running at 00:05 IST)
  const minutesSinceYesterdaySchedule = 1440 - scheduledMinutes + istMinutes;
  if (
    scheduledMinutes >= 20 * 60 &&
    istParts.hours < 3 &&
    minutesSinceYesterdaySchedule <= graceMinutes
  ) {
    return {
      due: true,
      targetDateIST: shiftISTDateStr(todayIST, -1),
      istTimeLabel,
    };
  }

  return {
    due: false,
    targetDateIST: todayIST,
    istTimeLabel,
  };
}

export function buildNightlySummaryFromReports(params: {
  branchId: string;
  branchName: string;
  branchCode: string;
  reportDateIST: string;
  salesSummary: SalesReportSummary;
  ordersSummary: OrdersReportSummary;
  productsRows: ProductsReportRow[];
  tenders: NightlyTenderSplitItem[];
  inventoryRows: InventoryReportRow[];
  inventorySummary: InventoryReportSummary;
  wastageSummary: WastageReportSummary;
  attendanceSummary: AttendanceReportSummary;
}): BranchNightlySummaryData {
  const topItems = [...params.productsRows]
    .sort((a, b) => b.quantitySold - a.quantitySold || b.netSales - a.netSales)
    .slice(0, 5)
    .map((p) => ({
      name: p.menuItemName,
      quantitySold: p.quantitySold,
      netSales: Number(p.netSales.toFixed(2)),
    }));

  const flaggedItems = params.inventoryRows
    .filter((i) => i.status === 'LOW_STOCK' || i.status === 'OUT_OF_STOCK')
    .slice(0, 8)
    .map((i) => ({
      name: i.ingredientName,
      currentStock: i.currentStock,
      minStock: i.minStock,
      unit: i.unit,
      status: i.status,
    }));

  return {
    branchId: params.branchId,
    branchName: params.branchName,
    branchCode: params.branchCode,
    reportDateIST: params.reportDateIST,
    sales: {
      totalOrders: params.ordersSummary.totalOrders,
      completedOrders: params.ordersSummary.completedOrders,
      cancelledOrders: params.ordersSummary.cancelledOrders,
      grossSales: Number(params.salesSummary.grossSales.toFixed(2)),
      discounts: Number(params.salesSummary.discounts.toFixed(2)),
      refunds: Number(params.salesSummary.refunds.toFixed(2)),
      netRevenue: Number(params.salesSummary.netSales.toFixed(2)),
      averageOrderValue: Number(params.salesSummary.averageOrderValue.toFixed(2)),
    },
    tenders: params.tenders.map((t) => ({
      method: t.method,
      count: t.count,
      amount: Number(t.amount.toFixed(2)),
    })),
    topItems,
    inventory: {
      lowStockCount: params.inventorySummary.lowStockCount,
      outOfStockCount: params.inventorySummary.outOfStockCount,
      flaggedItems,
    },
    wastage: {
      totalEvents: params.wastageSummary.totalEvents,
      totalQuantity: Number(params.wastageSummary.totalQuantity.toFixed(2)),
    },
    attendance: {
      totalRecords: params.attendanceSummary.totalRecords,
      presentCount: params.attendanceSummary.presentCount,
      lateArrivalsCount: params.attendanceSummary.lateArrivalsCount,
      leaveCount: params.attendanceSummary.leaveCount,
      absentCount: params.attendanceSummary.absentCount,
    },
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildNightlyWhatsAppBodyValues(
  summary: BranchNightlySummaryData
): string[] {
  const topLine =
    summary.topItems.length > 0
      ? summary.topItems
          .slice(0, 3)
          .map((t) => `${t.name} x${t.quantitySold}`)
          .join(', ')
      : 'No item sales recorded';

  const tenderLine =
    summary.tenders.length > 0
      ? summary.tenders
          .map((t) => `${t.method}: ${formatCurrency(t.amount)}`)
          .join(' | ')
      : '₹0 collected';

  const stockAlerts =
    summary.inventory.outOfStockCount + summary.inventory.lowStockCount;

  return [
    summary.branchName,
    summary.reportDateIST,
    `${summary.sales.completedOrders} completed / ${summary.sales.cancelledOrders} cancelled`,
    `${formatCurrency(summary.sales.netRevenue)} (Discounts: ${formatCurrency(summary.sales.discounts)})`,
    `${tenderLine} | Top: ${topLine}`,
    `Low/OOS Stock: ${stockAlerts} | Wastage events: ${summary.wastage.totalEvents} | Present: ${summary.attendance.presentCount}`,
  ];
}

export function buildNightlyExecutiveEmailHtml(params: {
  summaries: BranchNightlySummaryData[];
  reportDateIST: string;
  generatedAtLabel: string;
  businessLegalName: string;
}): {
  subject: string;
  html: string;
  text: string;
} {
  const totals = params.summaries.reduce(
    (acc, s) => {
      acc.orders += s.sales.totalOrders;
      acc.completed += s.sales.completedOrders;
      acc.cancelled += s.sales.cancelledOrders;
      acc.netRevenue += s.sales.netRevenue;
      acc.discounts += s.sales.discounts;
      acc.lowStock += s.inventory.lowStockCount + s.inventory.outOfStockCount;
      return acc;
    },
    { orders: 0, completed: 0, cancelled: 0, netRevenue: 0, discounts: 0, lowStock: 0 }
  );

  const subject = `[${params.businessLegalName}] Nightly Closing Summary (${params.reportDateIST}) • ${formatCurrency(totals.netRevenue)}`;

  const branchBlocksHtml = params.summaries
    .map((s) => {
      const tendersHtml =
        s.tenders.length > 0
          ? s.tenders
              .map(
                (t) =>
                  `<li><strong>${escapeHtml(t.method)}:</strong> ${t.count} tx &bull; ${escapeHtml(
                    formatCurrency(t.amount)
                  )}</li>`
              )
              .join('')
          : '<li>No successful payments captured today.</li>';

      const topItemsHtml =
        s.topItems.length > 0
          ? s.topItems
              .map(
                (item, idx) =>
                  `<tr><td style="padding:6px 8px;border-bottom:1px solid #ece7e2;">${idx + 1}. ${escapeHtml(
                    item.name
                  )}</td><td style="padding:6px 8px;border-bottom:1px solid #ece7e2;text-align:right;">${
                    item.quantitySold
                  }</td><td style="padding:6px 8px;border-bottom:1px solid #ece7e2;text-align:right;">${escapeHtml(
                    formatCurrency(item.netSales)
                  )}</td></tr>`
              )
              .join('')
          : '<tr><td colspan="3" style="padding:8px;color:#78716c;">No item sales today.</td></tr>';

      const stockHtml =
        s.inventory.flaggedItems.length > 0
          ? s.inventory.flaggedItems
              .map(
                (st) =>
                  `<li><strong>${escapeHtml(st.name)}</strong>: ${st.currentStock} ${escapeHtml(
                    st.unit
                  )} (${escapeHtml(st.status)}, min ${st.minStock})</li>`
              )
              .join('')
          : '<li>All tracked ingredients above minimum stock level.</li>';

      return `
        <div style="margin-top:20px;border:1px solid #e7e2dc;border-radius:12px;padding:18px;background:#ffffff;">
          <h2 style="margin:0 0 10px 0;font-size:17px;color:#1c1917;">
            ${escapeHtml(s.branchName)} (${escapeHtml(s.branchCode)})
          </h2>
          <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:12px;">
            <tr>
              <td style="padding:6px;background:#faf7f5;border-radius:6px;">
                <div style="color:#78716c;font-size:11px;">Net Revenue</div>
                <div style="font-size:16px;font-weight:700;color:#1c1917;">${escapeHtml(
                  formatCurrency(s.sales.netRevenue)
                )}</div>
              </td>
              <td style="padding:6px;background:#faf7f5;border-radius:6px;">
                <div style="color:#78716c;font-size:11px;">Orders (Done / Cancelled)</div>
                <div style="font-size:16px;font-weight:700;color:#1c1917;">${
                  s.sales.totalOrders
                } (${s.sales.completedOrders} / ${s.sales.cancelledOrders})</div>
              </td>
              <td style="padding:6px;background:#faf7f5;border-radius:6px;">
                <div style="color:#78716c;font-size:11px;">Discounts / Refunds</div>
                <div style="font-size:15px;font-weight:700;color:#b45309;">${escapeHtml(
                  formatCurrency(s.sales.discounts)
                )} / ${escapeHtml(formatCurrency(s.sales.refunds))}</div>
              </td>
            </tr>
          </table>

          <p style="margin:12px 0 4px 0;font-size:12px;font-weight:700;color:#44403c;text-transform:uppercase;">Payment Tender Split</p>
          <ul style="margin:0 0 12px 18px;padding:0;font-size:13px;color:#292524;">${tendersHtml}</ul>

          <p style="margin:12px 0 6px 0;font-size:12px;font-weight:700;color:#44403c;text-transform:uppercase;">Top 5 Items</p>
          <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:12px;">
            <thead>
              <tr style="background:#f5f0eb;color:#57534e;">
                <th style="padding:6px 8px;text-align:left;">Item</th>
                <th style="padding:6px 8px;text-align:right;">Qty</th>
                <th style="padding:6px 8px;text-align:right;">Revenue</th>
              </tr>
            </thead>
            <tbody>${topItemsHtml}</tbody>
          </table>

          <p style="margin:12px 0 4px 0;font-size:12px;font-weight:700;color:#44403c;text-transform:uppercase;">
            Low / Out-of-Stock Alerts (${s.inventory.outOfStockCount} OOS, ${s.inventory.lowStockCount} Low)
          </p>
          <ul style="margin:0 0 12px 18px;padding:0;font-size:13px;color:#292524;">${stockHtml}</ul>

          <p style="margin:10px 0 0 0;font-size:12px;color:#57534e;">
            <strong>Wastage:</strong> ${s.wastage.totalEvents} events (${s.wastage.totalQuantity} units) &nbsp;|&nbsp;
            <strong>Attendance:</strong> ${s.attendance.presentCount} present, ${s.attendance.lateArrivalsCount} late, ${s.attendance.leaveCount} on leave, ${s.attendance.absentCount} absent
          </p>
        </div>
      `;
    })
    .join('\n');

  const html = `
    <!doctype html>
    <html>
      <body style="margin:0;padding:20px;background:#f4f1ee;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917;">
        <div style="max-width:680px;margin:0 auto;">
          <div style="background:#130d0b;color:#f5f5f4;padding:20px 22px;border-radius:12px;">
            <p style="margin:0;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#f97316;font-weight:700;">
              ${escapeHtml(params.businessLegalName)} • Nightly Executive Digest
            </p>
            <h1 style="margin:6px 0 4px 0;font-size:22px;">Closing Summary — ${escapeHtml(
              params.reportDateIST
            )}</h1>
            <p style="margin:0;font-size:13px;color:#d6d3d1;">
              Net Revenue: <strong style="color:#ffffff;">${escapeHtml(
                formatCurrency(totals.netRevenue)
              )}</strong> &bull;
              Orders: <strong>${totals.orders}</strong> (${totals.completed} completed, ${
                totals.cancelled
              } cancelled) &bull;
              Low/OOS Alerts: <strong>${totals.lowStock}</strong>
            </p>
          </div>
          ${branchBlocksHtml}
          <p style="margin:18px 0 0 0;font-size:11px;color:#78716c;text-align:center;">
            Generated automatically at ${escapeHtml(
              params.generatedAtLabel
            )} IST. Figures match Owner Reports Center.
          </p>
        </div>
      </body>
    </html>
  `;

  const textLines = [
    `${params.businessLegalName} Nightly Summary (${params.reportDateIST})`,
    `Overall Net Revenue: ${formatCurrency(totals.netRevenue)} | Orders: ${totals.orders} (${totals.completed} completed, ${totals.cancelled} cancelled) | Discounts: ${formatCurrency(totals.discounts)}`,
    '',
    ...params.summaries.flatMap((s) => [
      `--- ${s.branchName} (${s.branchCode}) ---`,
      `Revenue: ${formatCurrency(s.sales.netRevenue)} | Gross: ${formatCurrency(s.sales.grossSales)} | Discounts: ${formatCurrency(s.sales.discounts)} | Refunds: ${formatCurrency(s.sales.refunds)}`,
      `Orders: ${s.sales.totalOrders} total, ${s.sales.completedOrders} completed, ${s.sales.cancelledOrders} cancelled`,
      `Tenders: ${s.tenders.map((t) => `${t.method} ${formatCurrency(t.amount)} (${t.count})`).join(', ') || 'None'}`,
      `Top Items: ${s.topItems.map((i) => `${i.name} x${i.quantitySold}`).join(', ') || 'None'}`,
      `Inventory Alerts: ${s.inventory.outOfStockCount} out of stock, ${s.inventory.lowStockCount} low stock`,
      `Wastage: ${s.wastage.totalEvents} events (${s.wastage.totalQuantity} units)`,
      `Attendance: ${s.attendance.presentCount} present, ${s.attendance.lateArrivalsCount} late, ${s.attendance.leaveCount} leave, ${s.attendance.absentCount} absent`,
      '',
    ]),
  ];

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}
