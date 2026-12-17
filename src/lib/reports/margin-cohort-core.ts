import { sanitizeCsvCell } from '@/lib/security/input-sanitizer';

export type MarginSortOption = 'profit_desc' | 'margin_desc' | 'margin_asc' | 'units_desc';
export type CohortGranularity = 'week' | 'month';

export const LOW_MARGIN_THRESHOLD_PCT = 35;

export interface RecipeLineCostInput {
  ingredientId: string;
  ingredientName: string;
  recipeQuantity: number;
  recipeUnit: string;
  latestPurchasePrice: number | null;
  latestPurchaseUnit: string | null;
}

export interface DishSalesInput {
  menuItemId: string;
  itemName: string;
  categoryId: string;
  categoryName: string;
  isBestseller: boolean;
  unitsSold: number;
  revenue: number;
  recipeLines: RecipeLineCostInput[];
}

export interface DishMarginRow {
  menuItemId: string;
  itemName: string;
  categoryId: string;
  categoryName: string;
  isBestseller: boolean;
  unitsSold: number;
  revenue: number;
  costKnown: boolean;
  costUnknownReason: string | null;
  unitCost: number | null;
  estimatedCost: number | null;
  grossProfit: number | null;
  grossMarginPct: number | null;
  isLowMarginBestseller: boolean;
}

export interface CategoryMarginRow {
  categoryId: string;
  categoryName: string;
  dishCount: number;
  unknownCostDishCount: number;
  unitsSold: number;
  revenue: number;
  knownCostRevenue: number;
  estimatedCost: number | null;
  grossProfit: number | null;
  grossMarginPct: number | null;
}

/**
 * Converts recipe ingredient quantity into the purchase unit so cost = convertedQty * unitPrice.
 * Supports KG <-> GRAM (1000), LITER <-> ML (1000), and identical units cleanly.
 */
export function convertRecipeQtyToPurchaseUnit(
  qty: number,
  fromUnit: string,
  toUnit: string
): number | null {
  if (!Number.isFinite(qty) || qty < 0) return null;
  const from = fromUnit.trim().toUpperCase();
  const to = toUnit.trim().toUpperCase();
  if (from === to) return qty;

  if (from === 'GRAM' && to === 'KG') return qty / 1000;
  if (from === 'KG' && to === 'GRAM') return qty * 1000;
  if (from === 'ML' && to === 'LITER') return qty / 1000;
  if (from === 'LITER' && to === 'ML') return qty * 1000;

  // Incompatible units (e.g. PIECE vs KG): cannot fabricate conversion
  return null;
}

/**
 * Computes unit BOM cost for one dish from RecipeIngredient rows and latest PO unit price.
 * Cost rule (documented for Owner/Managers):
 *   - Uses the latest PurchaseOrderItem.unitPrice (branch-scoped first, global fallback).
 *   - Returns `costKnown: false` whenever a dish has no recipe OR any ingredient lacks a price/unit match.
 *   - Never falls back to Rs 0.
 */
export function calculateDishBomUnitCost(recipeLines: RecipeLineCostInput[]): {
  costKnown: boolean;
  unitCost: number | null;
  reason: string | null;
} {
  if (!recipeLines || recipeLines.length === 0) {
    return {
      costKnown: false,
      unitCost: null,
      reason: 'No recipe BOM configured',
    };
  }

  let totalCost = 0;
  const missingNames: string[] = [];

  for (const line of recipeLines) {
    if (
      line.latestPurchasePrice === null ||
      !Number.isFinite(line.latestPurchasePrice) ||
      line.latestPurchasePrice <= 0 ||
      !line.latestPurchaseUnit
    ) {
      missingNames.push(line.ingredientName);
      continue;
    }

    const convertedQty = convertRecipeQtyToPurchaseUnit(
      line.recipeQuantity,
      line.recipeUnit,
      line.latestPurchaseUnit
    );
    if (convertedQty === null) {
      missingNames.push(`${line.ingredientName} (unit mismatch)`);
      continue;
    }

    totalCost += convertedQty * line.latestPurchasePrice;
  }

  if (missingNames.length > 0) {
    return {
      costKnown: false,
      unitCost: null,
      reason: `Missing purchase cost for: ${missingNames.slice(0, 3).join(', ')}`,
    };
  }

  return {
    costKnown: true,
    unitCost: Math.round(totalCost * 100) / 100,
    reason: null,
  };
}

