import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCohortRetentionReport,
  buildDishAndCategoryMarginReport,
  calculateDishBomUnitCost,
  convertRecipeQtyToPurchaseUnit,
  formatCohortsCsv,
  formatMarginsCsv,
} from '../src/lib/reports/margin-cohort-core';

test('convertRecipeQtyToPurchaseUnit handles metric conversions and rejects mismatched dimension units', () => {
  assert.equal(convertRecipeQtyToPurchaseUnit(250, 'GRAM', 'KG'), 0.25);
  assert.equal(convertRecipeQtyToPurchaseUnit(500, 'ML', 'LITER'), 0.5);
  assert.equal(convertRecipeQtyToPurchaseUnit(2, 'PIECE', 'PIECE'), 2);
  assert.equal(convertRecipeQtyToPurchaseUnit(100, 'GRAM', 'LITER'), null);
});

test('calculateDishBomUnitCost marks dishes without recipes or missing PO costs as costKnown=false, never Rs 0', () => {
  const noRecipe = calculateDishBomUnitCost([]);
  assert.equal(noRecipe.costKnown, false);
  assert.equal(noRecipe.unitCost, null);

  const missingPrice = calculateDishBomUnitCost([
    {
      ingredientId: 'ing-1',
      ingredientName: 'Truffle Oil',
      recipeQuantity: 10,
      recipeUnit: 'ML',
      latestPurchasePrice: null,
      latestPurchaseUnit: null,
    },
  ]);
  assert.equal(missingPrice.costKnown, false);
  assert.equal(missingPrice.unitCost, null);
  assert.ok(missingPrice.reason?.includes('Truffle Oil'));

  const known = calculateDishBomUnitCost([
    {
      ingredientId: 'ing-flour',
      ingredientName: 'Flour',
      recipeQuantity: 250,
      recipeUnit: 'GRAM',
      latestPurchasePrice: 80, // ₹80/kg -> ₹20
      latestPurchaseUnit: 'KG',
    },
    {
      ingredientId: 'ing-cheese',
      ingredientName: 'Mozzarella',
      recipeQuantity: 100,
      recipeUnit: 'GRAM',
      latestPurchasePrice: 400, // ₹400/kg -> ₹40
      latestPurchaseUnit: 'KG',
    },
  ]);
  assert.equal(known.costKnown, true);
  assert.equal(known.unitCost, 60);
});

test('buildDishAndCategoryMarginReport ranks profit/margin accurately and flags low-margin bestsellers', () => {
  const report = buildDishAndCategoryMarginReport(
    [
      {
        menuItemId: 'item-a',
        itemName: 'Loaded Cheese Burst',
        categoryId: 'cat-pizza',
        categoryName: 'Pizzas',
        isBestseller: true,
        unitsSold: 20,
        revenue: 3000, // stored revenue ₹150/item (different from today menu price!)
        recipeLines: [
          {
            ingredientId: 'ing-1',
            ingredientName: 'Cheese',
            recipeQuantity: 200,
            recipeUnit: 'GRAM',
            latestPurchasePrice: 600, // ₹120 per unit -> 80% cost, 20% margin < 35%
            latestPurchaseUnit: 'KG',
          },
        ],
      },
      {
        menuItemId: 'item-b',
        itemName: 'Classic Margherita',
        categoryId: 'cat-pizza',
        categoryName: 'Pizzas',
        isBestseller: true,
        unitsSold: 25,
        revenue: 5000,
        recipeLines: [
          {
            ingredientId: 'ing-2',
            ingredientName: 'Dough + Sauce',
            recipeQuantity: 1,
            recipeUnit: 'PIECE',
            latestPurchasePrice: 50, // ₹1250 cost, ₹3750 profit, 75% margin
            latestPurchaseUnit: 'PIECE',
          },
        ],
      },
      {
        menuItemId: 'item-c',
        itemName: 'Cold Coffee',
        categoryId: 'cat-bev',
        categoryName: 'Beverages',
        isBestseller: false,
        unitsSold: 10,
        revenue: 900,
        recipeLines: [], // No BOM -> Cost unknown
      },
    ],
    'profit_desc'
  );

  assert.equal(report.dishes[0].menuItemId, 'item-b');
  assert.equal(report.dishes[0].grossProfit, 3750);
  assert.equal(report.dishes[0].grossMarginPct, 75);
  assert.equal(report.dishes[0].isLowMarginBestseller, false);

  assert.equal(report.dishes[1].menuItemId, 'item-a');
  assert.equal(report.dishes[1].estimatedCost, 2400);
  assert.equal(report.dishes[1].grossProfit, 600);
  assert.equal(report.dishes[1].grossMarginPct, 20);
  assert.equal(report.dishes[1].isLowMarginBestseller, true);

  assert.equal(report.dishes[2].menuItemId, 'item-c');
  assert.equal(report.dishes[2].costKnown, false);
  assert.equal(report.dishes[2].grossMarginPct, null);
  assert.equal(report.lowMarginBestsellers.length, 1);

  const csv = formatMarginsCsv(report.dishes);
  assert.ok(csv.includes('Cost unknown'));
  assert.ok(csv.includes('3750.00'));
});

test('buildCohortRetentionReport computes monthly/weekly retention offsets, repeat rate, and avg orders', () => {
  const summary = buildCohortRetentionReport(
    [
      // Customer 1 ordered in Oct, Nov (+1), Dec (+2) -> repeat customer
      { customerKey: 'c1', orderedAt: new Date('2026-10-05T08:00:00Z') },
      { customerKey: 'c1', orderedAt: new Date('2026-11-10T08:00:00Z') },
      { customerKey: 'c1', orderedAt: new Date('2026-12-12T08:00:00Z') },
      // Customer 2 ordered once in Oct -> churned
      { customerKey: 'c2', orderedAt: new Date('2026-10-15T08:00:00Z') },
      // Customer 3 ordered twice in Nov -> repeat customer
      { customerKey: 'c3', orderedAt: new Date('2026-11-02T08:00:00Z') },
      { customerKey: 'c3', orderedAt: new Date('2026-11-20T08:00:00Z') },
    ],
    'month',
    3
  );

  assert.equal(summary.totalCustomers, 3);
  assert.equal(summary.totalOrders, 6);
  assert.equal(summary.repeatCustomers, 2);
  assert.equal(summary.repeatRatePct, 66.7);
  assert.equal(summary.avgOrdersPerCustomer, 2);
  assert.equal(summary.rows.length, 2); // Oct cohort & Nov cohort

  const octCohort = summary.rows[0];
  assert.equal(octCohort.cohortSize, 2);
  assert.equal(octCohort.cells[0].retentionPct, 100); // M+0
  assert.equal(octCohort.cells[1].retentionPct, 50); // M+1 (c1 of 2)
  assert.equal(octCohort.cells[2].retentionPct, 50); // M+2 (c1 of 2)

  const csv = formatCohortsCsv(summary, 'month');
  assert.ok(csv.includes('M+0,M+1,M+2,M+3'));
});
