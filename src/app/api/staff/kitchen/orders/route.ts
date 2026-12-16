import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { validateSession } from '@/lib/auth/session';
import { isOperationalRole } from '@/lib/permissions/definitions';
import { getKitchenOrders } from '@/lib/kitchen/actions';
import {
  KITCHEN_SHIFT_LOCK_CODE,
  verifyStaffKitchenAccess,
} from '@/lib/kitchen/shift-guard';

export const dynamic = 'force-dynamic';

function computeKitchenBoardEtag(
  branchId: string | undefined,
  orderType: string | undefined,
  data: {
    newOrders: Array<{ id: string; status: string; preparingAt: string | null; readyAt: string | null; prepMinutes: number | null; inventoryConsumed: boolean; pendingCancellationRequest?: { id: string } | null }>;
    upcomingOrders: Array<{ id: string; status: string; scheduledFor: string | null; pendingCancellationRequest?: { id: string } | null }>;
    preparingOrders: Array<{
      id: string;
      status: string;
      preparingAt: string | null;
      readyAt: string | null;
      prepMinutes: number | null;
      inventoryConsumed: boolean;
      pendingCancellationRequest?: { id: string } | null;
      items: Array<{
        id: string;
        prepState: string;
        prepCheckedAt: string | null;
        approvedUnitsCount: number;
        unitStates: Array<{
          unitIndex: number;
          prepState: string;
          prepCheckedAt: string | null;
        }>;
      }>;
    }>;
    readyOrders: Array<{ id: string; status: string; preparingAt: string | null; readyAt: string | null; prepMinutes: number | null; inventoryConsumed: boolean }>;
  }
): string {
  const signature = JSON.stringify({
    b: branchId ?? 'ALL',
    t: orderType ?? 'ALL',
    n: data.newOrders.map((o) => [o.id, o.status, o.inventoryConsumed, o.pendingCancellationRequest?.id ?? null]),
    u: data.upcomingOrders.map((o) => [o.id, o.status, o.scheduledFor, o.pendingCancellationRequest?.id ?? null]),
    p: data.preparingOrders.map((o) => [
      o.id,
      o.status,
      o.preparingAt,
      o.prepMinutes,
      o.pendingCancellationRequest?.id ?? null,
      o.items.map((i) => [
        i.id,
        i.prepState,
        i.prepCheckedAt,
        i.approvedUnitsCount,
        i.unitStates.map((u) => [u.unitIndex, u.prepState, u.prepCheckedAt]),
      ]),
    ]),
    r: data.readyOrders.map((o) => [o.id, o.status, o.readyAt]),
  });
  const digest = createHash('sha1').update(signature).digest('hex');
  return `"kds-${digest}"`;
}

export async function GET(request: Request) {
  const { user } = await validateSession();

  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  if (!isOperationalRole(user.role)) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: Requires operational kitchen role' },
      { status: 403 }
    );
  }

  const shiftAccess = await verifyStaffKitchenAccess(user);
  if (!shiftAccess.allowed) {
    return NextResponse.json(
      {
        success: false,
        code: KITCHEN_SHIFT_LOCK_CODE,
        shiftAccess,
        error: shiftAccess.message,
      },
      {
        status: 403,
        headers: { 'Cache-Control': 'private, no-store' },
      }
    );
  }

  const { searchParams } = new URL(request.url);
  const branchId = searchParams.get('branchId') || undefined;
  const orderType = searchParams.get('orderType') || undefined;

  const result = await getKitchenOrders(branchId, orderType);
  if (!result.success || !result.data) {
    return NextResponse.json(result, {
      status: 500,
      headers: { 'Cache-Control': 'private, no-cache' },
    });
  }

  const etag = computeKitchenBoardEtag(branchId, orderType, result.data);
  const ifNoneMatch = request.headers.get('if-none-match');
  if (ifNoneMatch && ifNoneMatch.replace(/^W\//, '') === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        'Cache-Control': 'private, no-cache',
      },
    });
  }

  return NextResponse.json(result, {
    headers: {
      ETag: etag,
      'Cache-Control': 'private, no-cache',
    },
  });
}
