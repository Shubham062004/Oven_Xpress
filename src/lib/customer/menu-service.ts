import 'server-only';
import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import type { MenuItemVariant, MenuItemAddOn } from '@/lib/menu/types';
import { CACHE_TAGS, isDummyBuildDatabase } from './cache-tags';
import { runBuildSafePublicQuery } from './build-query';
import { getPublicBranchBySlug } from './branch-service';
import { getPublicBranchSchedulesAndHappyHour } from '@/lib/menu/schedule-actions';
import {
  type PublicMenuItem,
  type PublicMenuCategory,
  type BranchMenuData,
  NON_VEG_KEYWORDS,
  isItemVeg,
  getProductImage,
  TEST_MENU_ITEM_PREFIX,
  filterPublicCustomerMenuItems,
} from './menu-utils';

export type { PublicMenuItem, PublicMenuCategory, BranchMenuData };
export { NON_VEG_KEYWORDS, isItemVeg, getProductImage };

function parseVariants(value: unknown): MenuItemVariant[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === 'object'))
    .map((v, idx) => ({
      id: typeof v.id === 'string' && v.id ? v.id : `var-${idx + 1}`,
      name: typeof v.name === 'string' ? v.name : 'Regular',
      price: Math.max(0, Math.round(Number(v.price ?? 0))),
      isDefault: Boolean(v.isDefault),
    }))
    .filter((v) => v.name.length > 0 && v.price > 0);
}

function parseAddOns(value: unknown): MenuItemAddOn[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a, idx) => ({
      id: typeof a.id === 'string' && a.id ? a.id : `addon-${idx + 1}`,
      name: typeof a.name === 'string' ? a.name : '',
      price: Math.max(0, Math.round(Number(a.price ?? 0))),
      isVeg: a.isVeg === undefined ? true : Boolean(a.isVeg),
    }))
    .filter((a) => a.name.length > 0);
}

async function getPublishedItemRatings(menuItemIds: string[]) {
  if (menuItemIds.length === 0) return new Map<string, { avg: number; count: number }>();

  const aggs = await prisma.review.groupBy({
    by: ['menuItemId'],
    where: {
      menuItemId: { in: menuItemIds },
      status: 'PUBLISHED',
    },
    _avg: { rating: true },
    _count: { id: true },
  });

  const map = new Map<string, { avg: number; count: number }>();
  for (const row of aggs) {
    if (row.menuItemId && row._avg.rating !== null) {
      map.set(row.menuItemId, {
        avg: Math.round(row._avg.rating * 10) / 10,
        count: row._count.id,
      });
    }
  }
  return map;
}

