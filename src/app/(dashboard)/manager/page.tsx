import type { Metadata } from 'next';
import { requireRole } from '@/lib/auth/guards';
import { ROLES } from '@/lib/permissions/definitions';
import { getManagerDashboardData } from '@/lib/reports/manager-dashboard-service';
import { ManagerDashboardClient } from '@/components/dashboard/manager-dashboard-client';

export const metadata: Metadata = {
  title: 'Branch Manager Dashboard',
  description: 'Branch operational metrics, team shift status, inventory thresholds, and real-time sales ledger.',
};

export default async function ManagerDashboardPage() {
  const user = await requireRole([ROLES.MANAGER, ROLES.OWNER], '/manager');
  const data = await getManagerDashboardData(user.id);

  return (
    <div className="w-full min-w-0 max-w-7xl mx-auto">
      <ManagerDashboardClient data={data} />
    </div>
  );
}
