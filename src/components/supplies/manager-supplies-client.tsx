'use client';

import { useState } from 'react';
import { Package, ShoppingBag, ClipboardList } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { InventoryDashboardClient } from '@/components/inventory/inventory-dashboard-client';
import { PurchaseListClient } from '@/components/purchases/purchase-list-client';
import { ManagerBranchRequestsClient } from '@/components/requests/manager-branch-requests-client';
import type { InventoryDashboardData } from '@/lib/inventory/types';
import type { PurchaseOrderListItem, PurchaseStats } from '@/lib/purchases/types';
import type { BranchRequestItem } from '@/lib/requests/actions';

export type ManagerSuppliesTab = 'inventory' | 'purchases' | 'requests';

interface ManagerSuppliesClientProps {
  initialTab: ManagerSuppliesTab;
  inventoryData: InventoryDashboardData;
  purchases: PurchaseOrderListItem[];
  purchaseStats: PurchaseStats;
  branches: Array<{ id: string; name: string; code: string }>;
  suppliers: Array<{ id: string; name: string }>;
  userBranchId: string | null;
  branchRequests: BranchRequestItem[];
}

export function ManagerSuppliesClient({
  initialTab,
  inventoryData,
  purchases,
  purchaseStats,
  branches,
  suppliers,
  userBranchId,
  branchRequests,
}: ManagerSuppliesClientProps) {
  const [activeTab, setActiveTab] = useState<ManagerSuppliesTab>(initialTab);

  const handleTabChange = (next: string) => {
    const tab: ManagerSuppliesTab =
      next === 'purchases' || next === 'requests' ? next : 'inventory';
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState({}, '', url.toString());
    }
  };

  return (
    <div className="space-y-4">
      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
        <TabsList>
          <TabsTrigger value="inventory" className="gap-1.5">
            <Package className="size-3.5" />
            Inventory
          </TabsTrigger>
          <TabsTrigger value="purchases" className="gap-1.5">
            <ShoppingBag className="size-3.5" />
            Purchases
          </TabsTrigger>
          <TabsTrigger value="requests" className="gap-1.5">
            <ClipboardList className="size-3.5" />
            Requests
          </TabsTrigger>
        </TabsList>

        <TabsContent value="inventory" className="mt-0">
          <InventoryDashboardClient initialData={inventoryData} />
        </TabsContent>

        <TabsContent value="purchases" className="mt-0">
          <PurchaseListClient
            initialPurchases={purchases}
            initialStats={purchaseStats}
            branches={branches}
            suppliers={suppliers}
            isManager
            userBranchId={userBranchId}
          />
        </TabsContent>

        <TabsContent value="requests" className="mt-0">
          <ManagerBranchRequestsClient initialRequests={branchRequests} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
