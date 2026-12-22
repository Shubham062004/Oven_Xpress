import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth/guards';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { getInventoryDashboardData } from '@/lib/inventory/actions';
import { getPurchases, getPurchaseStats } from '@/lib/purchases/actions';
import { getBranches } from '@/lib/branches/actions';
import { getSuppliers } from '@/lib/suppliers/actions';
import { getBranchRequests } from '@/lib/requests/actions';
import { prisma } from '@/lib/db/prisma';
import {
  ManagerSuppliesClient,
  type ManagerSuppliesTab,
} from '@/components/supplies/manager-supplies-client';

export const metadata: Metadata = {
  title: 'Supplies & Requests',
  description: 'Manage branch inventory, purchase orders, and branch requests in one place.',
};

interface SuppliesPageProps {
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

export default async function SuppliesPage({ searchParams }: SuppliesPageProps) {
  const user = await requirePermission(PERMISSIONS.INVENTORY_READ);

  if (user.role === 'OWNER') {
    redirect('/owner/inventory');
  }

  const sp = await searchParams;
  const tabParam = sp.tab;
  const initialTab: ManagerSuppliesTab =
    tabParam === 'purchases' || tabParam === 'requests' ? tabParam : 'inventory';

  const employee = await prisma.employee.findUnique({
    where: { userId: user.id },
    select: { branchId: true },
  });
  const userBranchId = employee?.branchId ?? null;

  const [inventoryRes, purchasesRes, purchaseStatsRes, branchesRes, suppliersRes, requestsRes] =
    await Promise.all([
      getInventoryDashboardData(),
      getPurchases(),
      getPurchaseStats(),
      getBranches({ status: 'ACTIVE' }),
      getSuppliers({ status: 'ACTIVE' }),
      getBranchRequests(),
    ]);

  const inventoryData =
    inventoryRes.success && inventoryRes.data
      ? inventoryRes.data
      : {
          stats: {
            totalTrackedItems: 0,
            lowStockItems: 0,
            outOfStockItems: 0,
            todayReceiptsCount: 0,
            todayWastageCount: 0,
            activeBranchesCount: 0,
          },
          items: [],
          recentTransactions: [],
          branches: [],
          ingredients: [],
          pagination: {
            page: 1,
            limit: 50,
            total: 0,
            totalPages: 1,
          },
        };

  const purchases =
    purchasesRes.success && purchasesRes.data ? purchasesRes.data : [];
  const purchaseStats =
    purchaseStatsRes.success && purchaseStatsRes.data
      ? purchaseStatsRes.data
      : {
          totalOrders: 0,
          draftOrders: 0,
          orderedOrders: 0,
          partiallyReceivedOrders: 0,
          receivedOrders: 0,
          cancelledOrders: 0,
          totalSpend: 0,
        };

  const branches =
    branchesRes.success && branchesRes.data
      ? branchesRes.data.map((b) => ({ id: b.id, name: b.name, code: b.code }))
      : [];
  const suppliers =
    suppliersRes.success && suppliersRes.data
      ? suppliersRes.data.map((s) => ({ id: s.id, name: s.name }))
      : [];
  const branchRequests =
    requestsRes.success && requestsRes.data ? requestsRes.data : [];

  return (
    <ManagerSuppliesClient
      initialTab={initialTab}
      inventoryData={inventoryData}
      purchases={purchases}
      purchaseStats={purchaseStats}
      branches={branches}
      suppliers={suppliers}
      userBranchId={userBranchId}
      branchRequests={branchRequests}
    />
  );
}
