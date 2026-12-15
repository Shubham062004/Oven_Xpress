import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getCustomerOrderDetails } from '@/lib/customer/order-actions';

export const dynamic = 'force-dynamic';

/**
 * GET /api/storefront/track/[orderNumber]?token=...
 * Cross-instance ETag polling endpoint for customer order tracking.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orderNumber: string }> }
) {
  const { orderNumber } = await context.params;
  const token = request.nextUrl.searchParams.get('token') || undefined;

  const order = await getCustomerOrderDetails(orderNumber, token);
  if (!order) {
    return NextResponse.json(
      { success: false, error: 'Order not found or unauthorized' },
      {
        status: 404,
        headers: { 'Cache-Control': 'private, no-store' },
      }
    );
  }

  const versionSource = JSON.stringify({
    id: order.id,
    status: order.status,
    paymentStatus: order.payment.status,
    paymentNumber: order.payment.paymentNumber,
    scheduledFor: order.scheduledFor,
    confirmedAt: order.confirmedAt,
    preparingAt: order.preparingAt,
    readyAt: order.readyAt,
    completedAt: order.completedAt,
    cancellationReason: order.cancellationReason,
    recoveryCouponCode: order.recoveryCoupon?.code ?? null,
    totalAmount: order.totalAmount,
  });
  const etag = `"trk-${createHash('sha1').update(versionSource).digest('hex')}"`;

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

  return NextResponse.json(
    { success: true, data: order },
    {
      headers: {
        ETag: etag,
        'Cache-Control': 'private, no-cache',
      },
    }
  );
}
