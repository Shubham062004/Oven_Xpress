'use client';

import { useState, useEffect, useCallback, useTransition, useRef, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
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
  Flame,
  CalendarClock,
  UtensilsCrossed,
  XCircle,
  QrCode,
  WifiOff,
} from 'lucide-react';
import { KotPrintReceipt } from './kot-print-receipt';
import {
  collectActiveOrderIds,
  detectMissedOrdersOnReconnect,
  getAllOpenOrdersForKot,
  getKdsBackoffSeconds,
  KDS_BASE_POLL_SECONDS,
  KDS_SNAPSHOT_STORAGE_KEY,
} from '@/lib/kitchen/kds-resilience';
import { PickupVerificationPanel } from './pickup-verification-panel';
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
  requestKitchenOrderCancellation,
  reviewOrderCancellationRequest,
} from '@/lib/kitchen/cancellation-actions';
import {
  canDirectlyCancelOrderRole,
  CUSTOMER_CANCELLATION_REASON_PRESETS,
  validateAppropriateCancellationReason,
} from '@/lib/orders/cancellation-utils';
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
import {
  filterKitchenBoardByCategory,
  itemMatchesFoodCategory,
  mergeKitchenCategoryOptions,
} from '@/lib/kitchen/category-filter';
import {
  KITCHEN_SHIFT_LOCK_CODE,
  type StaffKitchenAccessStatus,
} from '@/lib/kitchen/shift-guard-utils';
import { KitchenShiftLockedView } from './kitchen-shift-locked-view';
import type {
  KitchenBoardData,
  KitchenCategoryOption,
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
  categories?: KitchenCategoryOption[];
  userBranchId?: string | null;
}

