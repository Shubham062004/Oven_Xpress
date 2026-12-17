import type { KitchenBoardData, KitchenOrderCardData } from './types';

export const KDS_BASE_POLL_SECONDS = 5;
export const KDS_MAX_BACKOFF_SECONDS = 30;
export const KDS_SNAPSHOT_STORAGE_KEY = 'ox_kds_last_known_board_v1';

/**
 * Exponential backoff delay for KDS polling failures:
 *   0 failures -> 5s (normal live cadence)
 *   1 failure  -> 10s
 *   2 failures -> 20s
 *   >=3 failures -> 30s (capped)
 */
export function getKdsBackoffSeconds(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return KDS_BASE_POLL_SECONDS;
  const delay = KDS_BASE_POLL_SECONDS * Math.pow(2, consecutiveFailures);
  return Math.min(KDS_MAX_BACKOFF_SECONDS, delay);
}

/**
 * Collects unique active order IDs currently present on the KDS board.
 */
export function collectActiveOrderIds(data: KitchenBoardData | null | undefined): Set<string> {
  const ids = new Set<string>();
  if (!data) return ids;
  for (const order of data.newOrders) ids.add(order.id);
  for (const order of data.upcomingOrders) ids.add(order.id);
  for (const order of data.preparingOrders) ids.add(order.id);
  for (const order of data.readyOrders) ids.add(order.id);
  return ids;
}

/**
 * Detects any orders synced after an offline reconnect that were not present
 * when connection dropped (so the station can play a missed-order chime).
 */
export function detectMissedOrdersOnReconnect(
  knownOrderIds: Set<string>,
  nextData: KitchenBoardData
): KitchenOrderCardData[] {
  const candidates = [
    ...nextData.newOrders,
    ...nextData.preparingOrders,
    ...nextData.readyOrders,
  ];
  return candidates.filter((order) => !knownOrderIds.has(order.id));
}

/**
 * Returns all currently open/active orders (NEW, PREPARING, READY) sorted oldest-first
 * for sequential 80mm thermal paper KOT batch fallback printing.
 */
export function getAllOpenOrdersForKot(data: KitchenBoardData): KitchenOrderCardData[] {
  return [...data.newOrders, ...data.preparingOrders, ...data.readyOrders].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}