export function buildDishAndCategoryMarginReport(
  inputs: DishSalesInput[],
  sortBy: MarginSortOption = 'profit_desc'
): {
  dishes: DishMarginRow[];
  categories: CategoryMarginRow[];
  lowMarginBestsellers: DishMarginRow[];
} {
  const maxUnits = inputs.reduce((m, i) => Math.max(m, i.unitsSold), 0);
  const topSellerCutoff = maxUnits > 0 ? Math.max(5, Math.floor(maxUnits * 0.4)) : 5;

  const dishes: DishMarginRow[] = inputs.map((item) => {
    const bom = calculateDishBomUnitCost(item.recipeLines);
    const revenue = Math.round(item.revenue * 100) / 100;

    if (!bom.costKnown || bom.unitCost === null) {
      return {
        menuItemId: item.menuItemId,
        itemName: item.itemName,
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        isBestseller: item.isBestseller,
        unitsSold: item.unitsSold,
        revenue,
        costKnown: false,
        costUnknownReason: bom.reason,
        unitCost: null,
        estimatedCost: null,
        grossProfit: null,
        grossMarginPct: null,
        isLowMarginBestseller: false,
      };
    }

    const estimatedCost = Math.round(bom.unitCost * item.unitsSold * 100) / 100;
    const grossProfit = Math.round((revenue - estimatedCost) * 100) / 100;
    const grossMarginPct =
      revenue > 0 ? Math.round(((revenue - estimatedCost) / revenue) * 1000) / 10 : 0;

    const isHighVolume = item.isBestseller || item.unitsSold >= topSellerCutoff;
    const isLowMarginBestseller =
      isHighVolume && item.unitsSold > 0 && grossMarginPct < LOW_MARGIN_THRESHOLD_PCT;

    return {
      menuItemId: item.menuItemId,
      itemName: item.itemName,
      categoryId: item.categoryId,
      categoryName: item.categoryName,
      isBestseller: item.isBestseller,
      unitsSold: item.unitsSold,
      revenue,
      costKnown: true,
      costUnknownReason: null,
      unitCost: bom.unitCost,
      estimatedCost,
      grossProfit,
      grossMarginPct,
      isLowMarginBestseller,
    };
  });

  // Sort strictly placing unknown-cost dishes below ranked profit/margin entries when ranking by margin/profit
  dishes.sort((a, b) => {
    if (sortBy === 'units_desc') {
      return b.unitsSold - a.unitsSold || b.revenue - a.revenue;
    }
    if (sortBy === 'margin_desc') {
      const am = a.grossMarginPct ?? -Infinity;
      const bm = b.grossMarginPct ?? -Infinity;
      return bm - am || b.revenue - a.revenue;
    }
    if (sortBy === 'margin_asc') {
      const am = a.grossMarginPct ?? Infinity;
      const bm = b.grossMarginPct ?? Infinity;
      return am - bm || b.unitsSold - a.unitsSold;
    }
    // profit_desc
    const ap = a.grossProfit ?? -Infinity;
    const bp = b.grossProfit ?? -Infinity;
    return bp - ap || b.revenue - a.revenue;
  });

  const catMap = new Map<
    string,
    {
      categoryId: string;
      categoryName: string;
      dishCount: number;
      unknownCostDishCount: number;
      unitsSold: number;
      revenue: number;
      knownCostRevenue: number;
      estimatedCostSum: number;
      hasAnyKnownCost: boolean;
    }
  >();

  for (const d of dishes) {
    const existing = catMap.get(d.categoryId) ?? {
      categoryId: d.categoryId,
      categoryName: d.categoryName,
      dishCount: 0,
      unknownCostDishCount: 0,
      unitsSold: 0,
      revenue: 0,
      knownCostRevenue: 0,
      estimatedCostSum: 0,
      hasAnyKnownCost: false,
    };

    existing.dishCount += 1;
    existing.unitsSold += d.unitsSold;
    existing.revenue = Math.round((existing.revenue + d.revenue) * 100) / 100;

    if (d.costKnown && d.estimatedCost !== null) {
      existing.hasAnyKnownCost = true;
      existing.knownCostRevenue =
        Math.round((existing.knownCostRevenue + d.revenue) * 100) / 100;
      existing.estimatedCostSum =
        Math.round((existing.estimatedCostSum + d.estimatedCost) * 100) / 100;
    } else {
      existing.unknownCostDishCount += 1;
    }

    catMap.set(d.categoryId, existing);
  }

  const categories: CategoryMarginRow[] = Array.from(catMap.values())
    .map((c) => {
      if (!c.hasAnyKnownCost) {
        return {
          categoryId: c.categoryId,
          categoryName: c.categoryName,
          dishCount: c.dishCount,
          unknownCostDishCount: c.unknownCostDishCount,
          unitsSold: c.unitsSold,
          revenue: c.revenue,
          knownCostRevenue: 0,
          estimatedCost: null,
          grossProfit: null,
          grossMarginPct: null,
        };
      }
      const grossProfit =
        Math.round((c.knownCostRevenue - c.estimatedCostSum) * 100) / 100;
      const grossMarginPct =
        c.knownCostRevenue > 0
          ? Math.round((grossProfit / c.knownCostRevenue) * 1000) / 10
          : 0;
      return {
        categoryId: c.categoryId,
        categoryName: c.categoryName,
        dishCount: c.dishCount,
        unknownCostDishCount: c.unknownCostDishCount,
        unitsSold: c.unitsSold,
        revenue: c.revenue,
        knownCostRevenue: c.knownCostRevenue,
        estimatedCost: c.estimatedCostSum,
        grossProfit,
        grossMarginPct,
      };
    })
    .sort((a, b) => (b.grossProfit ?? -Infinity) - (a.grossProfit ?? -Infinity));

  const lowMarginBestsellers = dishes.filter((d) => d.isLowMarginBestseller);

  return { dishes, categories, lowMarginBestsellers };
}

