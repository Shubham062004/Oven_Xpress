import 'server-only';
import { unstable_cache } from 'next/cache';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import type { AuthUser } from '@/lib/auth/types';
import { isDummyBuildDatabase, CACHE_TAGS } from '@/lib/customer/cache-tags';
import { getAuthorizedBranchScope } from './report-service';
import { parseDateRange, getDateRangeFromPreset } from './constants';
import { formatDateIST, shiftISTDateStr } from './ist-date-utils';
import type { DateRangePreset } from './types';
import {
  buildCohortRetentionReport,
  buildDishAndCategoryMarginReport,
  type CategoryMarginRow,
  type CohortGranularity,
  type CohortRetentionSummary,
  type DishMarginRow,
  type DishSalesInput,
  type MarginSortOption,
} from './margin-cohort-core';

export interface MarginAndCohortFilters {
  branchId?: string;
  preset?: DateRangePreset | '30d' | '90d';
  startDate?: string;
  endDate?: string;
  orderType?: string;
  sortBy?: MarginSortOption;
  granularity?: CohortGranularity;
  page?: number;
  limit?: number;
}

export interface MarginAndCohortReportData {
  dishes: DishMarginRow[];
  allDishesForExport: DishMarginRow[];
  categories: CategoryMarginRow[];
  lowMarginBestsellers: DishMarginRow[];
  cohorts: CohortRetentionSummary;
  branches: Array<{ id: string; name: string; code: string }>;
  selectedBranchId: string;
  isBranchRestricted: boolean;
  pagination: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
  };
  costPolicyNote: string;
}

interface SqlDishAggRow {
  menuItemId: string;
  itemName: string;
  categoryId: string;
  categoryName: string;
  isBestseller: boolean;
  unitsSold: number;
  revenue: number;
}

interface SqlOrderEventRow {
  customerKey: string;
  orderedAt: Date;
}

async function resolveScopeForMargins(user: AuthUser, requestedBranchId?: string) {
  const scope = await getAuthorizedBranchScope(user);

  const authorizedBranches = await prisma.branch.findMany({
    where: scope.isAllBranches ? { status: 'ACTIVE' } : { id: { in: scope.branchIds } },
    select: { id: true, name: true, code: true },
    orderBy: { name: 'asc' },
  });

  let effectiveBranchId = 'ALL';
  if (!scope.isAllBranches) {
    if (requestedBranchId && scope.branchIds.includes(requestedBranchId)) {
      effectiveBranchId = requestedBranchId;
    } else {
      effectiveBranchId = scope.branchIds[0] || 'NONE';
    }
  } else if (requestedBranchId && requestedBranchId !== 'ALL') {
    const match = authorizedBranches.some((b) => b.id === requestedBranchId);
    if (match) effectiveBranchId = requestedBranchId;
  }

  return {
    authorizedBranches,
    selectedBranchId: effectiveBranchId,
    isBranchRestricted: !scope.isAllBranches,
  };
}

