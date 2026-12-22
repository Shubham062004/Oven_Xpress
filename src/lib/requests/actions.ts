'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  BranchRequestStatus,
  BranchRequestType,
  BranchRequestUrgency,
  ExpenseStatus,
  PaymentMethod,
} from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { requireAuthOrActionError } from '@/lib/auth/guards';
import { ROLES } from '@/lib/permissions/definitions';
import { createNotification } from '@/lib/notifications/notification-service';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { invalidateDashboardCaches } from '@/lib/cache/cache-service';
import { ensureBranchRequestSchema } from './schema-ensure';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface BranchRequestItem {
  id: string;
  requestNumber: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  requestedById: string;
  requestedByName: string;
  type: BranchRequestType;
  title: string;
  description: string;
  urgency: BranchRequestUrgency;
  photos: string[];
  estimatedCost: number | null;
  status: BranchRequestStatus;
  ownerNote: string | null;
  reviewedAt: string | null;
  completedAt: string | null;
  expenseId: string | null;
  expenseNumber: string | null;
  expenseAmount: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface RequestActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

// ─── Validation ─────────────────────────────────────────────────────────────

const createRequestSchema = z
  .object({
    type: z.nativeEnum(BranchRequestType),
    title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(120),
    description: z
      .string()
      .trim()
      .min(5, 'Please describe the exact issue (at least 5 characters).')
      .max(1500),
    urgency: z.nativeEnum(BranchRequestUrgency),
    photos: z.array(z.string().trim().min(1)).max(5, 'Maximum 5 photos allowed.'),
    estimatedCost: z.number().nonnegative().nullable().optional(),
  })
  .refine(
    (data) => data.type === 'UTILITY_BILL' || data.photos.length >= 1,
    {
      message: 'Please upload at least 1 photo (optional only for Utility/Bill requests).',
      path: ['photos'],
    }
  );

const updateRequestSchema = createRequestSchema;

const completeRequestSchema = z.object({
  requestId: z.string().min(1),
  amount: z.number().positive('Amount must be greater than zero.'),
  categoryId: z.string().min(1, 'Please select an expense category.'),
  paymentMethod: z.nativeEnum(PaymentMethod),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid expense date.'),
  receiptUrl: z.string().trim().nullable().optional(),
  note: z.string().trim().max(500).optional(),
});

// ─── Helpers ────────────────────────────────────────────────────────────────

function mapRow(
  r: {
    id: string;
    requestNumber: string;
    branchId: string;
    branch: { name: string; code: string };
    requestedById: string;
    requestedBy: { name: string };
    type: BranchRequestType;
    title: string;
    description: string;
    urgency: BranchRequestUrgency;
    photos: string[];
    estimatedCost: { toNumber: () => number } | number | null;
    status: BranchRequestStatus;
    ownerNote: string | null;
    reviewedAt: Date | null;
    completedAt: Date | null;
    expenseId: string | null;
    expense: { expenseNumber: string; amount: { toNumber: () => number } | number } | null;
    createdAt: Date;
    updatedAt: Date;
  }
): BranchRequestItem {
  return {
    id: r.id,
    requestNumber: r.requestNumber,
    branchId: r.branchId,
    branchName: r.branch.name,
    branchCode: r.branch.code,
    requestedById: r.requestedById,
    requestedByName: r.requestedBy.name,
    type: r.type,
    title: r.title,
    description: r.description,
    urgency: r.urgency,
    photos: r.photos,
    estimatedCost:
      r.estimatedCost !== null ? Number(r.estimatedCost) : null,
    status: r.status,
    ownerNote: r.ownerNote,
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
    completedAt: r.completedAt ? r.completedAt.toISOString() : null,
    expenseId: r.expenseId,
    expenseNumber: r.expense?.expenseNumber ?? null,
    expenseAmount: r.expense ? Number(r.expense.amount) : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

const URGENCY_RANK: Record<BranchRequestUrgency, number> = {
  URGENT: 0,
  MEDIUM: 1,
  LOW: 2,
};

function generateNumber(prefix: string): string {
  const year = new Date().getFullYear();
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${year}-${rand}`;
}

// ─── Read Operations ────────────────────────────────────────────────────────

export async function getBranchRequests(filters?: {
  branchId?: string;
  status?: BranchRequestStatus | 'ALL';
}): Promise<RequestActionResult<BranchRequestItem[]>> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) return { success: false, error: 'Please sign in again.' };

    const roleUpper = auth.user.role.toUpperCase();
    if (roleUpper !== ROLES.OWNER && roleUpper !== ROLES.MANAGER) {
      return { success: false, error: 'Forbidden.' };
    }

    await ensureBranchRequestSchema();

    const where: Record<string, unknown> = {};

    if (roleUpper === ROLES.MANAGER) {
      const emp = await prisma.employee.findUnique({
        where: { userId: auth.user.id },
        select: { branchId: true },
      });
      if (!emp?.branchId) {
        return { success: true, data: [] };
      }
      where.branchId = emp.branchId;
    } else if (filters?.branchId && filters.branchId !== 'ALL') {
      where.branchId = filters.branchId;
    }

    if (filters?.status && filters.status !== 'ALL') {
      where.status = filters.status;
    }

    const rows = await prisma.branchRequest.findMany({
      where,
      include: {
        branch: { select: { name: true, code: true } },
        requestedBy: { select: { name: true } },
        expense: { select: { expenseNumber: true, amount: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
    });

    const mapped = rows.map(mapRow);
    // Sort Urgent first, then newest first
    mapped.sort((a, b) => {
      const rankDiff = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
      if (rankDiff !== 0) return rankDiff;
      return b.createdAt.localeCompare(a.createdAt);
    });

    return { success: true, data: mapped };
  } catch (error) {
    console.error('getBranchRequests error:', error);
    return { success: false, error: 'Failed to load branch requests.' };
  }
}

export async function getPendingBranchRequestsCount(): Promise<number> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok || auth.user.role.toUpperCase() !== ROLES.OWNER) return 0;
    await ensureBranchRequestSchema();
    return await prisma.branchRequest.count({ where: { status: 'PENDING' } });
  } catch {
    return 0;
  }
}

// ─── Manager Mutations ──────────────────────────────────────────────────────

export async function createBranchRequest(input: {
  type: BranchRequestType;
  title: string;
  description: string;
  urgency: BranchRequestUrgency;
  photos: string[];
  estimatedCost?: number | null;
}): Promise<RequestActionResult<BranchRequestItem>> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) return { success: false, error: 'Please sign in again.' };

    const roleUpper = auth.user.role.toUpperCase();
    if (roleUpper !== ROLES.MANAGER && roleUpper !== ROLES.OWNER) {
      return { success: false, error: 'Forbidden.' };
    }

    const parsed = createRequestSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid request data.',
      };
    }

    await ensureBranchRequestSchema();

    const emp = await prisma.employee.findUnique({
      where: { userId: auth.user.id },
      select: { branchId: true, branch: { select: { name: true } } },
    });

    if (!emp?.branchId) {
      return {
        success: false,
        error: 'No branch is assigned to your account.',
      };
    }

    const requestNumber = generateNumber('REQ');

    const created = await prisma.branchRequest.create({
      data: {
        requestNumber,
        branchId: emp.branchId,
        requestedById: auth.user.id,
        type: parsed.data.type,
        title: parsed.data.title,
        description: parsed.data.description,
        urgency: parsed.data.urgency,
        photos: parsed.data.photos,
        estimatedCost:
          parsed.data.estimatedCost !== undefined && parsed.data.estimatedCost !== null
            ? parsed.data.estimatedCost
            : null,
        status: 'PENDING',
      },
      include: {
        branch: { select: { name: true, code: true } },
        requestedBy: { select: { name: true } },
        expense: { select: { expenseNumber: true, amount: true } },
      },
    });

    // Notify all active OWNER users
    const owners = await prisma.user.findMany({
      where: { isActive: true, role: { name: ROLES.OWNER } },
      select: { id: true },
    });

    for (const owner of owners) {
      await createNotification({
        recipientUserId: owner.id,
        branchId: emp.branchId,
        type: 'PENDING_EXPENSE_APPROVAL',
        severity: parsed.data.urgency === 'URGENT' ? 'CRITICAL' : 'WARNING',
        title: `New Branch Request (${parsed.data.urgency}): ${parsed.data.title}`,
        message: `${emp.branch?.name ?? 'Branch'} • ${parsed.data.type.replace('_', '/')} — requested by ${auth.user.name}.`,
        entityType: 'BRANCH_REQUEST',
        entityId: created.id,
        actionUrl: '/owner/requests',
        dedupeKey: `branch-request:${created.id}:owner:${owner.id}`,
      }).catch(() => {});
    }

    await createAuditLog({
      actorUserId: auth.user.id,
      branchId: emp.branchId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'BRANCH_REQUEST',
      entityId: created.id,
      description: `Created branch request ${requestNumber}: ${created.title} (${created.urgency})`,
    }).catch(() => {});

    revalidatePath('/manager/expenses');
    revalidatePath('/expenses');
    revalidatePath('/owner/requests');
    revalidatePath('/requests');

    return {
      success: true,
      message: `Request ${requestNumber} submitted for owner approval.`,
      data: mapRow(created),
    };
  } catch (error) {
    console.error('createBranchRequest error:', error);
    return { success: false, error: 'Failed to submit request.' };
  }
}

export async function updateBranchRequest(
  id: string,
  input: {
    type: BranchRequestType;
    title: string;
    description: string;
    urgency: BranchRequestUrgency;
    photos: string[];
    estimatedCost?: number | null;
  }
): Promise<RequestActionResult<BranchRequestItem>> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) return { success: false, error: 'Please sign in again.' };

    const parsed = updateRequestSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid request data.',
      };
    }

    await ensureBranchRequestSchema();

    const existing = await prisma.branchRequest.findUnique({ where: { id } });
    if (!existing) return { success: false, error: 'Request not found.' };

    if (existing.status !== 'PENDING') {
      return {
        success: false,
        error: 'Only Pending requests can be edited.',
      };
    }

    if (
      auth.user.role.toUpperCase() !== ROLES.OWNER &&
      existing.requestedById !== auth.user.id
    ) {
      return { success: false, error: 'Forbidden.' };
    }

    const updated = await prisma.branchRequest.update({
      where: { id },
      data: {
        type: parsed.data.type,
        title: parsed.data.title,
        description: parsed.data.description,
        urgency: parsed.data.urgency,
        photos: parsed.data.photos,
        estimatedCost:
          parsed.data.estimatedCost !== undefined && parsed.data.estimatedCost !== null
            ? parsed.data.estimatedCost
            : null,
      },
      include: {
        branch: { select: { name: true, code: true } },
        requestedBy: { select: { name: true } },
        expense: { select: { expenseNumber: true, amount: true } },
      },
    });

    revalidatePath('/manager/expenses');
    revalidatePath('/expenses');
    revalidatePath('/owner/requests');
    revalidatePath('/requests');

    return {
      success: true,
      message: `Request ${updated.requestNumber} updated.`,
      data: mapRow(updated),
    };
  } catch (error) {
    console.error('updateBranchRequest error:', error);
    return { success: false, error: 'Failed to update request.' };
  }
}

export async function cancelBranchRequest(
  id: string
): Promise<RequestActionResult> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) return { success: false, error: 'Please sign in again.' };

    await ensureBranchRequestSchema();

    const existing = await prisma.branchRequest.findUnique({ where: { id } });
    if (!existing) return { success: false, error: 'Request not found.' };

    if (existing.status !== 'PENDING') {
      return {
        success: false,
        error: 'Only Pending requests can be cancelled.',
      };
    }

    if (
      auth.user.role.toUpperCase() !== ROLES.OWNER &&
      existing.requestedById !== auth.user.id
    ) {
      return { success: false, error: 'Forbidden.' };
    }

    await prisma.branchRequest.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });

    revalidatePath('/manager/expenses');
    revalidatePath('/expenses');
    revalidatePath('/owner/requests');
    revalidatePath('/requests');

    return { success: true, message: `Request ${existing.requestNumber} cancelled.` };
  } catch (error) {
    console.error('cancelBranchRequest error:', error);
    return { success: false, error: 'Failed to cancel request.' };
  }
}

// ─── Owner Mutations ────────────────────────────────────────────────────────

export async function approveBranchRequest(
  id: string,
  note?: string
): Promise<RequestActionResult> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok || auth.user.role.toUpperCase() !== ROLES.OWNER) {
      return { success: false, error: 'Forbidden: Only Owner can approve requests.' };
    }

    await ensureBranchRequestSchema();

    const existing = await prisma.branchRequest.findUnique({ where: { id } });
    if (!existing) return { success: false, error: 'Request not found.' };
    if (existing.status !== 'PENDING') {
      return { success: false, error: 'Only Pending requests can be approved.' };
    }

    const now = new Date();
    const trimmedNote = note?.trim() || null;

    await prisma.branchRequest.update({
      where: { id },
      data: {
        status: 'APPROVED',
        ownerNote: trimmedNote,
        reviewedById: auth.user.id,
        reviewedAt: now,
      },
    });

    await createNotification({
      recipientUserId: existing.requestedById,
      branchId: existing.branchId,
      type: 'OPERATIONAL_EXCEPTION',
      severity: 'INFO',
      title: `Request Approved: ${existing.title}`,
      message: `${existing.requestNumber} was approved by ${auth.user.name}.${trimmedNote ? ` Note: ${trimmedNote}` : ''}`,
      entityType: 'BRANCH_REQUEST',
      entityId: existing.id,
      actionUrl: '/manager/supplies?tab=requests',
      dedupeKey: `branch-request-approved:${existing.id}`,
    }).catch(() => {});

    revalidatePath('/owner/requests');
    revalidatePath('/requests');
    revalidatePath('/manager/expenses');
    revalidatePath('/expenses');

    return { success: true, message: `Request ${existing.requestNumber} approved.` };
  } catch (error) {
    console.error('approveBranchRequest error:', error);
    return { success: false, error: 'Failed to approve request.' };
  }
}

export async function rejectBranchRequest(
  id: string,
  reason: string
): Promise<RequestActionResult> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok || auth.user.role.toUpperCase() !== ROLES.OWNER) {
      return { success: false, error: 'Forbidden: Only Owner can reject requests.' };
    }

    const trimmedReason = reason?.trim() || '';
    if (trimmedReason.length < 3) {
      return { success: false, error: 'A rejection reason is required.' };
    }

    await ensureBranchRequestSchema();

    const existing = await prisma.branchRequest.findUnique({ where: { id } });
    if (!existing) return { success: false, error: 'Request not found.' };
    if (existing.status !== 'PENDING') {
      return { success: false, error: 'Only Pending requests can be rejected.' };
    }

    const now = new Date();

    await prisma.branchRequest.update({
      where: { id },
      data: {
        status: 'REJECTED',
        ownerNote: trimmedReason,
        reviewedById: auth.user.id,
        reviewedAt: now,
      },
    });

    await createNotification({
      recipientUserId: existing.requestedById,
      branchId: existing.branchId,
      type: 'OPERATIONAL_EXCEPTION',
      severity: 'WARNING',
      title: `Request Rejected: ${existing.title}`,
      message: `${existing.requestNumber} was rejected by ${auth.user.name}. Reason: ${trimmedReason}`,
      entityType: 'BRANCH_REQUEST',
      entityId: existing.id,
      actionUrl: '/manager/supplies?tab=requests',
      dedupeKey: `branch-request-rejected:${existing.id}`,
    }).catch(() => {});

    revalidatePath('/owner/requests');
    revalidatePath('/requests');
    revalidatePath('/manager/expenses');
    revalidatePath('/expenses');

    return { success: true, message: `Request ${existing.requestNumber} rejected.` };
  } catch (error) {
    console.error('rejectBranchRequest error:', error);
    return { success: false, error: 'Failed to reject request.' };
  }
}

export async function completeBranchRequest(input: {
  requestId: string;
  amount: number;
  categoryId: string;
  paymentMethod: PaymentMethod;
  expenseDate: string;
  receiptUrl?: string | null;
  note?: string;
}): Promise<RequestActionResult<{ expenseId: string; expenseNumber: string }>> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok || auth.user.role.toUpperCase() !== ROLES.OWNER) {
      return { success: false, error: 'Forbidden: Only Owner can complete requests.' };
    }

    const parsed = completeRequestSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid completion data.',
      };
    }

    await ensureBranchRequestSchema();

    const now = new Date();
    const [y, m, d] = parsed.data.expenseDate.split('-').map(Number);
    const expenseDateObj = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0, 0));

    const result = await prisma.$transaction(async (tx) => {
      const req = await tx.branchRequest.findUnique({
        where: { id: parsed.data.requestId },
      });

      if (!req) return { ok: false as const, error: 'Request not found.' };
      if (req.status !== 'APPROVED') {
        return {
          ok: false as const,
          error: 'Only Approved requests can be completed.',
        };
      }
      if (req.expenseId) {
        return {
          ok: false as const,
          error: 'An expense has already been created for this request.',
        };
      }

      const category = await tx.expenseCategory.findUnique({
        where: { id: parsed.data.categoryId },
        select: { id: true, name: true },
      });
      if (!category) {
        return { ok: false as const, error: 'Selected expense category not found.' };
      }

      const expenseNumber = generateNumber('EXP');

      const expense = await tx.expense.create({
        data: {
          expenseNumber,
          branchId: req.branchId,
          categoryId: category.id,
          amount: parsed.data.amount,
          expenseDate: expenseDateObj,
          description: `${req.requestNumber}: ${req.title}`,
          paymentMethod: parsed.data.paymentMethod,
          status: ExpenseStatus.APPROVED,
          receiptUrl: parsed.data.receiptUrl || null,
          notes: parsed.data.note || req.description,
          createdBy: auth.user.id,
          approvedBy: auth.user.id,
          approvedAt: now,
        },
      });

      await tx.expenseAuditLog.create({
        data: {
          expenseId: expense.id,
          action: 'APPROVED_FROM_REQUEST',
          performedBy: auth.user.id,
          toStatus: ExpenseStatus.APPROVED,
          notes: `Auto-approved via completed Branch Request ${req.requestNumber}.`,
        },
      });

      await tx.branchRequest.update({
        where: { id: req.id },
        data: {
          status: 'COMPLETED',
          completedAt: now,
          expenseId: expense.id,
          ownerNote: parsed.data.note?.trim() || req.ownerNote,
        },
      });

      return {
        ok: true as const,
        req,
        expense,
      };
    });

    if (!result.ok) {
      return { success: false, error: result.error };
    }

    await createNotification({
      recipientUserId: result.req.requestedById,
      branchId: result.req.branchId,
      type: 'OPERATIONAL_EXCEPTION',
      severity: 'INFO',
      title: `Request Completed: ${result.req.title}`,
      message: `${result.req.requestNumber} is completed and recorded as expense ${result.expense.expenseNumber} (₹${Number(result.expense.amount).toLocaleString('en-IN')}).`,
      entityType: 'BRANCH_REQUEST',
      entityId: result.req.id,
      actionUrl: '/manager/supplies?tab=requests',
      dedupeKey: `branch-request-completed:${result.req.id}`,
    }).catch(() => {});

    await createAuditLog({
      actorUserId: auth.user.id,
      branchId: result.req.branchId,
      action: AUDIT_ACTIONS.APPROVE,
      entityType: AUDIT_ENTITY_TYPES.EXPENSE,
      entityId: result.expense.id,
      description: `Completed Branch Request ${result.req.requestNumber} and created approved expense ${result.expense.expenseNumber}`,
    }).catch(() => {});

    await invalidateDashboardCaches();
    revalidatePath('/owner/requests');
    revalidatePath('/requests');
    revalidatePath('/owner/expenses');
    revalidatePath('/expenses');
    revalidatePath('/manager/expenses');
    revalidatePath('/owner/reports');
    revalidatePath('/owner');

    return {
      success: true,
      message: `Completed! Created approved expense ${result.expense.expenseNumber}.`,
      data: {
        expenseId: result.expense.id,
        expenseNumber: result.expense.expenseNumber,
      },
    };
  } catch (error) {
    console.error('completeBranchRequest error:', error);
    return { success: false, error: 'Failed to complete request.' };
  }
}
