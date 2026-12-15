export type SlaUrgency = 'ok' | 'low' | 'overdue';
export type KitchenItemPrepState = 'PENDING' | 'READY' | 'NOT_READY';

export const DEFAULT_ORDER_PREP_MINUTES = 15;
export const PICKUP_READY_TIMEOUT_MINUTES = 10;
export const DELIVERY_READY_TIMEOUT_MINUTES = 10;
export const DINE_IN_READY_TIMEOUT_MINUTES = 5;

export interface KitchenStageSlaResult {
  elapsedSeconds: number;
  timeoutSeconds: number;
  remainingSeconds: number;
  overdueSeconds: number;
  progressPercent: number;
  urgency: SlaUrgency;
  formattedCountdown: string;
  formattedElapsed: string;
}

export interface ItemCheckpointEvaluation {
  itemTargetSeconds: number;
  orderMaxSeconds: number;
  elapsedSeconds: number;
  remainingToItemSeconds: number;
  remainingToOrderMaxSeconds: number;
  isDueOrPast: boolean;
  showPrompt: boolean;
  canPressRedDelay: boolean;
  isRedDelayExpired: boolean;
  isSnoozedNotReady: boolean;
  reAlertInSeconds: number;
  shouldTriggerAlertChime: boolean;
  urgency: SlaUrgency;
}

/**
 * Order preparation time equals the MAXIMUM preparationTimeMinutes
 * among all dishes in the order (e.g. Pizza 15m + Burger 10m + Coke 1m => 15m).
 */
export function calculateOrderMaxPrepMinutes(
  items: readonly { preparationTimeMinutes?: number | null }[]
): number {
  let maxMins = 0;
  for (const item of items) {
    const mins = Number(item.preparationTimeMinutes ?? 0);
    if (Number.isFinite(mins) && mins > maxMins) {
      maxMins = Math.round(mins);
    }
  }
  return maxMins > 0 ? maxMins : DEFAULT_ORDER_PREP_MINUTES;
}

/**
 * Expected kitchen acceptance timeout before clicking "Start Preparing".
 */
export function getNewOrderTimeoutMinutes(targetPrepMinutes: number): number {
  if (targetPrepMinutes <= 8) return 2;
  if (targetPrepMinutes <= 18) return 3;
  return 5;
}

/**
 * Expected service / pickup completion timeout once an order enters READY.
 * Matches operational SLA: Pickup orders must be completed within 10 minutes.
 */
export function getReadyStageTimeoutMinutes(orderType: string): number {
  switch (orderType) {
    case 'TAKEAWAY':
      return PICKUP_READY_TIMEOUT_MINUTES;
    case 'DINE_IN':
      return DINE_IN_READY_TIMEOUT_MINUTES;
    case 'DELIVERY':
      return DELIVERY_READY_TIMEOUT_MINUTES;
    default:
      return PICKUP_READY_TIMEOUT_MINUTES;
  }
}

/**
 * Computes the effective timestamp from which a NEW ORDER starts aging:
 * for ASAP orders this is confirmedAt/createdAt; for scheduled orders it is the
 * promotion window open time (scheduledFor - (targetPrepMinutes + 5)m) so promoted
 * tickets do not immediately look overdue.
 */
export function getEffectiveNewOrderStartIso(order: {
  createdAt: string;
  confirmedAt?: string | null;
  scheduledFor?: string | null;
  targetPrepMinutes: number;
}): string {
  const baseMs = new Date(order.confirmedAt || order.createdAt).getTime();
  if (!order.scheduledFor) {
    return new Date(baseMs).toISOString();
  }
  const scheduledMs = new Date(order.scheduledFor).getTime();
  if (!Number.isFinite(scheduledMs)) {
    return new Date(baseMs).toISOString();
  }
  const leadMinutes = Math.max(1, order.targetPrepMinutes) + 5;
  const promotedAtMs = scheduledMs - leadMinutes * 60 * 1000;
  return new Date(Math.max(baseMs, promotedAtMs)).toISOString();
}

