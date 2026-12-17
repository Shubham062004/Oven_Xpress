/**
 * Browser-safe Customer Menu Utilities & Types
 *
 * This module is safe to import into both Client Components and Server Components.
 * It contains NO database or server dependencies.
 */

import type { MenuItemVariant, MenuItemAddOn } from '@/lib/menu/types';
import type { HappyHourRuleDef, MenuScheduleRule } from '@/lib/menu/schedule-core';

export interface PublicMenuItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  originalPrice?: number;
  happyHourBadge?: string;
  daypartBadge?: string;
  daypartUnavailableReason?: string;
  imageUrl: string | null;
  categoryId: string;
  categoryName: string;
  isAvailable: boolean;
  prepTimeMinutes: number;
  isVeg: boolean;
  isEgg: boolean;
  isJain: boolean;
  spiceLevel: number;
  allergens: string[];
  calories: number | null;
  isBestseller: boolean;
  variants: MenuItemVariant[];
  addOns: MenuItemAddOn[];
  averageRating: number | null;
  reviewCount: number;
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  items: PublicMenuItem[];
}

export interface BranchMenuData {
  branch: {
    id: string;
    name: string;
    slug: string;
    address: string;
    city: string;
    isOpenNow: boolean;
    openingTime: string | null;
    closingTime: string | null;
    phone: string | null;
    deliveryEnabled: boolean;
    pickupEnabled: boolean;
    deliveryFee: number;
    freeDeliveryAbove: number;
    minOrderValue: number;
    serviceArea: string | null;
    estimatedPickupMinutes: number;
    estimatedDeliveryMinutes: number;
    maxConcurrentOrders?: number;
    surgeExtraMinutesPerOrders?: number;
    slotLengthMinutes?: number;
  };
  categories: PublicMenuCategory[];
  daypartMenusEnabled?: boolean;
  happyHourEnabled?: boolean;
  schedules?: MenuScheduleRule[];
  happyHourRules?: HappyHourRuleDef[];
}

export const NON_VEG_KEYWORDS = [
  'chicken',
  'pepperoni',
  'meat',
  'mutton',
  'prawn',
  'seafood',
  'fish',
  'wings',
  'zinger',
];

/**
 * Classifies whether a menu item is vegetarian, trusting explicit DB flag first.
 */
export function isItemVeg(item: {
  name: string;
  description?: string | null;
  isVeg?: boolean;
}): boolean {
  if (typeof item.isVeg === 'boolean') {
    return item.isVeg;
  }

  const text = `${item.name} ${item.description || ''}`.toLowerCase();
  if (
    text.includes('veggie') ||
    text.includes('pure veg') ||
    text.includes('veg ') ||
    text.includes('paneer') ||
    text.includes('margherita') ||
    text.includes('mushroom') ||
    text.includes('corn')
  ) {
    return true;
  }

  return !NON_VEG_KEYWORDS.some((kw) => text.includes(kw));
}

// Distinct local images per dish — never reuses hero-pizza.jpg
export const ITEM_SPECIFIC_IMAGE_MAP: Record<string, string> = {
  'classic margherita': '/images/menu/margherita-pizza.png',
  'farmhouse loaded': '/images/menu/farmhouse-pizza.png',
  'peppy paneer tikka': '/images/menu/paneer-tikka-pizza.png',
  'corn & double cheese': '/images/menu/corn-cheese-pizza.png',
  'peri-peri veg extravaganza': '/images/menu/peri-peri-veg-pizza.png',
  'chicken pepperoni feast': '/images/pepperoni-pizza.jpg',
  'smokey bbq chicken pizza': '/images/menu/bbq-chicken-pizza.png',
  'spicy tandoori chicken pizza': '/images/menu/tandoori-chicken-pizza.png',
  'classic garlic bread': '/images/garlic-breads.jpg',
  'cheesy pull-apart garlic bread': '/images/menu/cheesy-garlic-bread.png',
  'stuffed paneer & jalapeño garlic bread': '/images/menu/stuffed-paneer-bread.png',
  'artisan sourdough & herb focaccia loaf': '/images/menu/sourdough-focaccia.png',
  'crispy herb veg burger': '/images/menu/crispy-veg-burger.png',
  'classic veg cheeseburger': '/images/classic-cheeseburger.jpg',
  'makhani paneer crunch burger': '/images/menu/paneer-crunch-burger.png',
  'crispy chicken zinger burger': '/images/menu/crispy-chicken-burger.png',
  'peri-peri smash chicken burger': '/images/menu/smash-chicken-burger.png',
  'salted golden fries': '/images/crispy-french-fries.jpg',
  'peri-peri masala fries': '/images/menu/peri-peri-fries.png',
  'baked cheese loaded fries': '/images/menu/loaded-cheese-fries.png',
  'jalapeño poppers & cheese bites': '/images/menu/jalapeno-poppers.png',
  'oven-baked chicken wings': '/images/menu/chicken-wings.png',
  'cold coffee frappe': '/images/caffe-latte.jpg',
  'oreo crumble thick shake': '/images/menu/oreo-shake.png',
  'fresh mint nimbu lemonade': '/images/menu/mint-lemonade.png',
  'chilled sparkling cola': '/images/menu/sparkling-cola.png',
  'himalayan packaged water': '/images/menu/mineral-water.png',
  'warm choco fudge brownie': '/images/fudge-brownie.jpg',
  'hot chocolate lava cake': '/images/menu/choco-lava-cake.png',
  'classic tiramisu jar': '/images/menu/tiramisu-cup.png',
  'solo class-break combo': '/images/menu/solo-veg-combo.png',
  'campus duo pizza meal': '/images/menu/campus-duo-combo.png',
  'crispy chicken burger meal': '/images/menu/chicken-burger-combo.png',
};

