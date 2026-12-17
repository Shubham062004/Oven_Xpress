'use client';

import { useState, useTransition, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  UtensilsCrossed,
  Layers,
  Wheat,
  ScrollText,
  BarChart3,
  Plus,
  SlidersHorizontal,
  Loader2,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';

import type {
  CategoryItem,
  IngredientItem,
  MenuItemListItem,
  MenuSummaryStats,
} from '@/lib/menu/types';
import {
  getKitchenBranchStock,
  toggleKitchenMenuItemStock,
  type KitchenStockItem,
} from '@/lib/kitchen/actions';
import { useAuth } from '@/providers/auth-provider';
import { hasPermission } from '@/lib/permissions/check';
import { PERMISSIONS } from '@/lib/permissions/definitions';

import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { MenuOverview } from '@/components/menu/menu-overview';
import { MenuItemList } from '@/components/menu/menu-item-list';
import { CategoryList } from '@/components/menu/category-list';
import { IngredientList } from '@/components/menu/ingredient-list';
import { RecipeList } from '@/components/menu/recipe-list';
import { MenuItemDialog } from '@/components/menu/menu-item-dialog';
import { CategoryDialog } from '@/components/menu/category-dialog';
import { IngredientDialog } from '@/components/menu/ingredient-dialog';
import { SchedulesHappyHourTab } from '@/components/menu/schedules-happy-hour-tab';
import { AiCopilotCard } from '@/components/ai/ai-copilot-card';

interface BranchOption {
  id: string;
  name: string;
  code: string;
}

interface MenuManagementClientProps {
  initialCategories: CategoryItem[];
  initialIngredients: IngredientItem[];
  initialItems: MenuItemListItem[];
  initialStats: MenuSummaryStats;
  branches: BranchOption[];
}

export function MenuManagementClient({
  initialCategories,
  initialIngredients,
  initialItems,
  initialStats,
  branches,
}: MenuManagementClientProps) {
  const router = useRouter();
  const user = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [, startTransition] = useTransition();

  // Dialog states for global actions
  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [ingredientDialogOpen, setIngredientDialogOpen] = useState(false);
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [stockBranchId, setStockBranchId] = useState<string>(branches[0]?.id || '');
  const [stockItems, setStockItems] = useState<KitchenStockItem[]>([]);
  const [loadingStock, setLoadingStock] = useState(false);

  // Permission flags
  const canReadCategory = hasPermission(user, PERMISSIONS.MENU_CATEGORY_READ);
  const canCreateCategory = hasPermission(user, PERMISSIONS.MENU_CATEGORY_CREATE);
  const canUpdateCategory = hasPermission(user, PERMISSIONS.MENU_CATEGORY_UPDATE);
  const canDeactivateCategory = hasPermission(user, PERMISSIONS.MENU_CATEGORY_DEACTIVATE);

  const canReadIngredient = hasPermission(user, PERMISSIONS.MENU_INGREDIENT_READ);
  const canCreateIngredient = hasPermission(user, PERMISSIONS.MENU_INGREDIENT_CREATE);
  const canUpdateIngredient = hasPermission(user, PERMISSIONS.MENU_INGREDIENT_UPDATE);
  const canDeactivateIngredient = hasPermission(user, PERMISSIONS.MENU_INGREDIENT_DEACTIVATE);

  const canReadItem = hasPermission(user, PERMISSIONS.MENU_ITEM_READ);
  const canCreateItem = hasPermission(user, PERMISSIONS.MENU_ITEM_CREATE);
  const canUpdateItem = hasPermission(user, PERMISSIONS.MENU_ITEM_UPDATE);
  const canDeactivateItem = hasPermission(user, PERMISSIONS.MENU_ITEM_DEACTIVATE);
  const canToggleBranchStock =
    hasPermission(user, PERMISSIONS.MENU_BRANCH_UPDATE) ||
    hasPermission(user, PERMISSIONS.KITCHEN_START);

  const loadBranchStockItems = useCallback(async (branchIdToLoad: string) => {
    if (!branchIdToLoad) return;
    setLoadingStock(true);
    try {
      const res = await getKitchenBranchStock(branchIdToLoad);
      if (res.success && res.data) {
        setStockItems(res.data);
      } else {
        toast.error(res.error || 'Failed to load branch stock availability');
      }
    } finally {
      setLoadingStock(false);
    }
  }, []);

  const handleOpenQuickStock = async () => {
    const targetBranch = stockBranchId || branches[0]?.id || '';
    if (!targetBranch) {
      toast.info('No active branches available.');
      return;
    }
    setStockBranchId(targetBranch);
    setStockModalOpen(true);
    await loadBranchStockItems(targetBranch);
  };

  const handleToggleQuickStock = async (item: KitchenStockItem) => {
    if (!stockBranchId) return;
    const nextAvailable = !item.isAvailable;
    setStockItems((prev) =>
      prev.map((row) => (row.id === item.id ? { ...row, isAvailable: nextAvailable } : row))
    );
    const res = await toggleKitchenMenuItemStock(stockBranchId, item.id, nextAvailable);
    if (res.success) {
      toast.success(`${item.name} marked ${nextAvailable ? 'Available' : 'Sold Out'}`);
      handleRefresh();
    } else {
      setStockItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, isAvailable: item.isAvailable } : row))
      );
      toast.error(res.error || 'Unable to update item availability');
    }
  };

  const handleRefresh = useCallback(() => {
    startTransition(() => {
      router.refresh();
    });
  }, [router]);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <PageHeader
        title="Menu & Recipes"
      >
        <div className="flex items-center gap-2">
          {canToggleBranchStock && branches.length > 0 && (
            <Button
              variant="outline"
              onClick={handleOpenQuickStock}
              className="gap-1.5 text-xs sm:text-sm"
            >
              <SlidersHorizontal className="h-4 w-4" />
              Branch 86 / Stock
            </Button>
          )}
          {canCreateItem && (
            <Button
              onClick={() => setItemDialogOpen(true)}
              className="gap-1.5 text-xs sm:text-sm"
            >
              <Plus className="h-4 w-4" />
              New Menu Item
            </Button>
          )}
        </div>
      </PageHeader>

      {/* Tabs Interface */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="bg-muted/60 p-1 flex-wrap h-auto gap-1">
          <TabsTrigger value="overview" className="gap-1.5 text-xs sm:text-sm">
            <BarChart3 className="h-4 w-4" />
            Overview
          </TabsTrigger>
          {canReadItem && (
            <TabsTrigger value="items" className="gap-1.5 text-xs sm:text-sm">
              <UtensilsCrossed className="h-4 w-4" />
              Menu Items ({initialItems.length})
            </TabsTrigger>
          )}
          {canReadCategory && (
            <TabsTrigger value="categories" className="gap-1.5 text-xs sm:text-sm">
              <Layers className="h-4 w-4" />
              Categories ({initialCategories.length})
            </TabsTrigger>
          )}
          {canReadIngredient && (
            <TabsTrigger value="ingredients" className="gap-1.5 text-xs sm:text-sm">
              <Wheat className="h-4 w-4" />
              Ingredients ({initialIngredients.length})
            </TabsTrigger>
          )}
          {canReadItem && (
            <TabsTrigger value="recipes" className="gap-1.5 text-xs sm:text-sm">
              <ScrollText className="h-4 w-4" />
              Recipes / BOM
            </TabsTrigger>
          )}
          {canReadItem && (
            <TabsTrigger value="schedules" className="gap-1.5 text-xs sm:text-sm">
              <Clock className="h-4 w-4" />
              Day-Part &amp; Happy Hour
            </TabsTrigger>
          )}
          {(user?.role === 'OWNER' || user?.role === 'MANAGER') && (
            <TabsTrigger value="ai-copilot" className="gap-1.5 text-xs sm:text-sm">
              AI Copilot
            </TabsTrigger>
          )}
        </TabsList>

        {/* Tab 1: Overview */}
        <TabsContent value="overview" className="outline-hidden focus:outline-hidden">
          <MenuOverview
            stats={initialStats}
            categories={initialCategories}
            items={initialItems}
            onSelectTab={setActiveTab}
            onOpenCreateItem={canCreateItem ? () => setItemDialogOpen(true) : undefined}
            onOpenCreateCategory={canCreateCategory ? () => setCategoryDialogOpen(true) : undefined}
            onOpenCreateIngredient={canCreateIngredient ? () => setIngredientDialogOpen(true) : undefined}
            canCreate={canCreateItem || canCreateCategory || canCreateIngredient}
          />
        </TabsContent>

        {/* Tab 2: Menu Items */}
        {canReadItem && (
          <TabsContent value="items" className="outline-hidden focus:outline-hidden">
            <MenuItemList
              items={initialItems}
              categories={initialCategories}
              branches={branches}
              canCreate={canCreateItem}
              canUpdate={canUpdateItem}
              canDeactivate={canDeactivateItem}
              onRefresh={handleRefresh}
            />
          </TabsContent>
        )}

        {/* Tab 3: Categories */}
        {canReadCategory && (
          <TabsContent value="categories" className="outline-hidden focus:outline-hidden">
            <CategoryList
              categories={initialCategories}
              canCreate={canCreateCategory}
              canUpdate={canUpdateCategory}
              canDeactivate={canDeactivateCategory}
              onRefresh={handleRefresh}
            />
          </TabsContent>
        )}

        {/* Tab 4: Ingredients */}
        {canReadIngredient && (
          <TabsContent value="ingredients" className="outline-hidden focus:outline-hidden">
            <IngredientList
              ingredients={initialIngredients}
              canCreate={canCreateIngredient}
              canUpdate={canUpdateIngredient}
              canDeactivate={canDeactivateIngredient}
              onRefresh={handleRefresh}
            />
          </TabsContent>
        )}

        {/* Tab 5: Recipes */}
        {canReadItem && (
          <TabsContent value="recipes" className="outline-hidden focus:outline-hidden">
            <RecipeList items={initialItems} categories={initialCategories} />
          </TabsContent>
        )}

        {/* Tab 6: Day-Part Menus & Happy Hour Rules */}
        {canReadItem && (
          <TabsContent value="schedules" className="outline-hidden focus:outline-hidden">
            <SchedulesHappyHourTab
              branches={branches}
              categories={initialCategories}
              items={initialItems}
              canUpdate={hasPermission(user, PERMISSIONS.MENU_ITEM_UPDATE)}
            />
          </TabsContent>
        )}

        {/* Tab 7: Manager & Owner AI Copilot */}
        {(user?.role === 'OWNER' || user?.role === 'MANAGER') && (
          <TabsContent value="ai-copilot" className="outline-hidden focus:outline-hidden">
            <AiCopilotCard branches={branches} />
          </TabsContent>
        )}
      </Tabs>

      {/* Global Quick Action Dialogs */}
      {canCreateItem && (
        <MenuItemDialog
          open={itemDialogOpen}
          onOpenChange={setItemDialogOpen}
          categories={initialCategories}
          onSuccess={handleRefresh}
        />
      )}

      {canCreateCategory && (
        <CategoryDialog
          open={categoryDialogOpen}
          onOpenChange={setCategoryDialogOpen}
          onSuccess={handleRefresh}
        />
      )}

      {canCreateIngredient && (
        <IngredientDialog
          open={ingredientDialogOpen}
          onOpenChange={setIngredientDialogOpen}
          onSuccess={handleRefresh}
        />
      )}

      {canToggleBranchStock && (
        <Dialog open={stockModalOpen} onOpenChange={setStockModalOpen}>
          <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">
                Quick 86 / Branch Stock Availability
              </DialogTitle>
              <DialogDescription className="text-xs">
                Re-enable auto-86&apos;d dishes after restocking or mark items Sold Out per branch.
              </DialogDescription>
            </DialogHeader>

            {branches.length > 1 && (
              <Select
                value={stockBranchId}
                onValueChange={(val) => {
                  if (val) {
                    setStockBranchId(val);
                    void loadBranchStockItems(val);
                  }
                }}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Select Branch" />
                </SelectTrigger>
                <SelectContent>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {loadingStock ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading branch availability...</span>
              </div>
            ) : (
              <div className="divide-y max-h-[52vh] overflow-y-auto border rounded-xl">
                {stockItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-3 text-xs gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-foreground truncate">{item.name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {item.categoryName}
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={item.isAvailable ? 'outline' : 'destructive'}
                      onClick={() => void handleToggleQuickStock(item)}
                      className="h-7 px-3 text-xs font-bold shrink-0"
                    >
                      {item.isAvailable ? 'In Stock' : 'Sold Out (Re-enable)'}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
