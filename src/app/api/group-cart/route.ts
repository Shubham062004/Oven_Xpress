import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth/guards';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { createGroupCart } from '@/lib/group-cart/group-cart-service';

const createSchema = z.object({
  branchId: z.string().trim().min(1),
  hostName: z.string().trim().min(1).max(40),
  title: z.string().trim().max(60).optional(),
  orderType: z.enum(['DELIVERY', 'TAKEAWAY', 'DINE_IN']).default('TAKEAWAY'),
  initialItems: z
    .array(
      z.object({
        menuItemId: z.string().trim().min(1),
        quantity: z.number().int().min(1).max(20),
        variantName: z.string().trim().optional(),
        addOnIds: z.array(z.string().trim()).optional(),
        note: z.string().trim().max(120).optional(),
      })
    )
    .max(30)
    .optional(),
});

function getIp(req: NextRequest): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}

export async function POST(request: NextRequest) {
  const ipRate = await checkRateLimit(`group-cart-create:${getIp(request)}`, {
    windowMs: 10 * 60 * 1000,
    maxRequests: 20,
  });
  if (!ipRate.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many group carts created. Try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(ipRate.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Invalid input.' },
      { status: 400 }
    );
  }

  const user = await getCurrentUser().catch(() => null);
  const result = await createGroupCart({
    ...parsed.data,
    hostUserId: user?.id ?? null,
  });

  if (!result.success || !result.code) {
    return NextResponse.json(
      { success: false, error: result.error || 'Could not create group cart.' },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      success: true,
      code: result.code,
      shareUrl: `/g/${result.code}`,
      hostToken: result.hostToken,
      participantToken: result.participantToken,
    },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}
