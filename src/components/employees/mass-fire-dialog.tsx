'use client';

import { useState, useTransition, useMemo } from 'react';
import {
  UserMinus,
  Search,
  Loader2,
  ShieldAlert,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  massFireEmployees,
  type EmployeeItem,
  type BranchOption,
} from '@/lib/employees/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface MassFireDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: EmployeeItem[];
  branches: BranchOption[];
  initialSelectedIds?: string[];
  currentUserId?: string;
  onSuccess: () => void;
}

export function MassFireDialog({
  open,
  onOpenChange,
  employees,
  branches,
  initialSelectedIds = [],
  currentUserId,
  onSuccess,
}: MassFireDialogProps) {
  const [isPending, startTransition] = useTransition();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(initialSelectedIds)
  );
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [mode, setMode] = useState<'DEACTIVATE' | 'REMOVE'>('DEACTIVATE');
  const [reason, setReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filter employees shown inside the selector
  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      // Exclude current actor and OWNER accounts from firing selector
      if (emp.userId && emp.userId === currentUserId) return false;
      if (emp.user?.role.name === 'OWNER') return false;
      if (mode === 'DEACTIVATE' && emp.employmentStatus === 'INACTIVE') return false;

      if (branchFilter !== 'ALL') {
        if (branchFilter === '__UNASSIGNED__' && emp.branchId) return false;
        if (branchFilter !== '__UNASSIGNED__' && emp.branchId !== branchFilter) return false;
      }

      if (q) {
        const full = `${emp.firstName} ${emp.lastName} ${emp.employeeCode} ${emp.email || ''} ${emp.phone}`.toLowerCase();
        if (!full.includes(q)) return false;
      }
      return true;
    });
  }, [employees, currentUserId, mode, branchFilter, search]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (errorMsg) setErrorMsg(null);
  };

  const selectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredEmployees.forEach((emp) => next.add(emp.id));
      return next;
    });
    if (errorMsg) setErrorMsg(null);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleConfirm = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      setErrorMsg('Please select at least one employee.');
      return;
    }

    setErrorMsg(null);
    startTransition(async () => {
      const res = await massFireEmployees({
        employeeIds: ids,
        mode,
        reason: reason.trim() || undefined,
      });

      if (res.success && res.data) {
        toast.success(res.message || 'Mass fire completed successfully.');
        if (res.data.skippedReasons.length > 0) {
          toast.info(res.data.skippedReasons[0]);
        }
        onOpenChange(false);
        onSuccess();
      } else {
        setErrorMsg(res.error || 'Failed to complete mass fire.');
        toast.error(res.error || 'Failed to complete mass fire.');
      }
    });
  };

  const selectedCount = selectedIds.size;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <UserMinus className="size-5" />
            </div>
            <div>
              <DialogTitle>Mass Fire Employees</DialogTitle>
              <DialogDescription>
                Deactivate or permanently remove multiple employees and revoke their active sessions at once.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-4">
          {/* Action Mode */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode('DEACTIVATE')}
              disabled={isPending}
              className={`rounded-xl border p-3 text-left transition-colors ${
                mode === 'DEACTIVATE'
                  ? 'border-destructive bg-destructive/5 ring-1 ring-destructive/30'
                  : 'border-border hover:bg-muted/40'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  Deactivate (Keep History)
                </span>
                {mode === 'DEACTIVATE' && (
                  <CheckCircle2 className="size-3.5 text-destructive" />
                )}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Marks staff INACTIVE, blocks login, revokes sessions, preserves payroll & attendance records.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('REMOVE')}
              disabled={isPending}
              className={`rounded-xl border p-3 text-left transition-colors ${
                mode === 'REMOVE'
                  ? 'border-destructive bg-destructive/5 ring-1 ring-destructive/30'
                  : 'border-border hover:bg-muted/40'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  Delete Permanently
                </span>
                {mode === 'REMOVE' && (
                  <CheckCircle2 className="size-3.5 text-destructive" />
                )}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Deletes staff & login accounts permanently if they have zero history; safely deactivates otherwise.
              </p>
            </button>
          </div>

          {/* Search & Branch Filter */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, code, or email..."
                className="h-9 pl-8 text-xs"
                disabled={isPending}
              />
            </div>

            <Select value={branchFilter} onValueChange={(v) => setBranchFilter(v || 'ALL')}>
              <SelectTrigger className="h-9 w-full sm:w-52 text-xs" disabled={isPending}>
                <SelectValue placeholder="All Branches" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Branches</SelectItem>
                <SelectItem value="__UNASSIGNED__">Unassigned</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name} ({b.city})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Select All Bar */}
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Showing <strong className="text-foreground">{filteredEmployees.length}</strong> eligible •{' '}
              <strong className="text-destructive">{selectedCount}</strong> selected
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={selectAllFiltered}
                disabled={isPending || filteredEmployees.length === 0}
              >
                Select All Shown
              </Button>
              {selectedCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-muted-foreground"
                  onClick={clearSelection}
                  disabled={isPending}
                >
                  Clear
                </Button>
              )}
            </div>
          </div>

          {/* Employee Checklist */}
          <div className="max-h-56 overflow-y-auto rounded-lg border divide-y">
            {filteredEmployees.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                No eligible employees match the current filter.
              </div>
            ) : (
              filteredEmployees.map((emp) => {
                const checked = selectedIds.has(emp.id);
                return (
                  <label
                    key={emp.id}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs transition-colors hover:bg-muted/40 ${
                      checked ? 'bg-destructive/5' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleId(emp.id)}
                        disabled={isPending}
                        className="size-4 accent-destructive rounded cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium text-foreground truncate">
                          <span>
                            {emp.firstName} {emp.lastName}
                          </span>
                          <Badge variant="outline" className="font-mono text-[10px] px-1 py-0">
                            {emp.employeeCode}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {emp.designation} • {emp.branch?.name || 'Unassigned'}
                        </p>
                      </div>
                    </div>

                    <Badge
                      variant={emp.employmentStatus === 'ACTIVE' ? 'default' : 'secondary'}
                      className="text-[10px] shrink-0"
                    >
                      {emp.employmentStatus}
                    </Badge>
                  </label>
                );
              })
            )}
          </div>

          {/* Optional Reason */}
          <div className="space-y-1.5">
            <Label htmlFor="mass-fire-reason" className="text-xs">
              Reason (Optional — recorded in Audit Log)
            </Label>
            <Input
              id="mass-fire-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. End of seasonal shift / branch restructuring"
              disabled={isPending}
              className="text-xs"
            />
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-400">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            <p>
              Affected staff members will be signed out immediately and unable to access the Staff Portal. Owner accounts and your current session are always protected.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleConfirm}
            disabled={isPending || selectedCount === 0}
            className="gap-1.5"
          >
            {isPending && <Loader2 className="size-4 animate-spin" />}
            Fire {selectedCount} Employee{selectedCount === 1 ? '' : 's'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
