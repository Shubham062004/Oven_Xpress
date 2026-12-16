import { OrderStatus } from '@prisma/client';
import type { OrderListItem } from '@/lib/orders/types';

export function isStaffRole(role?: string | null): boolean {
  return (role || '').toUpperCase() === 'STAFF';
}

export interface OrderListQueryInput {
  role?: string | null;
  todayIST: string;
  requestedStartDate?: string;
  requestedEndDate?: string;
  requestedStatus?: string;
}

export interface ResolvedOrderListQuery {
  startDate?: string;
  endDate?: string;
  status?: string;
  allowCustomerPhoneSearch: boolean;
}

/**
 * Enforces Staff order list visibility:
 * Staff can only view TODAY's (IST) COMPLETED orders and cannot search by customer phone.
 */
export function resolveOrderListQueryForRole(
  input: OrderListQueryInput
): ResolvedOrderListQuery {
  if (isStaffRole(input.role)) {
    return {
      startDate: input.todayIST,
      endDate: input.todayIST,
      status: OrderStatus.COMPLETED,
      allowCustomerPhoneSearch: false,
    };
  }

  return {
    startDate: input.requestedStartDate,
    endDate: input.requestedEndDate,
    status: input.requestedStatus,
    allowCustomerPhoneSearch: true,
  };
}

/**
 * Redacts customer PII, notes, and pricing totals from OrderListItem payloads for Staff.
 */
export function redactOrderForStaff(item: OrderListItem): OrderListItem {
  return {
    ...item,
    customerId: null,
    customerName: null,
    customerPhone: null,
    subtotal: 0,
    discountAmount: 0,
    taxAmount: 0,
    deliveryCharge: 0,
    totalAmount: 0,
    notes: null,
  };
}
