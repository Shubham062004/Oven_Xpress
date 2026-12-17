'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { requireRole } from '@/lib/auth/guards';
import { createAuditLog } from '@/lib/audit/audit-service';
import { PERMISSIONS } from './definitions';
import {
  getDefaultPermissionsForEditableRole,
  validateRolePermissionMatrixUpdate,
  type EditableMatrixRole,
} from './matrix-core';
import type { ActionResult } from '@/lib/auth/types';

export interface RoleMatrixStateDto {
  rolePermissions: Record<'OWNER' | 'MANAGER' | 'STAFF', string[]>;
  activeUserCounts: Record<'OWNER' | 'MANAGER' | 'STAFF', number>;
}

async function ensureAllPermissionCatalogRows() {
  const allCodes = Object.values(PERMISSIONS);
  const existing = await prisma.permission.findMany({
    select: { id: true, code: true },
  });
  const existingSet = new Set(existing.map((p) => p.code));
  const missing = allCodes.filter((c) => !existingSet.has(c));
  if (missing.length > 0) {
    await prisma.permission.createMany({
      data: missing.map((code) => ({
        code,
        module: code.split('.')[0] || 'system',
        description: `Permission: ${code}`,
      })),
      skipDuplicates: true,
    });
  }
}

export async function getRolePermissionMatrixAction(): Promise<ActionResult<RoleMatrixStateDto>> {
  await requireRole(['OWNER']);
  await ensureAllPermissionCatalogRows();

  const roles = await prisma.role.findMany({
    where: { name: { in: ['OWNER', 'MANAGER', 'STAFF'] } },
    include: {
      permissions: { include: { permission: { select: { code: true } } } },
      _count: { select: { users: true } },
    },
  });

  const activeCounts = await prisma.user.groupBy({
    by: ['roleId'],
    where: { isActive: true },
    _count: { id: true },
  });
  const countByRoleId = new Map(activeCounts.map((c) => [c.roleId, c._count.id]));

  const rolePermissions: Record<'OWNER' | 'MANAGER' | 'STAFF', string[]> = {
    OWNER: Object.values(PERMISSIONS),
    MANAGER: [],
    STAFF: [],
  };
  const activeUserCounts: Record<'OWNER' | 'MANAGER' | 'STAFF', number> = {
    OWNER: 0,
    MANAGER: 0,
    STAFF: 0,
  };

  for (const r of roles) {
    const key = r.name as 'OWNER' | 'MANAGER' | 'STAFF';
    if (key === 'MANAGER' || key === 'STAFF') {
      rolePermissions[key] = r.permissions.map((rp) => rp.permission.code).sort();
    }
    activeUserCounts[key] = countByRoleId.get(r.id) ?? 0;
  }

  return {
    success: true,
    data: {
      rolePermissions,
      activeUserCounts,
    },
  };
}

async function applyRolePermissionsTransaction(params: {
  actorUserId: string;
  targetRole: EditableMatrixRole;
  requestedCodes: string[];
  isResetToDefault: boolean;
}): Promise<ActionResult<{ role: EditableMatrixRole; updatedCodes: string[]; added: string[]; removed: string[] }>> {
  await ensureAllPermissionCatalogRows();

  const [roleRow, activeOwnerCount, allDbPerms] = await Promise.all([
    prisma.role.findUnique({
      where: { name: params.targetRole },
      include: { permissions: { include: { permission: { select: { code: true } } } } },
    }),
    prisma.user.count({
      where: { isActive: true, role: { name: 'OWNER' } },
    }),
    prisma.permission.findMany({ select: { id: true, code: true } }),
  ]);

  if (!roleRow) {
    return { success: false, error: `Role "${params.targetRole}" not found in database.` };
  }

  const currentCodes = roleRow.permissions.map((p) => p.permission.code).sort();
  const validation = validateRolePermissionMatrixUpdate({
    targetRole: params.targetRole,
    currentCodes,
    nextCodes: params.requestedCodes,
    activeOwnerCount,
  });

  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  if (validation.diff.added.length === 0 && validation.diff.removed.length === 0) {
    return {
      success: true,
      data: {
        role: validation.role,
        updatedCodes: validation.normalizedCodes,
        added: [],
        removed: [],
      },
    };
  }

  const permIdByCode = new Map(allDbPerms.map((p) => [p.code, p.id]));
  const targetPermIds = validation.normalizedCodes
    .map((c) => permIdByCode.get(c))
    .filter((id): id is string => Boolean(id));

  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({
      where: { roleId: roleRow.id },
    });

    if (targetPermIds.length > 0) {
      await tx.rolePermission.createMany({
        data: targetPermIds.map((permissionId) => ({
          roleId: roleRow.id,
          permissionId,
        })),
        skipDuplicates: true,
      });
    }

    await createAuditLog(
      {
        actorUserId: params.actorUserId,
        action: params.isResetToDefault ? 'RESET' : 'UPDATE',
        entityType: 'ROLE_PERMISSION_MATRIX',
        entityId: roleRow.id,
        description: `${params.isResetToDefault ? 'Reset' : 'Updated'} ${validation.role} permissions (+${validation.diff.added.length} / -${validation.diff.removed.length})`,
        beforeData: { role: validation.role, permissions: currentCodes },
        afterData: { role: validation.role, permissions: validation.normalizedCodes },
        metadata: {
          added: validation.diff.added,
          removed: validation.diff.removed,
          activeOwnerCount,
        },
      },
      tx
    );
  });

  revalidateTag('rbac:permissions', 'max');
  revalidatePath('/', 'layout');

  return {
    success: true,
    data: {
      role: validation.role,
      updatedCodes: validation.normalizedCodes,
      added: validation.diff.added,
      removed: validation.diff.removed,
    },
  };
}

export async function updateRolePermissionsAction(input: {
  roleName: string;
  permissionCodes: string[];
}): Promise<ActionResult<{ role: EditableMatrixRole; updatedCodes: string[]; added: string[]; removed: string[] }>> {
  const owner = await requireRole(['OWNER']);
  const upper = input.roleName.trim().toUpperCase();
  if (upper !== 'MANAGER' && upper !== 'STAFF') {
    return {
      success: false,
      error:
        upper === 'OWNER'
          ? 'OWNER permissions are permanently locked.'
          : 'Only MANAGER and STAFF roles can be edited.',
    };
  }

  return applyRolePermissionsTransaction({
    actorUserId: owner.id,
    targetRole: upper,
    requestedCodes: input.permissionCodes,
    isResetToDefault: false,
  });
}

export async function resetRolePermissionsToDefaultAction(input: {
  roleName: EditableMatrixRole;
}): Promise<ActionResult<{ role: EditableMatrixRole; updatedCodes: string[]; added: string[]; removed: string[] }>> {
  const owner = await requireRole(['OWNER']);
  const defaultCodes = getDefaultPermissionsForEditableRole(input.roleName);
  return applyRolePermissionsTransaction({
    actorUserId: owner.id,
    targetRole: input.roleName,
    requestedCodes: defaultCodes,
    isResetToDefault: true,
  });
}
