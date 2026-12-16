'use client';

import { useState, useEffect, useCallback, useTransition, useRef, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  ChefHat,
  Clock,
  Utensils,
  ShoppingBag,
  Truck,
  RefreshCw,
  Maximize2,
  Minimize2,
  CheckCircle2,
  Pause,
  LogOut,
  Building2,
  User,
  Sparkles,
  ArrowLeft,
  Loader2,
  ShieldAlert,
  Info,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  BellRing,
  Printer,
} from 'lucide-react';
import { KotPrintReceipt } from './kot-print-receipt';
import { toast } from 'sonner';
import { OrderType } from '@prisma/client';

import { useAuth } from '@/providers/auth-provider';
import { hasPermission } from '@/lib/permissions/check';
import { useRealtime } from '@/lib/realtime/use-realtime';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { logoutAction } from '@/lib/auth/actions';
import {
  getKitchenBranchStock,
  toggleKitchenMenuItemStock,
  startOrderPreparation,
  markOrderReady,
  completeKitchenOrder,
  updateKitchenItemPrepStatus,
  cancelUnfulfillableKitchenOrder,
  type KitchenStockItem,
} from '@/lib/kitchen/actions';
import {
  evaluateItemPrepCheckpoint,
  evaluateStageSla,
  getEffectiveNewOrderStartIso,
  getNewOrderTimeoutMinutes,
  getReadyStageTimeoutMinutes,
} from '@/lib/kitchen/sla-utils';
import {
  KitchenDishCheckpointRow,
  KitchenSlaHeaderBadge,
  StaffUnitPrepCard,
  getSlaBadgeClass,
  getSlaCardBorderClass,
} from '@/components/kitchen/kitchen-sla-widgets';
import {
  aggregateBulkItemsForManager,
  expandOrderItemsToUnitsForStaff,
  formatCustomerAttribution,
  getOrderUnitApprovalProgress,
} from '@/lib/kitchen/unit-utils';
import type {
  KitchenBoardData,
  KitchenOrderCardData,
  InsufficientStockDetail,
} from '@/lib/kitchen/types';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardHeader,
  CardFooter,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

interface BranchOption {
  id: string;
  name: string;
  code: string;
}

interface KitchenBoardClientProps {
  initialData: KitchenBoardData;
  branches: BranchOption[];
  userBranchId?: string | null;
}