export interface CustomerOrderEventInput {
  customerKey: string;
  orderedAt: Date;
}

export interface CohortRetentionCell {
  periodOffset: number;
  activeCustomers: number;
  retentionPct: number;
}

export interface CohortRetentionRow {
  cohortKey: string;
  cohortLabel: string;
  cohortSize: number;
  cells: CohortRetentionCell[];
}

export interface CohortRetentionSummary {
  totalCustomers: number;
  totalOrders: number;
  repeatCustomers: number;
  repeatRatePct: number;
  avgOrdersPerCustomer: number;
  maxOffsets: number;
  rows: CohortRetentionRow[];
}

function getIstDateComponents(date: Date): { year: number; month: number; day: number } {
  const istMs = date.getTime() + 330 * 60 * 1000;
  const shifted = new Date(istMs);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function getPeriodIndex(date: Date, granularity: CohortGranularity): {
  index: number;
  key: string;
  label: string;
} {
  const { year, month, day } = getIstDateComponents(date);

  if (granularity === 'month') {
    const idx = year * 12 + (month - 1);
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const label = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-IN', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    return { index: idx, key, label };
  }

  // Week index (Monday-aligned ISO week buckets in IST)
  const utcDay = Date.UTC(year, month - 1, day);
  const dow = (new Date(utcDay).getUTCDay() + 6) % 7; // Mon=0..Sun=6
  const mondayMs = utcDay - dow * 86_400_000;
  const weekIndex = Math.floor(mondayMs / (7 * 86_400_000));
  const mondayDate = new Date(mondayMs);
  const key = mondayDate.toISOString().slice(0, 10);
  const label = `Wk ${mondayDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  })}`;
  return { index: weekIndex, key, label };
}

/**
 * Computes weekly or monthly cohort retention heatmap, repeat rate, and average orders per customer.
 */
export function buildCohortRetentionReport(
  events: CustomerOrderEventInput[],
  granularity: CohortGranularity = 'week',
  maxOffsets: number = 6
): CohortRetentionSummary {
  if (events.length === 0) {
    return {
      totalCustomers: 0,
      totalOrders: 0,
      repeatCustomers: 0,
      repeatRatePct: 0,
      avgOrdersPerCustomer: 0,
      maxOffsets,
      rows: [],
    };
  }

  // Determine each customer's first-ever order timestamp + set of active period indexes + order count
  const customerMap = new Map<
    string,
    {
      firstOrderedAt: Date;
      orderCount: number;
      periodIndexes: Set<number>;
    }
  >();

  for (const evt of events) {
    if (!evt.customerKey) continue;
    const p = getPeriodIndex(evt.orderedAt, granularity);
    const cur = customerMap.get(evt.customerKey);
    if (!cur) {
      customerMap.set(evt.customerKey, {
        firstOrderedAt: evt.orderedAt,
        orderCount: 1,
        periodIndexes: new Set([p.index]),
      });
    } else {
      cur.orderCount += 1;
      if (evt.orderedAt.getTime() < cur.firstOrderedAt.getTime()) {
        cur.firstOrderedAt = evt.orderedAt;
      }
      cur.periodIndexes.add(p.index);
    }
  }

  const totalCustomers = customerMap.size;
  const totalOrders = events.length;
  let repeatCustomers = 0;

  const cohortBuckets = new Map<
    number,
    {
      cohortKey: string;
      cohortLabel: string;
      cohortSize: number;
      offsetCounts: number[];
    }
  >();

  for (const cust of customerMap.values()) {
    if (cust.orderCount >= 2) repeatCustomers += 1;
    const firstPeriod = getPeriodIndex(cust.firstOrderedAt, granularity);
    let bucket = cohortBuckets.get(firstPeriod.index);
    if (!bucket) {
      bucket = {
        cohortKey: firstPeriod.key,
        cohortLabel: firstPeriod.label,
        cohortSize: 0,
        offsetCounts: Array.from({ length: maxOffsets + 1 }, () => 0),
      };
      cohortBuckets.set(firstPeriod.index, bucket);
    }
    bucket.cohortSize += 1;

    for (const pIdx of cust.periodIndexes) {
      const offset = pIdx - firstPeriod.index;
      if (offset >= 0 && offset <= maxOffsets) {
        bucket.offsetCounts[offset] += 1;
      }
    }
  }

  const rows: CohortRetentionRow[] = Array.from(cohortBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, bucket]) => ({
      cohortKey: bucket.cohortKey,
      cohortLabel: bucket.cohortLabel,
      cohortSize: bucket.cohortSize,
      cells: bucket.offsetCounts.map((count, offset) => ({
        periodOffset: offset,
        activeCustomers: count,
        retentionPct:
          bucket.cohortSize > 0
            ? Math.round((count / bucket.cohortSize) * 1000) / 10
            : 0,
      })),
    }));

  return {
    totalCustomers,
    totalOrders,
    repeatCustomers,
    repeatRatePct:
      totalCustomers > 0
        ? Math.round((repeatCustomers / totalCustomers) * 1000) / 10
        : 0,
    avgOrdersPerCustomer:
      totalCustomers > 0
        ? Math.round((totalOrders / totalCustomers) * 100) / 100
        : 0,
    maxOffsets,
    rows,
  };
}

