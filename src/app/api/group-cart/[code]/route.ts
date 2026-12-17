import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth/guards';
import { checkRateLimit } from '@/lib/security/rate-limit';
import {
  getGroupCartRoomView,
  mutateGroupCart,
} from '@/lib/group-cart/group-cart-service';

export const dynamic = 'force-dynamic';

const mutateSchema = z.object({
  action: z.enum(['add_item', 'update_qty', 'remove_item', 'lock', 'unlock', 'mark_ordered']),
  participantName: z.string().trim().max(40).optional(),
  menuItemId: z.string().trim().optional(),
  variantName: z.string().trim().optional(),
  addOnIds: z.array(z.string().trim()).max(20).optional(),
  quantity: z.number().int().min(0).max(20).optional(),
  note: z.string().trim().max(120).optional(),
  itemId: z.string().trim().optional(),
  orderNumber: z.string().trim().optional(),
});

function getIp(req: NextRequest): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const user = await getCurrentUser().catch(() => null);
  const hostToken = request.headers.get('x-group-host-token');
  const participantToken = request.headers.get('x-group-participant-token');

  const view = await getGroupCartRoomView({
    code,
    rawHostToken: hostToken,
    rawParticipantToken: participantToken,
    callerUserId: user?.id ?? null,
  });

  if (!view) {
    return NextResponse.json(
      { success: false, error: 'Group cart link not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const etagPayload = `${view.versionKey}:${view.isHost}:${view.items.map((i) => i.isMine).join(',')}`;
  const etag = `"gc-${createHash('sha1').update(etagPayload).digest('hex')}"`;
  const ifNoneMatch = request.headers.get('if-none-match');
  if (ifNoneMatch && ifNoneMatch.replace(/^W\//, '') === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: etag, 'Cache-Control': 'private, no-cache' },
    });
  }

  return NextResponse.json(
    { success: true, data: view },
    {
      status: 200,
      headers: { ETag: etag, 'Cache-Control': 'private, no-cache' },
    }
  );
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const ipRate = await checkRateLimit(`group-cart-mutate:${code}:${getIp(request)}`, {
    windowMs: 60 * 1000,
    maxRequests: 45,
  });
  if (!ipRate.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many updates in this group cart. Slow down a second.' },
      { status: 429, headers: { 'Retry-After': String(ipRate.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON request.' }, { status: 400 });
  }

  const parsed = mutateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Invalid group cart request.' },
      { status: 400 }
    );
  }

  const user = await getCurrentUser().catch(() => null);
  const res = await mutateGroupCart({
    code,
    ...parsed.data,
    rawHostToken: request.headers.get('x-group-host-token'),
    rawParticipantToken: request.headers.get('x-group-participant-token'),
    callerUserId: user?.id ?? null,
  });

  if (!res.success) {
    return NextResponse.json(res, { status: 400 });
  }

  const updated = await getGroupCartRoomView({
    code,
    rawHostToken: request.headers.get('x-group-host-token'),
    rawParticipantToken: request.headers.get('x-group-participant-token'),
    callerUserId: user?.id ?? null,
  });

  return NextResponse.json({ success: true, data: updated }, { status: 200 });
}
