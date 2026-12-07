import { OrderStatus } from '@prisma/client';

/**
 * Centralized order lifecycle transition table.
 */
export const VALID_ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  [OrderStatus.CONFIRMED]: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  [OrderStatus.PREPARING]: [OrderStatus.READY, OrderStatus.CANCELLED],
  [OrderStatus.READY]: [OrderStatus.COMPLETED, OrderStatus.CANCELLED],
  [OrderStatus.COMPLETED]: [OrderStatus.REFUNDED],
  [OrderStatus.CANCELLED]: [],
  [OrderStatus.REFUNDED]: [],
};

export function isValidOrderStatusTransition(
  current: OrderStatus,
  next: OrderStatus
): boolean {
  if (current === next) return true;
  const allowed = VALID_ORDER_STATUS_TRANSITIONS[current];
  return Boolean(allowed && allowed.includes(next));
}

export function canCustomerCancelOrderStatus(status: OrderStatus | string): boolean {
  return status === OrderStatus.PENDING || status === OrderStatus.CONFIRMED;
}