export const CATEGORY_IMAGE_MAP: Record<string, string> = {
  pizzas: '/images/menu/margherita-pizza.png',
  pizza: '/images/menu/margherita-pizza.png',
  breads: '/images/garlic-breads.jpg',
  bread: '/images/garlic-breads.jpg',
  burgers: '/images/classic-cheeseburger.jpg',
  burger: '/images/classic-cheeseburger.jpg',
  sides: '/images/crispy-french-fries.jpg',
  'sides & appetizers': '/images/crispy-french-fries.jpg',
  beverages: '/images/caffe-latte.jpg',
  desserts: '/images/fudge-brownie.jpg',
  'combos & deals': '/images/menu/solo-veg-combo.png',
  combos: '/images/menu/solo-veg-combo.png',
};

export function getProductImage(
  itemName: string,
  categoryName: string,
  customImageUrl?: string | null
): string {
  if (
    customImageUrl &&
    customImageUrl.trim().length > 0 &&
    !customImageUrl.includes('hero-pizza.jpg')
  ) {
    return customImageUrl;
  }

  const nameKey = itemName.toLowerCase().trim();
  if (ITEM_SPECIFIC_IMAGE_MAP[nameKey]) {
    return ITEM_SPECIFIC_IMAGE_MAP[nameKey];
  }

  for (const [key, img] of Object.entries(ITEM_SPECIFIC_IMAGE_MAP)) {
    if (nameKey.includes(key)) return img;
  }

  return CATEGORY_IMAGE_MAP[categoryName.toLowerCase().trim()] || '/images/menu/margherita-pizza.png';
}

export function canonicalizeAllergenTag(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (!lower) return '';
  if (
    lower.includes('dairy') ||
    lower.includes('milk') ||
    lower.includes('cheese') ||
    lower.includes('paneer') ||
    lower.includes('butter') ||
    lower.includes('cream')
  ) {
    return 'Dairy';
  }
  if (lower.includes('gluten') || lower.includes('wheat') || lower.includes('flour')) {
    return 'Gluten';
  }
  if (
    lower.includes('nut') ||
    lower.includes('almond') ||
    lower.includes('cashew') ||
    lower.includes('peanut') ||
    lower.includes('walnut')
  ) {
    return 'Nuts';
  }
  if (lower.includes('soy') || lower.includes('soya')) {
    return 'Soy';
  }
  if (lower.includes('egg')) {
    return 'Egg';
  }
  if (lower.includes('sesame')) {
    return 'Sesame';
  }
  return raw.trim().replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getItemCanonicalAllergens(item: {
  allergens?: string[] | null;
  isEgg?: boolean;
}): string[] {
  const set = new Set<string>();
  for (const a of item.allergens ?? []) {
    const c = canonicalizeAllergenTag(a);
    if (c) set.add(c);
  }
  if (item.isEgg) {
    set.add('Egg');
  }
  return [...set];
}

export function extractAvailableAllergens(
  items: Array<{ allergens?: string[] | null; isEgg?: boolean }>
): string[] {
  const seen = new Set<string>();
  for (const item of items) {
    for (const tag of getItemCanonicalAllergens(item)) {
      seen.add(tag);
    }
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

export function matchesAllergenExclusions(
  item: { allergens?: string[] | null; isEgg?: boolean },
  excludedAllergens: string[]
): boolean {
  if (excludedAllergens.length === 0) return true;
  const excludedSet = new Set(
    excludedAllergens.map((a) => canonicalizeAllergenTag(a)).filter(Boolean)
  );
  if (excludedSet.size === 0) return true;
  const itemTags = getItemCanonicalAllergens(item);
  return !itemTags.some((tag) => excludedSet.has(tag));
}

export const TEST_MENU_ITEM_PREFIX = '[Test]';

/**
 * Excludes only explicitly tagged test fixtures (`isTest === true` or `"[Test]"` name prefix).
 * Never excludes substrings like `"ca"` so dishes such as Focaccia or Lava Cake remain visible.
 */
export function isHiddenTestMenuItem(item: {
  name: string;
  isTest?: boolean | null;
}): boolean {
  if (item.isTest === true) {
    return true;
  }
  return item.name.trim().toLowerCase().startsWith(TEST_MENU_ITEM_PREFIX.toLowerCase());
}

export function filterPublicCustomerMenuItems<
  T extends { name: string; isTest?: boolean | null },
>(items: readonly T[]): T[] {
  return items.filter((item) => !isHiddenTestMenuItem(item));
}
