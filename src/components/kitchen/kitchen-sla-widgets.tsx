'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Timer,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  evaluateItemPrepCheckpoint,
  formatDurationMinSec,
  type KitchenStageSlaResult,
  type SlaUrgency,
} from '@/lib/kitchen/sla-utils';
import type { KitchenOrderItem } from '@/lib/kitchen/types';

export function getSlaCardBorderClass(urgency: SlaUrgency, defaultClass: string): string {
  switch (urgency) {
    case 'overdue':
      return 'border-l-red-500 ring-1 ring-red-500/35 bg-red-500/[0.03]';
    case 'low':
      return 'border-l-amber-400 ring-1 ring-amber-400/25';
    case 'ok':
    default:
      return defaultClass;
  }
}

export function getSlaBadgeClass(urgency: SlaUrgency): string {
  switch (urgency) {
    case 'overdue':
      return 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/40';
    case 'low':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40';
    case 'ok':
    default:
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';
  }
}

export function getSlaBarFillClass(urgency: SlaUrgency): string {
  switch (urgency) {
    case 'overdue':
      return 'bg-red-500';
    case 'low':
      return 'bg-amber-400';
    case 'ok':
    default:
      return 'bg-emerald-500';
  }
}

export function KitchenSlaHeaderBadge({
  sla,
  label,
}: {
  sla: KitchenStageSlaResult;
  label: string;
}) {
  return (
    <div className="space-y-1.5 w-full">
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
        <span
          className={`inline-flex items-center gap-1 font-bold px-2 py-0.5 rounded border ${getSlaBadgeClass(
            sla.urgency
          )}`}
        >
          <Clock className="h-3 w-3 shrink-0" />
          <span>{label}</span>
          <span className="opacity-70">•</span>
          <span>{sla.formattedCountdown}</span>
        </span>
        <span className="text-[10px] font-semibold text-muted-foreground">
          Elapsed {sla.formattedElapsed}
        </span>
      </div>

      {/* Visual SLA progress bar */}
      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <div
          className={`h-full transition-all duration-500 ${getSlaBarFillClass(sla.urgency)}`}
          style={{ width: `${sla.progressPercent}%` }}
        />
      </div>
    </div>
  );
}

export function KitchenDishCheckpointRow({
  item,
  orderId,
  orderMaxPrepMinutes,
  orderStartIso,
  nowMs,
  busyItemKey,
  onConfirmReady,
  onDeferNotReady,
}: {
  item: KitchenOrderItem;
  orderId: string;
  orderMaxPrepMinutes: number;
  orderStartIso: string;
  nowMs: number;
  busyItemKey: string | null;
  onConfirmReady: (orderId: string, orderItemId: string) => void;
  onDeferNotReady: (orderId: string, orderItemId: string) => void;
}) {
  const itemPrep = item.preparationTimeMinutes > 0 ? item.preparationTimeMinutes : 1;
  const evaluation = evaluateItemPrepCheckpoint({
    itemPrepMinutes: itemPrep,
    orderMaxPrepMinutes,
    orderStartIso,
    prepState: item.prepState,
    prepCheckedAt: item.prepCheckedAt,
    nowMs,
  });

  const isBusy = busyItemKey === `${orderId}:${item.id}`;
  const isReady = item.prepState === 'READY';

  return (
    <div className="space-y-1.5 pb-1.5 border-b border-border/50 last:border-b-0 last:pb-0">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold text-sm text-foreground flex items-center gap-1.5 flex-wrap">
            <span>
              <span className="text-orange-600 dark:text-orange-400 mr-1.5">
                {item.quantity}x
              </span>
              {item.itemName}
            </span>
            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
              {itemPrep}m
            </span>
            {isReady && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                <CheckCircle2 className="h-2.5 w-2.5" />
                Ready
              </span>
            )}
            {evaluation.isSnoozedNotReady && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                <Timer className="h-2.5 w-2.5" />
                Re-check in {formatDurationMinSec(evaluation.reAlertInSeconds)}
              </span>
            )}
          </div>
          {item.notes && (
            <div className="text-xs font-medium text-amber-600 dark:text-amber-400 pl-4 mt-0.5">
              Note: {item.notes}
            </div>
          )}
        </div>

        {/* Always let staff quick-mark a finished dish ready if not yet marked */}
        {!isReady && !evaluation.showPrompt && (
          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => {
              e.stopPropagation();
              onConfirmReady(orderId, item.id);
            }}
            title="Mark dish ready early"
            className="text-[10px] font-bold px-2 py-0.5 rounded border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors shrink-0 disabled:opacity-50"
          >
            {isBusy ? '...' : '✓ Ready'}
          </button>
        )}
      </div>

      {/* Dish Prep Time Reached Alert — Green Ready / Red Not Ready (strictly capped at orderMaxPrepMinutes) */}
      {evaluation.showPrompt && (
        <div
          className={`rounded-lg p-2.5 border text-xs space-y-2 ${
            evaluation.isRedDelayExpired
              ? 'bg-red-500/15 border-red-500/40 text-red-900 dark:text-red-200'
              : 'bg-amber-500/15 border-amber-500/40 text-amber-950 dark:text-amber-100'
          }`}
        >
          <div className="flex items-start justify-between gap-2 font-semibold">
            <span className="flex items-start gap-1.5 leading-snug">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                {item.itemName} ({itemPrep}m prep time reached) — Ready?
              </span>
            </span>
            <span className="text-[10px] font-mono shrink-0 opacity-85">
              {evaluation.isRedDelayExpired
                ? `Max ${orderMaxPrepMinutes}m hit`
                : `${formatDurationMinSec(evaluation.remainingToOrderMaxSeconds)} to ${orderMaxPrepMinutes}m max`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={isBusy}
              onClick={(e) => {
                e.stopPropagation();
                onConfirmReady(orderId, item.id);
              }}
              className="flex-1 h-7 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white border-0 gap-1"
            >
              {isBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3 w-3" />
              )}
              Ready ✓
            </Button>

            <Button
              type="button"
              size="sm"
              disabled={isBusy || !evaluation.canPressRedDelay || evaluation.isSnoozedNotReady}
              onClick={(e) => {
                e.stopPropagation();
                onDeferNotReady(orderId, item.id);
              }}
              title={
                evaluation.isSnoozedNotReady
                  ? `Already marked not ready — re-alert in ${formatDurationMinSec(evaluation.reAlertInSeconds)}`
                  : evaluation.canPressRedDelay
                  ? `Mark not ready yet (only allowed until ${orderMaxPrepMinutes}m order max)`
                  : `Order max prep time (${orderMaxPrepMinutes}m) reached — cannot delay further`
              }
              className={`flex-1 h-7 text-[11px] font-bold border-0 gap-1 ${
                evaluation.canPressRedDelay && !evaluation.isSnoozedNotReady
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-red-500/20 text-red-700 dark:text-red-300 cursor-not-allowed'
              }`}
            >
              <XCircle className="h-3 w-3" />
              {evaluation.isRedDelayExpired
                ? `Limit ${orderMaxPrepMinutes}m Reached`
                : evaluation.isSnoozedNotReady
                ? `Not Ready • ${formatDurationMinSec(evaluation.reAlertInSeconds)}`
                : `Not Ready (≤${orderMaxPrepMinutes}m)`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
