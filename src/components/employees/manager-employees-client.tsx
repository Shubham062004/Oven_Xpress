'use client';

import { useState, useTransition, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Eye,
  Pencil,
  UtensilsCrossed,
  Users,
  CheckCircle2,
  XCircle,
  CalendarOff,
  ClockAlert,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  getManagerEmployeesAttendanceSnapshot,
  type ManagerEmployeesAttendanceSnapshot,
  type ManagerEmployeeAttendanceRow,
  type ShiftItem,
  type AttendanceItem,
} from '@/lib/attendance/actions';
import {
  type BranchOption,
  type MenuCategoryOption,
} from '@/lib/employees/actions';
import type { MonthlyAttendanceDatasetResult } from '@/lib/attendance/self-actions';
import type { LeaveRequestSummaryItem } from '@/lib/attendance/leave-actions';
import { formatTimeIST } from '@/lib/reports/ist-date-utils';
import { formatWorkedDuration } from '@/lib/attendance/self-utils';

import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AttendanceFormDialog,
  type EmployeeOption,
} from '@/components/attendance/attendance-form-dialog';
import { EmployeeCategoriesDialog } from '@/components/employees/employee-categories-dialog';
import { ManagerSelfAttendancePanel } from '@/components/employees/manager-self-attendance-panel';

interface ManagerEmployeesClientProps {
  initialSnapshot: ManagerEmployeesAttendanceSnapshot;
  branches: BranchOption[];
  shifts: ShiftItem[];
  employeesForForm: EmployeeOption[];
  categories: MenuCategoryOption[];
  managerEmployeeId: string | null;
  currentMonthAttendance: MonthlyAttendanceDatasetResult;
  previousMonthAttendance: MonthlyAttendanceDatasetResult;
  myLeaveRequests: LeaveRequestSummaryItem[];
}

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().split('T')[0];
}

function toDisplayedISTMinutes(dt: Date | string | null | undefined): number | null {
  if (!dt) return null;
  const d = typeof dt === 'string' ? new Date(dt) : dt;
  if (isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 'NaN');
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? 'NaN');
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return (hh === 24 ? 0 : hh) * 60 + mm;
}

function diffDisplayedMinutes(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined
): number | null {
  const s = toDisplayedISTMinutes(start);
  const e = toDisplayedISTMinutes(end);
  if (s === null || e === null) return null;
  let diff = e - s;
  if (diff < 0) diff += 24 * 60;
  return diff;
}

function computeLunchAndWorkMinutes(att: AttendanceItem | null): {
  lunchMinutes: number | null;
  workMinutes: number | null;
} {
  if (!att) return { lunchMinutes: null, workMinutes: null };

  const lunchMinutes = diffDisplayedMinutes(att.lunchOut, att.lunchIn);
  const grossMinutes = diffDisplayedMinutes(att.checkIn, att.checkOut);
  const workMinutes =
    grossMinutes !== null ? Math.max(0, grossMinutes - (lunchMinutes ?? 0)) : null;

  return { lunchMinutes, workMinutes };
}

function formatTimeCell(dt: Date | string | null | undefined): string {
  if (!dt) return '—';
  const d = typeof dt === 'string' ? new Date(dt) : dt;
  if (isNaN(d.getTime())) return '—';
  return formatTimeIST(d);
}

