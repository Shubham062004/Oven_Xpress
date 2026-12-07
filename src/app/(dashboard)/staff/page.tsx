import type { Metadata } from 'next';
import { requireRole } from '@/lib/auth/guards';
import { ROLES } from '@/lib/permissions/definitions';
import { getStaffDashboardData } from '@/lib/reports/staff-dashboard-service';
import { StaffDashboardClient } from '@/components/dashboard/staff-dashboard-client';

export const metadata: Metadata = {
  title: 'Staff Terminal Dashboard',
  description: 'Branch staff operations: shift clock status, fast POS order entry, and kitchen queues.',
};

export default async function StaffDashboardPage() {
  const user = await requireRole([ROLES.STAFF, ROLES.MANAGER, ROLES.OWNER], '/staff');
  const data = await getStaffDashboardData(user.id);

  return (
    <div className="w-full min-w-0 max-w-7xl mx-auto">
      <StaffDashboardClient data={data} />
    </div>
  );
}
