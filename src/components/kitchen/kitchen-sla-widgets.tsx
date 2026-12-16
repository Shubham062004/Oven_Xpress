'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Printer,
  Timer,
  User,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  evaluateItemPrepCheckpoint,
  formatDurationMinSec,
  type KitchenStageSlaResult,
  type SlaUrgency,
} from '@/lib/kitchen/sla-utils';
import type { KitchenOrderCardData, KitchenOrderItem } from '@/lib/kitchen/types';
import type { KitchenItemUnitState } from '@/lib/kitchen/unit-utils';
import { cn } from '@/lib/utils';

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

/**
 * Branch Manager / Owner bulk item row inside an order card.
 * Displays grouped quantity (e.g. "2x Burger") with live staff unit-approval
 * progress dots. Turns SOLID GREEN once staff approves all units of this item.
 */
export function KitchenDishCheckpointRow({
  item,
  orderId,
  orderMaxPrepMinutes,
  orderStartIso,
  nowMs,
  busyItemKey,
  onConfirmReady,
  onDeferNotReady,
  canApproveUnits = true,
}: {
  item: KitchenOrderItem;
  orderId: string;
  orderMaxPrepMinutes: number;
  orderStartIso: string;
  nowMs: number;
  busyItemKey: string | null;
  onConfirmReady: (orderId: string, orderItemId: string, unitIndex?: number) => void;
  onDeferNotReady: (orderId: string, orderItemId: string, unitIndex?: number) => void;
  canApproveUnits?: boolean;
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

  const isBusy = busyItemKey === `${orderId}:${item.id}` || (busyItemKey?.startsWith(`${orderId}:${item.id}:`) ?? false);
  const safeQty = Math.max(1, item.quantity || 1);
  const approvedCount = item.approvedUnitsCount ?? (item.prepState === 'READY' ? safeQty : 0);
  const isAllGreen = item.allUnitsApproved ?? approvedCount >= safeQty;
  const isPartial = !isAllGreen && approvedCount > 0;

  return (
    <div
      className={cn(
        'space-y-1.5 rounded-lg p-2 transition-colors border',
        isAllGreen
          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-950 dark:text-emerald-100'
          : isPartial
            ? 'bg-amber-500/10 border-amber-500/35'
            : 'border-transparent border-b-border/50 rounded-none px-0 pb-1.5 last:border-b-0'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-bold text-sm text-foreground flex items-center gap-1.5 flex-wrap">
            <span>
              <span
                className={cn(
                  'mr-1.5 font-black',
                  isAllGreen
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-orange-600 dark:text-orange-400'
                )}
              >
                {safeQty}×
              </span>
              <span className={cn(isAllGreen && 'text-emerald-700 dark:text-emerald-300')}>
                {item.itemName}
              </span>
            </span>
            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
              {itemPrep}m
            </span>
            {isAllGreen ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-600 text-white">
                <CheckCircle2 className="h-3 w-3" />
                {safeQty}/{safeQty} Ready
              </span>
            ) : (
              <span
                className={cn(
                  'inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border',
                  isPartial
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    : 'bg-muted/60 text-muted-foreground border-border/60'
                )}
              >
                {approvedCount}/{safeQty} staff approved
              </span>
            )}
            {evaluation.isSnoozedNotReady && !isAllGreen && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                <Timer className="h-2.5 w-2.5" />
                Re-check in {formatDurationMinSec(evaluation.reAlertInSeconds)}
              </span>
            )}
          </div>

          {/* Mini unit progress pips for multi-qty bulk lines */}
          {safeQty > 1 && item.unitStates && item.unitStates.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 mt-1">
              {item.unitStates.map((u) => (
                <span
                  key={u.unitIndex}
                  title={
                    u.prepState === 'READY'
                      ? `Unit ${u.unitIndex}: Approved${u.checkedByName ? ` by ${u.checkedByName}` : ''}`
                      : `Unit ${u.unitIndex}: Preparing`
                  }
                  className={cn(
                    'inline-flex items-center gap-0.5 text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border',
                    u.prepState === 'READY'
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                      : 'bg-muted/50 text-muted-foreground border-border/60'
                  )}
                >
                  #{u.unitIndex} {u.prepState === 'READY' ? '✓' : '…'}
                </span>
              ))}
            </div>
          )}

          {item.notes && (
            <div className="text-xs font-medium text-amber-600 dark:text-amber-400 mt-0.5">
              Note: {item.notes}
            </div>
          )}
        </div>

        {/* Supervisor quick bulk approve when enabled */}
        {canApproveUnits && !isAllGreen && !evaluation.showPrompt && (
          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => {
              e.stopPropagation();
              onConfirmReady(orderId, item.id);
            }}
            title="Approve all units of this item ready"
            className="text-[10px] font-bold px-2 py-0.5 rounded border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors shrink-0 disabled:opacity-50"
          >
            {isBusy ? '...' : '✓ Mark Green'}
          </button>
        )}
      </div>

      {/* Dish Prep Time Reached Alert (stays bulk for Manager) */}
      {evaluation.showPrompt && !isAllGreen && (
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
                {item.itemName} ({itemPrep}m prep reached — {approvedCount}/{safeQty} green)
              </span>
            </span>
            <span className="text-[10px] font-mono shrink-0 opacity-85">
              {evaluation.isRedDelayExpired
                ? `Max ${orderMaxPrepMinutes}m hit`
                : `${formatDurationMinSec(evaluation.remainingToOrderMaxSeconds)} to ${orderMaxPrepMinutes}m max`}
            </span>
          </div>

          {canApproveUnits && (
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
                Approve All ✓
              </Button>

              <Button
                type="button"
                size="sm"
                disabled={isBusy || !evaluation.canPressRedDelay || evaluation.isSnoozedNotReady}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeferNotReady(orderId, item.id);
                }}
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
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Staff separate-item card: renders 1 individual dish unit with customer name
 * (e.g. "Veg Burger by Rahul", "Veg Burger by Rahul", "Pizza by Rahul").
 */
export function StaffUnitPrepCard({
  order,
  item,
  unitIndex,
  totalUnitsOfItem,
  customerAttribution,
  unitState,
  orderStartIso,
  nowMs,
  busyItemKey,
  onApproveUnit,
  onDeferUnitNotReady,
  onOpenOrderDetail,
  onPrintKot,
}: {
  order: KitchenOrderCardData;
  item: KitchenOrderItem;
  unitIndex: number;
  totalUnitsOfItem: number;
  customerAttribution: string;
  unitState: KitchenItemUnitState;
  orderStartIso: string;
  nowMs: number;
  busyItemKey: string | null;
  onApproveUnit: (orderId: string, orderItemId: string, unitIndex: number) => void;
  onDeferUnitNotReady: (orderId: string, orderItemId: string, unitIndex: number) => void;
  onOpenOrderDetail: (order: KitchenOrderCardData) => void;
  onPrintKot: (order: KitchenOrderCardData) => void;
}) {
  const itemPrep = item.preparationTimeMinutes > 0 ? item.preparationTimeMinutes : 1;
  const evaluation = evaluateItemPrepCheckpoint({
    itemPrepMinutes: itemPrep,
    orderMaxPrepMinutes: order.targetPrepMinutes,
    orderStartIso,
    prepState: unitState.prepState,
    prepCheckedAt: unitState.prepCheckedAt,
    nowMs,
  });

  const unitKey = `${order.id}:${item.id}:${unitIndex}`;
  const isBusy = busyItemKey === unitKey || busyItemKey === `${order.id}:${item.id}`;
  const isGreen = unitState.prepState === 'READY';

  return (
    <div
      className={cn(
        'rounded-xl border p-3 space-y-2.5 transition-all shadow-xs bg-card',
        isGreen
          ? 'border-l-4 border-l-emerald-500 bg-emerald-500/10 border-emerald-500/40'
          : evaluation.urgency === 'overdue'
            ? 'border-l-4 border-l-red-500 ring-1 ring-red-500/30 bg-red-500/[0.04]'
            : evaluation.urgency === 'low'
              ? 'border-l-4 border-l-amber-400 ring-1 ring-amber-400/20'
              : 'border-l-4 border-l-purple-500'
      )}
    >
      {/* Dish Name + "by <User>" */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm sm:text-base font-black text-foreground leading-tight">
              {item.itemName}
            </span>
            {totalUnitsOfItem > 1 && (
              <Badge
                variant="outline"
                className="font-mono text-[10px] font-bold px-1.5 py-0 border-primary/40 text-primary"
              >
                {unitIndex}/{totalUnitsOfItem}
              </Badge>
            )}
            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
              {itemPrep}m prep
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
            <User className="h-3.5 w-3.5 shrink-0" />
            <span>by {customerAttribution}</span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => onPrintKot(order)}
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            title="Print 80mm KOT"
            aria-label={`Print KOT for ${order.orderNumber}`}
          >
            <Printer className="h-3.5 w-3.5" />
          </Button>
          {isGreen ? (
            <Badge className="bg-emerald-600 text-white text-[10px] font-bold gap-1">
              <CheckCircle2 className="h-3 w-3" />
              Green ✓
            </Badge>
          ) : (
            <span
              className={cn(
                'text-[11px] font-mono font-bold px-2 py-0.5 rounded border',
                getSlaBadgeClass(evaluation.urgency)
              )}
            >
              {formatDurationMinSec(evaluation.elapsedSeconds)}
            </span>
          )}
        </div>
      </div>

      {/* Order Attribution & Type Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenOrderDetail(order)}
            className="font-mono font-bold text-foreground hover:text-primary hover:underline cursor-pointer"
          >
            {order.orderNumber}
          </button>
          <span>•</span>
          <span>
            {order.orderType === 'DINE_IN'
              ? `Dine-In${order.tableNumber ? ` T${order.tableNumber}` : ''}`
              : order.orderType === 'DELIVERY'
                ? 'Delivery'
                : 'Takeaway'}
          </span>
        </div>
        {evaluation.isSnoozedNotReady && !isGreen && (
          <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-300">
            Re-alert in {formatDurationMinSec(evaluation.reAlertInSeconds)}
          </span>
        )}
      </div>

      {(item.notes || order.notes) && (
        <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded px-2 py-1">
          {item.notes ? `Dish Note: ${item.notes}` : `Order Note: ${order.notes}`}
        </div>
      )}

      {/* Action Footer */}
      {isGreen ? (
        <div className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>
              Approved green{unitState.checkedByName ? ` by ${unitState.checkedByName}` : ''}
            </span>
          </span>
          <span className="text-[10px] opacity-80">Awaiting remaining items</span>
        </div>
      ) : evaluation.showPrompt ? (
        <div className="space-y-1.5 pt-1">
          <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center justify-between">
            <span>Prep time ({itemPrep}m) reached — Ready?</span>
            <span className="font-mono text-[10px]">Max {order.targetPrepMinutes}m</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={isBusy}
              onClick={() => onApproveUnit(order.id, item.id, unitIndex)}
              className="flex-1 h-9 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white border-0 gap-1"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              Approve Ready ✓
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isBusy || !evaluation.canPressRedDelay || evaluation.isSnoozedNotReady}
              onClick={() => onDeferUnitNotReady(order.id, item.id, unitIndex)}
              className={`flex-1 h-9 text-xs font-bold border-0 gap-1 ${
                evaluation.canPressRedDelay && !evaluation.isSnoozedNotReady
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-red-500/20 text-red-700 dark:text-red-300 cursor-not-allowed'
              }`}
            >
              <XCircle className="h-3.5 w-3.5" />
              {evaluation.isRedDelayExpired
                ? `Limit ${order.targetPrepMinutes}m`
                : evaluation.isSnoozedNotReady
                  ? `Wait ${formatDurationMinSec(evaluation.reAlertInSeconds)}`
                  : 'Not Ready'}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          disabled={isBusy}
          onClick={() => onApproveUnit(order.id, item.id, unitIndex)}
          className="w-full h-10 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white border-0 gap-1.5 shadow-xs"
        >
          {isBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          Approve {item.itemName} Ready ✓
        </Button>
      )}
    </div>
  );
}