export function formatMarginsCsv(dishes: DishMarginRow[]): string {
  const header = [
    'Dish',
    'Category',
    'Bestseller',
    'Units Sold',
    'Revenue (INR)',
    'BOM Unit Cost (INR)',
    'Estimated Total Cost (INR)',
    'Gross Profit (INR)',
    'Gross Margin (%)',
    'Low-Margin Bestseller',
    'Cost Status',
  ].join(',');

  const lines = dishes.map((d) =>
    [
      sanitizeCsvCell(d.itemName),
      sanitizeCsvCell(d.categoryName),
      d.isBestseller ? 'YES' : 'NO',
      d.unitsSold,
      d.revenue.toFixed(2),
      d.costKnown && d.unitCost !== null ? d.unitCost.toFixed(2) : 'Cost unknown',
      d.costKnown && d.estimatedCost !== null ? d.estimatedCost.toFixed(2) : 'Cost unknown',
      d.costKnown && d.grossProfit !== null ? d.grossProfit.toFixed(2) : 'Cost unknown',
      d.costKnown && d.grossMarginPct !== null ? `${d.grossMarginPct.toFixed(1)}%` : 'Cost unknown',
      d.isLowMarginBestseller ? 'YES' : 'NO',
      sanitizeCsvCell(d.costUnknownReason ?? 'Calculated from latest PO price'),
    ].join(',')
  );

  return `\uFEFF${header}\r\n${lines.join('\r\n')}\r\n`;
}

export function formatCohortsCsv(
  summary: CohortRetentionSummary,
  granularity: CohortGranularity
): string {
  const prefix = granularity === 'month' ? 'M' : 'W';
  const offsetHeaders = Array.from(
    { length: summary.maxOffsets + 1 },
    (_, i) => `${prefix}+${i}`
  );
  const header = ['Cohort', 'Cohort Size', ...offsetHeaders].join(',');

  const lines = summary.rows.map((row) =>
    [
      sanitizeCsvCell(row.cohortLabel),
      row.cohortSize,
      ...row.cells.map((c) => `${c.retentionPct.toFixed(1)}% (${c.activeCustomers})`),
    ].join(',')
  );

  return `\uFEFF${header}\r\n${lines.join('\r\n')}\r\n`;
}
