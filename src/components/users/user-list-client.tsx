'use client';

import { useState, useMemo, useTransition, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  Search,
  CheckCircle2,
  UserX,
  Ban,
  ShieldCheck,
  ShieldAlert,
  Trash2,
  Eye,
  UserPlus,
  Sparkles,
  Loader2,
  AlertTriangle,
  Building2,
  KeyRound,
  Lock,
  Unlock,
  Copy,
  Check,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import {
  toggleUserBlockAction,
  deleteSystemUserAction,
  cleanupDemoSeededUsersAction,
  syncUnlinkedEmployeesAction,
  resetUserToDefaultPasswordAction,
  unlockUserLoginAction,
} from '@/lib/users/actions';
import { PRIMARY_OWNER_EMAIL } from '@/lib/users/cleanup-rules';

export interface UserItem {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  isActive: boolean;
  mustChangePassword?: boolean;
  failedLoginAttempts?: number;
  loginLockedUntil?: Date | string | null;
  suspiciousFlaggedAt?: Date | string | null;
  unresolvedAlertsCount?: number;
  createdAt: Date | string;
  role: { name: string };
  employee?: {
    id: string;
    employeeCode: string;
    designation: string;
    branch: { id: string; name: string; code: string } | null;
  } | null;
  customer?: {
    id: string;
    phone: string | null;
  } | null;
}

interface UserListClientProps {
  users: UserItem[];
  currentUserId: string;
  currentUserRole: string;
  basePath: string;
  unlinkedEmployeesCount?: number;
  demoSeededUsersCount?: number;
}

export function UserListClient({
  users: initialUsers,
  currentUserId,
  currentUserRole,
  basePath,
  unlinkedEmployeesCount = 0,
  demoSeededUsersCount = 0,
}: UserListClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [users, setUsers] = useState<UserItem[]>(initialUsers);
  const [prevInitial, setPrevInitial] = useState<UserItem[]>(initialUsers);

  if (initialUsers !== prevInitial) {
    setPrevInitial(initialUsers);
    setUsers(initialUsers);
  }

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [deleteTarget, setDeleteTarget] = useState<UserItem | null>(null);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<UserItem | null>(null);
  const [resetPasswordResult, setResetPasswordResult] = useState<{
    name: string;
    email: string;
    role: string;
    temporaryPassword: string;
    usedDefaultEnv: boolean;
    envVarName: string | null;
  } | null>(null);
  const [copiedPwd, setCopiedPwd] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [cleanupConfirmOpen, setCleanupConfirmOpen] = useState(false);
  const [syncedAccountsModal, setSyncedAccountsModal] = useState<
    Array<{ name: string; email: string; role: string; temporaryPassword: string }> | null
  >(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const getLockMinutesLeft = (u: UserItem): number => {
    if (!u.loginLockedUntil) return 0;
    const ms = new Date(u.loginLockedUntil).getTime() - nowMs;
    return ms > 0 ? Math.max(1, Math.ceil(ms / 60_000)) : 0;
  };

  const isOwner = currentUserRole === 'OWNER';

  const availableRoles = useMemo(() => {
    const roles = new Set<string>();
    users.forEach((u) => {
      if (u.role?.name) roles.add(u.role.name);
    });
    return Array.from(roles).sort();
  }, [users]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const q = search.toLowerCase().trim();
      const matchesSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.name.toLowerCase().includes(q) ||
        (u.employee?.branch?.name || '').toLowerCase().includes(q) ||
        (u.employee?.employeeCode || '').toLowerCase().includes(q);

      const matchesRole = roleFilter === 'ALL' || u.role.name === roleFilter;
      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && u.isActive) ||
        (statusFilter === 'INACTIVE' && !u.isActive);

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [users, search, roleFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const activePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedUsers: UserItem[] = useMemo(() => {
    const start = (activePage - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, activePage, pageSize]);

  const getRoleBadgeVariant = (roleName: string) => {
    switch (roleName) {
      case 'OWNER':
        return 'default';
      case 'MANAGER':
        return 'outline';
      default:
        return 'secondary';
    }
  };

  const handleToggleBlock = (u: UserItem) => {
    startTransition(async () => {
      const res = await toggleUserBlockAction(u.id);
      if (res.success && res.data) {
        toast.success(res.data.message);
        setUsers((prev) =>
          prev.map((row) =>
            row.id === u.id ? { ...row, isActive: res.data!.isActive } : row
          )
        );
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to update user status.');
      }
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    startTransition(async () => {
      const res = await deleteSystemUserAction(target.id);
      if (res.success && res.data) {
        toast.success(res.data.message);
        setUsers((prev) => prev.filter((row) => row.id !== target.id));
        setDeleteTarget(null);
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to delete user.');
      }
    });
  };

  const handleCleanupDemoUsers = () => {
    startTransition(async () => {
      const res = await cleanupDemoSeededUsersAction();
      if (res.success && res.data) {
        toast.success(res.data.message);
        setCleanupConfirmOpen(false);
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to clean up demo accounts.');
      }
    });
  };

  const handleSyncStaffLogins = () => {
    startTransition(async () => {
      const res = await syncUnlinkedEmployeesAction();
      if (res.success && res.data) {
        if (res.data.createdCount === 0 && res.data.linkedCount === 0) {
          toast.info('All employees with emails already have linked user accounts.');
        } else {
          toast.success(
            `Created ${res.data.createdCount} and linked ${res.data.linkedCount} staff login account(s).`
          );
          if (res.data.accounts.length > 0) {
            setSyncedAccountsModal(res.data.accounts);
          }
          router.refresh();
        }
      } else {
        toast.error(res.error || 'Failed to sync employee logins.');
      }
    });
  };

  const handleConfirmResetPassword = () => {
    if (!resetPasswordTarget) return;
    const target = resetPasswordTarget;
    startTransition(async () => {
      const res = await resetUserToDefaultPasswordAction(target.id);
      if (res.success && res.data) {
        toast.success(res.data.message);
        setUsers((prev) =>
          prev.map((row) =>
            row.id === target.id
              ? {
                  ...row,
                  failedLoginAttempts: 0,
                  loginLockedUntil: null,
                  mustChangePassword: res.data!.role !== 'CUSTOMER',
                }
              : row
          )
        );
        setResetPasswordTarget(null);
        setCopiedPwd(false);
        setResetPasswordResult({
          name: res.data.name,
          email: res.data.email,
          role: res.data.role,
          temporaryPassword: res.data.temporaryPassword,
          usedDefaultEnv: res.data.usedDefaultEnv,
          envVarName: res.data.envVarName,
        });
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to reset user password.');
      }
    });
  };

  const handleUnlockLogin = (u: UserItem) => {
    startTransition(async () => {
      const res = await unlockUserLoginAction(u.id);
      if (res.success && res.data) {
        toast.success(res.data.message);
        setUsers((prev) =>
          prev.map((row) =>
            row.id === u.id
              ? { ...row, failedLoginAttempts: 0, loginLockedUntil: null }
              : row
          )
        );
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to unlock user.');
      }
    });
  };

  const handleCopyPassword = async (pwd: string) => {
    try {
      await navigator.clipboard.writeText(pwd);
      setCopiedPwd(true);
      toast.success('Password copied to clipboard');
      setTimeout(() => setCopiedPwd(false), 2000);
    } catch {
      toast.error('Failed to copy password');
    }
  };

  const isProtectedUser = (u: UserItem) =>
    u.id === currentUserId || u.email.trim().toLowerCase() === PRIMARY_OWNER_EMAIL;

  return (
    <div className="space-y-4">
      {/* Owner Maintenance Banners */}
      {isOwner && (unlinkedEmployeesCount > 0 || demoSeededUsersCount > 0) && (
        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs">
          <div className="space-y-1">
            <p className="font-semibold text-foreground flex items-center gap-1.5">
              <Sparkles className="size-4 text-amber-600 shrink-0" />
              Account Maintenance Actions Available
            </p>
            <p className="text-muted-foreground">
              {demoSeededUsersCount > 0 && (
                <span>
                  {demoSeededUsersCount} demo/seeded staff or extra owner accounts detected (customers &amp; {PRIMARY_OWNER_EMAIL} stay untouched).{' '}
                </span>
              )}
              {unlinkedEmployeesCount > 0 && (
                <span>
                  {unlinkedEmployeesCount} staff employee(s) with emails do not have system login accounts yet.
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {unlinkedEmployeesCount > 0 && (
              <Button
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={handleSyncStaffLogins}
                className="h-8 text-xs gap-1.5 bg-background"
              >
                {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <UserPlus className="size-3.5" />}
                Sync {unlinkedEmployeesCount} Staff Login{unlinkedEmployeesCount === 1 ? '' : 's'}
              </Button>
            )}
            {demoSeededUsersCount > 0 && (
              <Button
                size="sm"
                variant="destructive"
                disabled={isPending}
                onClick={() => setCleanupConfirmOpen(true)}
                className="h-8 text-xs gap-1.5"
              >
                <Trash2 className="size-3.5" />
                Delete {demoSeededUsersCount} Demo Users
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              placeholder="Search name, email, branch..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              className="pl-9 h-9 text-sm"
            />
          </div>

          <Select
            value={roleFilter}
            onValueChange={(val) => {
              if (val) {
                setRoleFilter(val);
                setCurrentPage(1);
              }
            }}
          >
            <SelectTrigger className="w-full sm:w-36 h-9 text-xs">
              <SelectValue placeholder="All Roles" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Roles</SelectItem>
              {availableRoles.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={statusFilter}
            onValueChange={(val) => {
              if (val) {
                setStatusFilter(val as 'ALL' | 'ACTIVE' | 'INACTIVE');
                setCurrentPage(1);
              }
            }}
          >
            <SelectTrigger className="w-full sm:w-32 h-9 text-xs">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Status</SelectItem>
              <SelectItem value="ACTIVE">Active</SelectItem>
              <SelectItem value="INACTIVE">Blocked</SelectItem>
            </SelectContent>
          </Select>

          {(search || roleFilter !== 'ALL' || statusFilter !== 'ALL') && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch('');
                setRoleFilter('ALL');
                setStatusFilter('ALL');
                setCurrentPage(1);
              }}
              className="h-9 text-xs"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* Desktop Table View */}
      <Card flush className="hidden sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role &amp; Branch</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredUsers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  No users found matching your filters.
                </TableCell>
              </TableRow>
            ) : (
              paginatedUsers.map((u) => {
                const isOwnerRow = u.role?.name === 'OWNER';
                const protectedAcc = isProtectedUser(u);
                const lockMins = getLockMinutesLeft(u);
                const hasFlaggedAlerts = (u.unresolvedAlertsCount ?? 0) > 0;

                return (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">
                      {!isOwnerRow ? (
                        <Link
                          href={`${basePath}/${u.id}`}
                          className="text-foreground hover:text-primary hover:underline font-semibold inline-flex items-center gap-1.5"
                          title="Inspect full account profile, orders, wishlist, coupons & activity timeline"
                        >
                          <span>{u.name}</span>
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-foreground font-semibold">
                          {u.name}
                          {u.email.toLowerCase() === PRIMARY_OWNER_EMAIL && (
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-primary/40 text-primary">
                              Primary
                            </Badge>
                          )}
                        </span>
                      )}
                      {u.phone && (
                        <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
                          {u.phone}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground font-mono text-xs">
                      {u.email}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={getRoleBadgeVariant(u.role?.name || '')}>
                          {u.role?.name || '—'}
                        </Badge>
                        {u.employee?.branch && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                            <Building2 className="size-3" />
                            {u.employee.branch.name}
                          </span>
                        )}
                      </div>
                      {u.employee && (
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {u.employee.employeeCode} • {u.employee.designation}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {u.isActive ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="size-3.5" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-destructive">
                            <UserX className="size-3.5" />
                            Blocked
                          </span>
                        )}
                        {lockMins > 0 && (
                          <Badge
                            variant="destructive"
                            className="text-[10px] px-1.5 py-0 gap-1"
                            title="Temporarily locked due to failed login attempts"
                          >
                            <Lock className="size-2.5" />
                            Locked ({lockMins}m)
                          </Badge>
                        )}
                        {hasFlaggedAlerts && (
                          <Badge
                            variant="outline"
                            className="text-[10px] px-1.5 py-0 border-amber-500/40 text-amber-600 bg-amber-500/10 gap-1"
                            title="Unresolved suspicious login alerts"
                          >
                            <ShieldAlert className="size-2.5" />
                            Flagged
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(u.createdAt).toLocaleDateString('en-IN')}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        {!isOwnerRow && (
                          <Link
                            href={`${basePath}/${u.id}`}
                            className="inline-flex items-center justify-center size-8 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                            title="View user details"
                            aria-label={`View details for ${u.name}`}
                          >
                            <Eye className="size-4" />
                          </Link>
                        )}
                        {isOwner && !protectedAcc && lockMins > 0 && (
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() => handleUnlockLogin(u)}
                            title="Unlock login lockout"
                            aria-label={`Unlock login for ${u.name}`}
                            className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-500/10"
                          >
                            <Unlock className="size-4" />
                          </Button>
                        )}
                        {isOwner && !protectedAcc && (
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() => setResetPasswordTarget(u)}
                            title="Reset password to default password"
                            aria-label={`Reset password to default for ${u.name}`}
                            className="text-sky-600 hover:text-sky-700 hover:bg-sky-500/10 dark:text-sky-400 dark:hover:text-sky-300"
                          >
                            <KeyRound className="size-4" />
                          </Button>
                        )}
                        {!protectedAcc && (
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() => handleToggleBlock(u)}
                            title={u.isActive ? 'Block user' : 'Unblock user'}
                            aria-label={u.isActive ? `Block ${u.name}` : `Unblock ${u.name}`}
                            className={
                              u.isActive
                                ? 'text-amber-600 hover:text-amber-700 hover:bg-amber-500/10'
                                : 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-500/10'
                            }
                          >
                            {u.isActive ? <Ban className="size-4" /> : <ShieldCheck className="size-4" />}
                          </Button>
                        )}
                        {isOwner && !protectedAcc && (
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() => setDeleteTarget(u)}
                            title="Delete user permanently"
                            aria-label={`Delete ${u.name}`}
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                        {protectedAcc && (
                          <span className="text-[11px] text-muted-foreground italic px-1">
                            Protected
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Mobile Cards View */}
      <div className="space-y-3 sm:hidden">
        {filteredUsers.length === 0 ? (
          <Card className="p-6 text-center text-xs text-muted-foreground">
            No users found matching your filters.
          </Card>
        ) : (
          paginatedUsers.map((u) => {
            const isOwnerRow = u.role?.name === 'OWNER';
            const protectedAcc = isProtectedUser(u);
            const lockMins = getLockMinutesLeft(u);

            return (
              <Card key={u.id} className="p-4 shadow-xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {!isOwnerRow ? (
                      <Link
                        href={`${basePath}/${u.id}`}
                        className="font-semibold text-sm text-foreground hover:text-primary hover:underline block truncate"
                      >
                        {u.name}
                      </Link>
                    ) : (
                      <div className="font-semibold text-sm truncate">{u.name}</div>
                    )}
                    <div className="text-xs font-mono text-muted-foreground truncate">{u.email}</div>
                    {u.employee?.branch && (
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        {u.employee.branch.name} • {u.employee.designation}
                      </div>
                    )}
                  </div>
                  <Badge variant={getRoleBadgeVariant(u.role?.name || '')}>
                    {u.role?.name || '—'}
                  </Badge>
                </div>

                <div className="flex items-center justify-between pt-2 border-t text-xs text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <span>{new Date(u.createdAt).toLocaleDateString('en-IN')}</span>
                    {u.isActive ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="size-3.5" />
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-destructive font-medium">
                        <UserX className="size-3.5" />
                        Blocked
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {!isOwnerRow && (
                      <Link
                        href={`${basePath}/${u.id}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-primary hover:bg-primary/10 font-medium"
                      >
                        <Eye className="size-3.5" /> Details
                      </Link>
                    )}
                    {isOwner && !protectedAcc && lockMins > 0 && (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => handleUnlockLogin(u)}
                        aria-label={`Unlock login for ${u.name}`}
                      >
                        <Unlock className="size-3.5 text-emerald-600" />
                      </Button>
                    )}
                    {isOwner && !protectedAcc && (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => setResetPasswordTarget(u)}
                        aria-label={`Reset password to default for ${u.name}`}
                      >
                        <KeyRound className="size-3.5 text-sky-600 dark:text-sky-400" />
                      </Button>
                    )}
                    {!protectedAcc && (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => handleToggleBlock(u)}
                        aria-label={u.isActive ? 'Block user' : 'Unblock user'}
                      >
                        {u.isActive ? <Ban className="size-3.5 text-amber-600" /> : <ShieldCheck className="size-3.5 text-emerald-600" />}
                      </Button>
                    )}
                    {isOwner && !protectedAcc && (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => setDeleteTarget(u)}
                        aria-label="Delete user"
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Pagination */}
      <Card flush>
        <DataTablePagination
          currentPage={activePage}
          totalPages={totalPages}
          pageSize={pageSize}
          totalItems={filteredUsers.length}
          onPageChange={setCurrentPage}
          onPageSizeChange={(newSize) => {
            setPageSize(newSize);
            setCurrentPage(1);
          }}
          itemLabel="users"
        />
      </Card>

      {/* Reset Password to Default Confirmation Dialog */}
      <Dialog
        open={!!resetPasswordTarget}
        onOpenChange={(o) => !o && setResetPasswordTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="size-5 text-sky-600 dark:text-sky-400" />
              Reset Password to Default
            </DialogTitle>
            <DialogDescription className="text-xs pt-1 space-y-1.5">
              <span className="block">
                Reset password for <strong className="text-foreground">{resetPasswordTarget?.name}</strong> (
                <span className="font-mono">{resetPasswordTarget?.email}</span>, role:{' '}
                <strong className="text-foreground">{resetPasswordTarget?.role?.name}</strong>)?
              </span>
              <span className="block">
                For Staff/Manager/Owner accounts this uses the configured role default password (
                <code>SEED_{resetPasswordTarget?.role?.name}_PASSWORD</code> if configured, or a generated
                temporary password), clears any login lockout, and revokes active sessions.
              </span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setResetPasswordTarget(null)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmResetPassword}
              disabled={isPending}
              className="gap-1.5"
            >
              {isPending && <Loader2 className="size-3.5 animate-spin" />}
              Reset to Default
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset Password Credentials Result Modal */}
      <Dialog
        open={!!resetPasswordResult}
        onOpenChange={(o) => !o && setResetPasswordResult(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="size-5 text-primary" />
              Password Reset Complete
            </DialogTitle>
            <DialogDescription className="text-xs">
              Active sessions were signed out and any login lockout was cleared for{' '}
              <strong className="text-foreground">{resetPasswordResult?.name}</strong>.
            </DialogDescription>
          </DialogHeader>

          {resetPasswordResult && (
            <div className="space-y-3 rounded-lg border border-border/80 bg-muted/40 p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Account</span>
                <span className="font-mono text-foreground">{resetPasswordResult.email}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Role &amp; Source</span>
                <Badge variant="outline" className="text-[10px]">
                  {resetPasswordResult.role} •{' '}
                  {resetPasswordResult.usedDefaultEnv && resetPasswordResult.envVarName
                    ? resetPasswordResult.envVarName
                    : 'Generated Temporary'}
                </Badge>
              </div>
              <div className="space-y-1 pt-1">
                <span className="text-muted-foreground block">New Login Password</span>
                <div className="flex items-center justify-between rounded-md border bg-background px-3 py-2">
                  <span className="font-mono text-sm font-bold text-primary select-all">
                    {resetPasswordResult.temporaryPassword}
                  </span>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => handleCopyPassword(resetPasswordResult.temporaryPassword)}
                    aria-label="Copy reset password"
                  >
                    {copiedPwd ? (
                      <Check className="size-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button size="sm" onClick={() => setResetPasswordResult(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Single User Confirmation Dialog */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-5" />
              Delete User Account
            </DialogTitle>
            <DialogDescription className="text-xs pt-1">
              Are you sure you want to permanently delete{' '}
              <strong className="text-foreground">{deleteTarget?.name}</strong> (
              <span className="font-mono">{deleteTarget?.email}</span>)? Past financial orders and audit logs remain preserved.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)} disabled={isPending}>
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={handleConfirmDelete} disabled={isPending}>
              {isPending && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
              Delete User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cleanup Demo / Seeded Users Confirmation Dialog */}
      <Dialog open={cleanupConfirmOpen} onOpenChange={setCleanupConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="size-5" />
              Remove Demo &amp; Non-Primary Accounts
            </DialogTitle>
            <DialogDescription className="text-xs pt-1">
              This will permanently remove seeded/demo non-customer accounts (such as{' '}
              <code>*@ovenxpress.local</code>, <code>manager/staff/inactive@ovenxpress.com</code>, and extra owners) while preserving ALL Customer accounts and{' '}
              <strong>{PRIMARY_OWNER_EMAIL}</strong>.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setCleanupConfirmOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={handleCleanupDemoUsers} disabled={isPending}>
              {isPending && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
              Confirm Cleanup ({demoSeededUsersCount})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Synced Employee Credentials Summary Modal */}
      <Dialog open={!!syncedAccountsModal} onOpenChange={(o) => !o && setSyncedAccountsModal(null)}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Staff Login Accounts Created</DialogTitle>
            <DialogDescription className="text-xs">
              These employees can now log in at <code>/staff/login</code> using their email and default password, then update their password from their Profile page.
            </DialogDescription>
          </DialogHeader>
          <div className="divide-y rounded-lg border text-xs max-h-72 overflow-y-auto">
            {syncedAccountsModal?.map((acc) => (
              <div key={acc.email} className="p-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-foreground">{acc.name}</div>
                  <div className="font-mono text-muted-foreground">{acc.email}</div>
                </div>
                <div className="text-right">
                  <Badge variant="outline" className="text-[10px] mb-1">
                    {acc.role}
                  </Badge>
                  <div className="font-mono font-bold text-primary select-all">
                    {acc.temporaryPassword}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button size="sm" onClick={() => setSyncedAccountsModal(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
