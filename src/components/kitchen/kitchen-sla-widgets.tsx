'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  Loader2,
  Printer,
  ShoppingBag,
  StickyNote,
  Timer,
  Truck,
  User,
  Utensils,
  XCircle,
} from 'lucide-react';
import { OrderType } from '@prisma/client';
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
      return 'border-l-red-500 ring-1 ring-red-500/40 bg-red-500/[0.04]';
    case 'low':
      return 'border-l-amber-400 ring-1 ring-amber-400/30 bg-amber-500/[0.02]';
    case 'ok':
    default:
      return defaultClass;
  }
}

export function getSlaBadgeClass(urgency: SlaUrgency): string {
  switch (urgency) {
    case 'overdue':
      return 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/40';
    case 'low':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/40';
    case 'ok':
    default:
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35';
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

function CompactOrderTypeChip({ order }: { order: KitchenOrderCardData }) {
  switch (order.orderType) {
    case OrderType.DINE_IN:
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
          <Utensils className="h-3 w-3 shrink-0" />
          <span>{order.tableNumber ? `Dine-In • T${order.tableNumber}` : 'Dine-In'}</span>
        </span>
      );
    case OrderType.DELIVERY:
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
          <Truck className="h-3 w-3 shrink-0" />
          <span>Delivery</span>
        </span>
      );
    case OrderType.TAKEAWAY:
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-300">
          <ShoppingBag className="h-3 w-3 shrink-0" />
          <span>Pickup</span>
        </span>
      );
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
    <div className="space-y-1.5 w-full rounded-xl bg-muted/35 border border-border/50 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 font-bold px-2 py-0.5 rounded-md border',
            getSlaBadgeClass(sla.urgency)
          )}
        >
          <Clock className="h-3 w-3 shrink-0" />
          <span>{label}</span>
          <span className="opacity-60">•</span>
          <span>{sla.formattedCountdown}</span>
        </span>
        <span className="text-[10px] font-semibold text-muted-foreground">
          Elapsed {sla.formattedElapsed}
        </span>
      </div>

      {/* Visual SLA progress bar */}
      <div className="h-1.5 w-full rounded-full bg-muted/80 overflow-hidden">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-500',
            getSlaBarFillClass(sla.urgency)
          )}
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

  const isBusy =
    busyItemKey === `${orderId}:${item.id}` ||
    (busyItemKey?.startsWith(`${orderId}:${item.id}:`) ?? false);
  const safeQty = Math.max(1, item.quantity || 1);
  const approvedCount = item.approvedUnitsCount ?? (item.prepState === 'READY' ? safeQty : 0);
  const isAllGreen = item.allUnitsApproved ?? approvedCount >= safeQty;
  const isPartial = !isAllGreen && approvedCount > 0;

  return (
    <div
      className={cn(
        'space-y-2 rounded-xl p-2.5 transition-all border',
        isAllGreen
          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-950 dark:text-emerald-100'
          : isPartial
            ? 'bg-amber-500/10 border-amber-500/35'
            : 'bg-muted/25 border-border/60'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-bold text-sm text-foreground flex items-center gap-1.5 flex-wrap">
            <span>
              <span
                className={cn(
                  'mr-1.5 font-black tabular-nums',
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
            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/60">
              {itemPrep}m
            </span>
            {isAllGreen ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-600 text-white">
                <CheckCircle2 className="h-3 w-3" />
                {safeQty}/{safeQty} Ready
              </span>
            ) : (
              <span
                className={cn(
                  'inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border tabular-nums',
                  isPartial
                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35'
                    : 'bg-muted/70 text-muted-foreground border-border/60'
                )}
              >
                {approvedCount}/{safeQty} green
              </span>
            )}
            {evaluation.isSnoozedNotReady && !isAllGreen && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                <Timer className="h-2.5 w-2.5" />
                Re-check in {formatDurationMinSec(evaluation.reAlertInSeconds)}
              </span>
            )}
          </div>

          {/* Mini unit progress pips for multi-qty bulk lines */}
          {safeQty > 1 && item.unitStates && item.unitStates.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 mt-1.5">
              {item.unitStates.map((u) => (
                <span
                  key={u.unitIndex}
                  title={
                    u.prepState === 'READY'
                      ? `Unit ${u.unitIndex}: Approved${u.checkedByName ? ` by ${u.checkedByName}` : ''}`
                      : `Unit ${u.unitIndex}: Preparing`
                  }
                  className={cn(
                    'inline-flex items-center gap-0.5 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md border',
                    u.prepState === 'READY'
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                      : 'bg-background/60 text-muted-foreground border-border/60'
                  )}
                >
                  #{u.unitIndex} {u.prepState === 'READY' ? '✓' : '…'}
                </span>
              ))}
            </div>
          )}

          {item.notes && (
            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
              <StickyNote className="h-3 w-3 shrink-0" />
              <span>{item.notes}</span>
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
            className="text-[11px] font-bold px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
          >
            {isBusy ? '...' : '✓ Mark Green'}
          </button>
        )}
      </div>

      {/* Dish Prep Time Reached Alert (stays bulk for Manager) */}
      {evaluation.showPrompt && !isAllGreen && (
        <div
          className={cn(
            'rounded-xl p-2.5 border text-xs space-y-2',
            evaluation.isRedDelayExpired
              ? 'bg-red-500/15 border-red-500/40 text-red-900 dark:text-red-200'
              : 'bg-amber-500/15 border-amber-500/40 text-amber-950 dark:text-amber-100'
          )}
        >
          <div className="flex items-start justify-between gap-2 font-semibold">
            <span className="flex items-start gap-1.5 leading-snug">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                {item.itemName} ({itemPrep}m prep reached — {approvedCount}/{safeQty} green)
              </span>
            </span>
            <span className="text-[10px] font-mono tabular-nums shrink-0 opacity-85">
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
                className="flex-1 h-8 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white border-0 gap-1 rounded-lg cursor-pointer"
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
                className={cn(
                  'flex-1 h-8 text-[11px] font-bold border-0 gap-1 rounded-lg',
                  evaluation.canPressRedDelay && !evaluation.isSnoozedNotReady
                    ? 'bg-red-600 hover:bg-red-500 text-white cursor-pointer'
                    : 'bg-red-500/20 text-red-700 dark:text-red-300 cursor-not-allowed'
                )}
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
 * Staff station separate-item chit card: renders 1 individual dish unit
 * with customer attribution (e.g. "Veg Burger • Unit 1 of 2 — by Rahul").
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
    <article
      className={cn(
        'rounded-2xl border bg-card shadow-xs hover:shadow-md transition-all overflow-hidden',
        isGreen
          ? 'border-emerald-500/45 border-l-4 border-l-emerald-500 bg-emerald-500/[0.06]'
          : evaluation.urgency === 'overdue'
            ? 'border-red-500/45 border-l-4 border-l-red-500 ring-1 ring-red-500/30 bg-red-500/[0.04]'
            : evaluation.urgency === 'low'
              ? 'border-amber-400/45 border-l-4 border-l-amber-400 ring-1 ring-amber-400/20'
              : 'border-border/80 border-l-4 border-l-primary'
      )}
    >
      {/* Ticket Metadata Strip */}
      <div className="px-3.5 py-2.5 bg-muted/35 border-b border-dashed border-border/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => onOpenOrderDetail(order)}
            className="font-mono text-[11px] font-black tracking-wide px-2 py-0.5 rounded-md bg-background/90 border border-border/70 text-foreground hover:border-primary/60 hover:text-primary transition-colors cursor-pointer"
            title="Open full order ticket"
          >
            {order.orderNumber}
          </button>
          <CompactOrderTypeChip order={order} />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => onPrintKot(order)}
            className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground hover:bg-background/70"
            title="Print 80mm KOT"
            aria-label={`Print KOT for ${order.orderNumber}`}
          >
            <Printer className="h-3.5 w-3.5" />
          </Button>
          {isGreen ? (
            <Badge className="bg-emerald-600 text-white text-[10px] font-bold gap-1 rounded-md px-2 py-0.5">
              <CheckCircle2 className="h-3 w-3" />
              Ready ✓
            </Badge>
          ) : (
            <span
              className={cn(
                'text-[11px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-md border inline-flex items-center gap-1',
                getSlaBadgeClass(evaluation.urgency)
              )}
            >
              <Clock className="h-3 w-3 shrink-0" />
              {formatDurationMinSec(evaluation.elapsedSeconds)}
            </span>
          )}
        </div>
      </div>

      {/* Dish Focus & Customer Attribution Body */}
      <div className="p-3.5 space-y-3">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <h3
              className={cn(
                'text-base sm:text-[17px] font-black tracking-tight leading-snug',
                isGreen ? 'text-emerald-700 dark:text-emerald-300' : 'text-foreground'
              )}
            >
              {item.itemName}
            </h3>

            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/60 shrink-0 tabular-nums">
              <Flame className="h-3 w-3 text-primary" />
              {itemPrep}m
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary/12 border border-primary/25 px-2.5 py-1 text-xs font-bold text-primary">
              <User className="h-3.5 w-3.5 shrink-0" />
              <span>by {customerAttribution}</span>
            </span>

            {totalUnitsOfItem > 1 && (
              <Badge
                variant="outline"
                className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-lg border-border/80 bg-muted/40 text-foreground tabular-nums"
              >
                Unit {unitIndex} of {totalUnitsOfItem}
              </Badge>
            )}

            {evaluation.isSnoozedNotReady && !isGreen && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 tabular-nums">
                <Timer className="h-3 w-3" />
                Re-alert {formatDurationMinSec(evaluation.reAlertInSeconds)}
              </span>
            )}
          </div>
        </div>

        {(item.notes || order.notes) && (
          <div className="flex items-start gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-500/15 border border-amber-500/35 rounded-xl px-3 py-2">
            <StickyNote className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span className="leading-snug">
              {item.notes ? `Dish Note: ${item.notes}` : `Order Note: ${order.notes}`}
            </span>
          </div>
        )}

        {/* Ergonomic Station Action Zone */}
        {isGreen ? (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-3 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                Approved green{unitState.checkedByName ? ` by ${unitState.checkedByName}` : ''}
              </span>
            </span>
            <span className="text-[11px] opacity-80 shrink-0">Awaiting remaining items</span>
          </div>
        ) : evaluation.showPrompt ? (
          <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5">
            <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Prep ({itemPrep}m) reached — Ready?
              </span>
              <span className="font-mono text-[10px] tabular-nums">
                Max {order.targetPrepMinutes}m
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={isBusy}
                onClick={() => onApproveUnit(order.id, item.id, unitIndex)}
                className="flex-1 h-10 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white border-0 gap-1.5 shadow-xs cursor-pointer"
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
                className={cn(
                  'flex-1 h-10 rounded-xl text-xs font-bold border-0 gap-1.5',
                  evaluation.canPressRedDelay && !evaluation.isSnoozedNotReady
                    ? 'bg-red-600 hover:bg-red-500 text-white cursor-pointer'
                    : 'bg-red-500/20 text-red-700 dark:text-red-300 cursor-not-allowed'
                )}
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
            className="w-full h-11 rounded-xl text-xs font-bold tracking-wide bg-emerald-600 hover:bg-emerald-500 text-white border-0 gap-2 shadow-xs cursor-pointer"
          >
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            <span>Mark {item.itemName} Ready ✓</span>
          </Button>
        )}
      </div>
    </article>
  );
}
