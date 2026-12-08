import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions/check';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { saveMenuImageBuffer } from '@/lib/storage/menu-images';

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (
      !hasPermission(user, PERMISSIONS.MENU_ITEM_CREATE) &&
      !hasPermission(user, PERMISSIONS.MENU_ITEM_UPDATE)
    ) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Requires menu editing permission' },
        { status: 403 }
      );
    }

    const rate = await checkRateLimit(`upload:menu:${user.id}`, {
      windowMs: 5 * 60 * 1000,
      maxRequests: 20,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: 'Upload rate limit exceeded. Please wait briefly.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } }
      );
    }

    const formData = await request.formData();
    const file = formData.get('file');
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: 'Please select a valid image file.' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await saveMenuImageBuffer(buffer, file.type, file.name);

    return NextResponse.json({
      success: true,
      url: result.url,
      filename: result.filename,
    });
  } catch (error) {
    console.error('Menu image upload failed:', error);
    const msg = error instanceof Error ? error.message : 'Menu image upload failed';
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}
