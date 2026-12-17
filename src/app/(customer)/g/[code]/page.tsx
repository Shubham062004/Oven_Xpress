import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getCurrentUser } from '@/lib/auth/guards';
import {
  getGroupCartRoomView,
  isGroupCartFeatureEnabled,
} from '@/lib/group-cart/group-cart-service';
import { getPublicBranchMenu } from '@/lib/customer/menu-service';
import { GroupCartRoomClient } from '@/components/customer/group-cart-room-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Group Cart',
  description: 'Collaborate with friends in your hostel or campus club before single-payer checkout.',
};

export default async function GroupCartPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const enabled = await isGroupCartFeatureEnabled();

  if (!enabled) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-xl font-black text-foreground">Group Cart Links Disabled</h1>
        <p className="text-xs text-muted-foreground">
          Group cart sharing is currently turned off in Oven Xpress settings.
        </p>
        <Link
          href="/"
          className="inline-flex px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs"
        >
          Browse Menu
        </Link>
      </div>
    );
  }

  const user = await getCurrentUser().catch(() => null);
  const room = await getGroupCartRoomView({
    code,
    callerUserId: user?.id ?? null,
  });

  if (!room) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-xl font-black text-foreground">Group Cart Not Found</h1>
        <p className="text-xs text-muted-foreground">
          This shared cart link does not exist or has already been removed.
        </p>
        <Link
          href="/"
          className="inline-flex px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs"
        >
          Return Home
        </Link>
      </div>
    );
  }

  const menuData = await getPublicBranchMenu(room.branchSlug);

  return <GroupCartRoomClient initialRoom={room} menuData={menuData} />;
}
