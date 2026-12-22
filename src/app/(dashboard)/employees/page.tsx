import type { Metadata } from 'next';
import { requirePermission } from '@/lib/auth/guards';
import { PERMISSIONS, ROLES } from '@/lib/permissions/definitions';
import { prisma } from '@/lib/db/prisma';
import {
  getEmployees,
  getEmployeeStats,
  getActiveBranchesForSelect,
  getEmployeeDesignations,
  getMenuCategoriesForStaff,
} from '@/lib/employees/actions';
import {
  getManagerEmployeesAttendanceSnapshot,
  getShifts,
  getAuthorizedBranches,
  getAuthorizedEmployees,
} from '@/lib/attendance/actions';
import { getMyMonthlyAttendanceAction } from '@/lib/attendance/self-actions';
import {
  getMyLeaveRequestsAction,
  getOwnerLeaveRequestsAction,
} from '@/lib/attendance/leave-actions';
import {
  formatMonthTitle,
  getMonthKeyFromDateStr,
  shiftMonthKey,
} from '@/lib/attendance/calendar-utils';
import { formatDateIST } from '@/lib/reports/ist-date-utils';
import { computeMonthlyAttendanceStats } from '@/lib/reports/staff-performance-utils';
import { EmployeeListClient } from '@/components/employees/employee-list-client';
import { ManagerEmployeesClient } from '@/components/employees/manager-employees-client';
import { OwnerLeaveRequestsPanel } from '@/components/employees/owner-leave-requests-panel';

export const metadata: Metadata = {
  title: 'Members',
  description: 'Manage family members across restaurant branches.',
};

export default async function EmployeesPage() {
  const user = await requirePermission(PERMISSIONS.EMPLOYEE_READ);
  const roleUpper = user.role.toUpperCase();

  // Unified Manager view: Staff + Attendance + Self Attendance + Leave + Calendar
  if (roleUpper === ROLES.MANAGER) {
    const todayIST = formatDateIST(new Date());
    const currentMonthKey = getMonthKeyFromDateStr(todayIST);
    const prevMonthKey = shiftMonthKey(currentMonthKey, -1);

    const [
      snapshotRes,
      branchesRes,
      shiftsRes,
      employeesFormRes,
      categoriesRes,
      currentMonthRes,
      prevMonthRes,
      myLeavesRes,
      managerEmployee,
    ] = await Promise.all([
      getManagerEmployeesAttendanceSnapshot(todayIST),
      getAuthorizedBranches(),
      getShifts(),
      getAuthorizedEmployees(),
      getMenuCategoriesForStaff(),
      getMyMonthlyAttendanceAction(currentMonthKey),
      getMyMonthlyAttendanceAction(prevMonthKey),
      getMyLeaveRequestsAction(),
      prisma.employee.findUnique({
        where: { userId: user.id },
        select: { id: true },
      }),
    ]);

    const initialSnapshot =
      snapshotRes.success && snapshotRes.data
        ? snapshotRes.data
        : {
            date: todayIST,
            todayIST,
            kpis: {
              date: todayIST,
              totalStaff: 0,
              present: 0,
              absent: 0,
              onLeave: 0,
              late: 0,
            },
            rows: [],
          };

    const emptyMonth = (key: string) => ({
      monthKey: key,
      label: formatMonthTitle(key),
      stats: computeMonthlyAttendanceStats([]),
      records: [],
    });

    return (
      <ManagerEmployeesClient
        initialSnapshot={initialSnapshot}
        branches={branchesRes.success ? (branchesRes.data ?? []) : []}
        shifts={shiftsRes.success ? (shiftsRes.data ?? []) : []}
        employeesForForm={employeesFormRes.success ? (employeesFormRes.data ?? []) : []}
        categories={categoriesRes.success ? (categoriesRes.data ?? []) : []}
        managerEmployeeId={managerEmployee?.id ?? null}
        currentMonthAttendance={
          currentMonthRes.success && currentMonthRes.data
            ? currentMonthRes.data
            : emptyMonth(currentMonthKey)
        }
        previousMonthAttendance={
          prevMonthRes.success && prevMonthRes.data
            ? prevMonthRes.data
            : emptyMonth(prevMonthKey)
        }
        myLeaveRequests={myLeavesRes.success ? (myLeavesRes.data ?? []) : []}
      />
    );
  }

  // Owner / Admin view: full employee management + categories + manager leave approvals
  const [
    employeesRes,
    statsRes,
    branchesRes,
    designationsRes,
    categoriesRes,
    leaveRequestsRes,
  ] = await Promise.all([
    getEmployees(),
    getEmployeeStats(),
    getActiveBranchesForSelect(),
    getEmployeeDesignations(),
    getMenuCategoriesForStaff(),
    roleUpper === ROLES.OWNER
      ? getOwnerLeaveRequestsAction()
      : Promise.resolve({ success: true, data: [] }),
  ]);

  const employees = employeesRes.success ? (employeesRes.data ?? []) : [];
  const stats = statsRes.success
    ? (statsRes.data ?? { total: 0, active: 0, inactive: 0, branchCounts: {} })
    : { total: 0, active: 0, inactive: 0, branchCounts: {} };
  const branches = branchesRes.success ? (branchesRes.data ?? []) : [];
  const designations = designationsRes.success ? (designationsRes.data ?? []) : [];
  const categories = categoriesRes.success ? (categoriesRes.data ?? []) : [];
  const leaveRequests = leaveRequestsRes.success ? (leaveRequestsRes.data ?? []) : [];

  return (
    <div className="space-y-6">
      {roleUpper === ROLES.OWNER && leaveRequests.length > 0 && (
        <OwnerLeaveRequestsPanel initialRequests={leaveRequests} />
      )}
      <EmployeeListClient
        initialEmployees={employees}
        initialStats={stats}
        branches={branches}
        designations={designations}
        categories={categories}
      />
    </div>
  );
}
