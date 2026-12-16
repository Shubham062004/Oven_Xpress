import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/guards';
import { ROLES, isOperationalRole } from '@/lib/permissions/definitions';
import { getBugReportDetails } from '@/lib/bug-reports/service';
import { ensureBugReportPersonalCategorySchema } from '@/lib/bug-reports/schema-ensure';
import { OwnerBugReportDetailClient } from '@/components/dashboard/owner-bug-report-detail-client';

export const metadata: Metadata = {
  title: 'Report Details',
  description: 'Read report message, Owner replies, and manage report status.',
};

interface BugReportDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function BugReportDetailPage({
  params,
}: BugReportDetailPageProps) {
  await ensureBugReportPersonalCategorySchema();
  const user = await getCurrentUser();
  if (!user) {
    redirect('/staff/login');
  }
  if (!isOperationalRole(user.role)) {
    redirect('/unauthorized');
  }

  const { id } = await params;
  const isOwner = user.role === ROLES.OWNER;
  const rolePrefix = user.role.toLowerCase();
  const report = await getBugReportDetails(id, user);

  if (!report) {
    notFound();
  }

  return (
    <div className="w-full min-w-0 max-w-5xl mx-auto py-4">
      <OwnerBugReportDetailClient
        report={report}
        isOwner={isOwner}
        currentUserId={user.id}
        rolePrefix={rolePrefix}
      />
    </div>
  );
}
