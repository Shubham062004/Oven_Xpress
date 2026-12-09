import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { requirePermission } from '@/lib/auth/guards';
import { PERMISSIONS, ROLES } from '@/lib/permissions/definitions';
import { getUserFullDetailAction } from '@/lib/users/actions';
import { UserDetailClient } from '@/components/users/user-detail-client';

export const metadata: Metadata = {
  title: 'User Inspector & Activity Details',
  description:
    'Inspect detailed user profile, wishlist, order history, coupons, branch work assignment, sessions, and activity logs.',
};

interface UserDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function UserDetailPage({ params }: UserDetailPageProps) {
  const actor = await requirePermission(PERMISSIONS.USERS_READ);
  const { id } = await params;

  const res = await getUserFullDetailAction(id);
  const backHref = actor.role === ROLES.OWNER ? '/owner/users' : '/users';

  if (res.restricted) {
    return (
      <div className="max-w-3xl mx-auto py-12 space-y-4">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Back to System Users
        </Link>
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 flex items-start gap-3">
          <ShieldAlert className="size-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h1 className="text-base font-bold text-foreground">Owner Account Protected</h1>
            <p className="text-xs text-muted-foreground">
              Detailed inspection is disabled for Owner accounts. Only Customers, Staff, and Branch Managers can be inspected here.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!res.success || !res.data) {
    notFound();
  }

  return (
    <UserDetailClient
      detail={res.data}
      actorRole={actor.role}
      actorUserId={actor.id}
      backHref={backHref}
    />
  );
}