export function KitchenBoardClient({
  initialData,
  branches,
  userBranchId,
}: KitchenBoardClientProps) {
  const user = useAuth();
  const [isPending, startTransition] = useTransition();

  // Active board state
  const [boardData, setBoardData] = useState<KitchenBoardData>(initialData);
  const [selectedBranch, setSelectedBranch] = useState<string>(
    userBranchId || (branches.length > 0 ? branches[0].id : 'ALL')
  );
  const [orderTypeFilter, setOrderTypeFilter] = useState<string>('ALL');
  const [activeColumnView, setActiveColumnView] = useState<
    'ALL' | 'NEW' | 'UPCOMING' | 'PREPARING' | 'READY'
  >('ALL');

  // Real-time ETag polling interval (~5s for serverless reliability)
  const KITCHEN_POLL_INTERVAL_SECONDS = 5;
  const [isAutoRefresh, setIsAutoRefresh] = useState<boolean>(true);
  const [countdown, setCountdown] = useState<number>(KITCHEN_POLL_INTERVAL_SECONDS);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const boardEtagRef = useRef<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());

  // Action processing state per order & per dish checkpoint
  const [processingOrderId, setProcessingOrderId] = useState<string | null>(null);
  const [busyItemKey, setBusyItemKey] = useState<string | null>(null);

  // Insufficient stock modal state & cancellation state
  const [shortageDialogData, setShortageDialogData] = useState<{
    orderId: string;
    orderNumber: string;
    shortages: InsufficientStockDetail[];
  } | null>(null);
  const [shortageCancelReason, setShortageCancelReason] = useState('');
  const [isCancellingShortage, setIsCancellingShortage] = useState(false);

  // New Order Audio/Visual Alert, Detail Drawer & Out-of-Stock Quick Toggle
  const [isSoundMuted, setIsSoundMuted] = useState<boolean>(false);
  const [newOrderFlash, setNewOrderFlash] = useState<string | null>(null);
  const [detailOrder, setDetailOrder] = useState<KitchenOrderCardData | null>(null);
  const [stockModalOpen, setStockModalOpen] = useState<boolean>(false);
  const [stockItems, setStockItems] = useState<KitchenStockItem[]>([]);
  const [isLoadingStock, setIsLoadingStock] = useState<boolean>(false);
  const prevNewCountRef = useRef<number>(initialData.stats.newOrdersCount);

  const playNewOrderChime = useCallback(() => {
    if (isSoundMuted || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.16, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.46);
    } catch {
      // Audio autoplay policy ignored safely
    }
  }, [isSoundMuted]);

  const effectiveBranchId =
    selectedBranch !== 'ALL' ? selectedBranch : userBranchId || branches[0]?.id || '';

  const openStockDrawer = async () => {
    if (!effectiveBranchId) {
      toast.info('Select a specific branch to manage Sold Out items.');
      return;
    }
    setStockModalOpen(true);
    setIsLoadingStock(true);
    try {
      const res = await getKitchenBranchStock(effectiveBranchId);
      if (res.success && res.data) {
        setStockItems(res.data);
      } else {
        toast.error(res.error || 'Unable to load menu items');
      }
    } finally {
      setIsLoadingStock(false);
    }
  };

  const handleToggleStockItem = async (item: KitchenStockItem) => {
    if (!effectiveBranchId) return;
    const nextAvailable = !item.isAvailable;
    setStockItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, isAvailable: nextAvailable } : i))
    );
    const res = await toggleKitchenMenuItemStock(
      effectiveBranchId,
      item.id,
      nextAvailable
    );
    if (res.success) {
      toast.success(
        `${item.name} marked ${nextAvailable ? 'In Stock' : 'Sold Out'}`
      );
    } else {
      setStockItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, isAvailable: item.isAvailable } : i))
      );
      toast.error(res.error || 'Failed to update stock');
    }
  };

  // Fullscreen & 80mm thermal KOT print state
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [printKotOrder, setPrintKotOrder] = useState<KitchenOrderCardData | null>(null);

  useEffect(() => {
    const cleanupPrint = () => {
      document.body.removeAttribute('data-printing-kot');
      setPrintKotOrder(null);
    };
    window.addEventListener('afterprint', cleanupPrint);
    return () => {
      window.removeEventListener('afterprint', cleanupPrint);
      document.body.removeAttribute('data-printing-kot');
    };
  }, []);

  const handlePrintKot = useCallback((order: KitchenOrderCardData) => {
    document.body.setAttribute('data-printing-kot', 'true');
    setPrintKotOrder(order);
    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
        // Safety fallback if browser/print dialog suppresses afterprint
        setTimeout(() => {
          document.body.removeAttribute('data-printing-kot');
        }, 1200);
      }, 60);
    });
  }, []);

  // Permissions & Role View Mode
  const isStaffView = user?.role === 'STAFF';
  const canStart = hasPermission(user, PERMISSIONS.KITCHEN_START);
  const canReady = hasPermission(user, PERMISSIONS.KITCHEN_READY);
  const canComplete =
    hasPermission(user, PERMISSIONS.KITCHEN_COMPLETE) ||
    hasPermission(user, PERMISSIONS.ORDER_STATUS);
  const exitHref = isStaffView ? '/staff' : '/orders';
  const exitTitle =
    isStaffView ? 'Back to Staff Dashboard' : 'Exit to Orders Dashboard';

  // Staff separate-unit expanded queue vs Manager branch bulk demand summary
  const staffPreparingUnits = useMemo(() => {
    const units = expandOrderItemsToUnitsForStaff(boardData.preparingOrders);
    return [...units].sort((a, b) => {
      const aReady = a.unitState.prepState === 'READY';
      const bReady = b.unitState.prepState === 'READY';
      if (aReady !== bReady) return aReady ? 1 : -1;
      return 0;
    });
  }, [boardData.preparingOrders]);

  const managerBulkSummary = useMemo(
    () =>
      isStaffView
        ? []
        : aggregateBulkItemsForManager([
            ...boardData.newOrders,
            ...boardData.preparingOrders,
          ]),
    [isStaffView, boardData.newOrders, boardData.preparingOrders]
  );

  // Ticker for updating live SLA countdowns every second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Compute board-wide SLA counts & trigger audible alert once per new overdue/dish alert
  const triggeredSlaAlertsRef = useRef<Set<string>>(new Set());
  const slaSummary = useMemo(() => {
    let overdueCount = 0;
    let lowCount = 0;
    let dishAlertCount = 0;
    const chimeKeys: string[] = [];

    for (const o of boardData.newOrders) {
      const sla = evaluateStageSla({
        startIso: getEffectiveNewOrderStartIso(o),
        timeoutMinutes: getNewOrderTimeoutMinutes(o.targetPrepMinutes),
        nowMs: currentTime,
      });
      if (sla.urgency === 'overdue') {
        overdueCount += 1;
        chimeKeys.push(`overdue:NEW:${o.id}`);
      } else if (sla.urgency === 'low') {
        lowCount += 1;
      }
      const hasDelayedDish = o.items.some(
        (it) => sla.elapsedSeconds >= Math.max(1, it.preparationTimeMinutes) * 60
      );
      if (hasDelayedDish) {
        dishAlertCount += 1;
        chimeKeys.push(`unstarted:${o.id}`);
      }
    }

    for (const o of boardData.preparingOrders) {
      const prepIso = o.preparingAt || o.createdAt;
      const sla = evaluateStageSla({
        startIso: prepIso,
        timeoutMinutes: o.targetPrepMinutes,
        nowMs: currentTime,
      });
      if (sla.urgency === 'overdue') {
        overdueCount += 1;
        chimeKeys.push(`overdue:PREP:${o.id}`);
      } else if (sla.urgency === 'low') {
        lowCount += 1;
      }
      for (const it of o.items) {
        const unitList =
          it.unitStates && it.unitStates.length > 0
            ? it.unitStates
            : [{ unitIndex: 1, prepState: it.prepState, prepCheckedAt: it.prepCheckedAt, checkedByName: null }];
        for (const u of unitList) {
          const chk = evaluateItemPrepCheckpoint({
            itemPrepMinutes: it.preparationTimeMinutes > 0 ? it.preparationTimeMinutes : 1,
            orderMaxPrepMinutes: o.targetPrepMinutes,
            orderStartIso: prepIso,
            prepState: u.prepState,
            prepCheckedAt: u.prepCheckedAt,
            nowMs: currentTime,
          });
          if (chk.showPrompt) {
            dishAlertCount += 1;
            if (chk.shouldTriggerAlertChime) {
              chimeKeys.push(
                `dish:${o.id}:${it.id}:${u.unitIndex}:${chk.isRedDelayExpired ? 'max' : 'due'}`
              );
            }
          }
        }
      }
    }

    for (const o of boardData.readyOrders) {
      const sla = evaluateStageSla({
        startIso: o.readyAt || o.createdAt,
        timeoutMinutes: o.readyTimeoutMinutes || getReadyStageTimeoutMinutes(o.orderType),
        nowMs: currentTime,
      });
      if (sla.urgency === 'overdue') {
        overdueCount += 1;
        chimeKeys.push(`overdue:READY:${o.id}`);
      } else if (sla.urgency === 'low') {
        lowCount += 1;
      }
    }

    return { overdueCount, lowCount, dishAlertCount, chimeKeys };
  }, [boardData.newOrders, boardData.preparingOrders, boardData.readyOrders, currentTime]);

  useEffect(() => {
    let hasBrandNewAlert = false;
    for (const key of slaSummary.chimeKeys) {
      if (!triggeredSlaAlertsRef.current.has(key)) {
        triggeredSlaAlertsRef.current.add(key);
        hasBrandNewAlert = true;
      }
    }
    if (hasBrandNewAlert) {
      playNewOrderChime();
    }
  }, [slaSummary.chimeKeys, playNewOrderChime]);

  // Fetch kitchen orders via lightweight ETag endpoint
  const fetchBoard = useCallback(
    async (
      branch: string = selectedBranch,
      type: string = orderTypeFilter,
      forceFull: boolean = false
    ) => {
      setIsRefreshing(true);
      try {
        const params = new URLSearchParams();
        if (branch && branch !== 'ALL') params.set('branchId', branch);
        if (type && type !== 'ALL') params.set('orderType', type);

        const headers: Record<string, string> = {};
        if (!forceFull && boardEtagRef.current) {
          headers['If-None-Match'] = boardEtagRef.current;
        }

        const response = await fetch(`/api/staff/kitchen/orders?${params.toString()}`, {
          method: 'GET',
          headers,
          cache: 'no-store',
          credentials: 'same-origin',
        });

        if (response.status === 304) {
          return;
        }

        const res = (await response.json()) as {
          success: boolean;
          data?: KitchenBoardData;
          error?: string;
        };

        if (res.success && res.data) {
          const nextEtag = response.headers.get('etag');
          if (nextEtag) {
            boardEtagRef.current = nextEtag;
          }

          if (res.data.stats.newOrdersCount > prevNewCountRef.current) {
            playNewOrderChime();
            const latestOrder = res.data.newOrders[res.data.newOrders.length - 1];
            setNewOrderFlash(latestOrder?.orderNumber || 'New Order');
          }
          prevNewCountRef.current = res.data.stats.newOrdersCount;
          setBoardData(res.data);
        } else {
          toast.error(res.error || 'Failed to update kitchen board');
        }
      } catch (err) {
        console.error('KDS refresh error:', err);
      } finally {
        setIsRefreshing(false);
        setCountdown(5);
      }
    },
    [selectedBranch, orderTypeFilter, playNewOrderChime]
  );

  // Single-node dev SSE supplement (production Vercel instances rely on 5s ETag polling)
  useRealtime({
    enabled: process.env.NODE_ENV !== 'production',
    branchId: selectedBranch !== 'ALL' ? selectedBranch : userBranchId || undefined,
    eventTypes: ['order:created', 'order:status_changed', 'kitchen:status_changed'],
    onEvent: (evt) => {
      if (evt.type === 'order:created') {
        playNewOrderChime();
        setNewOrderFlash('New order incoming!');
      }
      fetchBoard(selectedBranch, orderTypeFilter, true);
    },
  });

  // Auto-refresh ~5s ETag polling countdown loop
  useEffect(() => {
    if (!isAutoRefresh) return;

    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          fetchBoard();
          return 5;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isAutoRefresh, fetchBoard]);

  // Handle branch switch
  const handleBranchChange = (newBranch: string) => {
    boardEtagRef.current = null;
    setSelectedBranch(newBranch);
    fetchBoard(newBranch, orderTypeFilter, true);
  };

  // Handle order type filter
  const handleTypeChange = (newType: string) => {
    boardEtagRef.current = null;
    setOrderTypeFilter(newType);
    fetchBoard(selectedBranch, newType, true);
  };

  // Fullscreen toggle
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
        setIsFullscreen(false);
      }
    }
  };

  // Handle "Start Preparing" action (triggers atomic inventory deduction)
  const handleStartPreparing = (order: KitchenOrderCardData) => {
    setProcessingOrderId(order.id);
    startTransition(async () => {
      try {
        const res = await startOrderPreparation(order.id);
        if (res.success && res.data) {
          toast.success(`Preparation started for ${order.orderNumber}!`, {
            description: `Deducted ingredients for ${res.data.ingredientsDeducted} recipe item(s).`,
          });
          if (res.data.warnings && res.data.warnings.length > 0) {
            toast.warning(res.data.warnings[0]);
          }
          await fetchBoard(selectedBranch, orderTypeFilter, true);
        } else {
          // If insufficient inventory, open detail dialog
          if (res.data?.shortages && res.data.shortages.length > 0) {
            setShortageCancelReason('');
            setShortageDialogData({
              orderId: order.id,
              orderNumber: order.orderNumber,
              shortages: res.data.shortages,
            });
          } else {
            toast.error(res.error || 'Failed to start preparation');
            await fetchBoard(selectedBranch, orderTypeFilter, true);
          }
        }
      } catch (err) {
        console.error(err);
        toast.error('Unexpected error while starting preparation');
      } finally {
        setProcessingOrderId(null);
      }
    });
  };

  // Handle "Mark Ready" action
  const handleMarkReady = (order: KitchenOrderCardData) => {
    setProcessingOrderId(order.id);
    startTransition(async () => {
      try {
        const res = await markOrderReady(order.id);
        if (res.success) {
          toast.success(`Order ${order.orderNumber} is READY!`);
          await fetchBoard(selectedBranch, orderTypeFilter, true);
        } else {
          toast.error(res.error || 'Failed to mark order ready');
          await fetchBoard(selectedBranch, orderTypeFilter, true);
        }
      } catch (err) {
        console.error(err);
        toast.error('Unexpected error while marking ready');
      } finally {
        setProcessingOrderId(null);
      }
    });
  };

  // Handle "Complete Order" action
  const handleCompleteOrder = (order: KitchenOrderCardData) => {
    setProcessingOrderId(order.id);
    startTransition(async () => {
      try {
        const res = await completeKitchenOrder(order.id);
        if (res.success) {
          toast.success(`Order ${order.orderNumber} completed!`);
          await fetchBoard(selectedBranch, orderTypeFilter, true);
        } else {
          toast.error(res.error || 'Failed to complete order');
          await fetchBoard(selectedBranch, orderTypeFilter, true);
        }
      } catch (err) {
        console.error(err);
        toast.error('Unexpected error while completing order');
      } finally {
        setProcessingOrderId(null);
      }
    });
  };

  // Helper for live elapsed duration
  const getElapsedString = (createdAt: string) => {
    const diffMs = currentTime - new Date(createdAt).getTime();
    const totalMinutes = Math.max(0, Math.floor(diffMs / (1000 * 60)));
    const seconds = Math.max(0, Math.floor((diffMs % (1000 * 60)) / 1000));

    if (totalMinutes < 60) {
      return `${totalMinutes}m ${seconds}s`;
    }
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    return `${hours}h ${mins}m`;
  };

  const handleConfirmDishReady = async (
    orderId: string,
    orderItemId: string,
    unitIndex?: number
  ) => {
    const key = unitIndex ? `${orderId}:${orderItemId}:${unitIndex}` : `${orderId}:${orderItemId}`;
    setBusyItemKey(key);
    try {
      const res = await updateKitchenItemPrepStatus({
        orderId,
        orderItemId,
        unitIndex,
        state: 'READY',
      });
      if (res.success && res.data) {
        const { checkedAt, orderAutoPromotedToReady } = res.data;
        if (orderAutoPromotedToReady) {
          toast.success('All items approved green! Order moved to Ready for Service.');
          await fetchBoard(selectedBranch, orderTypeFilter, true);
        } else {
          setBoardData((prev) => ({
            ...prev,
            preparingOrders: prev.preparingOrders.map((ord) =>
              ord.id !== orderId
                ? ord
                : {
                    ...ord,
                    items: ord.items.map((it) => {
                      if (it.id !== orderItemId) return it;
                      const safeQty = Math.max(1, it.quantity || 1);
                      const baseUnits =
                        it.unitStates && it.unitStates.length === safeQty
                          ? it.unitStates
                          : Array.from({ length: safeQty }, (_, i) => ({
                              unitIndex: i + 1,
                              prepState: it.prepState,
                              prepCheckedAt: it.prepCheckedAt,
                              checkedByName: null,
                            }));
                      const nextUnits = baseUnits.map((u) =>
                        unitIndex === undefined || u.unitIndex === unitIndex
                          ? {
                              ...u,
                              prepState: 'READY' as const,
                              prepCheckedAt: checkedAt,
                              checkedByName: user?.name || u.checkedByName,
                            }
                          : u
                      );
                      const nextApproved = nextUnits.filter(
                        (u) => u.prepState === 'READY'
                      ).length;
                      const allDone = nextApproved >= safeQty;
                      return {
                        ...it,
                        unitStates: nextUnits,
                        approvedUnitsCount: nextApproved,
                        allUnitsApproved: allDone,
                        prepState: allDone ? 'READY' : it.prepState,
                        prepCheckedAt: checkedAt,
                        prepCheckCount: it.prepCheckCount + 1,
                      };
                    }),
                  }
            ),
          }));
          toast.success(
            unitIndex
              ? `Item #${unitIndex} approved green!`
              : 'All units of dish approved green!'
          );
        }
      } else {
        toast.error(res.error || 'Could not approve dish');
      }
    } catch {
      toast.error('Unexpected error marking dish ready');
    } finally {
      setBusyItemKey(null);
    }
  };

  const handleDeferDishNotReady = async (
    orderId: string,
    orderItemId: string,
    unitIndex?: number
  ) => {
    const key = unitIndex ? `${orderId}:${orderItemId}:${unitIndex}` : `${orderId}:${orderItemId}`;
    setBusyItemKey(key);
    try {
      const res = await updateKitchenItemPrepStatus({
        orderId,
        orderItemId,
        unitIndex,
        state: 'NOT_READY',
      });
      if (res.success && res.data) {
        const { checkedAt } = res.data;
        setBoardData((prev) => ({
          ...prev,
          preparingOrders: prev.preparingOrders.map((ord) =>
            ord.id !== orderId
              ? ord
              : {
                  ...ord,
                  items: ord.items.map((it) => {
                    if (it.id !== orderItemId) return it;
                    const safeQty = Math.max(1, it.quantity || 1);
                    const baseUnits =
                      it.unitStates && it.unitStates.length === safeQty
                        ? it.unitStates
                        : Array.from({ length: safeQty }, (_, i) => ({
                            unitIndex: i + 1,
                            prepState: it.prepState,
                            prepCheckedAt: it.prepCheckedAt,
                            checkedByName: null,
                          }));
                    const nextUnits = baseUnits.map((u) =>
                      (unitIndex === undefined || u.unitIndex === unitIndex) &&
                      u.prepState !== 'READY'
                        ? { ...u, prepState: 'NOT_READY' as const, prepCheckedAt: checkedAt }
                        : u
                    );
                    return {
                      ...it,
                      unitStates: nextUnits,
                      prepState: 'NOT_READY',
                      prepCheckedAt: checkedAt,
                      prepCheckCount: it.prepCheckCount + 1,
                    };
                  }),
                }
          ),
        }));
        toast.info('Snoozed check within max order prep window.');
      } else {
        toast.error(res.error || 'Cannot delay past max order prep time');
      }
    } catch {
      toast.error('Unexpected error recording dish check');
    } finally {
      setBusyItemKey(null);
    }
  };

  const handleCancelShortageOrder = async () => {
    if (!shortageDialogData) return;
    setIsCancellingShortage(true);
    try {
      const res = await cancelUnfulfillableKitchenOrder({
        orderId: shortageDialogData.orderId,
        reason: shortageCancelReason,
        shortages: shortageDialogData.shortages,
      });
      if (res.success) {
        toast.success(
          `Order #${shortageDialogData.orderNumber} cancelled. Owner notified to send a recovery coupon.`
        );
        const cancelledId = shortageDialogData.orderId;
        setShortageDialogData(null);
        setShortageCancelReason('');
        setBoardData((prev) => ({
          ...prev,
          newOrders: prev.newOrders.filter((o) => o.id !== cancelledId),
          preparingOrders: prev.preparingOrders.filter((o) => o.id !== cancelledId),
          stats: {
            ...prev.stats,
            newOrdersCount: prev.newOrders.filter((o) => o.id !== cancelledId).length,
            preparingOrdersCount: prev.preparingOrders.filter((o) => o.id !== cancelledId).length,
            totalActiveCount: Math.max(0, prev.stats.totalActiveCount - 1),
          },
        }));
        void fetchBoard(selectedBranch, orderTypeFilter, true);
      } else {
        toast.error(res.error || 'Failed to cancel unfulfillable order');
      }
    } catch {
      toast.error('Failed to cancel order');
    } finally {
      setIsCancellingShortage(false);
    }
  };

  // Subtle 3-tier SLA urgency color helper (green = ok, yellow = low time, red = overdue)
  const getElapsedUrgencyStyle = (elapsedMinutes: number, targetMinutes: number = 15) => {
    if (elapsedMinutes >= targetMinutes) {
      return 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30';
    }
    if (elapsedMinutes >= targetMinutes * 0.75) {
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
    }
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';
  };

  const getOrderTypeBadge = (order: KitchenOrderCardData) => {
    switch (order.orderType) {
      case OrderType.DINE_IN:
        return (
          <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 font-bold px-2.5 py-0.5 text-xs flex items-center gap-1">
            <Utensils className="h-3.5 w-3.5" />
            DINE-IN {order.tableNumber ? `• Table ${order.tableNumber}` : ''}
          </Badge>
        );
      case OrderType.TAKEAWAY:
        return (
          <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30 font-bold px-2.5 py-0.5 text-xs flex items-center gap-1">
            <ShoppingBag className="h-3.5 w-3.5" />
            TAKEAWAY
          </Badge>
        );
      case OrderType.DELIVERY:
        return (
          <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 font-bold px-2.5 py-0.5 text-xs flex items-center gap-1">
            <Truck className="h-3.5 w-3.5" />
            DELIVERY
          </Badge>
        );
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col select-none">
      {/* ── Operational KDS Header Bar ────────────────────────────────────────── */}
      <header className="sticky top-0 z-30 bg-card border-b shadow-xs px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
        {/* Left: Branding, Branch Indicator & Link */}
        <div className="flex items-center justify-between w-full sm:w-auto gap-3">
          <Link
            href={exitHref}
            className="flex items-center gap-2 text-foreground hover:opacity-80 transition-opacity"
            title={exitTitle}
          >
            <div className="relative size-8 rounded-lg overflow-hidden bg-white/95 dark:bg-zinc-900 border border-border shadow-xs shrink-0 flex items-center justify-center">
              <Image
                src="/logo.png"
                alt="Oven Xpress"
                fill
                sizes="32px"
                className="object-contain p-0.5"
                priority
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm sm:text-base font-black tracking-tight uppercase">
                  Oven Xpress
                </span>
                <span className="text-[10px] sm:text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-400 uppercase">
                  KDS Live
                </span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase border ${
                    isStaffView
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                  }`}
                >
                  {isStaffView ? 'Item View' : 'Bulk View'}
                </span>
              </div>
              <span className="text-[10px] text-muted-foreground block -mt-0.5">
                Kitchen Display System
              </span>
            </div>
          </Link>

          {/* Branch Switcher (or locked badge) */}
          <div className="sm:ml-2 sm:pl-3 sm:border-l flex items-center gap-1.5 sm:gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
            {userBranchId ? (
              <span className="text-xs font-bold text-foreground truncate max-w-32 sm:max-w-none">
                {branches.find((b) => b.id === userBranchId)?.name || 'Assigned Branch'}
              </span>
            ) : (
              <Select value={selectedBranch} onValueChange={(val) => { if (val) handleBranchChange(val); }}>
                <SelectTrigger className="h-7 text-xs w-36 sm:w-44 font-semibold bg-muted/50 border-none">
                  <SelectValue placeholder="All Branches">
                    {(val) => {
                      if (!val || val === 'ALL') return 'All Branches';
                      const b = branches.find((item) => item.id === val);
                      return b ? `${b.name} (${b.code})` : String(val);
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Branches</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>

        {/* Center: Operational KPI Counters & Column Switcher (Grid on phone for easy thumb reach) */}
        <div className="grid grid-cols-5 sm:flex items-center gap-1 bg-muted/40 p-1 rounded-xl border w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveColumnView('ALL')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-1 rounded-lg text-xs font-semibold transition-all min-h-10 sm:min-h-8 ${
              activeColumnView === 'ALL'
                ? 'bg-background shadow-xs text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>All</span>
            <Badge variant="secondary" className="h-4 sm:h-5 px-1 sm:px-1.5 text-[10px] sm:text-[11px] font-bold">
              {boardData.stats.totalActiveCount}
            </Badge>
          </button>

          <button
            type="button"
            onClick={() => setActiveColumnView('NEW')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-1 rounded-lg text-xs font-semibold transition-all min-h-10 sm:min-h-8 ${
              activeColumnView === 'NEW'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>New</span>
            <Badge className="h-4 sm:h-5 px-1 sm:px-1.5 text-[10px] sm:text-[11px] font-bold bg-amber-600 text-white">
              {boardData.stats.newOrdersCount}
            </Badge>
          </button>

          <button
            type="button"
            onClick={() => setActiveColumnView('UPCOMING')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-1 rounded-lg text-xs font-semibold transition-all min-h-10 sm:min-h-8 ${
              activeColumnView === 'UPCOMING'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Upcoming</span>
            <Badge className="h-4 sm:h-5 px-1 sm:px-1.5 text-[10px] sm:text-[11px] font-bold bg-sky-700 text-white">
              {boardData.stats.upcomingOrdersCount}
            </Badge>
          </button>

          <button
            type="button"
            onClick={() => setActiveColumnView('PREPARING')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-1 rounded-lg text-xs font-semibold transition-all min-h-10 sm:min-h-8 ${
              activeColumnView === 'PREPARING'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Prep</span>
            <Badge className="h-4 sm:h-5 px-1 sm:px-1.5 text-[10px] sm:text-[11px] font-bold bg-purple-700 text-white">
              {boardData.stats.preparingOrdersCount}
            </Badge>
          </button>

          <button
            type="button"
            onClick={() => setActiveColumnView('READY')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-1 rounded-lg text-xs font-semibold transition-all min-h-10 sm:min-h-8 ${
              activeColumnView === 'READY'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Ready</span>
            <Badge className="h-4 sm:h-5 px-1 sm:px-1.5 text-[10px] sm:text-[11px] font-bold bg-emerald-700 text-white">
              {boardData.stats.readyOrdersCount}
            </Badge>
          </button>
        </div>

        {/* Right: Controls (Filter, Auto-refresh, Fullscreen, User, Exit) */}
        <div className="flex items-center justify-end gap-2 w-full sm:w-auto">
          {/* Order Type Filter */}
          <Select value={orderTypeFilter} onValueChange={(val) => { if (val) handleTypeChange(val); }}>
            <SelectTrigger className="h-8 text-xs flex-1 sm:w-32 font-medium">
              <SelectValue placeholder="All Types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Types</SelectItem>
              <SelectItem value={OrderType.DINE_IN}>Dine-In</SelectItem>
              <SelectItem value={OrderType.TAKEAWAY}>Takeaway</SelectItem>
              <SelectItem value={OrderType.DELIVERY}>Delivery</SelectItem>
            </SelectContent>
          </Select>

          {/* Auto-Refresh Toggle Button */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsAutoRefresh(!isAutoRefresh)}
            className="h-8 px-2.5 text-xs gap-1.5 shrink-0"
            title={isAutoRefresh ? 'Pause Auto-Refresh' : 'Enable Auto-Refresh'}
          >
            {isAutoRefresh ? (
              <>
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="font-semibold">{countdown}s</span>
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5 text-amber-500" />
                <span>Paused</span>
              </>
            )}
          </Button>

          {/* Out-of-Stock Quick Toggle & Sound Alert Mute */}
          <Button
            variant="outline"
            size="sm"
            onClick={openStockDrawer}
            className="h-8 px-2.5 text-xs gap-1.5 shrink-0"
            title="Mark items Sold Out for this branch"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
            <span className="hidden md:inline">Out of Stock</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsSoundMuted((m) => !m)}
            className="h-8 w-8 p-0 shrink-0"
            title={isSoundMuted ? 'Unmute order chime' : 'Mute order chime'}
            aria-label={isSoundMuted ? 'Unmute order chime' : 'Mute order chime'}
          >
            {isSoundMuted ? (
              <VolumeX className="h-4 w-4 text-muted-foreground" />
            ) : (
              <Volume2 className="h-4 w-4 text-emerald-500" />
            )}
          </Button>

          {/* Instant Manual Refresh */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void fetchBoard(selectedBranch, orderTypeFilter, true)}
            disabled={isRefreshing}
            className="h-8 w-8 p-0 shrink-0"
            title="Refresh Now"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`} />
          </Button>

          {/* Fullscreen Toggle */}
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleFullscreen}
            className="h-8 w-8 p-0 hidden sm:flex shrink-0"
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </Button>

          {/* Current User */}
          <div className="hidden md:flex items-center gap-1.5 px-2 py-1 rounded-md bg-muted/60 text-xs text-muted-foreground">
            <User className="h-3.5 w-3.5" />
            <span className="font-medium text-foreground max-w-28 truncate">
              {user.name}
            </span>
          </div>

          {/* Exit / Return to dashboard */}
          <Link
            href={exitHref}
            className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted shrink-0"
            title={exitTitle}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </Link>

          {/* Kitchen Logout */}
          <form action={logoutAction} className="shrink-0">
            <button
              type="submit"
              className="inline-flex items-center gap-1 text-xs font-semibold text-red-400 hover:text-red-300 px-2 py-1 rounded hover:bg-red-500/10 transition-colors min-h-8"
              title="Logout"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </form>
        </div>
      </header>

      {/* Visual Alert Flash on New Order */}
      {newOrderFlash && (
        <div
          role="status"
          className="bg-amber-500 text-stone-950 px-4 py-2 text-xs font-extrabold flex items-center justify-between animate-pulse"
        >
          <div className="flex items-center gap-2">
            <BellRing className="size-4 shrink-0" />
            <span>Incoming Kitchen Order: {newOrderFlash}</span>
          </div>
          <button
            type="button"
            onClick={() => setNewOrderFlash(null)}
            className="underline font-bold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Live SLA Health & Per-Dish Alert Strip */}
      {(slaSummary.overdueCount > 0 || slaSummary.lowCount > 0 || slaSummary.dishAlertCount > 0) && (
        <div
          role="status"
          className={`px-4 py-1.5 border-b text-xs font-bold flex flex-wrap items-center gap-3 ${
            slaSummary.overdueCount > 0
              ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
          }`}
        >
          {slaSummary.overdueCount > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              Overdue SLA: {slaSummary.overdueCount}
            </span>
          )}
          {slaSummary.lowCount > 0 && (
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              Low Time: {slaSummary.lowCount}
            </span>
          )}
          {slaSummary.dishAlertCount > 0 && (
            <span className="inline-flex items-center gap-1.5">
              Dish Readiness Alerts: {slaSummary.dishAlertCount}
            </span>
          )}
        </div>
      )}

      {/* ── Main KDS Board Grid ──────────────────────────────────────────────── */}
      <main className="flex-1 p-3 sm:p-4 overflow-x-auto space-y-4">
        {/* BRANCH MANAGER / OWNER: BULK ITEMS SUMMARY STRIP */}
        {!isStaffView && managerBulkSummary.length > 0 && (
          <section className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Bulk Kitchen Summary (All Active Orders)
                </h2>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Items turn green as staff approve each unit
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {managerBulkSummary.map((entry) => (
                <div
                  key={entry.key}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    entry.allApproved
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                      : entry.approvedUnits > 0
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-200'
                        : 'bg-card border-border/70 text-foreground'
                  }`}
                >
                  <span className="font-black">
                    {entry.totalQuantity}× {entry.itemName}
                  </span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                      entry.allApproved
                        ? 'bg-emerald-600 text-white'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {entry.approvedUnits}/{entry.totalQuantity}{' '}
                    {entry.allApproved ? '✓' : 'ready'}
                  </span>
                  <span className="text-[10px] opacity-75">
                    ({entry.orderCount} {entry.orderCount === 1 ? 'order' : 'orders'})
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* UPCOMING SCHEDULED ORDERS SECTION (auto-promotes to New Orders at scheduledFor - prep - 5m) */}
        {(activeColumnView === 'UPCOMING' ||
          (activeColumnView === 'ALL' && boardData.upcomingOrders.length > 0)) && (
          <section className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-sky-500/20">
              <div className="flex items-center gap-2">
                <div className="h-3 w-3 rounded-full bg-sky-500" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-foreground">
                  Upcoming Scheduled Orders
                </h2>
                <span className="text-[11px] text-muted-foreground hidden sm:inline">
                  Auto-promotes with chime before kitchen prep window
                </span>
              </div>
              <Badge className="bg-sky-500/15 text-sky-700 dark:text-sky-300 font-bold text-xs">
                {boardData.upcomingOrders.length}
              </Badge>
            </div>

            {boardData.upcomingOrders.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                No upcoming scheduled orders waiting for kitchen promotion.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {boardData.upcomingOrders.map((order) => {
                  const scheduledDisplay = order.scheduledFor
                    ? new Date(order.scheduledFor).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true,
                      })
                    : 'Scheduled';
                  return (
                    <Card
                      key={order.id}
                      className="border-l-4 border-l-sky-500 shadow-xs bg-card"
                    >
                      <CardHeader className="p-3 pb-2 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailOrder(order)}
                            className="text-sm font-black text-foreground hover:text-primary hover:underline cursor-pointer text-left"
                          >
                            {order.orderNumber}
                          </button>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => handlePrintKot(order)}
                              className="h-6 w-6 text-muted-foreground hover:text-foreground"
                              title="Print 80mm KOT"
                              aria-label={`Print KOT for ${order.orderNumber}`}
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                            <Badge className="bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[11px] font-bold">
                              Slot: {scheduledDisplay} IST
                            </Badge>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {getOrderTypeBadge(order)}
                          {order.customerName && (
                            <span className="text-xs text-muted-foreground truncate">
                              • {order.customerName}
                            </span>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent className="p-3 pt-1 text-xs space-y-1">
                        {order.items.map((item) => (
                          <div key={item.id} className="font-semibold text-foreground">
                            <span className="text-sky-600 dark:text-sky-400 mr-1">
                              {item.quantity}×
                            </span>
                            {item.itemName}
                          </div>
                        ))}
                        <p className="text-[11px] text-muted-foreground pt-1">
                          Enters New Orders {order.targetPrepMinutes + 5} min before slot
                        </p>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full h-full items-start">
          {/* COLUMN 1: NEW / CONFIRMED ORDERS */}
          {(activeColumnView === 'ALL' || activeColumnView === 'NEW') && (
            <div className="space-y-3 flex flex-col h-full bg-muted/20 p-3 rounded-xl border">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-amber-500" />
                  <h2 className="text-sm font-bold uppercase tracking-wider text-foreground">
                    New Orders
                  </h2>
                </div>
                <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 font-bold text-xs">
                  {boardData.newOrders.length}
                </Badge>
              </div>

              <div className="space-y-3 flex-1 overflow-y-auto">
                {boardData.newOrders.length === 0 ? (
                  <div className="py-12 text-center text-muted-foreground text-xs">
                    <ChefHat className="h-8 w-8 mx-auto mb-2 text-muted-foreground/30" />
                    No new orders waiting.
                  </div>
                ) : (
                  boardData.newOrders.map((order) => {
                    const isOrderProcessing = processingOrderId === order.id;
                    const newOrderSla = evaluateStageSla({
                      startIso: getEffectiveNewOrderStartIso(order),
                      timeoutMinutes: getNewOrderTimeoutMinutes(order.targetPrepMinutes),
                      nowMs: currentTime,
                    });
                    const unstartedDelayedItems = order.items
                      .filter((item) => {
                        const itemMins = item.preparationTimeMinutes > 0 ? item.preparationTimeMinutes : 1;
                        return newOrderSla.elapsedSeconds >= itemMins * 60;
                      })
                      .sort(
                        (a, b) =>
                          (b.preparationTimeMinutes || 1) - (a.preparationTimeMinutes || 1)
                      );

                    return (
                      <Card
                        key={order.id}
                        className={`border-l-4 ${getSlaCardBorderClass(
                          newOrderSla.urgency,
                          'border-l-amber-500'
                        )} shadow-sm bg-card hover:shadow-md transition-shadow`}
                      >
                        <CardHeader className="p-3 pb-2 space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(order)}
                              className="text-base font-black tracking-tight text-foreground hover:text-primary hover:underline cursor-pointer text-left"
                              title="View full order ticket details"
                            >
                              {order.orderNumber}
                            </button>
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={() => handlePrintKot(order)}
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                title="Print 80mm KOT"
                                aria-label={`Print KOT for ${order.orderNumber}`}
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <span
                                className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${getElapsedUrgencyStyle(
                                  newOrderSla.elapsedSeconds / 60,
                                  getNewOrderTimeoutMinutes(order.targetPrepMinutes)
                                )}`}
                              >
                                <Clock className="h-3 w-3 inline mr-1 -mt-0.5" />
                                {getElapsedString(order.createdAt)}
                              </span>
                            </div>
                          </div>

                          <KitchenSlaHeaderBadge
                            sla={newOrderSla}
                            label={`Accept SLA ${getNewOrderTimeoutMinutes(order.targetPrepMinutes)}m • Max ${order.targetPrepMinutes}m`}
                          />
                          {unstartedDelayedItems.length > 0 && (
                            <div className="rounded-md bg-red-500/15 border border-red-500/35 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300 space-y-0.5">
                              <div>Alert: Order not started yet! Prep time elapsed for:</div>
                              <div className="font-bold">
                                {unstartedDelayedItems
                                  .map(
                                    (d) =>
                                      `${d.itemName} (${d.preparationTimeMinutes > 0 ? d.preparationTimeMinutes : 1}m)`
                                  )
                                  .join(', ')}
                              </div>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {getOrderTypeBadge(order)}
                            {order.customerName && (
                              <span className="text-xs text-muted-foreground font-medium truncate max-w-36">
                                • {order.customerName}
                              </span>
                            )}
                          </div>
                        </CardHeader>

                        <CardContent className="p-3 pt-1 space-y-2.5">
                          {/* Ordered Items List: Separate per unit for STAFF, Bulk for Manager/Owner */}
                          {isStaffView ? (
                            <div className="space-y-1.5 divide-y divide-border/40">
                              {order.items.flatMap((item) => {
                                const qty = Math.max(1, item.quantity || 1);
                                const customerAttr = formatCustomerAttribution(order);
                                return Array.from({ length: qty }, (_, idx) => (
                                  <div
                                    key={`${item.id}:${idx + 1}`}
                                    className="pt-1.5 first:pt-0 space-y-0.5"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <span className="text-sm font-bold text-foreground">
                                          {item.itemName}
                                        </span>
                                        {qty > 1 && (
                                          <span className="ml-1.5 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                            {idx + 1}/{qty}
                                          </span>
                                        )}
                                        <span className="block text-[11px] font-semibold text-primary">
                                          by {customerAttr}
                                        </span>
                                      </div>
                                      <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60 shrink-0">
                                        {item.preparationTimeMinutes > 0
                                          ? item.preparationTimeMinutes
                                          : 1}
                                        m
                                      </span>
                                    </div>
                                    {item.notes && idx === 0 && (
                                      <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded px-1.5 py-0.5 inline-block">
                                        Note: {item.notes}
                                      </div>
                                    )}
                                  </div>
                                ));
                              })}
                            </div>
                          ) : (
                            <div className="space-y-1.5 divide-y divide-border/40">
                              {order.items.map((item) => (
                                <div key={item.id} className="pt-1.5 first:pt-0">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-start gap-1.5 flex-wrap">
                                      <span className="text-sm font-black text-amber-600 dark:text-amber-400 shrink-0">
                                        {item.quantity}×
                                      </span>
                                      <span className="text-sm font-bold text-foreground">
                                        {item.itemName}
                                      </span>
                                      <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
                                        {item.preparationTimeMinutes > 0 ? item.preparationTimeMinutes : 1}m
                                      </span>
                                    </div>

                                    {!item.hasRecipe && (
                                      <span
                                        className="text-[9px] px-1 py-0.5 rounded bg-muted text-muted-foreground uppercase font-semibold shrink-0"
                                        title="No Recipe/BOM configured for this item"
                                      >
                                        No BOM
                                      </span>
                                    )}
                                  </div>

                                  {item.notes && (
                                    <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded px-1.5 py-0.5 mt-1 inline-block">
                                      Note: {item.notes}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Order Operational Notes */}
                          {order.notes && (
                            <div className="text-xs text-blue-800 dark:text-blue-300 bg-blue-500/10 border border-blue-500/20 rounded p-1.5 font-medium">
                              {order.notes}
                            </div>
                          )}

                          {order.deliveryNotes && (
                            <div className="text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded p-1.5 font-medium">
                              Delivery: {order.deliveryNotes}
                            </div>
                          )}
                        </CardContent>

                        <CardFooter className="p-3 pt-0">
                          {canStart ? (
                            <Button
                              type="button"
                              onClick={() => handleStartPreparing(order)}
                              disabled={isPending || isOrderProcessing}
                              className="w-full min-h-11 h-11 bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm gap-2 shadow-xs"
                            >
                              {isOrderProcessing ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  Starting...
                                </>
                              ) : (
                                <>
                                  <ChefHat className="h-4 w-4" />
                                  Start Preparing
                                </>
                              )}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground italic w-full text-center">
                              Awaiting Kitchen Start
                            </span>
                          )}
                        </CardFooter>
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* COLUMN 2: PREPARING ORDERS */}
          {(activeColumnView === 'ALL' || activeColumnView === 'PREPARING') && (
            <div className="space-y-3 flex flex-col h-full bg-muted/20 p-3 rounded-xl border">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-purple-500" />
                  <h2 className="text-sm font-bold uppercase tracking-wider text-foreground">
                    {isStaffView ? 'Items In Preparation' : 'In Preparation (Bulk)'}
                  </h2>
                </div>
                <Badge className="bg-purple-500/15 text-purple-700 dark:text-purple-400 font-bold text-xs">
                  {isStaffView
                    ? `${staffPreparingUnits.length} ${staffPreparingUnits.length === 1 ? 'item' : 'items'}`
                    : boardData.preparingOrders.length}
                </Badge>
              </div>

              <div className="space-y-3 flex-1 overflow-y-auto">
                {boardData.preparingOrders.length === 0 ? (
                  <div className="py-12 text-center text-muted-foreground text-xs">
                    <ChefHat className="h-8 w-8 mx-auto mb-2 text-muted-foreground/30" />
                    No orders currently in preparation.
                  </div>
                ) : isStaffView ? (
                  /* STAFF STATION VIEW: Individual expanded units ("burger by user, burger by user, pizza by user") */
                  staffPreparingUnits.map((unit) => (
                    <StaffUnitPrepCard
                      key={unit.key}
                      order={unit.order}
                      item={unit.item}
                      unitIndex={unit.unitIndex}
                      totalUnitsOfItem={unit.totalUnitsOfItem}
                      customerAttribution={unit.customerAttribution}
                      unitState={unit.unitState}
                      orderStartIso={unit.order.preparingAt || unit.order.createdAt}
                      nowMs={currentTime}
                      busyItemKey={busyItemKey}
                      onApproveUnit={(ordId, itId, uIdx) =>
                        handleConfirmDishReady(ordId, itId, uIdx)
                      }
                      onDeferUnitNotReady={(ordId, itId, uIdx) =>
                        handleDeferDishNotReady(ordId, itId, uIdx)
                      }
                      onOpenOrderDetail={setDetailOrder}
                      onPrintKot={handlePrintKot}
                    />
                  ))
                ) : (
                  /* BRANCH MANAGER / OWNER VIEW: Bulk items turning GREEN as staff approve each unit */
                  boardData.preparingOrders.map((order) => {
                    const isOrderProcessing = processingOrderId === order.id;
                    const prepElapsed = order.preparingAt
                      ? getElapsedString(order.preparingAt)
                      : getElapsedString(order.createdAt);
                    const prepStartIso = order.preparingAt || order.createdAt;
                    const prepSla = evaluateStageSla({
                      startIso: prepStartIso,
                      timeoutMinutes: order.targetPrepMinutes,
                      nowMs: currentTime,
                    });
                    const approvalProgress = getOrderUnitApprovalProgress(order.items);

                    return (
                      <Card
                        key={order.id}
                        className={`border-l-4 ${
                          approvalProgress.allApproved
                            ? 'border-l-emerald-500 ring-1 ring-emerald-500/40 bg-emerald-500/5'
                            : getSlaCardBorderClass(
                                prepSla.urgency,
                                'border-l-purple-500'
                              )
                        } shadow-sm bg-card hover:shadow-md transition-shadow`}
                      >
                        <CardHeader className="p-3 pb-2 space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(order)}
                              className="text-base font-black tracking-tight text-foreground hover:text-primary hover:underline cursor-pointer text-left"
                              title="View full order ticket details"
                            >
                              {order.orderNumber}
                            </button>
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={() => handlePrintKot(order)}
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                title="Print 80mm KOT"
                                aria-label={`Print KOT for ${order.orderNumber}`}
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <span
                                className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${getElapsedUrgencyStyle(
                                  prepSla.elapsedSeconds / 60,
                                  order.targetPrepMinutes
                                )}`}
                              >
                                Prep: {prepElapsed}
                              </span>
                            </div>
                          </div>

                          <KitchenSlaHeaderBadge
                            sla={prepSla}
                            label={`Max Prep ${order.targetPrepMinutes}m`}
                          />

                          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                            <div className="flex items-center gap-1.5">
                              {getOrderTypeBadge(order)}
                              {order.customerName && (
                                <span className="text-xs text-muted-foreground font-medium truncate max-w-28">
                                  • {order.customerName}
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              {approvalProgress.approvedUnits}/{approvalProgress.totalUnits} green
                            </span>
                          </div>
                        </CardHeader>

                        <CardContent className="p-3 pt-1 space-y-2.5">
                          {/* Bulk Ordered Items List — specific items turn GREEN on staff approval */}
                          <div className="space-y-2">
                            {order.items.map((item) => (
                              <KitchenDishCheckpointRow
                                key={item.id}
                                item={item}
                                orderId={order.id}
                                orderMaxPrepMinutes={order.targetPrepMinutes}
                                orderStartIso={prepStartIso}
                                nowMs={currentTime}
                                busyItemKey={busyItemKey}
                                onConfirmReady={handleConfirmDishReady}
                                onDeferNotReady={handleDeferDishNotReady}
                              />
                            ))}
                          </div>

                          {/* Operational Notes */}
                          {order.notes && (
                            <div className="text-xs text-blue-800 dark:text-blue-300 bg-blue-500/10 border border-blue-500/20 rounded p-1.5 font-medium">
                              {order.notes}
                            </div>
                          )}
                        </CardContent>

                        <CardFooter className="p-3 pt-0">
                          {canReady && approvalProgress.allApproved ? (
                            <Button
                              type="button"
                              onClick={() => handleMarkReady(order)}
                              disabled={isPending || isOrderProcessing}
                              className="w-full min-h-11 h-11 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm gap-2 shadow-xs"
                            >
                              {isOrderProcessing ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Sparkles className="h-4 w-4" />
                              )}
                              All Green • Move to Ready
                            </Button>
                          ) : (
                            <div className="w-full rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-center text-xs text-muted-foreground font-semibold">
                              Waiting for staff green approval ({approvalProgress.approvedUnits}/
                              {approvalProgress.totalUnits})
                            </div>
                          )}
                        </CardFooter>
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* COLUMN 3: READY ORDERS */}
          {(activeColumnView === 'ALL' || activeColumnView === 'READY') && (
            <div className="space-y-3 flex flex-col h-full bg-muted/20 p-3 rounded-xl border">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-emerald-500" />
                  <h2 className="text-sm font-bold uppercase tracking-wider text-foreground">
                    Ready for Service
                  </h2>
                </div>
                <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-bold text-xs">
                  {boardData.readyOrders.length}
                </Badge>
              </div>

              <div className="space-y-3 flex-1 overflow-y-auto">
                {boardData.readyOrders.length === 0 ? (
                  <div className="py-12 text-center text-muted-foreground text-xs">
                    <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-muted-foreground/30" />
                    No orders waiting to be served or picked up.
                  </div>
                ) : (
                  boardData.readyOrders.map((order) => {
                    const isOrderProcessing = processingOrderId === order.id;
                    const readySla = evaluateStageSla({
                      startIso: order.readyAt || order.createdAt,
                      timeoutMinutes: order.readyTimeoutMinutes || 10,
                      nowMs: currentTime,
                    });

                    return (
                      <Card
                        key={order.id}
                        className={`border-l-4 ${getSlaCardBorderClass(
                          readySla.urgency,
                          'border-l-emerald-500'
                        )} shadow-sm bg-card hover:shadow-md transition-shadow`}
                      >
                        <CardHeader className="p-3 pb-2 space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(order)}
                              className="text-base font-black tracking-tight text-foreground hover:text-primary hover:underline cursor-pointer text-left"
                              title="View full order ticket details"
                            >
                              {order.orderNumber}
                            </button>
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={() => handlePrintKot(order)}
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                title="Print 80mm KOT"
                                aria-label={`Print KOT for ${order.orderNumber}`}
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <Badge
                                className={`font-bold text-[10px] px-2 border ${getSlaBadgeClass(
                                  readySla.urgency
                                )}`}
                              >
                                {readySla.urgency === 'overdue'
                                  ? 'OVERDUE'
                                  : readySla.urgency === 'low'
                                  ? 'DUE SOON'
                                  : 'READY'}
                              </Badge>
                            </div>
                          </div>

                          <KitchenSlaHeaderBadge
                            sla={readySla}
                            label={`${order.orderType === 'TAKEAWAY' ? 'Pickup' : order.orderType} SLA ${order.readyTimeoutMinutes || 10}m`}
                          />

                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {getOrderTypeBadge(order)}
                            {order.customerName && (
                              <span className="text-xs text-muted-foreground font-medium truncate max-w-32">
                                • {order.customerName}
                              </span>
                            )}
                            <span className="text-xs text-muted-foreground font-mono">
                              Total: {getElapsedString(order.createdAt)}
                            </span>
                          </div>
                        </CardHeader>

                        <CardContent className="p-3 pt-1 space-y-2">
                          {/* All items approved green — Ready to Serve / Pass */}
                          {isStaffView ? (
                            <div className="space-y-1">
                              {order.items.flatMap((item) => {
                                const qty = Math.max(1, item.quantity || 1);
                                const customerAttr = formatCustomerAttribution(order);
                                return Array.from({ length: qty }, (_, idx) => (
                                  <div
                                    key={`${item.id}:${idx + 1}`}
                                    className="rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-1 flex items-center justify-between gap-2 text-xs"
                                  >
                                    <span className="font-semibold text-foreground truncate">
                                      <CheckCircle2 className="h-3 w-3 inline mr-1.5 text-emerald-600 dark:text-emerald-400" />
                                      {item.itemName}
                                      {qty > 1 ? ` (${idx + 1}/${qty})` : ''}
                                      <span className="text-primary font-medium ml-1.5">
                                        by {customerAttr}
                                      </span>
                                    </span>
                                  </div>
                                ));
                              })}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              {order.items.map((item) => (
                                <div
                                  key={item.id}
                                  className="rounded-md bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-1.5 flex items-center justify-between"
                                >
                                  <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <strong>{item.quantity}×</strong>
                                    {item.itemName}
                                  </span>
                                  <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300">
                                    {item.quantity}/{item.quantity} ✓
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </CardContent>

                        <CardFooter className="p-3 pt-0">
                          {canComplete ? (
                            <Button
                              type="button"
                              onClick={() => handleCompleteOrder(order)}
                              disabled={isPending || isOrderProcessing}
                              variant="outline"
                              className="w-full min-h-11 h-11 border-emerald-500/50 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 font-bold text-sm gap-2"
                            >
                              {isOrderProcessing ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                              Pass / Complete Order
                            </Button>
                          ) : (
                            <div className="w-full text-center py-1 text-xs text-muted-foreground font-semibold flex items-center justify-center gap-1 bg-muted/40 rounded">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              Awaiting Service / Dispatch
                            </div>
                          )}
                        </CardFooter>
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* ── Insufficient Stock Warning Dialog ─────────────────────────────────── */}
      <Dialog
        open={!!shortageDialogData}
        onOpenChange={(open) => {
          if (!open) setShortageDialogData(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2 text-destructive mb-1">
              <ShieldAlert className="h-5 w-5" />
              <DialogTitle className="text-base font-bold text-foreground">
                Insufficient Inventory
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Order {shortageDialogData?.orderNumber} cannot be started because one or more required recipe ingredients have insufficient stock in this branch.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted text-muted-foreground border-b font-semibold">
                  <tr>
                    <th className="p-2">Ingredient</th>
                    <th className="p-2 text-right">Required</th>
                    <th className="p-2 text-right">Available</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {shortageDialogData?.shortages.map((s) => (
                    <tr key={s.ingredientId} className="bg-destructive/5">
                      <td className="p-2 font-semibold text-foreground">
                        {s.ingredientName}
                      </td>
                      <td className="p-2 text-right font-mono text-foreground font-bold">
                        {s.requiredQuantity} {s.unit}
                      </td>
                      <td className="p-2 text-right font-mono text-destructive font-black">
                        {s.availableQuantity} {s.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-2.5 rounded-lg bg-muted/50 border text-xs text-muted-foreground flex items-start gap-2">
              <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <span>
                Please replenish stock via a Purchase Order or Stock Adjustment before starting preparation. The order remains <strong>CONFIRMED</strong> with zero stock deducted.
              </span>
            </div>
          </div>

          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <div className="w-full space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <label className="block text-xs font-semibold text-foreground">
                Cancel this order & alert Owner to send customer recovery coupon:
              </label>
              <input
                type="text"
                value={shortageCancelReason}
                onChange={(e) => setShortageCancelReason(e.target.value)}
                placeholder="Optional extra kitchen note (e.g. Dough finished before rush)..."
                className="w-full px-2.5 py-1.5 text-xs bg-background border border-border rounded-md focus:outline-none focus:border-destructive"
              />
              <Button
                type="button"
                variant="destructive"
                disabled={isCancellingShortage}
                onClick={handleCancelShortageOrder}
                className="w-full text-xs font-bold"
              >
                {isCancellingShortage
                  ? 'Cancelling & Notifying Owner...'
                  : 'Cancel Order & Notify Owner for Coupon'}
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={isCancellingShortage}
              onClick={() => setShortageDialogData(null)}
              className="w-full text-xs font-semibold"
            >
              Acknowledge & Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Order Detail Drawer / Modal ──────────────────────────────────────── */}
      <Dialog
        open={!!detailOrder}
        onOpenChange={(open) => {
          if (!open) setDetailOrder(null);
        }}
      >
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
          {detailOrder && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center justify-between gap-2">
                  <span>Order {detailOrder.orderNumber}</span>
                  <Badge variant="outline" className="text-xs font-mono">
                    {detailOrder.orderType}
                  </Badge>
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {detailOrder.branchName} • Placed {getElapsedString(detailOrder.createdAt)} ago
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-xs">
                {detailOrder.customerName && (
                  <div className="rounded-lg bg-muted/40 p-2.5">
                    <span className="font-semibold text-muted-foreground">Customer: </span>
                    <span className="font-bold text-foreground">{detailOrder.customerName}</span>
                  </div>
                )}

                {detailOrder.deliveryNotes && (
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-2.5 text-emerald-700 dark:text-emerald-300 font-medium">
                    Delivery Note: {detailOrder.deliveryNotes}
                  </div>
                )}

                {detailOrder.notes && (
                  <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 p-2.5 text-amber-800 dark:text-amber-300 font-medium">
                    Kitchen Note: {detailOrder.notes}
                  </div>
                )}

                <div className="divide-y rounded-lg border">
                  {detailOrder.items.map((item) => (
                    <div key={item.id} className="p-2.5 flex items-start justify-between gap-2">
                      <div>
                        <span className="font-black text-primary mr-1.5">
                          {item.quantity}×
                        </span>
                        <span className="font-bold text-foreground">{item.itemName}</span>
                        {item.notes && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                            Note: {item.notes}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <DialogFooter className="flex-row gap-2">
                <Button
                  type="button"
                  onClick={() => handlePrintKot(detailOrder)}
                  className="flex-1 text-xs gap-1.5"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print KOT (80mm)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDetailOrder(null)}
                  className="flex-1 text-xs"
                >
                  Close Ticket
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Branch Out-of-Stock Quick Toggle Dialog ──────────────────────────── */}
      <Dialog open={stockModalOpen} onOpenChange={setStockModalOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              86 / Out-of-Stock Menu Toggle
            </DialogTitle>
            <DialogDescription className="text-xs">
              Instantly mark dishes Sold Out or Back in Stock for the selected kitchen branch.
            </DialogDescription>
          </DialogHeader>

          {isLoadingStock ? (
            <div className="py-10 flex items-center justify-center text-xs text-muted-foreground gap-2">
              <Loader2 className="size-4 animate-spin" />
              <span>Loading branch dishes...</span>
            </div>
          ) : (
            <div className="divide-y max-h-[55vh] overflow-y-auto border rounded-xl">
              {stockItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-3 text-xs gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-foreground truncate">{item.name}</div>
                    <div className="text-[11px] text-muted-foreground">{item.categoryName}</div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={item.isAvailable ? 'outline' : 'destructive'}
                    onClick={() => handleToggleStockItem(item)}
                    className="h-7 px-3 text-[11px] font-bold shrink-0"
                  >
                    {item.isAvailable ? 'In Stock' : 'Sold Out'}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <KotPrintReceipt order={printKotOrder} />
    </div>
  );
}