export function formatDurationMinSec(totalSeconds: number): string {
  const abs = Math.max(0, Math.floor(Math.abs(totalSeconds)));
  const minutes = Math.floor(abs / 60);
  const seconds = abs % 60;
  if (minutes < 60) {
    return `${minutes}m ${seconds}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remMins = minutes % 60;
  return `${hours}h ${remMins}m`;
}

/**
 * Evaluates countdown/timeout urgency for any KDS stage:
 * - Green ('ok'): plenty of time remaining (>25% left)
 * - Yellow ('low'): remaining time is low (final 25%, >= 15s)
 * - Red ('overdue'): stayed longer than expected timeout
 */
export function evaluateStageSla(params: {
  startIso: string;
  timeoutMinutes: number;
  nowMs?: number;
}): KitchenStageSlaResult {
  const nowMs = params.nowMs ?? Date.now();
  const startMs = new Date(params.startIso).getTime();
  const safeStartMs = Number.isFinite(startMs) ? startMs : nowMs;
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - safeStartMs) / 1000));
  const timeoutSeconds = Math.max(60, Math.round(params.timeoutMinutes * 60));
  const remainingSeconds = timeoutSeconds - elapsedSeconds;
  const overdueSeconds = Math.max(0, elapsedSeconds - timeoutSeconds);
  const progressPercent = Math.min(100, Math.round((elapsedSeconds / timeoutSeconds) * 100));

  const lowThresholdSeconds = Math.min(
    300,
    Math.max(15, Math.round(timeoutSeconds * 0.25))
  );

  let urgency: SlaUrgency = 'ok';
  if (remainingSeconds <= 0) {
    urgency = 'overdue';
  } else if (remainingSeconds <= lowThresholdSeconds) {
    urgency = 'low';
  }

  const formattedElapsed = formatDurationMinSec(elapsedSeconds);
  const formattedCountdown =
    remainingSeconds > 0
      ? `${formatDurationMinSec(remainingSeconds)} left`
      : `+${formatDurationMinSec(overdueSeconds)} overdue`;

  return {
    elapsedSeconds,
    timeoutSeconds,
    remainingSeconds,
    overdueSeconds,
    progressPercent,
    urgency,
    formattedCountdown,
    formattedElapsed,
  };
}

/**
 * Evaluates per-dish preparation checkpoints inside a PREPARING order.
 *
 * Example: Pizza 15m, Burger 10m, Coke 1m => Order max = 15m.
 * - At 10m elapsed, Burger hits its prep time and prompts Chef with:
 *   Green button ("Ready") and Red button ("Not Ready — stay within 15m max").
 * - If Red is clicked, it snoozes briefly for up to half the remaining margin before
 *   15m (never extending past orderMaxPrepMinutes), then re-alerts or locks Red at 15m.
 */
export function evaluateItemPrepCheckpoint(params: {
  itemPrepMinutes: number;
  orderMaxPrepMinutes: number;
  orderStartIso: string;
  prepState?: KitchenItemPrepState;
  prepCheckedAt?: string | null;
  nowMs?: number;
}): ItemCheckpointEvaluation {
  const nowMs = params.nowMs ?? Date.now();
  const startMs = new Date(params.orderStartIso).getTime();
  const safeStartMs = Number.isFinite(startMs) ? startMs : nowMs;

  const elapsedSeconds = Math.max(0, Math.floor((nowMs - safeStartMs) / 1000));
  const safeItemMins = Math.max(1, Math.round(params.itemPrepMinutes || 1));
  const safeOrderMaxMins = Math.max(safeItemMins, Math.round(params.orderMaxPrepMinutes || 15));

  const itemTargetSeconds = safeItemMins * 60;
  const orderMaxSeconds = safeOrderMaxMins * 60;
  const remainingToItemSeconds = itemTargetSeconds - elapsedSeconds;
  const remainingToOrderMaxSeconds = orderMaxSeconds - elapsedSeconds;

  const state: KitchenItemPrepState = params.prepState ?? 'PENDING';
  const isDueOrPast = elapsedSeconds >= itemTargetSeconds;

  if (state === 'READY') {
    return {
      itemTargetSeconds,
      orderMaxSeconds,
      elapsedSeconds,
      remainingToItemSeconds,
      remainingToOrderMaxSeconds,
      isDueOrPast,
      showPrompt: false,
      canPressRedDelay: false,
      isRedDelayExpired: false,
      isSnoozedNotReady: false,
      reAlertInSeconds: 0,
      shouldTriggerAlertChime: false,
      urgency: 'ok',
    };
  }

  const isRedDelayExpired = remainingToOrderMaxSeconds <= 0;
  const canPressRedDelay = remainingToOrderMaxSeconds > 0;

  // Before dish target time is reached
  if (!isDueOrPast) {
    const itemLowThreshold = Math.min(180, Math.max(15, Math.round(itemTargetSeconds * 0.25)));
    return {
      itemTargetSeconds,
      orderMaxSeconds,
      elapsedSeconds,
      remainingToItemSeconds,
      remainingToOrderMaxSeconds,
      isDueOrPast: false,
      showPrompt: false,
      canPressRedDelay: false,
      isRedDelayExpired: false,
      isSnoozedNotReady: false,
      reAlertInSeconds: 0,
      shouldTriggerAlertChime: false,
      urgency: remainingToItemSeconds <= itemLowThreshold ? 'low' : 'ok',
    };
  }

  // Dish has reached its prep time and chef previously pressed Red ("NOT_READY")
  if (state === 'NOT_READY' && !isRedDelayExpired && params.prepCheckedAt) {
    const checkedMs = new Date(params.prepCheckedAt).getTime();
    if (Number.isFinite(checkedMs)) {
      const remainingAtCheckSec = Math.max(
        0,
        Math.floor((safeStartMs + orderMaxSeconds * 1000 - checkedMs) / 1000)
      );
      // Re-alert halfway through the remaining slack (30s..120s), and always re-alert in final 45s
      const snoozeSec = Math.min(120, Math.max(30, Math.floor(remainingAtCheckSec / 2)));
      const reAlertAtMs = Math.min(
        checkedMs + snoozeSec * 1000,
        safeStartMs + Math.max(0, orderMaxSeconds - 45) * 1000
      );
      const secondsUntilReAlert = Math.max(0, Math.ceil((reAlertAtMs - nowMs) / 1000));

      if (secondsUntilReAlert > 0) {
        return {
          itemTargetSeconds,
          orderMaxSeconds,
          elapsedSeconds,
          remainingToItemSeconds,
          remainingToOrderMaxSeconds,
          isDueOrPast: true,
          // Keep Green "Ready" approval card visible while snoozed, muted chime until re-alert
          showPrompt: true,
          canPressRedDelay,
          isRedDelayExpired: false,
          isSnoozedNotReady: true,
          reAlertInSeconds: secondsUntilReAlert,
          shouldTriggerAlertChime: false,
          urgency: 'low',
        };
      }
    }
  }

  return {
    itemTargetSeconds,
    orderMaxSeconds,
    elapsedSeconds,
    remainingToItemSeconds,
    remainingToOrderMaxSeconds,
    isDueOrPast: true,
    showPrompt: true,
    canPressRedDelay,
    isRedDelayExpired,
    isSnoozedNotReady: false,
    reAlertInSeconds: 0,
    shouldTriggerAlertChime: true,
    urgency: isRedDelayExpired ? 'overdue' : 'low',
  };
}
