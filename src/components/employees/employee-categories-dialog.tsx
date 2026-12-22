'use client';

import { useState, useTransition } from 'react';
import { UtensilsCrossed, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  assignEmployeeCategories,
  type MenuCategoryOption,
} from '@/lib/employees/actions';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface EmployeeCategoriesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: {
    id: string;
    name: string;
    employeeCode: string;
    designation: string;
    categoryIds: string[];
  } | null;
  categories: MenuCategoryOption[];
  onSuccess: () => void;
}

export function EmployeeCategoriesDialog({
  open,
  onOpenChange,
  employee,
  categories,
  onSuccess,
}: EmployeeCategoriesDialogProps) {
  const [isPending, startTransition] = useTransition();
  const [selectedIds, setSelectedIds] = useState<string[]>(
    () => employee?.categoryIds ?? []
  );

  const toggleCategory = (categoryId: string) => {
    setSelectedIds((prev) =>
      prev.includes(categoryId)
        ? prev.filter((id) => id !== categoryId)
        : [...prev, categoryId]
    );
  };

  const handleSave = () => {
    if (!employee) return;
    startTransition(async () => {
      const res = await assignEmployeeCategories(employee.id, selectedIds);
      if (res.success) {
        toast.success(`Categories updated for ${employee.name}.`);
        onOpenChange(false);
        onSuccess();
      } else {
        toast.error(res.error || 'Failed to update categories.');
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
              <UtensilsCrossed className="size-4.5" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">
                Assign Categories
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Select all menu categories this staff member cooks.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="rounded-lg border border-border/60 bg-muted/20 p-3 flex items-center justify-between">
          <div>
            <p className="font-semibold text-sm">{employee.name}</p>
            <p className="text-xs text-muted-foreground font-mono mt-0.5">
              {employee.employeeCode}
            </p>
          </div>
          <Badge variant="outline" className="text-xs font-normal">
            {employee.designation}
          </Badge>
        </div>

        <div className="space-y-2 max-h-64 overflow-y-auto py-1">
          {categories.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              No active menu categories found.
            </p>
          ) : (
            categories.map((cat) => {
              const checked = selectedIds.includes(cat.id);
              return (
                <label
                  key={cat.id}
                  className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm cursor-pointer transition-colors ${
                    checked
                      ? 'border-primary/50 bg-primary/5'
                      : 'border-border hover:bg-muted/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCategory(cat.id)}
                    disabled={isPending}
                    className="size-4 rounded border-input accent-primary"
                  />
                  <span className="font-medium flex-1">{cat.name}</span>
                </label>
              );
            })
          )}
        </div>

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
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={isPending}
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
                Save Categories ({selectedIds.length})
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
