import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { OrderStatus } from '@prisma/client';
import { getOrSetCache, CACHE_KEYS, isDistributedCacheEnabled } from '@/lib/cache/cache-service';
import { formatDateIST, formatTimeIST, getISTDayBoundsUTC } from './ist-date-utils';
import { PLACED_ORDER_STATUSES } from './constants';
import { expireStalePendingOnlineOrders } from '@/lib/orders/pending-expiry';

export interface StaffDashboardData {
  employee: {
    name: string;
    email: string;
    designation: string;
    employeeCode: string;
    branchName: string;
    branchId: string;
  };
  todayAttendance: {
    status: string;
    checkInTime: string | null;
    checkOutTime: string | null;
  } | null;
  orderMetrics: {
    totalToday: number;
    activeOrders: number;
    readyForPickup: number;
    completedToday: number;
  };
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    customerName: string;
    totalAmount: number;
    status: string;
    orderType: string;
    createdAt: string;
  }>;
  kitchenQueueCount: number;
}

export async function getStaffDashboardData(userId: string): Promise<StaffDashboardData> {
  const fetcher = async () => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    select: {
      name: true,
      email: true,
      employee: {
        select: {
          id: true,
          designation: true,
          employeeCode: true,
          branchId: true,
          branch: {
            select: {
              name: true,
            },
          },
        },
      },
    },
  });

  const branchId = user?.employee?.branchId;
  const employeeId = user?.employee?.id;

  const todayIST = formatDateIST(new Date());
  const { startDateTime: startOfDay, endDateTime: endOfDay } = getISTDayBoundsUTC(todayIST);

  const orderWhere = branchId ? { branchId } : {};
  const placedStatuses = [...PLACED_ORDER_STATUSES] as OrderStatus[];

  await expireStalePendingOnlineOrders(branchId ? { branchId } : undefined);

  // Parallelize all staff dashboard data queries in a single Promise.all
  const [
    attendanceRecord,
    totalOrdersToday,
    activeOrdersCount,
    readyOrdersCount,
    completedOrdersCount,
    recentOrdersRaw,
    kitchenQueueCount,
  ] = await Promise.all([
    employeeId
      ? prisma.attendance.findFirst({
          where: {
            employeeId,
            date: { gte: startOfDay, lte: endOfDay },
          },
          orderBy: { createdAt: 'desc' },
          select: {
            status: true,
            checkIn: true,
            checkOut: true,
          },
        })
      : Promise.resolve(null),
    prisma.order.count({
      where: {
        ...orderWhere,
        status: { in: placedStatuses },
        createdAt: { gte: startOfDay, lte: endOfDay },
      },
    }),
    prisma.order.count({
      where: {
        ...orderWhere,
        status: { in: [OrderStatus.CONFIRMED, OrderStatus.PREPARING] },
      },
    }),
    prisma.order.count({
      where: {
        ...orderWhere,
        status: OrderStatus.READY,
      },
    }),
    prisma.order.count({
      where: {
        ...orderWhere,
        status: OrderStatus.COMPLETED,
        createdAt: { gte: startOfDay, lte: endOfDay },
      },
    }),
    prisma.order.findMany({
      where: {
        ...orderWhere,
        status: { in: placedStatuses },
        createdAt: { gte: startOfDay, lte: endOfDay },
      },
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        totalAmount: true,
        status: true,
        orderType: true,
        createdAt: true,
      },
    }),
    prisma.order.count({
      where: {
        status: { in: [OrderStatus.CONFIRMED, OrderStatus.PREPARING] },
        ...(branchId ? { branchId } : {}),
      },
    }),
  ]);

  const todayAttendance: StaffDashboardData['todayAttendance'] = attendanceRecord
    ? {
        status: attendanceRecord.status,
        checkInTime: attendanceRecord.checkIn
          ? formatTimeIST(attendanceRecord.checkIn)
          : null,
        checkOutTime: attendanceRecord.checkOut
          ? formatTimeIST(attendanceRecord.checkOut)
          : null,
      }
    : null;

  const recentOrders = recentOrdersRaw.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    customerName: o.customerName || 'Walk-in Guest',
    totalAmount: Number(o.totalAmount),
    status: o.status,
    orderType: o.orderType,
    createdAt: formatTimeIST(o.createdAt),
  }));

  return {
    employee: {
      name: user?.name || 'Staff Member',
      email: user?.email || '',
      designation: user?.employee?.designation || 'Service Staff',
      employeeCode: user?.employee?.employeeCode || 'STF-001',
      branchName: user?.employee?.branch?.name || 'Assigned Branch',
      branchId: branchId || '',
    },
    todayAttendance,
    orderMetrics: {
      totalToday: totalOrdersToday,
      activeOrders: activeOrdersCount,
      readyForPickup: readyOrdersCount,
      completedToday: completedOrdersCount,
    },
    recentOrders,
    kitchenQueueCount,
  };
  };

  if (isDistributedCacheEnabled() || process.env.NODE_ENV !== 'production') {
    return getOrSetCache(CACHE_KEYS.dashboardStaff(userId), 20, fetcher);
  }
  return fetcher();
}