export function KitchenBoardClient({
  initialData,
  branches,
  categories = [],
  userBranchId,
}: KitchenBoardClientProps) {
  const user = useAuth();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [shiftLockState, setShiftLockState] = useState<StaffKitchenAccessStatus | null>(null);

  // Active board state
  const [boardData, setBoardData] = useState<KitchenBoardData>(initialData);
  const [selectedBranch, setSelectedBranch] = useState<string>(
    userBranchId || (branches.length > 0 ? branches[0].id : 'ALL')
  );
  const [orderTypeFilter, setOrderTypeFilter] = useState<string>('ALL');
  const [foodCategoryFilter, setFoodCategoryFilter] = useState<string>('ALL');
  const [activeColumnView, setActiveColumnView] = useState<
    'ALL' | 'NEW' | 'UPCOMING' | 'PREPARING' | 'READY'
  >('ALL');
  const [hideCompletedBatchItems, setHideCompletedBatchItems] = useState<boolean>(false);
  const [pickupQrOpen, setPickupQrOpen] = useState<boolean>(false);

  // Real-time ETag polling interval (~5s for serverless reliability) with offline backoff resilience
  const [isAutoRefresh, setIsAutoRefresh] = useState<boolean>(true);
  const [countdown, setCountdown] = useState<number>(KDS_BASE_POLL_SECONDS);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [consecutivePollFailures, setConsecutivePollFailures] = useState<number>(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<number>(() => Date.now());
  const boardEtagRef = useRef<string | null>(null);
  const wasOfflineRef = useRef<boolean>(false);
  const consecutiveFailuresRef = useRef<number>(0);
  const knownOrderIdsRef = useRef<Set<string>>(collectActiveOrderIds(initialData));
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
  const [shortageCancelError, setShortageCancelError] = useState<string | null>(null);
  const [isCancellingShortage, setIsCancellingShortage] = useState(false);

  // Order Detail cancellation request / approval controls
  const [detailCancelMode, setDetailCancelMode] = useState<
    'IDLE' | 'STAFF_REQUEST' | 'MANAGER_CANCEL'
  >('IDLE');
  const [detailCancelInput, setDetailCancelInput] = useState('');
  const [detailCancelError, setDetailCancelError] = useState<string | null>(null);
  const [detailCancelBusy, setDetailCancelBusy] = useState(false);

  // New Order Audio/Visual Alert, Detail Drawer & Out-of-Stock Quick Toggle
  const [isSoundMuted, setIsSoundMuted] = useState<boolean>(false);
  const [newOrderFlash, setNewOrderFlash] = useState<string | null>(null);
  const [detailOrder, setDetailOrder] = useState<KitchenOrderCardData | null>(null);
  const [stockModalOpen, setStockModalOpen] = useState<boolean>(false);
  const [stockItems, setStockItems] = useState<KitchenStockItem[]>([]);
  const [isLoadingStock, setIsLoadingStock] = useState<boolean>(false);
  const prevNewCountRef = useRef<number>(initialData.stats.newOrdersCount);

  const handleShiftLockResponse = useCallback(
    (res: {
      code?: string;
      error?: string;
      shiftAccess?: StaffKitchenAccessStatus;
    }): boolean => {
      if (res?.code !== KITCHEN_SHIFT_LOCK_CODE) {
        return false;
      }
      setIsAutoRefresh(false);
      setDetailOrder(null);
      setShortageDialogData(null);
      setStockModalOpen(false);
      setShiftLockState(
        res.shiftAccess ?? {
          allowed: false,
          phase: 'NOT_STARTED',
          reasonCode: 'NOT_CHECKED_IN',
          title: 'Kitchen Locked — Active Shift Required',
          message:
            res.error ||
            'Staff can only access Kitchen Display while checked in (locked before check-in, during lunch break, and after check-out).',
          checkInTime: null,
          lunchOutTime: null,
          lunchInTime: null,
          checkOutTime: null,
        }
      );
      toast.error(res.error || 'Kitchen access locked until checked in.');
      router.refresh();
      return true;
    },
    [router]
  );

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
        if (handleShiftLockResponse(res)) return;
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
      if (handleShiftLockResponse(res)) return;
      toast.error(res.error || 'Failed to update stock');
    }
  };

  // Fullscreen & 80mm thermal KOT print state (supports single ticket or batch Print All Open)
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [printKotOrder, setPrintKotOrder] = useState<KitchenOrderCardData | null>(null);
  const [printKotBatch, setPrintKotBatch] = useState<KitchenOrderCardData[]>([]);

  useEffect(() => {
    const cleanupPrint = () => {
      document.body.removeAttribute('data-printing-kot');
      setPrintKotOrder(null);
      setPrintKotBatch([]);
    };
    window.addEventListener('afterprint', cleanupPrint);
    return () => {
      window.removeEventListener('afterprint', cleanupPrint);
      document.body.removeAttribute('data-printing-kot');
    };
  }, []);

  const openKotOrders = useMemo(() => getAllOpenOrdersForKot(boardData), [boardData]);

  const handlePrintKot = useCallback((order: KitchenOrderCardData) => {
    document.body.setAttribute('data-printing-kot', 'true');
    setPrintKotBatch([]);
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

  const handlePrintAllOpenKots = useCallback(() => {
    const allOpen = getAllOpenOrdersForKot(boardData);
    if (allOpen.length === 0) {
      toast.info('No open orders to print right now.');
      return;
    }
    document.body.setAttribute('data-printing-kot', 'true');
    setPrintKotOrder(null);
    setPrintKotBatch(allOpen);
    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
        setTimeout(() => {
          document.body.removeAttribute('data-printing-kot');
        }, 1400);
      }, 80);
    });
  }, [boardData]);

  // Permissions & Role View Mode
  const isStaffView = user?.role === 'STAFF';
  const canStart = hasPermission(user, PERMISSIONS.KITCHEN_START);
  const canReady = hasPermission(user, PERMISSIONS.KITCHEN_READY);
  const canComplete =
    hasPermission(user, PERMISSIONS.KITCHEN_COMPLETE) ||
    hasPermission(user, PERMISSIONS.ORDER_STATUS);
  const canDirectCancel =
    canDirectlyCancelOrderRole(user?.role) &&
    (hasPermission(user, PERMISSIONS.ORDER_CANCEL) ||
      hasPermission(user, PERMISSIONS.ORDER_STATUS));
  const rolePrefix = `/${(user?.role || 'staff').toLowerCase()}`;
  const exitHref = isStaffView ? '/staff' : `${rolePrefix}/orders`;
  const exitTitle =
    isStaffView ? 'Back to Staff Dashboard' : 'Exit to Orders Dashboard';

  const availableFoodCategories = useMemo(
    () => mergeKitchenCategoryOptions(categories, boardData),
    [categories, boardData]
  );

  const visibleBoard = useMemo(
    () => filterKitchenBoardByCategory(boardData, foodCategoryFilter),
    [boardData, foodCategoryFilter]
  );

  const selectedFoodCategoryLabel =
    foodCategoryFilter === 'ALL'
      ? 'All Categories'
      : availableFoodCategories.find((c) => c.id === foodCategoryFilter)?.name || 'Category';

  // Staff separate-unit expanded queue vs Manager branch bulk demand summary
  const staffPreparingUnits = useMemo(() => {
    const units = expandOrderItemsToUnitsForStaff(visibleBoard.preparingOrders).filter(
      (unit) => itemMatchesFoodCategory(unit.item, foodCategoryFilter)
    );
    return [...units].sort((a, b) => {
      const aReady = a.unitState.prepState === 'READY';
      const bReady = b.unitState.prepState === 'READY';
      if (aReady !== bReady) return aReady ? 1 : -1;
      return 0;
    });
  }, [visibleBoard.preparingOrders, foodCategoryFilter]);

  const staffUnitMetrics = useMemo(() => {
    let pending = 0;
    let approved = 0;
    for (const unit of staffPreparingUnits) {
      if (unit.unitState.prepState === 'READY') {
        approved += 1;
      } else {
        pending += 1;
      }
    }
    return { pending, approved, total: staffPreparingUnits.length };
  }, [staffPreparingUnits]);

  const liveIstClock = useMemo(
    () =>
      new Date(currentTime).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }),
    [currentTime]
  );

  const kitchenBatchSummary = useMemo(() => {
    const scopedOrders = [
      ...visibleBoard.newOrders,
      ...visibleBoard.preparingOrders,
    ].map((ord) =>
      foodCategoryFilter === 'ALL'
        ? ord
        : {
            ...ord,
            items: ord.items.filter((it) =>
              itemMatchesFoodCategory(it, foodCategoryFilter)
            ),
          }
    );
    return aggregateBulkItemsForManager(scopedOrders);
  }, [
    visibleBoard.newOrders,
    visibleBoard.preparingOrders,
    foodCategoryFilter,
  ]);

  const visibleBatchItems = useMemo(
    () =>
      hideCompletedBatchItems
        ? kitchenBatchSummary.filter((entry) => !entry.allApproved)
        : kitchenBatchSummary,
    [kitchenBatchSummary, hideCompletedBatchItems]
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

  // Fetch kitchen orders via lightweight ETag endpoint with offline cache & backoff
  const fetchBoard = useCallback(
    async (
      branch: string = selectedBranch,
      type: string = orderTypeFilter,
      forceFull: boolean = false
    ) => {
      setIsRefreshing(true);
      let nextDelaySeconds = KDS_BASE_POLL_SECONDS;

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

        if (response.status >= 500) {
          throw new Error(`Kitchen server responded with HTTP ${response.status}`);
        }

        if (response.status === 304) {
          const recovered = wasOfflineRef.current;
          consecutiveFailuresRef.current = 0;
          wasOfflineRef.current = false;
          setConsecutivePollFailures(0);
          setIsOffline(false);
          setLastSyncedAt(Date.now());
          if (recovered) {
            toast.success('Kitchen connection restored.');
          }
          return;
        }

        const res = (await response.json()) as {
          success: boolean;
          code?: string;
          shiftAccess?: StaffKitchenAccessStatus;
          data?: KitchenBoardData;
          error?: string;
        };

        if (res.success && res.data) {
          const nextEtag = response.headers.get('etag');
          if (nextEtag) {
            boardEtagRef.current = nextEtag;
          }

          const wasOffline = wasOfflineRef.current;
          consecutiveFailuresRef.current = 0;
          wasOfflineRef.current = false;
          setConsecutivePollFailures(0);
          setIsOffline(false);
          setLastSyncedAt(Date.now());

          const missedOnReconnect = wasOffline
            ? detectMissedOrdersOnReconnect(knownOrderIdsRef.current, res.data)
            : [];

          if (missedOnReconnect.length > 0) {
            playNewOrderChime();
            const first = missedOnReconnect[missedOnReconnect.length - 1];
            setNewOrderFlash(
              `Reconnected: ${missedOnReconnect.length} missed order(s) (${first.orderNumber})`
            );
            toast.success(
              `Reconnected! Synced ${missedOnReconnect.length} order(s) placed during outage.`
            );
          } else if (res.data.stats.newOrdersCount > prevNewCountRef.current) {
            playNewOrderChime();
            const latestOrder = res.data.newOrders[res.data.newOrders.length - 1];
            setNewOrderFlash(latestOrder?.orderNumber || 'New Order');
          } else if (wasOffline) {
            toast.success('Kitchen connection restored.');
          }

          prevNewCountRef.current = res.data.stats.newOrdersCount;
          knownOrderIdsRef.current = collectActiveOrderIds(res.data);
          setBoardData(res.data);

          try {
            window.sessionStorage.setItem(
              KDS_SNAPSHOT_STORAGE_KEY,
              JSON.stringify({ savedAt: Date.now(), data: res.data })
            );
          } catch {
            // sessionStorage quota/privacy fallback ignored
          }
        } else if (handleShiftLockResponse(res)) {
          consecutiveFailuresRef.current = 0;
          wasOfflineRef.current = false;
          setConsecutivePollFailures(0);
          setIsOffline(false);
          return;
        } else {
          toast.error(res.error || 'Failed to update kitchen board');
        }
      } catch (err) {
        console.error('KDS refresh error:', err);
        const failures = consecutiveFailuresRef.current + 1;
        consecutiveFailuresRef.current = failures;
        wasOfflineRef.current = true;
        setConsecutivePollFailures(failures);
        setIsOffline(true);
        nextDelaySeconds = getKdsBackoffSeconds(failures);
      } finally {
        setIsRefreshing(false);
        setCountdown(nextDelaySeconds);
      }
    },
    [selectedBranch, orderTypeFilter, playNewOrderChime, handleShiftLockResponse]
  );

  // Sync browser offline/online events + trigger immediate reconnect sync
  useEffect(() => {
    const handleOnline = () => {
      void fetchBoard(selectedBranch, orderTypeFilter, true);
    };
    const handleOffline = () => {
      wasOfflineRef.current = true;
      setIsOffline(true);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      handleOffline();
    }
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [fetchBoard, selectedBranch, orderTypeFilter]);

  // Single-node dev SSE supplement (production Vercel instances rely on 5s ETag polling)
  useRealtime({
    enabled:
      process.env.NODE_ENV !== 'production' &&
      !(shiftLockState && !shiftLockState.allowed),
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

  // Auto-refresh ~5s ETag polling countdown loop (backs off when offline)
  useEffect(() => {
    if (!isAutoRefresh || (shiftLockState && !shiftLockState.allowed)) return;

    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          fetchBoard();
          return getKdsBackoffSeconds(consecutiveFailuresRef.current);
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isAutoRefresh, fetchBoard, shiftLockState]);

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
            setShortageCancelError(null);
            setShortageDialogData({
              orderId: order.id,
              orderNumber: order.orderNumber,
              shortages: res.data.shortages,
            });
          } else if (handleShiftLockResponse(res)) {
            return;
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
        } else if (handleShiftLockResponse(res)) {
          return;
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
        } else if (handleShiftLockResponse(res)) {
          return;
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
      } else if (handleShiftLockResponse(res)) {
        return;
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
      } else if (handleShiftLockResponse(res)) {
        return;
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

    if (!canDirectCancel) {
      // STAFF: submit cancellation request for Branch Manager & Owner approval (does NOT cancel order)
      setShortageCancelError(null);
      setIsCancellingShortage(true);
      try {
        const res = await requestKitchenOrderCancellation({
          orderId: shortageDialogData.orderId,
          staffNote: shortageCancelReason,
          shortages: shortageDialogData.shortages,
        });
        if (res.success) {
          toast.success(
            res.message ||
              `Cancellation request sent to Branch Manager & Owner for #${shortageDialogData.orderNumber}.`
          );
          setShortageDialogData(null);
          setShortageCancelReason('');
          void fetchBoard(selectedBranch, orderTypeFilter, true);
        } else if (handleShiftLockResponse(res)) {
          return;
        } else {
          setShortageCancelError(res.error || 'Failed to submit cancellation request');
          toast.error(res.error || 'Failed to submit cancellation request');
        }
      } catch {
        toast.error('Failed to send cancellation request');
      } finally {
        setIsCancellingShortage(false);
      }
      return;
    }

    // BRANCH MANAGER / OWNER: direct cancellation requires an appropriate customer-facing reason
    const reasonCheck = validateAppropriateCancellationReason(shortageCancelReason);
    if (!reasonCheck.ok) {
      setShortageCancelError(reasonCheck.error);
      return;
    }

    setShortageCancelError(null);
    setIsCancellingShortage(true);
    try {
      const res = await cancelUnfulfillableKitchenOrder({
        orderId: shortageDialogData.orderId,
        reason: reasonCheck.reason,
        shortages: shortageDialogData.shortages,
      });
      if (res.success) {
        toast.success(
          `Order #${shortageDialogData.orderNumber} cancelled with customer reason.`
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
      } else if (handleShiftLockResponse(res)) {
        return;
      } else {
        setShortageCancelError(res.error || 'Failed to cancel unfulfillable order');
        toast.error(res.error || 'Failed to cancel unfulfillable order');
      }
    } catch {
      toast.error('Failed to cancel order');
    } finally {
      setIsCancellingShortage(false);
    }
  };

  const openOrderDetailModal = (order: KitchenOrderCardData) => {
    setDetailCancelMode('IDLE');
    setDetailCancelInput('');
    setDetailCancelError(null);
    setDetailOrder(order);
  };

  const handleDetailCancellationSubmit = async () => {
    if (!detailOrder || detailCancelBusy) return;

    if (!canDirectCancel) {
      if (detailCancelInput.trim().length < 3) {
        setDetailCancelError('Please enter a short internal reason (at least 3 characters).');
        return;
      }
      setDetailCancelError(null);
      setDetailCancelBusy(true);
      try {
        const res = await requestKitchenOrderCancellation({
          orderId: detailOrder.id,
          staffNote: detailCancelInput.trim(),
        });
        if (res.success) {
          toast.success(res.message || 'Cancellation request sent to Branch Manager & Owner.');
          setDetailOrder(null);
          setDetailCancelMode('IDLE');
          setDetailCancelInput('');
          void fetchBoard(selectedBranch, orderTypeFilter, true);
        } else if (handleShiftLockResponse(res)) {
          return;
        } else {
          setDetailCancelError(res.error || 'Failed to send cancellation request');
        }
      } finally {
        setDetailCancelBusy(false);
      }
      return;
    }

    const reasonCheck = validateAppropriateCancellationReason(detailCancelInput);
    if (!reasonCheck.ok) {
      setDetailCancelError(reasonCheck.error);
      return;
    }

    setDetailCancelError(null);
    setDetailCancelBusy(true);
    try {
      const res = detailOrder.pendingCancellationRequest
        ? await reviewOrderCancellationRequest({
            requestId: detailOrder.pendingCancellationRequest.id,
            decision: 'APPROVED',
            customerReason: reasonCheck.reason,
          })
        : await cancelUnfulfillableKitchenOrder({
            orderId: detailOrder.id,
            reason: reasonCheck.reason,
          });

      if (res.success) {
        toast.success(`Order #${detailOrder.orderNumber} cancelled.`);
        setDetailOrder(null);
        setDetailCancelMode('IDLE');
        setDetailCancelInput('');
        void fetchBoard(selectedBranch, orderTypeFilter, true);
      } else if (handleShiftLockResponse(res)) {
        return;
      } else {
        setDetailCancelError(res.error || 'Could not cancel order');
      }
    } finally {
      setDetailCancelBusy(false);
    }
  };

  const handleDetailRejectCancellationRequest = async () => {
    if (!detailOrder?.pendingCancellationRequest || detailCancelBusy) return;
    setDetailCancelBusy(true);
    try {
      const res = await reviewOrderCancellationRequest({
        requestId: detailOrder.pendingCancellationRequest.id,
        decision: 'REJECTED',
      });
      if (res.success) {
        toast.success(res.message || 'Cancellation request rejected — order stays active.');
        setDetailOrder(null);
        setDetailCancelMode('IDLE');
        setDetailCancelInput('');
        void fetchBoard(selectedBranch, orderTypeFilter, true);
      } else {
        toast.error(res.error || 'Could not reject request');
      }
    } finally {
      setDetailCancelBusy(false);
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

  if (shiftLockState && !shiftLockState.allowed) {
    return (
      <KitchenShiftLockedView access={shiftLockState} userName={user?.name} />
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col select-none">
      {/* ── Two-Tier Operational KDS Command Header ─────────────────────────── */}
      <header className="sticky top-0 z-30 bg-sidebar/95 backdrop-blur-sm border-b border-border">
        {/* Top Row: Station Identity & Global Utilities */}
        <div className="px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Branding, Mode Pill & Branch */}
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 min-w-0">
            <Link
              href={exitHref}
              className="flex items-center gap-2.5 text-foreground hover:opacity-85 transition-opacity min-w-0"
              title={exitTitle}
            >
              <div className="relative size-9 rounded-lg overflow-hidden bg-white/95 dark:bg-card border border-border shrink-0 flex items-center justify-center">
                <Image
                  src="/logo.png"
                  alt="Oven Xpress"
                  fill
                  sizes="36px"
                  className="object-contain p-1"
                  priority
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-sm sm:text-base font-black tracking-tight uppercase">
                    Oven Xpress
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 uppercase tracking-wider">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                    KDS Live
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase border ${
                      isStaffView
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-primary/15 text-primary border-primary/30'
                    }`}
                  >
                    {isStaffView ? 'Station Unit View' : 'Supervisor Bulk View'}
                  </span>
                </div>
                <span className="text-[11px] text-muted-foreground block -mt-0.5 truncate">
                  Kitchen Display System
                </span>
              </div>
            </Link>

            {/* Assigned Branch Pill or Multi-Branch Switcher */}
            <div className="flex items-center gap-1.5 sm:pl-3 sm:border-l border-border/70">
              <Building2 className="h-3.5 w-3.5 text-primary shrink-0" />
              {userBranchId ? (
                <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-muted/50 border border-border/60 text-foreground truncate max-w-36 sm:max-w-44">
                  {branches.find((b) => b.id === userBranchId)?.name || 'Assigned Branch'}
                </span>
              ) : (
                <Select value={selectedBranch} onValueChange={(val) => { if (val) handleBranchChange(val); }}>
                  <SelectTrigger className="h-8 text-xs w-40 sm:w-48 font-semibold bg-muted/50 border-border/60 rounded-lg">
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

          {/* Right: Live Clock, Sync Controls, Out-of-Stock, Operator & Navigation */}
          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            {/* Live IST Clock */}
            <div
              suppressHydrationWarning
              className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-muted/40 border border-border/60 font-mono text-xs font-bold tabular-nums text-foreground"
              title="Current kitchen time (IST)"
            >
              <Clock className="h-3.5 w-3.5 text-primary" />
              <span>{liveIstClock} IST</span>
            </div>

            {/* Auto-Refresh Poll Status Toggle */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsAutoRefresh(!isAutoRefresh)}
              className="h-8 px-2.5 rounded-xl text-xs gap-1.5 shrink-0 border-border/70 bg-background/60 cursor-pointer"
              title={isAutoRefresh ? 'Pause 5s live sync' : 'Resume 5s live sync'}
            >
              {isAutoRefresh ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="font-mono font-bold tabular-nums">{countdown}s</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5 text-amber-500" />
                  <span className="font-semibold">Paused</span>
                </>
              )}
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handlePrintAllOpenKots}
              disabled={openKotOrders.length === 0}
              className="h-8 px-2.5 rounded-xl text-xs gap-1.5 shrink-0 border-border/70 bg-background/60 cursor-pointer"
              title="Print 80mm thermal KOTs for all open orders (Paper Fallback)"
            >
              <Printer className="h-3.5 w-3.5 text-primary" />
              <span className="hidden md:inline font-semibold">
                Print All Open ({openKotOrders.length})
              </span>
            </Button>

            {/* Out-of-Stock Quick Toggle */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPickupQrOpen(true)}
              className="h-8 px-2.5 rounded-xl text-xs gap-1.5 shrink-0 border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
              title="Verify customer counter pickup QR or short code"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span className="hidden md:inline font-semibold">Pickup QR</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={openStockDrawer}
              className="h-8 px-2.5 rounded-xl text-xs gap-1.5 shrink-0 border-border/70 bg-background/60 cursor-pointer"
              title="Mark dishes Sold Out for this branch"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
              <span className="hidden md:inline font-semibold">Out of Stock</span>
            </Button>

            {/* Utility Icon Dock */}
            <div className="flex items-center rounded-xl border border-border/70 bg-muted/30 p-0.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsSoundMuted((m) => !m)}
                className="h-7 w-7 p-0 rounded-lg shrink-0 cursor-pointer"
                title={isSoundMuted ? 'Unmute order chime' : 'Mute order chime'}
                aria-label={isSoundMuted ? 'Unmute order chime' : 'Mute order chime'}
              >
                {isSoundMuted ? (
                  <VolumeX className="h-3.5 w-3.5 text-muted-foreground" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-emerald-500" />
                )}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => void fetchBoard(selectedBranch, orderTypeFilter, true)}
                disabled={isRefreshing}
                className="h-7 w-7 p-0 rounded-lg shrink-0 cursor-pointer"
                title="Refresh Queue Now"
                aria-label="Refresh kitchen queue"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-primary' : ''}`}
                />
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={toggleFullscreen}
                className="h-7 w-7 p-0 rounded-lg hidden sm:flex shrink-0 cursor-pointer"
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>

            {/* Operator Chip */}
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-muted/50 border border-border/60 text-xs">
              <User className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="font-semibold text-foreground max-w-28 truncate">
                {user.name}
              </span>
            </div>

            {/* Back to Dashboard / Orders */}
            <Link
              href={exitHref}
              className="inline-flex items-center gap-1.5 h-8 text-xs font-semibold text-muted-foreground hover:text-foreground px-2.5 rounded-xl border border-border/60 bg-background/60 hover:bg-muted transition-colors shrink-0"
              title={exitTitle}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{isStaffView ? 'Dashboard' : 'Exit'}</span>
            </Link>

            {/* Kitchen Logout */}
            <form action={logoutAction} className="shrink-0">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 h-8 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/15 px-2.5 rounded-xl border border-red-500/25 transition-colors cursor-pointer"
                title="Logout"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </form>
          </div>
        </div>

        {/* Sub-Toolbar: Stage Queue Filter Tabs & Service Type Pills */}
        <div className="px-3 sm:px-5 py-2 bg-muted/25 border-t border-border/50 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          {/* Stage Switcher Tabs */}
          <div className="grid grid-cols-5 sm:flex items-center gap-1 bg-background/70 p-1 rounded-xl border border-border/70 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => setActiveColumnView('ALL')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeColumnView === 'ALL'
                  ? 'bg-card shadow-xs text-foreground ring-1 ring-border/70'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>All</span>
              <Badge
                variant="secondary"
                className="h-4 sm:h-5 px-1.5 text-[10px] sm:text-[11px] font-bold tabular-nums"
              >
                {visibleBoard.stats.totalActiveCount}
              </Badge>
            </button>

            <button
              type="button"
              onClick={() => setActiveColumnView('NEW')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeColumnView === 'NEW'
                  ? 'bg-amber-500 text-stone-950 shadow-xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>New</span>
              <Badge
                className={`h-4 sm:h-5 px-1.5 text-[10px] sm:text-[11px] font-bold tabular-nums border-0 ${
                  activeColumnView === 'NEW'
                    ? 'bg-stone-950/20 text-stone-950'
                    : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                }`}
              >
                {visibleBoard.stats.newOrdersCount}
              </Badge>
            </button>

            <button
              type="button"
              onClick={() => setActiveColumnView('UPCOMING')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeColumnView === 'UPCOMING'
                  ? 'bg-secondary border border-border text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span className="truncate">Scheduled</span>
              <Badge
                className={`h-4 sm:h-5 px-1.5 text-[10px] sm:text-[11px] font-bold tabular-nums border-0 ${
                  activeColumnView === 'UPCOMING'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary text-muted-foreground'
                }`}
              >
                {visibleBoard.stats.upcomingOrdersCount}
              </Badge>
            </button>

            <button
              type="button"
              onClick={() => setActiveColumnView('PREPARING')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeColumnView === 'PREPARING'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>Prep</span>
              <Badge
                className={`h-4 sm:h-5 px-1.5 text-[10px] sm:text-[11px] font-bold tabular-nums border-0 ${
                  activeColumnView === 'PREPARING'
                    ? 'bg-black/20 text-white'
                    : 'bg-primary/20 text-primary'
                }`}
              >
                {isStaffView ? staffUnitMetrics.total : visibleBoard.stats.preparingOrdersCount}
              </Badge>
            </button>

            <button
              type="button"
              onClick={() => setActiveColumnView('READY')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeColumnView === 'READY'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>Ready</span>
              <Badge
                className={`h-4 sm:h-5 px-1.5 text-[10px] sm:text-[11px] font-bold tabular-nums border-0 ${
                  activeColumnView === 'READY'
                    ? 'bg-white/20 text-white'
                    : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {visibleBoard.stats.readyOrdersCount}
              </Badge>
            </button>
          </div>

          {/* Right: Staff Metrics + Food Category Dropdown + Order Type Filter Pills */}
          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2">
            {isStaffView && staffUnitMetrics.total > 0 && (
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-background/70 border border-border/70 text-[11px] font-bold tabular-nums">
                <span className="inline-flex items-center gap-1 text-primary">
                  <Flame className="h-3.5 w-3.5" />
                  {staffUnitMetrics.pending} cooking
                </span>
                <span className="text-border">•</span>
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {staffUnitMetrics.approved} green
                </span>
              </div>
            )}

            {/* Food Category Filter (Pizza, Burger, Breads, Sides, etc.) */}
            <div className="flex items-center gap-1.5">
              <Select
                value={foodCategoryFilter}
                onValueChange={(val) => {
                  if (val) setFoodCategoryFilter(val);
                }}
              >
                <SelectTrigger
                  aria-label="Filter by food category"
                  className={`h-8 text-xs font-bold rounded-xl w-40 sm:w-44 bg-background/80 ${
                    foodCategoryFilter !== 'ALL'
                      ? 'border-primary/60 text-primary'
                      : 'border-border/70'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 truncate">
                    <UtensilsCrossed className="h-3.5 w-3.5 text-primary shrink-0" />
                    <SelectValue placeholder="All Categories">
                      {() => selectedFoodCategoryLabel}
                    </SelectValue>
                  </div>
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="ALL" label="All Categories" className="text-xs font-semibold">
                    All Categories
                  </SelectItem>
                  {availableFoodCategories.map((cat) => (
                    <SelectItem
                      key={cat.id}
                      value={cat.id}
                      label={cat.name}
                      className="text-xs font-medium"
                    >
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {foodCategoryFilter !== 'ALL' && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setFoodCategoryFilter('ALL')}
                  className="h-8 px-2 text-[11px] font-bold text-primary hover:bg-primary/10 rounded-xl cursor-pointer"
                >
                  Reset
                </Button>
              )}
            </div>

            <div
              role="group"
              aria-label="Filter by order type"
              className="flex items-center gap-1 bg-background/70 p-1 rounded-xl border border-border/70"
            >
              {[
                { value: 'ALL', label: 'All Types' },
                { value: OrderType.TAKEAWAY, label: 'Pickup' },
                { value: OrderType.DINE_IN, label: 'Dine-In' },
                { value: OrderType.DELIVERY, label: 'Delivery' },
              ].map((tab) => {
                const active = orderTypeFilter === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => handleTypeChange(tab.value)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-foreground text-background shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </header>

      {/* Visual Alert Flash on New Order */}
      {newOrderFlash && (
        <div
          role="status"
          className="bg-amber-500 text-stone-950 px-4 py-2 text-xs font-extrabold flex items-center justify-between border-b border-amber-600/40"
        >
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-stone-950 opacity-50" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-stone-950" />
            </span>
            <BellRing className="size-4 shrink-0" />
            <span>Incoming Kitchen Ticket: {newOrderFlash}</span>
          </div>
          <button
            type="button"
            onClick={() => setNewOrderFlash(null)}
            className="rounded-md bg-stone-950/15 hover:bg-stone-950/25 px-2.5 py-0.5 font-bold cursor-pointer transition-colors"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Live SLA Health & Per-Dish Alert Strip */}
      {(slaSummary.overdueCount > 0 || slaSummary.lowCount > 0 || slaSummary.dishAlertCount > 0) && (
        <div
          role="status"
          className={`px-4 py-2 border-b text-xs font-bold flex flex-wrap items-center gap-3 ${
            slaSummary.overdueCount > 0
              ? 'bg-red-500/12 border-red-500/30 text-red-700 dark:text-red-300'
              : 'bg-amber-500/12 border-amber-500/30 text-amber-800 dark:text-amber-300'
          }`}
        >
          {slaSummary.overdueCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-red-500/15 border border-red-500/30">
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              Overdue SLA: {slaSummary.overdueCount}
            </span>
          )}
          {slaSummary.lowCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              Low Time: {slaSummary.lowCount}
            </span>
          )}
          {slaSummary.dishAlertCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-background/60 border border-border/60">
              Dish Readiness Alerts: {slaSummary.dishAlertCount}
            </span>
          )}
        </div>
      )}

      {/* ── Main KDS Board Grid ──────────────────────────────────────────────── */}
      <main className="flex-1 p-3 sm:p-4 overflow-x-auto space-y-4">
        {isOffline && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
          >
            <div className="flex items-center gap-2.5 text-red-700 dark:text-red-300 font-semibold">
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>
                Offline, retrying in {countdown}s — keeping last known orders synced at{' '}
                {new Date(lastSyncedAt).toLocaleTimeString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: true,
                })}
                {consecutivePollFailures > 0 ? ` (attempt #${consecutivePollFailures})` : ''}.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void fetchBoard(selectedBranch, orderTypeFilter, true)}
                className="h-8 rounded-lg border-red-500/40 bg-background text-xs font-semibold gap-1.5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                Retry Now
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handlePrintAllOpenKots}
                disabled={openKotOrders.length === 0}
                className="h-8 rounded-lg border-red-500/40 bg-background text-xs font-semibold gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                Print All Open Orders ({openKotOrders.length})
              </Button>
            </div>
          </div>
        )}
        {/* TABLET KDS BATCHING BAR: AGGREGATED CONFIRMED + PREPARING ITEMS BY VARIANT */}
        {kitchenBatchSummary.length > 0 && (
          <section
            aria-label="Active Kitchen Prep Batch Summary"
            className="rounded-xl border border-border bg-card p-3 sm:p-4 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-foreground">
                  Kitchen Batch Summary (Confirmed &amp; Preparing)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setHideCompletedBatchItems((v) => !v)}
                aria-pressed={hideCompletedBatchItems}
                className={`px-3 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                  hideCompletedBatchItems
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted/50 text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {hideCompletedBatchItems ? 'Showing Pending Only' : 'Hide Completed Items'}
              </button>
            </div>
            {visibleBatchItems.length === 0 ? (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold py-1">
                All batched prep items in current orders are approved green!
              </p>
            ) : (
              <div className="flex flex-wrap gap-2.5">
                {visibleBatchItems.map((entry) => (
                  <div
                    key={entry.key}
                    className={`inline-flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs sm:text-sm font-bold transition-colors ${
                      entry.allApproved
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                        : entry.approvedUnits > 0
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-200'
                          : 'bg-background border-border text-foreground'
                    }`}
                  >
                    <span className="font-black text-sm sm:text-base">
                      {entry.displayName} &times;{entry.totalQuantity}
                    </span>
                    <span
                      className={`font-mono text-[11px] px-2 py-0.5 rounded-md ${
                        entry.allApproved
                          ? 'bg-emerald-600 text-white'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {entry.approvedUnits}/{entry.totalQuantity}{' '}
                      {entry.allApproved ? '✓' : 'ready'}
                    </span>
                    <span className="text-[11px] opacity-75">
                      ({entry.orderCount} {entry.orderCount === 1 ? 'order' : 'orders'})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* UPCOMING SCHEDULED ORDERS SECTION (auto-promotes to New Orders at scheduledFor - prep - 5m) */}
        {(activeColumnView === 'UPCOMING' ||
          (activeColumnView === 'ALL' && visibleBoard.upcomingOrders.length > 0)) && (
          <section className="rounded-xl border border-border bg-card overflow-hidden">
            <div className="px-4 py-3 bg-secondary/60 border-b border-border flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25 shrink-0">
                  <CalendarClock className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-foreground">
                    Scheduled Orders
                  </h2>
                </div>
              </div>
              <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-mono font-bold text-xs tabular-nums">
                {visibleBoard.upcomingOrders.length}
              </Badge>
            </div>

            {visibleBoard.upcomingOrders.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-secondary border border-border text-muted-foreground">
                  <CalendarClock className="h-5 w-5" />
                </div>
                <p className="text-xs font-bold text-foreground">No Scheduled Orders Queued</p>
              </div>
            ) : (
              <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {visibleBoard.upcomingOrders.map((order) => {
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
                      className="rounded-xl border border-border border-l-4 border-l-amber-500 bg-secondary/40 overflow-hidden py-0 gap-0"
                    >
                      <CardHeader className="p-3.5 pb-2.5 bg-secondary/70 border-b border-dashed border-border space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailOrder(order)}
                            className="font-mono text-sm font-black text-foreground hover:text-primary hover:underline cursor-pointer text-left"
                          >
                            {order.orderNumber}
                          </button>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => handlePrintKot(order)}
                              className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                              title="Print 80mm KOT"
                              aria-label={`Print KOT for ${order.orderNumber}`}
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                            <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px] font-mono font-bold">
                              {scheduledDisplay} IST
                            </Badge>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {getOrderTypeBadge(order)}
                          {order.customerName && (
                            <span className="text-xs font-semibold text-foreground truncate">
                              • {order.customerName}
                            </span>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent className="p-3.5 text-xs space-y-1.5">
                        {order.items.map((item) => (
                          <div key={item.id} className="font-semibold text-foreground">
                            <span className="text-primary font-black mr-1.5">
                              {item.quantity}×
                            </span>
                            {item.itemName}
                          </div>
                        ))}
                        <p className="text-[11px] text-muted-foreground pt-1 border-t border-border">
                          Enters New Orders {order.targetPrepMinutes + 5}m before slot
                        </p>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 w-full items-start">
          {/* COLUMN 1: NEW / CONFIRMED ORDERS */}
          {(activeColumnView === 'ALL' || activeColumnView === 'NEW') && (
            <section className="flex flex-col rounded-xl border border-border bg-card/50 md:min-h-[calc(100vh-14.5rem)] overflow-hidden">
              <div className="px-4 py-3 bg-card/70 border-b border-border/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500 shrink-0 ring-4 ring-amber-500/15" />
                  <div className="min-w-0">
                    <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-foreground">
                      New Orders
                    </h2>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {isStaffView ? 'Verify items & start prep' : 'Confirmed tickets awaiting kitchen start'}
                    </p>
                  </div>
                </div>
                <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-mono font-bold text-xs tabular-nums shrink-0">
                  {visibleBoard.newOrders.length}
                </Badge>
              </div>

              <div className="p-3 sm:p-3.5 space-y-3 flex-1 overflow-y-auto">
                {visibleBoard.newOrders.length === 0 ? (
                  <div className="h-full min-h-60 flex flex-col items-center justify-center text-center px-4 py-10 space-y-2.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500/80">
                      <ChefHat className="h-6 w-6" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-foreground">
                        {foodCategoryFilter !== 'ALL'
                          ? `No ${selectedFoodCategoryLabel} Tickets Waiting`
                          : 'No New Orders Waiting'}
                      </p>
                      <p className="text-[11px] text-muted-foreground max-w-52">
                        Incoming customer tickets sync automatically every 5 seconds.
                      </p>
                    </div>
                  </div>
                ) : (
                  visibleBoard.newOrders.map((order) => {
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
                        className={`rounded-2xl border-l-4 ${getSlaCardBorderClass(
                          newOrderSla.urgency,
                          'border-l-amber-500'
                        )} shadow-xs bg-card hover:shadow-md transition-all overflow-hidden`}
                      >
                        <CardHeader className="p-3.5 pb-2.5 bg-muted/25 border-b border-dashed border-border/60 space-y-2">
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(order)}
                              className="font-mono text-sm sm:text-base font-black tracking-tight px-2 py-0.5 rounded-md bg-background/80 border border-border/70 text-foreground hover:border-primary/60 hover:text-primary cursor-pointer text-left transition-colors"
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
                                className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                                title="Print 80mm KOT"
                                aria-label={`Print KOT for ${order.orderNumber}`}
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <span
                                className={`text-xs font-mono tabular-nums font-bold px-2 py-0.5 rounded-md border ${getElapsedUrgencyStyle(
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
                            label={`Accept ${getNewOrderTimeoutMinutes(order.targetPrepMinutes)}m • Max ${order.targetPrepMinutes}m`}
                          />
                          {order.pendingCancellationRequest && (
                            <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                              <span className="truncate">
                                Cancel requested by {order.pendingCancellationRequest.requestedByName}
                              </span>
                              <span className="text-[10px] uppercase tracking-wider shrink-0 font-bold">
                                Pending Manager
                              </span>
                            </div>
                          )}
                          {unstartedDelayedItems.length > 0 && (
                            <div className="rounded-xl bg-red-500/15 border border-red-500/35 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300 space-y-0.5">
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
                              <span className="inline-flex items-center gap-1 text-xs text-foreground font-semibold truncate max-w-40">
                                <User className="h-3 w-3 text-primary shrink-0" />
                                <span className="truncate">{order.customerName}</span>
                              </span>
                            )}
                          </div>
                        </CardHeader>

                        <CardContent className="p-3.5 space-y-2.5">
                          {/* Ordered Items List: Separate per unit for STAFF, Bulk for Manager/Owner */}
                          {isStaffView ? (
                            <div className="space-y-1.5">
                              {order.items.flatMap((item) => {
                                const qty = Math.max(1, item.quantity || 1);
                                const customerAttr = formatCustomerAttribution(order);
                                return Array.from({ length: qty }, (_, idx) => (
                                  <div
                                    key={`${item.id}:${idx + 1}`}
                                    className="rounded-xl bg-muted/30 border border-border/60 px-2.5 py-2 space-y-1"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <span className="text-sm font-bold text-foreground">
                                          {item.itemName}
                                        </span>
                                        {qty > 1 && (
                                          <span className="ml-1.5 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                                            {idx + 1}/{qty}
                                          </span>
                                        )}
                                        <span className="block text-[11px] font-semibold text-primary mt-0.5">
                                          by {customerAttr}
                                        </span>
                                      </div>
                                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-background text-muted-foreground border border-border/60 shrink-0 tabular-nums">
                                        {item.preparationTimeMinutes > 0
                                          ? item.preparationTimeMinutes
                                          : 1}
                                        m
                                      </span>
                                    </div>
                                    {item.notes && idx === 0 && (
                                      <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded-md px-2 py-0.5 inline-block">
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
                                      <span className="text-sm font-black text-amber-600 dark:text-amber-400 shrink-0 tabular-nums">
                                        {item.quantity}×
                                      </span>
                                      <span className="text-sm font-bold text-foreground">
                                        {item.itemName}
                                      </span>
                                      <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/60 tabular-nums">
                                        {item.preparationTimeMinutes > 0 ? item.preparationTimeMinutes : 1}m
                                      </span>
                                    </div>

                                    {!item.hasRecipe && (
                                      <span
                                        className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground uppercase font-semibold shrink-0"
                                        title="No Recipe/BOM configured for this item"
                                      >
                                        No BOM
                                      </span>
                                    )}
                                  </div>

                                  {item.notes && (
                                    <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded-md px-2 py-0.5 mt-1 inline-block">
                                      Note: {item.notes}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Order Operational Notes */}
                          {order.notes && (
                            <div className="text-xs text-blue-800 dark:text-blue-300 bg-blue-500/10 border border-blue-500/20 rounded-xl p-2 font-medium">
                              {order.notes}
                            </div>
                          )}

                          {order.deliveryNotes && (
                            <div className="text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2 font-medium">
                              Delivery: {order.deliveryNotes}
                            </div>
                          )}
                        </CardContent>

                        <CardFooter className="p-3.5 pt-0">
                          {canStart ? (
                            <Button
                              type="button"
                              onClick={() => handleStartPreparing(order)}
                              disabled={isPending || isOrderProcessing}
                              className="w-full min-h-11 h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-xs sm:text-sm gap-2 shadow-xs cursor-pointer"
                            >
                              {isOrderProcessing ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  Starting Prep...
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
            </section>
          )}

          {/* COLUMN 2: PREPARING ORDERS */}
          {(activeColumnView === 'ALL' || activeColumnView === 'PREPARING') && (
            <section className="flex flex-col rounded-xl border border-border bg-card/50 md:min-h-[calc(100vh-14.5rem)] overflow-hidden">
              <div className="px-4 py-3 bg-card/70 border-b border-border/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="h-2.5 w-2.5 rounded-full bg-primary shrink-0 ring-4 ring-primary/15" />
                  <div className="min-w-0">
                    <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-foreground">
                      {isStaffView ? 'Items In Preparation' : 'In Preparation (Bulk)'}
                    </h2>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {isStaffView
                        ? 'Individual unit chits — mark green when ready'
                        : 'Bulk order view — moves to Ready when all units green'}
                    </p>
                  </div>
                </div>
                <Badge className="bg-primary/15 text-primary border border-primary/30 font-mono font-bold text-xs tabular-nums shrink-0">
                  {isStaffView
                    ? `${staffPreparingUnits.length} ${staffPreparingUnits.length === 1 ? 'item' : 'items'}`
                    : visibleBoard.preparingOrders.length}
                </Badge>
              </div>

              <div className="p-3 sm:p-3.5 space-y-3 flex-1 overflow-y-auto">
                {(isStaffView ? staffPreparingUnits.length === 0 : visibleBoard.preparingOrders.length === 0) ? (
                  <div className="h-full min-h-60 flex flex-col items-center justify-center text-center px-4 py-10 space-y-2.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 border border-primary/20 text-primary/80">
                      <Flame className="h-6 w-6" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-foreground">
                        {foodCategoryFilter !== 'ALL'
                          ? `No ${selectedFoodCategoryLabel} In Preparation`
                          : isStaffView
                            ? 'Prep Station Clear'
                            : 'Nothing Currently Cooking'}
                      </p>
                      <p className="text-[11px] text-muted-foreground max-w-56">
                        {isStaffView
                          ? 'Dishes appear separately here once an order starts preparing.'
                          : 'Active bulk orders will track live staff approvals here.'}
                      </p>
                    </div>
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
                      onOpenOrderDetail={openOrderDetailModal}
                      onPrintKot={handlePrintKot}
                    />
                  ))
                ) : (
                  /* BRANCH MANAGER / OWNER VIEW: Bulk items turning GREEN as staff approve each unit */
                  visibleBoard.preparingOrders.map((order) => {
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
                        className={`rounded-2xl border-l-4 ${
                          approvalProgress.allApproved
                            ? 'border-l-emerald-500 ring-1 ring-emerald-500/40 bg-emerald-500/5'
                            : getSlaCardBorderClass(
                                prepSla.urgency,
                                'border-l-primary'
                              )
                        } shadow-xs bg-card hover:shadow-md transition-all overflow-hidden`}
                      >
                        <CardHeader className="p-3.5 pb-2.5 bg-muted/25 border-b border-dashed border-border/60 space-y-2">
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(order)}
                              className="font-mono text-sm sm:text-base font-black tracking-tight px-2 py-0.5 rounded-md bg-background/80 border border-border/70 text-foreground hover:border-primary/60 hover:text-primary cursor-pointer text-left transition-colors"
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
                                className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                                title="Print 80mm KOT"
                                aria-label={`Print KOT for ${order.orderNumber}`}
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <span
                                className={`text-xs font-mono tabular-nums font-bold px-2 py-0.5 rounded-md border ${getElapsedUrgencyStyle(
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
                          {order.pendingCancellationRequest && (
                            <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                              <span className="truncate">
                                Cancel requested by {order.pendingCancellationRequest.requestedByName}
                              </span>
                              <span className="text-[10px] uppercase tracking-wider shrink-0 font-bold">
                                Pending Manager
                              </span>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                            <div className="flex items-center gap-1.5">
                              {getOrderTypeBadge(order)}
                              {order.customerName && (
                                <span className="text-xs text-foreground font-semibold truncate max-w-28">
                                  • {order.customerName}
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                              {approvalProgress.approvedUnits}/{approvalProgress.totalUnits} green
                            </span>
                          </div>
                        </CardHeader>

                        <CardContent className="p-3.5 space-y-2.5">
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
                            <div className="text-xs text-blue-800 dark:text-blue-300 bg-blue-500/10 border border-blue-500/20 rounded-xl p-2 font-medium">
                              {order.notes}
                            </div>
                          )}
                        </CardContent>

                        <CardFooter className="p-3.5 pt-0">
                          {canReady && approvalProgress.allApproved ? (
                            <Button
                              type="button"
                              onClick={() => handleMarkReady(order)}
                              disabled={isPending || isOrderProcessing}
                              className="w-full min-h-11 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm gap-2 shadow-xs cursor-pointer"
                            >
                              {isOrderProcessing ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Sparkles className="h-4 w-4" />
                              )}
                              All Green • Move to Ready
                            </Button>
                          ) : (
                            <div className="w-full rounded-xl border border-border/70 bg-muted/40 px-3 py-2.5 text-center text-xs text-muted-foreground font-semibold tabular-nums">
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
            </section>
          )}

          {/* COLUMN 3: READY ORDERS */}
          {(activeColumnView === 'ALL' || activeColumnView === 'READY') && (
            <section className="flex flex-col rounded-xl border border-border bg-card/50 md:min-h-[calc(100vh-14.5rem)] overflow-hidden">
              <div className="px-4 py-3 bg-card/70 border-b border-border/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0 ring-4 ring-emerald-500/15" />
                  <div className="min-w-0">
                    <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-foreground">
                      Ready for Service
                    </h2>
                    <p className="text-[11px] text-muted-foreground truncate">
                      All items green — verify ticket & hand over
                    </p>
                  </div>
                </div>
                <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-mono font-bold text-xs tabular-nums shrink-0">
                  {visibleBoard.readyOrders.length}
                </Badge>
              </div>

              <div className="p-3 sm:p-3.5 space-y-3 flex-1 overflow-y-auto">
                {visibleBoard.readyOrders.length === 0 ? (
                  <div className="h-full min-h-60 flex flex-col items-center justify-center text-center px-4 py-10 space-y-2.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500/80">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-foreground">
                        {foodCategoryFilter !== 'ALL'
                          ? `No ${selectedFoodCategoryLabel} Ready`
                          : 'Pass Counter Clear'}
                      </p>
                      <p className="text-[11px] text-muted-foreground max-w-56">
                        Orders move here once every dish is approved green by the kitchen.
                      </p>
                    </div>
                  </div>
                ) : (
                  visibleBoard.readyOrders.map((order) => {
                    const isOrderProcessing = processingOrderId === order.id;
                    const readySla = evaluateStageSla({
                      startIso: order.readyAt || order.createdAt,
                      timeoutMinutes: order.readyTimeoutMinutes || 10,
                      nowMs: currentTime,
                    });

                    return (
                      <Card
                        key={order.id}
                        className={`rounded-2xl border-l-4 ${getSlaCardBorderClass(
                          readySla.urgency,
                          'border-l-emerald-500'
                        )} shadow-xs bg-card hover:shadow-md transition-all overflow-hidden`}
                      >
                        <CardHeader className="p-3.5 pb-2.5 bg-emerald-500/[0.06] border-b border-dashed border-emerald-500/30 space-y-2">
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(order)}
                              className="font-mono text-sm sm:text-base font-black tracking-tight px-2 py-0.5 rounded-md bg-background/80 border border-border/70 text-foreground hover:border-primary/60 hover:text-primary cursor-pointer text-left transition-colors"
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
                                className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                                title="Print 80mm KOT"
                                aria-label={`Print KOT for ${order.orderNumber}`}
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <Badge
                                className={`font-bold text-[10px] px-2 py-0.5 rounded-md border ${getSlaBadgeClass(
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

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {getOrderTypeBadge(order)}
                              {order.customerName && (
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-foreground truncate max-w-36">
                                  <User className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  <span className="truncate">{order.customerName}</span>
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                              Total {getElapsedString(order.createdAt)}
                            </span>
                          </div>
                        </CardHeader>

                        <CardContent className="p-3.5 space-y-2">
                          {/* All items approved green — Ready to Serve / Pass */}
                          {isStaffView ? (
                            <div className="space-y-1.5">
                              {order.items.flatMap((item) => {
                                const qty = Math.max(1, item.quantity || 1);
                                const customerAttr = formatCustomerAttribution(order);
                                return Array.from({ length: qty }, (_, idx) => (
                                  <div
                                    key={`${item.id}:${idx + 1}`}
                                    className="rounded-xl bg-emerald-500/12 border border-emerald-500/35 px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
                                  >
                                    <span className="font-semibold text-foreground truncate flex items-center gap-1.5">
                                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                      <span className="truncate">
                                        {item.itemName}
                                        {qty > 1 ? ` (${idx + 1}/${qty})` : ''}
                                      </span>
                                      <span className="text-primary font-semibold shrink-0">
                                        by {customerAttr}
                                      </span>
                                    </span>
                                  </div>
                                ));
                              })}
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              {order.items.map((item) => (
                                <div
                                  key={item.id}
                                  className="rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-2 flex items-center justify-between"
                                >
                                  <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <strong>{item.quantity}×</strong>
                                    {item.itemName}
                                  </span>
                                  <span className="text-[10px] font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                                    {item.quantity}/{item.quantity} ✓
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </CardContent>

                        <CardFooter className="p-3.5 pt-0">
                          {canComplete ? (
                            <Button
                              type="button"
                              onClick={() => handleCompleteOrder(order)}
                              disabled={isPending || isOrderProcessing}
                              className="w-full min-h-11 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs sm:text-sm gap-2 shadow-xs cursor-pointer"
                            >
                              {isOrderProcessing ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                              Pass / Complete Order ✓
                            </Button>
                          ) : (
                            <div className="w-full text-center py-2 text-xs text-muted-foreground font-semibold flex items-center justify-center gap-1.5 bg-muted/40 rounded-xl border border-border/50">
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
            </section>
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
            {canDirectCancel ? (
              <div className="w-full space-y-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                <label className="block text-xs font-semibold text-foreground">
                  Approve cancellation &amp; set polite reason shown to customer:
                </label>
                <div className="flex flex-wrap gap-1">
                  {CUSTOMER_CANCELLATION_REASON_PRESETS.slice(0, 3).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setShortageCancelReason(preset);
                        setShortageCancelError(null);
                      }}
                      className="text-left text-[10px] px-2 py-1 rounded-md border border-border/80 bg-background hover:bg-muted text-foreground transition-colors cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={shortageCancelReason}
                  onChange={(e) => {
                    setShortageCancelReason(e.target.value);
                    if (shortageCancelError) setShortageCancelError(null);
                  }}
                  placeholder="Enter polite customer-facing reason (required)..."
                  className="w-full px-2.5 py-1.5 text-xs bg-background border border-border rounded-md focus:outline-none focus:border-destructive"
                />
                {shortageCancelError && (
                  <p className="text-[11px] text-destructive font-medium">
                    {shortageCancelError}
                  </p>
                )}
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isCancellingShortage}
                  onClick={handleCancelShortageOrder}
                  className="w-full text-xs font-bold"
                >
                  {isCancellingShortage
                    ? 'Cancelling & Notifying Owner...'
                    : 'Cancel Order with Customer Reason'}
                </Button>
              </div>
            ) : (
              <div className="w-full space-y-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3">
                <label className="block text-xs font-semibold text-foreground">
                  Request cancellation (Notifies Branch Manager &amp; Owner — order stays active until approved):
                </label>
                <input
                  type="text"
                  value={shortageCancelReason}
                  onChange={(e) => {
                    setShortageCancelReason(e.target.value);
                    if (shortageCancelError) setShortageCancelError(null);
                  }}
                  placeholder="Optional internal note for Branch Manager..."
                  className="w-full px-2.5 py-1.5 text-xs bg-background border border-border rounded-md focus:outline-none focus:border-amber-500"
                />
                {shortageCancelError && (
                  <p className="text-[11px] text-destructive font-medium">
                    {shortageCancelError}
                  </p>
                )}
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isCancellingShortage}
                  onClick={handleCancelShortageOrder}
                  className="w-full text-xs font-bold"
                >
                  {isCancellingShortage
                    ? 'Sending Request...'
                    : 'Request Cancellation (Needs Manager Approval)'}
                </Button>
              </div>
            )}

            <Button
              type="button"
              variant="outline"
              disabled={isCancellingShortage}
              onClick={() => setShortageDialogData(null)}
              className="w-full text-xs font-semibold"
            >
              Acknowledge &amp; Close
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

              <DialogFooter className="flex-col gap-2 sm:flex-col pt-2 border-t border-border/50">
                {detailOrder.pendingCancellationRequest && (
                  <div className="w-full rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs space-y-2">
                    <div className="font-bold text-amber-800 dark:text-amber-300">
                      Cancellation Requested by {detailOrder.pendingCancellationRequest.requestedByName}
                    </div>
                    <p className="text-muted-foreground">
                      Internal note: {detailOrder.pendingCancellationRequest.staffNote}
                    </p>
                  </div>
                )}

                {detailOrder.status !== 'READY' &&
                  detailCancelMode === 'IDLE' &&
                  (!detailOrder.pendingCancellationRequest || canDirectCancel) && (
                    <div className="w-full flex flex-wrap gap-2">
                      {canDirectCancel ? (
                        <>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                              setDetailCancelMode('MANAGER_CANCEL');
                              setDetailCancelInput('');
                              setDetailCancelError(null);
                            }}
                            className="flex-1 text-xs font-bold gap-1.5"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            {detailOrder.pendingCancellationRequest
                              ? 'Approve & Cancel Order'
                              : 'Cancel Order'}
                          </Button>
                          {detailOrder.pendingCancellationRequest && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={detailCancelBusy}
                              onClick={() => void handleDetailRejectCancellationRequest()}
                              className="flex-1 text-xs font-semibold"
                            >
                              Reject Request
                            </Button>
                          )}
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setDetailCancelMode('STAFF_REQUEST');
                            setDetailCancelInput('');
                            setDetailCancelError(null);
                          }}
                          className="w-full text-xs font-semibold text-destructive border-destructive/30 hover:bg-destructive/10 gap-1.5"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Request Cancellation (Needs Manager Approval)
                        </Button>
                      )}
                    </div>
                  )}

                {detailCancelMode !== 'IDLE' && (
                  <div className="w-full rounded-xl border border-destructive/30 bg-destructive/5 p-3 space-y-2 text-xs">
                    <p className="font-semibold text-foreground">
                      {canDirectCancel
                        ? 'Enter polite customer-facing cancellation reason:'
                        : 'Explain internally why this order needs cancellation (notifies Branch Manager & Owner):'}
                    </p>
                    {canDirectCancel && (
                      <div className="flex flex-wrap gap-1">
                        {CUSTOMER_CANCELLATION_REASON_PRESETS.slice(0, 3).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setDetailCancelInput(preset);
                              setDetailCancelError(null);
                            }}
                            className="text-left text-[10px] px-2 py-1 rounded-md border border-border/80 bg-background hover:bg-muted text-foreground cursor-pointer"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    )}
                    <input
                      type="text"
                      value={detailCancelInput}
                      onChange={(e) => {
                        setDetailCancelInput(e.target.value);
                        if (detailCancelError) setDetailCancelError(null);
                      }}
                      placeholder={
                        canDirectCancel
                          ? 'Customer-facing reason (at least 8 characters)...'
                          : 'Internal kitchen note for Branch Manager...'
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-background border border-border rounded-md"
                    />
                    {detailCancelError && (
                      <p className="text-[11px] text-destructive font-medium">
                        {detailCancelError}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={detailCancelBusy}
                        onClick={() => setDetailCancelMode('IDLE')}
                        className="flex-1 text-xs"
                      >
                        Back
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={detailCancelBusy}
                        onClick={() => void handleDetailCancellationSubmit()}
                        className="flex-1 text-xs font-bold"
                      >
                        {detailCancelBusy
                          ? 'Submitting...'
                          : canDirectCancel
                            ? 'Confirm Cancel'
                            : 'Send Request'}
                      </Button>
                    </div>
                  </div>
                )}

                <div className="w-full flex flex-row gap-2">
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
                </div>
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

      {/* ── Counter Pickup QR Verification Dialog ───────────────────────────── */}
      <Dialog open={pickupQrOpen} onOpenChange={setPickupQrOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <QrCode className="size-4 text-primary" />
              Verify Customer Counter Pickup
            </DialogTitle>
            <DialogDescription className="text-xs">
              Scan the QR on the customer&apos;s live order tracker or enter the 8-character counter code.
            </DialogDescription>
          </DialogHeader>

          <PickupVerificationPanel
            activeBranchId={selectedBranch !== 'ALL' ? selectedBranch : null}
            onHandOverSuccess={() => {
              void fetchBoard(selectedBranch, orderTypeFilter, true);
            }}
          />
        </DialogContent>
      </Dialog>

      <KotPrintReceipt order={printKotOrder} orders={printKotBatch} />
    </div>
  );
}
