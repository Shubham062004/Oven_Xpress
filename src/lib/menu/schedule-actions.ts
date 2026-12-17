'use server';

import { z } from 'zod';
import { revalidatePath, revalidateTag } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { getCurrentUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions/check';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { getAuthorizedBranchScope } from '@/lib/reports/report-service';
import { createAuditLog } from '@/lib/audit/audit-service';
import { getSetting } from '@/lib/settings/settings-service';
import { CACHE_TAGS, isDummyBuildDatabase } from '@/lib/customer/cache-tags';
import { ensureMenuScheduleSchema } from './schedule-schema-ensure';
import {
  evaluateItemScheduleAndHappyHour,
  parseTimeToMinutes,
  type HappyHourRuleDef,
  type MenuScheduleRule,
} from './schedule-core';
import type { ActionResult } from '@/lib/auth/types';

const timeFormatSchema = z
  .string()
  .trim()
  .refine((v) => parseTimeToMinutes(v) !== null, 'Enter a valid 24h HH:mm time (e.g. 22:00)');

const scheduleInputSchema = z.object({
  id: z.string().trim().optional(),
  branchId: z.string().trim().min(1, 'Branch is required'),
  name: z.string().trim().min(2, 'Schedule name is required').max(80),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1, 'Select at least one day'),
  startTime: timeFormatSchema,
  endTime: timeFormatSchema,
  timezone: z.string().trim().default('Asia/Kolkata'),
  categoryIds: z.array(z.string().trim()).default([]),
  menuItemIds: z.array(z.string().trim()).default([]),
  isActive: z.boolean().default(true),
});

const happyHourInputSchema = z.object({
  id: z.string().trim().optional(),
  branchId: z.string().trim().min(1, 'Branch is required'),
  name: z.string().trim().min(2, 'Rule name is required').max(80),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1, 'Select at least one day'),
  startTime: timeFormatSchema,
  endTime: timeFormatSchema,
  timezone: z.string().trim().default('Asia/Kolkata'),
  discountType: z.enum(['PERCENTAGE', 'FLAT']),
  discountValue: z.number().int().min(1).max(2000),
  categoryIds: z.array(z.string().trim()).default([]),
  menuItemIds: z.array(z.string().trim()).default([]),
  stackWithCoupons: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

async function revalidateStorefrontMenuTags(branchId: string) {
  revalidateTag(CACHE_TAGS.menus, 'max');
  revalidateTag(CACHE_TAGS.branches, 'max');
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { slug: true },
  });
  if (branch?.slug) {
    revalidateTag(CACHE_TAGS.branchMenu(branch.slug), 'max');
    revalidatePath(`/b/${branch.slug}/menu`);
  }
  revalidatePath('/menu');
  revalidatePath('/');
}

async function assertBranchManageAccess(branchId: string) {
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    return { error: 'Unauthorized', user: null };
  }
  if (!hasPermission(user, PERMISSIONS.MENU_ITEM_UPDATE)) {
    return { error: 'Forbidden: menu.item.update permission required.', user: null };
  }
  const scope = await getAuthorizedBranchScope(user);
  if (!scope.isAllBranches && !scope.branchIds.includes(branchId)) {
    return { error: 'Forbidden: You may only manage schedules for your assigned branch.', user: null };
  }
  return { error: null, user };
}

