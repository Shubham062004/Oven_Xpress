/**
 * Pure Kitchen Display scheduling helper.
 * Scheduled orders remain in "Upcoming" until (scheduledFor - estimatedPrepMinutes - 5 min)
 * before promoting to "New Orders".
 */

export const SCHEDULE_PROMOTE_BUFFER_MINUTES = 5;

export function getScheduledPromoteAt(
  scheduledFor: Date | string | null | undefined,
  estimatedPrepMinutes: number = 15
): Date | null {
  if (!scheduledFor) return null;
  const scheduledDate = scheduledFor instanceof Date ? scheduledFor : new Date(scheduledFor);
  if (Number.isNaN(scheduledDate.getTime())) return null;

  const prep = Math.max(0, Math.round(Number(estimatedPrepMinutes) || 0));
  const leadMs = (prep + SCHEDULE_PROMOTE_BUFFER_MINUTES) * 60_000;
  return new Date(scheduledDate.getTime() - leadMs);
}

export function isScheduledOrderReadyForKitchen(
  scheduledFor: Date | string | null | undefined,
  estimatedPrepMinutes: number = 15,
  now: Date = new Date()
): boolean {
  const promoteAt = getScheduledPromoteAt(scheduledFor, estimatedPrepMinutes);
  if (!promoteAt) return true;
  return now.getTime() >= promoteAt.getTime();
}