export async function getPublicBranchMenu(branchSlug: string): Promise<BranchMenuData | null> {
  const branch = await getPublicBranchBySlug(branchSlug);
  if (!branch) return null;

  const normalizedSlug = branch.slug.trim().toLowerCase();

  const getCachedCategories = unstable_cache(
    async (): Promise<PublicMenuCategory[]> => {
      if (isDummyBuildDatabase()) {
        return [];
      }

      const categories = await prisma.menuCategory.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { sortOrder: 'asc' },
        include: {
          items: {
            where: {
              status: 'ACTIVE',
              NOT: [{ name: { startsWith: TEST_MENU_ITEM_PREFIX, mode: 'insensitive' } }],
            },
            orderBy: [{ isBestseller: 'desc' }, { name: 'asc' }],
            include: {
              branchAvailability: {
                where: { branchId: branch.id },
              },
            },
          },
        },
      });

      const allItemIds = categories.flatMap((c) => c.items.map((i) => i.id));
      const ratingMap = await getPublishedItemRatings(allItemIds);

      return categories
        .map((category) => {
          const items: PublicMenuItem[] = filterPublicCustomerMenuItems(category.items).map((item) => {
            const branchConfig = item.branchAvailability[0];
            const branchAvailable = branchConfig ? branchConfig.isAvailable : true;
            const isAvailable = Boolean(item.isAvailable && branchAvailable);
            const basePrice = Math.round(Number(item.price));
            const finalPrice =
              branchConfig?.price !== null && branchConfig?.price !== undefined
                ? Math.round(Number(branchConfig.price))
                : basePrice;

            const ratingInfo = ratingMap.get(item.id);

            return {
              id: item.id,
              name: item.name,
              description: item.description,
              price: finalPrice,
              originalPrice: finalPrice !== basePrice ? basePrice : undefined,
              imageUrl: getProductImage(item.name, category.name, item.imageUrl),
              categoryId: category.id,
              categoryName: category.name,
              isAvailable,
              prepTimeMinutes: item.preparationTimeMinutes,
              isVeg: item.isVeg,
              isEgg: item.isEgg,
              isJain: item.isJain,
              spiceLevel: item.spiceLevel,
              allergens: item.allergens ?? [],
              calories: item.calories ?? null,
              isBestseller: item.isBestseller,
              variants: parseVariants(item.variants),
              addOns: parseAddOns(item.addOns),
              averageRating: ratingInfo ? ratingInfo.avg : null,
              reviewCount: ratingInfo ? ratingInfo.count : 0,
            };
          });

          return {
            id: category.id,
            name: category.name,
            description: category.description,
            sortOrder: category.sortOrder,
            items,
          };
        })
        .filter((cat) => cat.items.length > 0);
    },
    ['public-branch-menu-v2', branch.id, normalizedSlug],
    {
      tags: [CACHE_TAGS.menus, CACHE_TAGS.branchMenu(normalizedSlug), CACHE_TAGS.branches],
      revalidate: 300,
    }
  );

  const [{ data: formattedCategories }, scheduleConfig] = await Promise.all([
    runBuildSafePublicQuery(
      () => getCachedCategories(),
      [],
      `getPublicBranchMenu:${normalizedSlug}`
    ),
    getPublicBranchSchedulesAndHappyHour(branch.id),
  ]);

  return {
    branch: {
      id: branch.id,
      name: branch.name,
      slug: branch.slug,
      address: branch.address,
      city: branch.city,
      isOpenNow: branch.isOpenNow,
      openingTime: branch.openingTime,
      closingTime: branch.closingTime,
      phone: branch.phone,
      deliveryEnabled: branch.deliveryEnabled,
      pickupEnabled: branch.pickupEnabled,
      deliveryFee: branch.deliveryFee,
      freeDeliveryAbove: branch.freeDeliveryAbove,
      minOrderValue: branch.minOrderValue,
      serviceArea: branch.serviceArea,
      estimatedPickupMinutes: branch.estimatedPickupMinutes,
      estimatedDeliveryMinutes: branch.estimatedDeliveryMinutes,
      maxConcurrentOrders: branch.maxConcurrentOrders,
      surgeExtraMinutesPerOrders: branch.surgeExtraMinutesPerOrders,
      slotLengthMinutes: branch.slotLengthMinutes,
    },
    categories: formattedCategories,
    daypartMenusEnabled: scheduleConfig.daypartMenusEnabled,
    happyHourEnabled: scheduleConfig.happyHourEnabled,
    schedules: scheduleConfig.schedules,
    happyHourRules: scheduleConfig.happyHourRules,
  };
}

const getCachedFeaturedHighlights = unstable_cache(
  async (): Promise<PublicMenuItem[]> => {
    if (isDummyBuildDatabase()) {
      return [];
    }

    const items = filterPublicCustomerMenuItems(
      await prisma.menuItem.findMany({
        where: {
          status: 'ACTIVE',
          isAvailable: true,
          isBestseller: true,
          NOT: [{ name: { startsWith: TEST_MENU_ITEM_PREFIX, mode: 'insensitive' } }],
        },
        include: {
          category: {
            select: { name: true },
          },
        },
        orderBy: [{ price: 'asc' }, { name: 'asc' }],
        take: 12,
      })
    ).slice(0, 6);

    const ratingMap = await getPublishedItemRatings(items.map((i) => i.id));

    return items.map((item) => {
      const ratingInfo = ratingMap.get(item.id);
      return {
        id: item.id,
        name: item.name,
        description: item.description,
        price: Math.round(Number(item.price)),
        imageUrl: getProductImage(item.name, item.category.name, item.imageUrl),
        categoryId: item.categoryId,
        categoryName: item.category.name,
        isAvailable: item.isAvailable,
        prepTimeMinutes: item.preparationTimeMinutes,
        isVeg: item.isVeg,
        isEgg: item.isEgg,
        isJain: item.isJain,
        spiceLevel: item.spiceLevel,
        allergens: item.allergens ?? [],
        calories: item.calories ?? null,
        isBestseller: item.isBestseller,
        variants: parseVariants(item.variants),
        addOns: parseAddOns(item.addOns),
        averageRating: ratingInfo ? ratingInfo.avg : null,
        reviewCount: ratingInfo ? ratingInfo.count : 0,
      };
    });
  },
  ['featured-menu-highlights-v2'],
  {
    tags: [CACHE_TAGS.homeHighlights, CACHE_TAGS.menus],
    revalidate: 300,
  }
);

/**
 * Returns Popular Dishes for the homepage: strictly items where isBestseller = true (limit 6).
 */
export async function getFeaturedMenuHighlightsWithBuildStatus(): Promise<{
  items: PublicMenuItem[];
  buildFallback: boolean;
}> {
  const result = await runBuildSafePublicQuery(
    () => getCachedFeaturedHighlights(),
    [],
    'getFeaturedMenuHighlights'
  );
  return {
    items: result.data,
    buildFallback: result.buildFallback,
  };
}

export async function getFeaturedMenuHighlights(): Promise<PublicMenuItem[]> {
  const { items } = await getFeaturedMenuHighlightsWithBuildStatus();
  return items;
}
