import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNightlyExecutiveEmailHtml,
  buildNightlySummaryFromReports,
  buildNightlyWhatsAppBodyValues,
  shouldTriggerNightlyReportAtIST,
} from '../src/lib/reports/nightly-summary-core';
import type {
  AttendanceReportSummary,
  InventoryReportRow,
  InventoryReportSummary,
  OrdersReportSummary,
  ProductsReportRow,
  SalesReportSummary,
  WastageReportSummary,
} from '../src/lib/reports/types';

describe('Nightly Owner summary schedule and report parity', () => {
  it('evaluates Asia/Kolkata schedule gates accurately regardless of host timezone', () => {
    // 23:29 IST = 17:59 UTC
    const beforeTrigger = new Date(Date.UTC(2026, 11, 17, 17, 59, 0));
    const resBefore = shouldTriggerNightlyReportAtIST({
      now: beforeTrigger,
      scheduledTimeHHmm: '23:30',
    });
    assert.equal(resBefore.due, false);
    assert.equal(resBefore.targetDateIST, '2026-12-17');

    // 23:30 IST = 18:00 UTC
    const exactTrigger = new Date(Date.UTC(2026, 11, 17, 18, 0, 0));
    const resExact = shouldTriggerNightlyReportAtIST({
      now: exactTrigger,
      scheduledTimeHHmm: '23:30',
    });
    assert.equal(resExact.due, true);
    assert.equal(resExact.targetDateIST, '2026-12-17');

    // 00:15 IST next day (18:45 UTC) falls inside 90m grace window for 2026-12-17
    const postMidnight = new Date(Date.UTC(2026, 11, 17, 18, 45, 0));
    const resGrace = shouldTriggerNightlyReportAtIST({
      now: postMidnight,
      scheduledTimeHHmm: '23:30',
      postMidnightGraceMinutes: 90,
    });
    assert.equal(resGrace.due, true);
    assert.equal(resGrace.targetDateIST, '2026-12-17');
  });

  it('maintains 100% parity with underlying Sales, Orders, Products, Inventory, Wastage, and Attendance reports', () => {
    const salesSummary: SalesReportSummary = {
      totalOrders: 42,
      grossSales: 14850,
      discounts: 750,
      refunds: 199,
      netSales: 13901,
      averageOrderValue: 331,
    };
    const ordersSummary: OrdersReportSummary = {
      totalOrders: 45,
      completedOrders: 42,
      cancelledOrders: 3,
      totalAmount: 14850,
      totalDiscounts: 750,
      totalNet: 14100,
      averageOrderTotal: 330,
    };
    const productsRows: ProductsReportRow[] = [
      { menuItemId: 'm1', menuItemName: 'Classic Margherita', categoryName: 'Pizzas', branchName: 'Food Square', quantitySold: 28, grossSales: 5572, discounts: 0, netSales: 5572 },
      { menuItemId: 'm2', menuItemName: 'Garlic Bread', categoryName: 'Breads', branchName: 'Food Square', quantitySold: 19, grossSales: 2451, discounts: 0, netSales: 2451 },
      { menuItemId: 'm3', menuItemName: 'Chicken Tikka Pizza', categoryName: 'Pizzas', branchName: 'Food Square', quantitySold: 15, grossSales: 4485, discounts: 0, netSales: 4485 },
      { menuItemId: 'm4', menuItemName: 'Cold Coffee', categoryName: 'Beverages', branchName: 'Food Square', quantitySold: 14, grossSales: 1386, discounts: 0, netSales: 1386 },
      { menuItemId: 'm5', menuItemName: 'Peri Peri Fries', categoryName: 'Sides', branchName: 'Food Square', quantitySold: 11, grossSales: 979, discounts: 0, netSales: 979 },
      { menuItemId: 'm6', menuItemName: 'Choco Brownie', categoryName: 'Desserts', branchName: 'Food Square', quantitySold: 4, grossSales: 476, discounts: 0, netSales: 476 },
    ];
    const inventoryRows: InventoryReportRow[] = [
      { id: 'i1', branchId: 'b1', branchName: 'Food Square', ingredientId: 'ing1', ingredientName: 'Mozzarella Cheese', categoryName: 'Ingredients', unit: 'KG', currentStock: 1.5, minStock: 5, reorderLevel: 8, status: 'LOW_STOCK', lastMovementDate: null },
      { id: 'i2', branchId: 'b1', branchName: 'Food Square', ingredientId: 'ing2', ingredientName: 'Fresh Basil', categoryName: 'Ingredients', unit: 'KG', currentStock: 0, minStock: 1, reorderLevel: 2, status: 'OUT_OF_STOCK', lastMovementDate: null },
      { id: 'i3', branchId: 'b1', branchName: 'Food Square', ingredientId: 'ing3', ingredientName: 'Flour', categoryName: 'Ingredients', unit: 'KG', currentStock: 40, minStock: 10, reorderLevel: 15, status: 'IN_STOCK', lastMovementDate: null },
    ];
    const inventorySummary: InventoryReportSummary = {
      totalIngredients: 3,
      inStockCount: 1,
      lowStockCount: 1,
      outOfStockCount: 1,
      totalMovementsCount: 12,
    };
    const wastageSummary: WastageReportSummary = {
      totalEvents: 2,
      totalQuantity: 1.25,
      byReason: [],
      byIngredient: [],
    };
    const attendanceSummary: AttendanceReportSummary = {
      totalRecords: 6,
      presentCount: 5,
      absentCount: 0,
      halfDayCount: 0,
      leaveCount: 1,
      lateArrivalsCount: 1,
      earlyDeparturesCount: 0,
    };

    const digest = buildNightlySummaryFromReports({
      branchId: 'b1',
      branchName: 'Food Square (LPU)',
      branchCode: 'FS-LPU',
      reportDateIST: '2026-12-17',
      salesSummary,
      ordersSummary,
      productsRows,
      tenders: [
        { method: 'UPI', count: 31, amount: 11200 },
        { method: 'CASH', count: 11, amount: 2701 },
      ],
      inventoryRows,
      inventorySummary,
      wastageSummary,
      attendanceSummary,
    });

    assert.equal(digest.sales.netRevenue, salesSummary.netSales);
    assert.equal(digest.sales.discounts, salesSummary.discounts);
    assert.equal(digest.sales.completedOrders, ordersSummary.completedOrders);
    assert.equal(digest.sales.cancelledOrders, ordersSummary.cancelledOrders);
    assert.equal(digest.topItems.length, 5);
    assert.equal(digest.topItems[0].name, 'Classic Margherita');
    assert.equal(digest.inventory.flaggedItems.length, 2);
    assert.equal(digest.wastage.totalEvents, 2);
    assert.equal(digest.attendance.presentCount, 5);

    const waValues = buildNightlyWhatsAppBodyValues(digest);
    assert.equal(waValues.length, 6);
    assert.match(waValues[2], /42 completed \/ 3 cancelled/);
    assert.match(waValues[3], /13,901/);

    const email = buildNightlyExecutiveEmailHtml({
      summaries: [digest],
      reportDateIST: '2026-12-17',
      generatedAtLabel: '23:30 IST',
      businessLegalName: 'Oven Xpress Foods',
    });
    assert.match(email.subject, /2026-12-17/);
    assert.match(email.html, /Food Square \(LPU\)/);
    assert.match(email.html, /Mozzarella Cheese/);
    assert.match(email.text, /Total|Classic Margherita/i);
  });
});