export async function getMarginAndCohortReport(
  user: AuthUser,
  filters: MarginAndCohortFilters = {}
): Promise<MarginAndCohortReportData> {
  const { authorizedBranches, selectedBranchId, isBranchRestricted } =
    await resolveScopeForMargins(user, filters.branchId);

  const preset = filters.preset || (!filters.startDate && !filters.endDate ? '30d' : 'custom');
  const todayIst = formatDateIST(new Date());
  const dateRange =
    preset === 'custom' && filters.startDate && filters.endDate
      ? { startDate: filters.startDate, endDate: filters.endDate }
      : preset === '30d'
        ? { startDate: shiftISTDateStr(todayIst, -29), endDate: todayIst }
        : preset === '90d'
          ? { startDate: shiftISTDateStr(todayIst, -89), endDate: todayIst }
          : getDateRangeFromPreset(preset === 'custom' ? 'month' : preset);
  const { startDateTime, endDateTime } = parseDateRange(dateRange);

  const orderType =
    filters.orderType && ['DINE_IN', 'TAKEAWAY', 'DELIVERY'].includes(filters.orderType)
      ? filters.orderType
      : 'ALL';
  const sortBy: MarginSortOption = filters.sortBy || 'profit_desc';
  const granularity: CohortGranularity = filters.granularity === 'month' ? 'month' : 'week';
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(10, filters.limit ?? 20));

  const emptyResult: MarginAndCohortReportData = {
    dishes: [],
    allDishesForExport: [],
    categories: [],
    lowMarginBestsellers: [],
    cohorts: buildCohortRetentionReport([], granularity),
    branches: authorizedBranches,
    selectedBranchId,
    isBranchRestricted,
    pagination: { page: 1, limit, totalCount: 0, totalPages: 1 },
    costPolicyNote:
      'Ingredient unit costs use the latest Purchase Order unit price (branch-scoped first, global fallback). Dishes without a Recipe BOM or missing purchase cost display "Cost unknown".',
  };

  if (isDummyBuildDatabase() || selectedBranchId === 'NONE') {
    return emptyResult;
  }

  const branchClause =
    selectedBranchId !== 'ALL'
      ? Prisma.sql`AND o."branchId" = ${selectedBranchId}`
      : isBranchRestricted
        ? Prisma.sql`AND 1=0`
        : Prisma.empty;

  const orderTypeClause =
    orderType !== 'ALL'
      ? Prisma.sql`AND o."orderType"::text = ${orderType}`
      : Prisma.empty;

  const cacheKeyParts = [
    selectedBranchId,
    startDateTime.toISOString(),
    endDateTime.toISOString(),
    orderType,
    sortBy,
    granularity,
  ];

  const computeCached = unstable_cache(
    async () => {
      // 1. SQL Aggregation over stored OrderItem.totalPrice (never current MenuItem.price)
      const [dishAggs, recipeRows, latestBranchPrices, cohortEvents] = await Promise.all([
        prisma.$queryRaw<SqlDishAggRow[]>`
          SELECT
            oi."menuItemId" AS "menuItemId",
            mi."name" AS "itemName",
            mc."id" AS "categoryId",
            mc."name" AS "categoryName",
            mi."isBestseller" AS "isBestseller",
            COALESCE(SUM(oi."quantity"), 0)::int AS "unitsSold",
            COALESCE(SUM(oi."totalPrice")::float8, 0) AS "revenue"
          FROM "OrderItem" oi
          JOIN "Order" o ON o."id" = oi."orderId"
          JOIN "MenuItem" mi ON mi."id" = oi."menuItemId"
          JOIN "MenuCategory" mc ON mc."id" = mi."categoryId"
          WHERE o."status" <> 'CANCELLED'
            AND o."createdAt" >= ${startDateTime}
            AND o."createdAt" <= ${endDateTime}
            ${branchClause}
            ${orderTypeClause}
          GROUP BY oi."menuItemId", mi."name", mc."id", mc."name", mi."isBestseller"
        `,
        prisma.recipeIngredient.findMany({
          select: {
            menuItemId: true,
            ingredientId: true,
            quantity: true,
            unit: true,
            ingredient: { select: { name: true } },
          },
        }),
        prisma.purchaseOrderItem.findMany({
          where: {
            purchaseOrder: {
              status: { in: ['ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED'] },
            },
          },
          orderBy: { purchaseOrder: { orderDate: 'desc' } },
          select: {
            ingredientId: true,
            unit: true,
            unitPrice: true,
            purchaseOrder: { select: { branchId: true } },
          },
        }),
        prisma.$queryRaw<SqlOrderEventRow[]>`
          SELECT
            COALESCE(o."customerId", NULLIF(o."customerPhone", ''), 'anon:' || o."id") AS "customerKey",
            o."createdAt" AS "orderedAt"
          FROM "Order" o
          WHERE o."status" <> 'CANCELLED'
            AND o."createdAt" >= ${startDateTime}
            AND o."createdAt" <= ${endDateTime}
            AND (o."customerId" IS NOT NULL OR NULLIF(o."customerPhone", '') IS NOT NULL)
            ${branchClause}
            ${orderTypeClause}
          ORDER BY o."createdAt" ASC
        `,
      ]);

      // Prefer branch-specific latest PO price when scoped to a branch; fall back to global latest PO price
      const branchLatestCost = new Map<string, { price: number; unit: string }>();
      const globalLatestCost = new Map<string, { price: number; unit: string }>();
      for (const poi of latestBranchPrices) {
        const priceNum = Number(poi.unitPrice);
        if (!Number.isFinite(priceNum) || priceNum <= 0) continue;

        if (!globalLatestCost.has(poi.ingredientId)) {
          globalLatestCost.set(poi.ingredientId, {
            price: priceNum,
            unit: poi.unit,
          });
        }
        if (
          selectedBranchId !== 'ALL' &&
          poi.purchaseOrder.branchId === selectedBranchId &&
          !branchLatestCost.has(poi.ingredientId)
        ) {
          branchLatestCost.set(poi.ingredientId, {
            price: priceNum,
            unit: poi.unit,
          });
        }
      }

      const recipesByItem = new Map<string, typeof recipeRows>();
      for (const r of recipeRows) {
        const arr = recipesByItem.get(r.menuItemId) ?? [];
        arr.push(r);
        recipesByItem.set(r.menuItemId, arr);
      }

      const dishInputs: DishSalesInput[] = dishAggs.map((agg) => {
        const lines = (recipesByItem.get(agg.menuItemId) ?? []).map((rec) => {
          const priceEntry =
            branchLatestCost.get(rec.ingredientId) ?? globalLatestCost.get(rec.ingredientId);
          return {
            ingredientId: rec.ingredientId,
            ingredientName: rec.ingredient.name,
            recipeQuantity: Number(rec.quantity),
            recipeUnit: rec.unit,
            latestPurchasePrice: priceEntry?.price ?? null,
            latestPurchaseUnit: priceEntry?.unit ?? null,
          };
        });

        return {
          menuItemId: agg.menuItemId,
          itemName: agg.itemName,
          categoryId: agg.categoryId,
          categoryName: agg.categoryName,
          isBestseller: agg.isBestseller,
          unitsSold: Number(agg.unitsSold),
          revenue: Number(agg.revenue),
          recipeLines: lines,
        };
      });

      const marginReport = buildDishAndCategoryMarginReport(dishInputs, sortBy);
      const cohorts = buildCohortRetentionReport(cohortEvents, granularity, 6);

      return {
        ...marginReport,
        cohorts,
      };
    },
    ['report-margins-cohorts-v1', ...cacheKeyParts],
    {
      revalidate: 300,
      tags: ['reports:margins-cohorts', CACHE_TAGS.branches, CACHE_TAGS.menus],
    }
  );

  const computed = await computeCached();
  const totalCount = computed.dishes.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / limit));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * limit;
  const pagedDishes = computed.dishes.slice(startIdx, startIdx + limit);

  return {
    dishes: pagedDishes,
    allDishesForExport: computed.dishes,
    categories: computed.categories,
    lowMarginBestsellers: computed.lowMarginBestsellers,
    cohorts: computed.cohorts,
    branches: authorizedBranches,
    selectedBranchId,
    isBranchRestricted,
    pagination: {
      page: safePage,
      limit,
      totalCount,
      totalPages,
    },
    costPolicyNote: emptyResult.costPolicyNote,
  };
}