export function ManagerEmployeesClient({
  initialSnapshot,
  branches,
  shifts,
  employeesForForm,
  categories,
  managerEmployeeId,
  currentMonthAttendance,
  previousMonthAttendance,
  myLeaveRequests,
}: ManagerEmployeesClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [snapshot, setSnapshot] =
    useState<ManagerEmployeesAttendanceSnapshot>(initialSnapshot);
  const [selectedDate, setSelectedDate] = useState(initialSnapshot.date);
  const [searchQuery, setSearchQuery] = useState('');

  // Dialog states
  const [markDialogOpen, setMarkDialogOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AttendanceItem | null>(null);
  const [defaultEmployeeId, setDefaultEmployeeId] = useState<string | undefined>(
    undefined
  );
  const [categoryTarget, setCategoryTarget] =
    useState<ManagerEmployeeAttendanceRow | null>(null);

  const todayIST = snapshot.todayIST;
  const isToday = selectedDate === todayIST;

  const loadSnapshot = useCallback((dateStr: string) => {
    setSelectedDate(dateStr);
    startTransition(async () => {
      const res = await getManagerEmployeesAttendanceSnapshot(dateStr);
      if (res.success && res.data) {
        setSnapshot(res.data);
      } else {
        toast.error(res.error || 'Failed to load staff attendance.');
      }
    });
  }, []);

  const refreshAll = useCallback(() => {
    loadSnapshot(selectedDate);
    router.refresh();
  }, [loadSnapshot, selectedDate, router]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return snapshot.rows;
    return snapshot.rows.filter((r) => {
      const fullName = `${r.firstName} ${r.lastName}`.toLowerCase();
      return (
        fullName.includes(q) ||
        r.employeeCode.toLowerCase().includes(q) ||
        r.designation.toLowerCase().includes(q) ||
        (r.email ?? '').toLowerCase().includes(q) ||
        r.phone.includes(q)
      );
    });
  }, [snapshot.rows, searchQuery]);

  const handleOpenMarkAttendance = () => {
    if (!isToday) {
      toast.info('Attendance can only be marked for today (IST).');
      return;
    }
    setEditingRecord(null);
    setDefaultEmployeeId(undefined);
    setMarkDialogOpen(true);
  };

  const handleEditAttendance = (row: ManagerEmployeeAttendanceRow) => {
    if (!isToday) {
      toast.info('Past and future attendance records are view-only.');
      return;
    }
    if (row.isSelf) {
      toast.info('Use My Attendance below to record your own check-in/out.');
      return;
    }
    if (row.attendance) {
      setEditingRecord(row.attendance);
      setDefaultEmployeeId(undefined);
    } else {
      setEditingRecord(null);
      setDefaultEmployeeId(row.employeeId);
    }
    setMarkDialogOpen(true);
  };

  const todaySelfRecord = useMemo(() => {
    return (
      currentMonthAttendance.records.find((r) => r.dateStr === todayIST) ?? null
    );
  }, [currentMonthAttendance.records, todayIST]);

  const excludeSelfIds = useMemo(
    () => (managerEmployeeId ? [managerEmployeeId] : []),
    [managerEmployeeId]
  );

  const renderStatus = (row: ManagerEmployeeAttendanceRow) => {
    if (row.displayStatus === 'NONE') {
      return <span className="text-muted-foreground">—</span>;
    }

    const badge = (() => {
      switch (row.displayStatus) {
        case 'PRESENT':
          return (
            <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[11px]">
              Present
            </Badge>
          );
        case 'HALF_DAY':
          return (
            <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px]">
              Half Day
            </Badge>
          );
        case 'LEAVE':
          return (
            <Badge className="bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 text-[11px]">
              On Leave
            </Badge>
          );
        case 'ABSENT':
        default:
          return (
            <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[11px]">
              Absent
            </Badge>
          );
      }
    })();

    return (
      <div className="flex flex-wrap items-center gap-1">
        {badge}
        {row.isLate && (
          <Badge className="bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/40 text-[10px] px-1.5 py-0">
            Late
          </Badge>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="Members & Attendance"
        description="Manage branch members, attendance, categories, and your own schedule."
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* Date Picker */}
          <div className="flex items-center rounded-lg border bg-background px-1 py-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => loadSnapshot(shiftIsoDate(selectedDate, -1))}
              disabled={isPending}
              aria-label="Previous date"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <div className="relative flex items-center">
              <Calendar className="pointer-events-none ml-1.5 size-3.5 text-muted-foreground" />
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) loadSnapshot(e.target.value);
                }}
                className="h-8 w-[140px] border-0 bg-transparent px-2 text-xs font-mono focus-visible:ring-0"
                disabled={isPending}
                aria-label="Attendance date"
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => loadSnapshot(shiftIsoDate(selectedDate, 1))}
              disabled={isPending}
              aria-label="Next date"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          {!isToday && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadSnapshot(todayIST)}
              disabled={isPending}
            >
              Today
            </Button>
          )}

          <Button
            type="button"
            size="sm"
            onClick={handleOpenMarkAttendance}
            disabled={!isToday || isPending}
            className="gap-1.5"
            title={
              isToday
                ? 'Record Manual Attendance'
                : 'Attendance can only be marked for today (IST)'
            }
          >
            <Plus className="size-4" />
            Mark Attendance
          </Button>
        </div>
      </PageHeader>

      {!isToday && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
          Viewing <strong>{selectedDate}</strong> (view-only). Attendance can only be created or edited for today (<strong>{todayIST}</strong>, IST).
        </div>
      )}

      <Tabs defaultValue="staff" className="space-y-4">
        <TabsList>
          <TabsTrigger value="staff" className="gap-1.5">
            <Users className="size-3.5" />
            Staff &amp; Attendance
          </TabsTrigger>
          <TabsTrigger value="my-attendance" className="gap-1.5">
            <Calendar className="size-3.5" />
            My Attendance
          </TabsTrigger>
        </TabsList>

        <TabsContent value="staff" className="space-y-4">
          {/* 5 KPIs */}
          <div className="grid gap-3 sm:gap-4 grid-cols-2 lg:grid-cols-5">
            <Card size="sm">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium text-muted-foreground flex items-center justify-between">
                  Total Staff
                  <Users className="size-3.5 text-muted-foreground" />
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold">{snapshot.kpis.totalStaff}</p>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium text-muted-foreground flex items-center justify-between">
                  Present
                  <CheckCircle2 className="size-3.5 text-emerald-600" />
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold text-emerald-600 dark:text-emerald-400">
                  {snapshot.kpis.present}
                </p>
                <p className="text-[11px] text-muted-foreground">Incl. Late &amp; Half Day</p>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium text-muted-foreground flex items-center justify-between">
                  Absent
                  <XCircle className="size-3.5 text-rose-600" />
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold text-rose-600 dark:text-rose-400">
                  {snapshot.kpis.absent}
                </p>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium text-muted-foreground flex items-center justify-between">
                  On Leave
                  <CalendarOff className="size-3.5 text-sky-600" />
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold text-sky-600 dark:text-sky-400">
                  {snapshot.kpis.onLeave}
                </p>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium text-muted-foreground flex items-center justify-between">
                  Late
                  <ClockAlert className="size-3.5 text-amber-600" />
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold text-amber-600 dark:text-amber-400">
                  {snapshot.kpis.late}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by member name, code, designation, phone, or email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>

          {/* Unified Staff + Attendance Table */}
          <Card flush className="overflow-hidden">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead>Designation</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Shift</TableHead>
                    <TableHead>Lunch Break</TableHead>
                    <TableHead>Marked By</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={8}
                        className="py-10 text-center text-sm text-muted-foreground"
                      >
                        No active staff members found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredRows.map((row) => {
                      const { lunchMinutes, workMinutes } =
                        computeLunchAndWorkMinutes(row.attendance);
                      const initials = `${row.firstName[0] || ''}${
                        row.lastName[0] || ''
                      }`.toUpperCase();

                      return (
                        <TableRow key={row.employeeId}>
                          <TableCell className="whitespace-nowrap">
                            <Badge variant="outline" className="font-mono text-[11px]">
                              {row.employeeCode}
                            </Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                                {initials}
                              </div>
                              <div className="min-w-0">
                                <p className="font-medium text-sm text-foreground truncate">
                                  {row.firstName} {row.lastName}
                                  {row.isSelf && (
                                    <Badge
                                      variant="secondary"
                                      className="ml-1.5 text-[10px] px-1.5 py-0"
                                    >
                                      You
                                    </Badge>
                                  )}
                                </p>
                                {row.categories.length > 0 && (
                                  <p className="text-[11px] text-muted-foreground truncate max-w-[180px]">
                                    {row.categories.map((c) => c.name).join(', ')}
                                  </p>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            {row.designation}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {renderStatus(row)}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            {row.attendance?.checkIn || row.attendance?.checkOut ? (
                              <div className="leading-tight">
                                <p className="font-mono text-foreground font-medium">
                                  {formatTimeCell(row.attendance?.checkIn)} →{' '}
                                  {row.attendance?.checkOut
                                    ? formatTimeCell(row.attendance.checkOut)
                                    : 'Working'}
                                </p>
                                {workMinutes !== null && (
                                  <p className="text-[11px] font-mono text-muted-foreground">
                                    {formatWorkedDuration(workMinutes)}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            {row.attendance?.lunchOut || row.attendance?.lunchIn ? (
                              <div className="leading-tight">
                                <p className="font-mono text-foreground font-medium">
                                  {formatTimeCell(row.attendance?.lunchOut)} →{' '}
                                  {row.attendance?.lunchIn
                                    ? formatTimeCell(row.attendance.lunchIn)
                                    : 'On break'}
                                </p>
                                {lunchMinutes !== null && (
                                  <p className="text-[11px] font-mono text-muted-foreground">
                                    {formatWorkedDuration(lunchMinutes)}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            {row.markedBy ? (
                              <div className="leading-tight">
                                <p className="text-foreground font-medium">
                                  {row.markedBy}
                                </p>
                                {row.markedAt && (
                                  <p className="text-[11px] font-mono text-muted-foreground">
                                    {formatTimeCell(row.markedAt)}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                title="View Member"
                                aria-label={`View ${row.firstName} ${row.lastName}`}
                                onClick={() =>
                                  router.push(`/manager/employees/${row.employeeId}`)
                                }
                              >
                                <Eye className="size-4" />
                              </Button>

                              {!row.isSelf && isToday && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  title="Edit Attendance"
                                  aria-label={`Edit attendance for ${row.firstName} ${row.lastName}`}
                                  onClick={() => handleEditAttendance(row)}
                                >
                                  <Pencil className="size-4" />
                                </Button>
                              )}

                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 gap-1 text-xs"
                                onClick={() => setCategoryTarget(row)}
                              >
                                <UtensilsCrossed className="size-3.5" />
                                Categories
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="my-attendance">
          <ManagerSelfAttendancePanel
            todayIST={todayIST}
            todayRecord={todaySelfRecord}
            currentMonth={currentMonthAttendance}
            previousMonth={previousMonthAttendance}
            leaveRequests={myLeaveRequests}
            onRefresh={refreshAll}
          />
        </TabsContent>
      </Tabs>

      {/* Mark / Edit Attendance Dialog */}
      <AttendanceFormDialog
        open={markDialogOpen}
        onOpenChange={(open) => {
          setMarkDialogOpen(open);
          if (!open) {
            setEditingRecord(null);
            setDefaultEmployeeId(undefined);
          }
        }}
        record={editingRecord}
        defaultDate={todayIST}
        defaultEmployeeId={defaultEmployeeId}
        lockDateToToday
        excludeEmployeeIds={excludeSelfIds}
        branches={branches}
        employees={employeesForForm}
        shifts={shifts}
        onSuccess={refreshAll}
      />

      {/* Staff Menu Categories Dialog */}
      <EmployeeCategoriesDialog
        key={categoryTarget?.employeeId ?? 'none'}
        open={!!categoryTarget}
        onOpenChange={(open) => !open && setCategoryTarget(null)}
        employee={
          categoryTarget
            ? {
                id: categoryTarget.employeeId,
                name: `${categoryTarget.firstName} ${categoryTarget.lastName}`.trim(),
                employeeCode: categoryTarget.employeeCode,
                designation: categoryTarget.designation,
                categoryIds: categoryTarget.categories.map((c) => c.id),
              }
            : null
        }
        categories={categories}
        onSuccess={refreshAll}
      />
    </div>
  );
}
