'use client';

import { useState, useTransition, useMemo } from 'react';
import { Briefcase, Building2, Loader2, CheckCircle2, UtensilsCrossed } from 'lucide-react';
import { toast } from 'sonner';

import {
  assignBranchAndWork,
  type EmployeeItem,
  type BranchOption,
  type MenuCategoryOption,
} from '@/lib/employees/actions';
import { APPROVED_DESIGNATIONS } from '@/lib/validations/employee';

import { Button } from '@/components/ui/button';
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

interface AssignBranchWorkDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: EmployeeItem | null;
  branches: BranchOption[];
  categories?: MenuCategoryOption[];
  onSuccess: (createdCredentials?: {
    employeeName: string;
    loginId: string;
    temporaryPassword: string;
  }) => void;
}

export function AssignBranchWorkDialog({
  open,
  onOpenChange,
  employee,
  branches,
  categories = [],
  onSuccess,
}: AssignBranchWorkDialogProps) {
  const [isPending, startTransition] = useTransition();

  // Ensure employee's current branch is always in the available list, even if inactive or scoped
  const allBranches = useMemo(() => {
    const list = [...branches];
    if (employee?.branch && !list.some((b) => b.id === employee.branch?.id)) {
      list.unshift({
        id: employee.branch.id,
        name: employee.branch.name,
        code: employee.branch.code,
        city: employee.branch.city,
      });
    }
    return list;
  }, [branches, employee]);

  const branchMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const b of allBranches) {
      map[b.id] = `${b.name} (${b.city})`;
    }
    return map;
  }, [allBranches]);

  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    () => employee?.branchId || (allBranches[0]?.id ?? '')
  );
  const [selectedDesignation, setSelectedDesignation] = useState<string>(() =>
    employee?.designation && employee.designation !== 'Unassigned'
      ? employee.designation
      : 'Kitchen'
  );
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>(() =>
    employee?.categories?.map((c) => c.categoryId) ?? []
  );

  const toggleCategory = (categoryId: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(categoryId)
        ? prev.filter((id) => id !== categoryId)
        : [...prev, categoryId]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee) return;

    if (!selectedBranchId) {
      toast.error('Please select an assigned branch.');
      return;
    }

    if (!selectedDesignation) {
      toast.error('Please select a job designation / work.');
      return;
    }

    startTransition(async () => {
      const res = await assignBranchAndWork({
        employeeId: employee.id,
        branchId: selectedBranchId,
        designation: selectedDesignation,
        categoryIds: categories.length > 0 ? selectedCategoryIds : undefined,
      });

      if (res.success) {
        toast.success(
          `Branch & Work assigned to ${employee.firstName} ${employee.lastName} successfully!`
        );
        onOpenChange(false);
        onSuccess(
          res.createdCredentials
            ? {
                employeeName: `${employee.firstName} ${employee.lastName}`,
                loginId: res.createdCredentials.loginId,
                temporaryPassword: res.createdCredentials.temporaryPassword,
              }
            : undefined
        );
      } else {
        toast.error(res.error || 'Failed to assign branch & work.');
      }
    });
  };

  if (!employee) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Briefcase className="size-4.5" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">
                Assign Branch & Work
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Set restaurant branch and operational work role for this staff member.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Employee Summary Card */}
        <div className="rounded-lg border border-border/60 bg-muted/20 p-3 flex items-center justify-between">
          <div>
            <p className="font-semibold text-sm">
              {employee.firstName} {employee.lastName}
            </p>
            <p className="text-xs text-muted-foreground font-mono mt-0.5">
              {employee.employeeCode}
            </p>
          </div>
          <div className="text-right">
            <span className="text-[11px] text-muted-foreground block">Current Work</span>
            <Badge variant="outline" className="text-xs font-normal mt-0.5">
              {employee.designation || 'Unassigned'}
            </Badge>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          {/* Branch Selection */}
          <div className="space-y-1.5">
            <Label htmlFor="branch" className="text-xs font-medium flex items-center gap-1.5">
              <Building2 className="size-3.5 text-muted-foreground" />
              Assigned Branch <span className="text-destructive">*</span>
            </Label>
            <Select
              value={selectedBranchId}
              onValueChange={(val) => setSelectedBranchId(val ?? '')}
              items={branchMap}
            >
              <SelectTrigger id="branch" className="h-10 text-xs">
                <SelectValue placeholder="Select restaurant branch">
                  {(val) => {
                    if (!val) return 'Select restaurant branch';
                    const str = String(val);
                    return (
                      branchMap[str] ||
                      (employee?.branch?.id === str
                        ? `${employee.branch.name} (${employee.branch.city})`
                        : str)
                    );
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {allBranches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name} ({b.city})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              Branch where this employee is actively deployed.
            </p>
          </div>

          {/* Job Designation / Work Selection */}
          <div className="space-y-1.5">
            <Label htmlFor="designation" className="text-xs font-medium flex items-center gap-1.5">
              <Briefcase className="size-3.5 text-muted-foreground" />
              Job Designation / Work <span className="text-destructive">*</span>
            </Label>
            <Select value={selectedDesignation} onValueChange={(val) => setSelectedDesignation(val ?? '')}>
              <SelectTrigger id="designation" className="h-10 text-xs">
                <SelectValue placeholder="Select work designation" />
              </SelectTrigger>
              <SelectContent>
                {APPROVED_DESIGNATIONS.map((desig) => (
                  <SelectItem key={desig} value={desig}>
                    {desig}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              Work role determining shifts, duties, and operational access.
            </p>
          </div>

          {/* Kitchen / Menu Categories Selection */}
          {categories.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs font-medium flex items-center gap-1.5">
                <UtensilsCrossed className="size-3.5 text-muted-foreground" />
                Categories (What this staff member cooks)
              </Label>
              <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto rounded-lg border p-2">
                {categories.map((cat) => {
                  const checked = selectedCategoryIds.includes(cat.id);
                  return (
                    <label
                      key={cat.id}
                      className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-primary/50 bg-primary/5 font-medium'
                          : 'border-border/60 hover:bg-muted/40'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategory(cat.id)}
                        disabled={isPending}
                        className="size-4 rounded border-input accent-primary"
                      />
                      <span className="truncate">{cat.name}</span>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Selected: {selectedCategoryIds.length} categor{selectedCategoryIds.length === 1 ? 'y' : 'ies'}.
              </p>
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isPending || !selectedBranchId || !selectedDesignation}
              className="gap-1.5"
            >
              {isPending ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-3.5" />
                  Save Assignment
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