export async function getPublicBranchSchedulesAndHappyHour(branchId: string): Promise<{
  daypartMenusEnabled: boolean;
  happyHourEnabled: boolean;
  schedules: MenuScheduleRule[];
  happyHourRules: HappyHourRuleDef[];
}> {
  if (isDummyBuildDatabase()) {
    return {
      daypartMenusEnabled: false,
      happyHourEnabled: false,
      schedules: [],
      happyHourRules: [],
    };
  }

  await ensureMenuScheduleSchema();

  const [daypartMenusEnabled, happyHourEnabled, scheduleRows, ruleRows] = await Promise.all([
    getSetting<boolean>('DAYPART_MENUS_ENABLED', branchId),
    getSetting<boolean>('HAPPY_HOUR_ENABLED', branchId),
    prisma.menuSchedule.findMany({
      where: { branchId, isActive: true },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.happyHourRule.findMany({
      where: { branchId, isActive: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  return {
    daypartMenusEnabled: Boolean(daypartMenusEnabled),
    happyHourEnabled: Boolean(happyHourEnabled),
    schedules: scheduleRows.map((s) => ({
      id: s.id,
      branchId: s.branchId,
      name: s.name,
      daysOfWeek: s.daysOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      timezone: s.timezone,
      categoryIds: s.categoryIds,
      menuItemIds: s.menuItemIds,
      isActive: s.isActive,
    })),
    happyHourRules: ruleRows.map((r) => ({
      id: r.id,
      branchId: r.branchId,
      name: r.name,
      daysOfWeek: r.daysOfWeek,
      startTime: r.startTime,
      endTime: r.endTime,
      timezone: r.timezone,
      discountType: r.discountType,
      discountValue: r.discountValue,
      categoryIds: r.categoryIds,
      menuItemIds: r.menuItemIds,
      stackWithCoupons: r.stackWithCoupons,
      isActive: r.isActive,
    })),
  };
}

export async function getBranchSchedulesManagementAction(
  branchId: string
): Promise<
  ActionResult<{
    daypartMenusEnabled: boolean;
    happyHourEnabled: boolean;
    schedules: MenuScheduleRule[];
    happyHourRules: HappyHourRuleDef[];
  }>
> {
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    return { success: false, error: 'Unauthorized' };
  }
  if (!hasPermission(user, PERMISSIONS.MENU_ITEM_READ)) {
    return { success: false, error: 'Forbidden' };
  }
  const scope = await getAuthorizedBranchScope(user);
  if (!scope.isAllBranches && !scope.branchIds.includes(branchId)) {
    return { success: false, error: 'Unauthorized branch scope.' };
  }

  await ensureMenuScheduleSchema();
  const [daypartMenusEnabled, happyHourEnabled, schedules, happyHourRules] = await Promise.all([
    getSetting<boolean>('DAYPART_MENUS_ENABLED', branchId),
    getSetting<boolean>('HAPPY_HOUR_ENABLED', branchId),
    prisma.menuSchedule.findMany({
      where: { branchId },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.happyHourRule.findMany({
      where: { branchId },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return {
    success: true,
    data: {
      daypartMenusEnabled: Boolean(daypartMenusEnabled),
      happyHourEnabled: Boolean(happyHourEnabled),
      schedules,
      happyHourRules,
    },
  };
}

export async function saveMenuScheduleAction(
  rawInput: unknown
): Promise<ActionResult<MenuScheduleRule>> {
  const parsed = scheduleInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || 'Invalid menu schedule.',
    };
  }
  const input = parsed.data;
  if (input.categoryIds.length === 0 && input.menuItemIds.length === 0) {
    return {
      success: false,
      error: 'Select at least one category or dish for a day-part schedule.',
    };
  }
  if (input.startTime === input.endTime) {
    return { success: false, error: 'Start and end time must differ.' };
  }

  const auth = await assertBranchManageAccess(input.branchId);
  if (auth.error || !auth.user) {
    return { success: false, error: auth.error || 'Unauthorized' };
  }

  await ensureMenuScheduleSchema();

  const existing = input.id
    ? await prisma.menuSchedule.findUnique({ where: { id: input.id } })
    : null;
  if (existing && existing.branchId !== input.branchId) {
    return { success: false, error: 'Cannot modify schedule of another branch.' };
  }

  const saved = existing
    ? await prisma.menuSchedule.update({
        where: { id: existing.id },
        data: {
          name: input.name,
          daysOfWeek: input.daysOfWeek,
          startTime: input.startTime,
          endTime: input.endTime,
          timezone: input.timezone,
          categoryIds: input.categoryIds,
          menuItemIds: input.menuItemIds,
          isActive: input.isActive,
        },
      })
    : await prisma.menuSchedule.create({
        data: {
          branchId: input.branchId,
          name: input.name,
          daysOfWeek: input.daysOfWeek,
          startTime: input.startTime,
          endTime: input.endTime,
          timezone: input.timezone,
          categoryIds: input.categoryIds,
          menuItemIds: input.menuItemIds,
          isActive: input.isActive,
        },
      });

  await createAuditLog({
    actorUserId: auth.user.id,
    branchId: input.branchId,
    action: existing ? 'UPDATE' : 'CREATE',
    entityType: 'MENU_SCHEDULE',
    entityId: saved.id,
    description: `${existing ? 'Updated' : 'Created'} day-part menu schedule "${saved.name}" (${saved.startTime}-${saved.endTime} IST)`,
    beforeData: existing,
    afterData: saved,
  });

  await revalidateStorefrontMenuTags(input.branchId);
  return { success: true, data: saved };
}

export async function deleteMenuScheduleAction(
  id: string,
  branchId: string
): Promise<ActionResult<{ deletedId: string }>> {
  const auth = await assertBranchManageAccess(branchId);
  if (auth.error || !auth.user) {
    return { success: false, error: auth.error || 'Unauthorized' };
  }

  await ensureMenuScheduleSchema();
  const existing = await prisma.menuSchedule.findUnique({ where: { id } });
  if (!existing || existing.branchId !== branchId) {
    return { success: false, error: 'Schedule not found for this branch.' };
  }

  await prisma.menuSchedule.delete({ where: { id } });
  await createAuditLog({
    actorUserId: auth.user.id,
    branchId,
    action: 'DELETE',
    entityType: 'MENU_SCHEDULE',
    entityId: id,
    description: `Deleted day-part schedule "${existing.name}"`,
    beforeData: existing,
  });

  await revalidateStorefrontMenuTags(branchId);
  return { success: true, data: { deletedId: id } };
}

export async function saveHappyHourRuleAction(
  rawInput: unknown
): Promise<ActionResult<HappyHourRuleDef>> {
  const parsed = happyHourInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || 'Invalid Happy Hour rule.',
    };
  }
  const input = parsed.data;
  if (input.discountType === 'PERCENTAGE' && input.discountValue > 90) {
    return { success: false, error: 'Percentage discount cannot exceed 90%.' };
  }
  if (input.startTime === input.endTime) {
    return { success: false, error: 'Start and end time must differ.' };
  }

  const auth = await assertBranchManageAccess(input.branchId);
  if (auth.error || !auth.user) {
    return { success: false, error: auth.error || 'Unauthorized' };
  }

  await ensureMenuScheduleSchema();

  const existing = input.id
    ? await prisma.happyHourRule.findUnique({ where: { id: input.id } })
    : null;
  if (existing && existing.branchId !== input.branchId) {
    return { success: false, error: 'Cannot modify rule of another branch.' };
  }

  const saved = existing
    ? await prisma.happyHourRule.update({
        where: { id: existing.id },
        data: {
          name: input.name,
          daysOfWeek: input.daysOfWeek,
          startTime: input.startTime,
          endTime: input.endTime,
          timezone: input.timezone,
          discountType: input.discountType,
          discountValue: input.discountValue,
          categoryIds: input.categoryIds,
          menuItemIds: input.menuItemIds,
          stackWithCoupons: input.stackWithCoupons,
          isActive: input.isActive,
        },
      })
    : await prisma.happyHourRule.create({
        data: {
          branchId: input.branchId,
          name: input.name,
          daysOfWeek: input.daysOfWeek,
          startTime: input.startTime,
          endTime: input.endTime,
          timezone: input.timezone,
          discountType: input.discountType,
          discountValue: input.discountValue,
          categoryIds: input.categoryIds,
          menuItemIds: input.menuItemIds,
          stackWithCoupons: input.stackWithCoupons,
          isActive: input.isActive,
        },
      });

  await createAuditLog({
    actorUserId: auth.user.id,
    branchId: input.branchId,
    action: existing ? 'UPDATE' : 'CREATE',
    entityType: 'HAPPY_HOUR_RULE',
    entityId: saved.id,
    description: `${existing ? 'Updated' : 'Created'} Happy Hour rule "${saved.name}" (${saved.discountType} ${saved.discountValue})`,
    beforeData: existing,
    afterData: saved,
  });

  await revalidateStorefrontMenuTags(input.branchId);
  return { success: true, data: saved };
}

export async function deleteHappyHourRuleAction(
  id: string,
  branchId: string
): Promise<ActionResult<{ deletedId: string }>> {
  const auth = await assertBranchManageAccess(branchId);
  if (auth.error || !auth.user) {
    return { success: false, error: auth.error || 'Unauthorized' };
  }

  await ensureMenuScheduleSchema();
  const existing = await prisma.happyHourRule.findUnique({ where: { id } });
  if (!existing || existing.branchId !== branchId) {
    return { success: false, error: 'Happy Hour rule not found for this branch.' };
  }

  await prisma.happyHourRule.delete({ where: { id } });
  await createAuditLog({
    actorUserId: auth.user.id,
    branchId,
    action: 'DELETE',
    entityType: 'HAPPY_HOUR_RULE',
    entityId: id,
    description: `Deleted Happy Hour rule "${existing.name}"`,
    beforeData: existing,
  });

  await revalidateStorefrontMenuTags(branchId);
  return { success: true, data: { deletedId: id } };
}

/**
 * Simulates customer storefront visibility & pricing at a specified IST timestamp
 * for the Manager/Owner "What customers see right now" preview.
 */
export async function simulateBranchMenuAtTimeAction(params: {
  branchId: string;
  previewIso?: string;
}): Promise<
  ActionResult<
    Array<{
      id: string;
      name: string;
      categoryName: string;
      basePrice: number;
      effectivePrice: number;
      isAvailableInDaypart: boolean;
      daypartLabel: string | null;
      happyHourBadge: string | null;
    }>
  >
> {
  const user = await getCurrentUser();
  if (!user || !user.isActive || !hasPermission(user, PERMISSIONS.MENU_ITEM_READ)) {
    return { success: false, error: 'Unauthorized' };
  }
  const scope = await getAuthorizedBranchScope(user);
  if (!scope.isAllBranches && !scope.branchIds.includes(params.branchId)) {
    return { success: false, error: 'Forbidden' };
  }

  const targetDate = params.previewIso ? new Date(params.previewIso) : new Date();
  if (Number.isNaN(targetDate.getTime())) {
    return { success: false, error: 'Invalid preview timestamp.' };
  }

  const [config, items] = await Promise.all([
    getPublicBranchSchedulesAndHappyHour(params.branchId),
    prisma.menuItem.findMany({
      where: { status: 'ACTIVE', isAvailable: true },
      orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        price: true,
        categoryId: true,
        category: { select: { name: true } },
        branchAvailability: { where: { branchId: params.branchId }, select: { price: true } },
      },
    }),
  ]);

  const preview = items.map((item) => {
    const branchPrice = item.branchAvailability[0]?.price;
    const basePrice = Math.round(Number(branchPrice ?? item.price));
    const evalRes = evaluateItemScheduleAndHappyHour({
      item: {
        id: item.id,
        name: item.name,
        categoryId: item.categoryId,
        price: basePrice,
      },
      schedules: config.schedules,
      happyHourRules: config.happyHourRules,
      daypartEnabled: config.daypartMenusEnabled,
      happyHourEnabled: config.happyHourEnabled,
      now: targetDate,
    });
    return {
      id: item.id,
      name: item.name,
      categoryName: item.category.name,
      basePrice,
      effectivePrice: evalRes.happyHourPrice,
      isAvailableInDaypart: evalRes.isAvailableInDaypart,
      daypartLabel: evalRes.daypartBadgeLabel,
      happyHourBadge: evalRes.happyHourBadgeText,
    };
  });

  return { success: true, data: preview };
}
