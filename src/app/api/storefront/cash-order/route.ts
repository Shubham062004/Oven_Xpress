import { NextRequest, NextResponse } from 'next/server';
import { createCustomerOrderAction } from '@/lib/customer/order-actions';
import { cashOrderSchema } from '@/lib/customer/cash-order-schema';
import { checkRateLimit } from '@/lib/security/rate-limit';

function extractClientIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}

/**
 * POST /api/storefront/cash-order
 * JSON endpoint for CASH / Pay-at-Counter storefront orders (e.g. mobile/loadtest clients).
 * Strictly enforces CASH-only mode, schema validation, and sliding-window rate limits.
 * Does NOT handle online payment or Razorpay flows.
 */
export async function POST(request: NextRequest) {
  const clientIp = extractClientIp(request);

  const ipRate = await checkRateLimit(`cash-order:ip:${clientIp}`, {
    windowMs: 5 * 60 * 1000,
    maxRequests: 40,
  });
  if (!ipRate.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'Too many order submissions from this network. Please retry shortly.',
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(ipRate.retryAfterSeconds),
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: 'Malformed JSON request body.' },
      { status: 400 }
    );
  }

  const parsed = cashOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid cash order payload.',
      },
      { status: 400 }
    );
  }

  const result = await createCustomerOrderAction({
    ...parsed.data,
    paymentMethod: 'CASH',
  });

  if (!result.success) {
    const status = result.code === 'DUPLICATE_ORDER' ? 409 : 400;
    return NextResponse.json(result, {
      status,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  return NextResponse.json(result, {
    status: 201,
    headers: { 'Cache-Control': 'no-store' },
  });
}
