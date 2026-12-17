import 'server-only';
import { revalidatePath, revalidateTag } from 'next/cache';
import { CACHE_TAGS } from './cache-tags';

const IMMEDIATE_EXPIRE = { expire: 0 } as const;

export function revalidateBranchCaches(branchSlug?: string | null) {
  revalidateTag(CACHE_TAGS.branches, IMMEDIATE_EXPIRE);
  revalidateTag(CACHE_TAGS.menus, IMMEDIATE_EXPIRE);
  if (branchSlug) {
    const normalized = branchSlug.trim().toLowerCase();
    revalidateTag(CACHE_TAGS.branchMenu(normalized), IMMEDIATE_EXPIRE);
    revalidatePath(`/b/${normalized}/menu`);
  }
  revalidatePath('/', 'layout');
  revalidatePath('/');
}

export function revalidateMenuCaches(branchSlug?: string | null) {
  revalidateTag(CACHE_TAGS.menus, IMMEDIATE_EXPIRE);
  revalidateTag(CACHE_TAGS.homeHighlights, IMMEDIATE_EXPIRE);
  if (branchSlug) {
    const normalized = branchSlug.trim().toLowerCase();
    revalidateTag(CACHE_TAGS.branchMenu(normalized), IMMEDIATE_EXPIRE);
    revalidatePath(`/b/${normalized}/menu`);
  }
  revalidatePath('/', 'layout');
  revalidatePath('/');
}

export function revalidateHomeOffersCache() {
  revalidateTag(CACHE_TAGS.homeOffers, IMMEDIATE_EXPIRE);
  revalidateTag(CACHE_TAGS.homeHighlights, IMMEDIATE_EXPIRE);
  revalidateTag(CACHE_TAGS.menus, IMMEDIATE_EXPIRE);
  revalidatePath('/', 'layout');
  revalidatePath('/');
}

export function revalidateSettingsCaches(branchId?: string | null, branchSlug?: string | null) {
  revalidateTag(CACHE_TAGS.settings, IMMEDIATE_EXPIRE);
  if (branchId) {
    revalidateTag(CACHE_TAGS.branchSettings(branchId), IMMEDIATE_EXPIRE);
  }
  revalidateTag(CACHE_TAGS.branches, IMMEDIATE_EXPIRE);
  revalidateTag(CACHE_TAGS.menus, IMMEDIATE_EXPIRE);
  if (branchSlug) {
    const normalized = branchSlug.trim().toLowerCase();
    revalidateTag(CACHE_TAGS.branchMenu(normalized), IMMEDIATE_EXPIRE);
    revalidatePath(`/b/${normalized}/menu`);
  }
  revalidatePath('/', 'layout');
  revalidatePath('/');
  revalidatePath('/privacy');
  revalidatePath('/terms');
  revalidatePath('/refund-policy');
  revalidatePath('/food-safety');
  revalidatePath('/contact');
  revalidatePath('/about');
  revalidatePath('/login');
  revalidatePath('/register');
}
