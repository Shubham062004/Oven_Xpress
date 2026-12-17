import type { OrderType, OrderStatus, IngredientUnit } from '@prisma/client';
import type { KitchenItemPrepState } from '@/lib/kitchen/sla-utils';
import type { KitchenItemUnitState } from '@/lib/kitchen/unit-utils';

export interface KitchenCategoryOption {
  id: string;
  name: string;
}

export interface PendingOrderCancellationRequest {
  id: string;
  requestedByName: string;
  staffNote: string;
  createdAt: string;
}

export interface KitchenOrderItem {
  id: string;
  menuItemId: string;
  itemName: string;
  variantName?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  quantity: number;
  notes: string | null;
  preparationTimeMinutes: number;
  hasRecipe: boolean;
  prepState: KitchenItemPrepState;
  prepCheckedAt: string | null;
  prepCheckCount: number;
  unitStates: KitchenItemUnitState[];
  approvedUnitsCount: number;
  allUnitsApproved: boolean;
}

export interface KitchenOrderCardData {
  id: string;
  orderNumber: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  orderType: OrderType;
  status: OrderStatus;
  tableId: string | null;
  tableNumber: string | null;
  customerName: string | null;
  deliveryNotes: string | null;
  notes: string | null;
  createdAt: string;
  scheduledFor: string | null;
  confirmedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  elapsedMinutes: number;
  prepMinutes: number | null;
  targetPrepMinutes: number;
  readyTimeoutMinutes: number;
  inventoryConsumed: boolean;
  hasMissingRecipe: boolean;
  pendingCancellationRequest?: PendingOrderCancellationRequest | null;
  items: KitchenOrderItem[];
}

export interface KitchenStats {
  newOrdersCount: number;
  upcomingOrdersCount: number;
  preparingOrdersCount: number;
  readyOrdersCount: number;
  totalActiveCount: number;
}

export interface KitchenBoardData {
  stats: KitchenStats;
  newOrders: KitchenOrderCardData[];
  upcomingOrders: KitchenOrderCardData[];
  preparingOrders: KitchenOrderCardData[];
  readyOrders: KitchenOrderCardData[];
  lastSyncedAt: string;
}

export interface InsufficientStockDetail {
  ingredientId: string;
  ingredientName: string;
  requiredQuantity: number;
  availableQuantity: number;
  unit: IngredientUnit;
}

export interface KitchenStartOrderResult {
  orderId: string;
  status: OrderStatus;
  inventoryConsumed: boolean;
  ingredientsDeducted: number;
  warnings?: string[];
  shortages?: InsufficientStockDetail[];
}
