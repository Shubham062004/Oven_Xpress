'use client';

import { useState, useTransition, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AlertCircle, Loader2, User, Building2, Tag } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
import { createCustomerIssue, getAssignableStaff } from '@/lib/customers/actions';
import type { IssueType, IssuePriority } from '@/lib/customers/types';

interface IssueDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId?: string;
  customerName?: string;
  orderId?: string;
  orderNumber?: string;
  branchId?: string;
  branches: Array<{ id: string; name: string }>;
  onSuccess?: () => void;
}

export function IssueDialog({
  open,
  onOpenChange,
  customerId,
  customerName,
  orderId,
  orderNumber,
  branchId: defaultBranchId,
  branches,
  onSuccess,
}: IssueDialogProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [selectedBranchId, setSelectedBranchId] = useState(defaultBranchId || branches[0]?.id || '');
  const [type, setType] = useState<IssueType>('FOOD_QUALITY');
  const [priority, setPriority] = useState<IssuePriority>('MEDIUM');
  const [description, setDescription] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [staffList, setStaffList] = useState<Array<{ id: string; name: string; designation: string }>>([]);

  const [prevOpen, setPrevOpen] = useState(open);
  const [prevDefaultBranchId, setPrevDefaultBranchId] = useState(defaultBranchId);

  if (open !== prevOpen || defaultBranchId !== prevDefaultBranchId) {
    setPrevOpen(open);
    setPrevDefaultBranchId(defaultBranchId);
    if (open) {
      if (defaultBranchId) {
        setSelectedBranchId(defaultBranchId);
      } else if (branches.length > 0) {
        setSelectedBranchId(branches[0].id);
      }
    }
  }

  // Load assignable staff whenever selected branch changes
  useEffect(() => {
    if (!selectedBranchId) return;
    let isMounted = true;

    getAssignableStaff(selectedBranchId).then((res) => {
      if (isMounted && res.success && res.data) {
        setStaffList(res.data);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [selectedBranchId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedBranchId) {
      toast.error('Branch is required for issue logging');
      return;
    }
    if (!description.trim()) {
      toast.error('Issue description is required');
      return;
    }

    startTransition(async () => {
      try {
        const res = await createCustomerIssue({
          customerId: customerId || undefined,
          orderId: orderId || undefined,
          branchId: selectedBranchId,
          type,
          priority,
          description: description.trim(),
          assignedTo: assignedTo || undefined,
        });

        if (res.success) {
          toast.success(
            `Issue ${res.data?.issueNumber || ''} created successfully with strict branch verification.`
          );
          setDescription('');
          setAssignedTo('');
          onOpenChange(false);
          router.refresh();
          onSuccess?.();
        } else {
          toast.error(res.error || 'Failed to create issue');
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'An unexpected error occurred';
        toast.error(message);
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertCircle className="size-5 text-amber-500" />
              Log Customer Operational Issue
            </DialogTitle>
            <DialogDescription>
              Record an operational complaint, service discrepancy, or food quality issue. Issues follow a tracked lifecycle without attributing automatic fault.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            {/* Customer & Order Context Badge */}
            {(customerName || orderNumber) && (
              <div className="rounded-lg bg-muted/60 p-3 text-xs flex flex-wrap gap-4 items-center">
                {customerName && (
                  <div>
                    <span className="text-muted-foreground">Customer: </span>
                    <span className="font-semibold">{customerName}</span>
                  </div>
                )}
                {orderNumber && (
                  <div>
                    <span className="text-muted-foreground">Linked Order: </span>
                    <span className="font-semibold">{orderNumber}</span>
                  </div>
                )}
              </div>
            )}

            {/* Branch Selection */}
            <div className="grid gap-2">
              <Label className="flex items-center gap-1.5 text-xs font-semibold">
                <Building2 className="size-3.5 text-muted-foreground" /> Responsible Branch *
              </Label>
              <Select
                value={selectedBranchId}
                onValueChange={(v) => {
                  if (v) {
                    setSelectedBranchId(v);
                    setAssignedTo('');
                  }
                }}
                disabled={!!defaultBranchId || isPending}
              >
                <SelectTrigger className="w-full h-9 text-sm">
                  <SelectValue placeholder="Select branch">
                    {branches.find((b) => b.id === selectedBranchId)?.name || 'Select branch'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Type and Priority */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label className="flex items-center gap-1.5 text-xs font-semibold">
                  <Tag className="size-3.5 text-muted-foreground" /> Issue Category *
                </Label>
                <Select
                  value={type}
                  onValueChange={(v) => v && setType(v as IssueType)}
                  disabled={isPending}
                >
                  <SelectTrigger className="w-full h-9 text-sm">
                    <SelectValue>
                      {
                        {
                          FOOD_QUALITY: 'Food Quality',
                          WRONG_ORDER: 'Wrong Order',
                          MISSING_ITEM: 'Missing Item',
                          LATE_ORDER: 'Late Order / Delay',
                          PAYMENT: 'Payment Discrepancy',
                          STAFF_SERVICE: 'Staff Service',
                          CLEANLINESS: 'Cleanliness',
                          DELIVERY: 'Delivery Problem',
                          OTHER: 'Other Inquiry',
                        }[type]
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FOOD_QUALITY">Food Quality</SelectItem>
                    <SelectItem value="WRONG_ORDER">Wrong Order</SelectItem>
                    <SelectItem value="MISSING_ITEM">Missing Item</SelectItem>
                    <SelectItem value="LATE_ORDER">Late Order / Delay</SelectItem>
                    <SelectItem value="PAYMENT">Payment Discrepancy</SelectItem>
                    <SelectItem value="STAFF_SERVICE">Staff Service</SelectItem>
                    <SelectItem value="CLEANLINESS">Cleanliness</SelectItem>
                    <SelectItem value="DELIVERY">Delivery Problem</SelectItem>
                    <SelectItem value="OTHER">Other Inquiry</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label className="flex items-center gap-1.5 text-xs font-semibold">
                  Priority Level *
                </Label>
                <Select
                  value={priority}
                  onValueChange={(v) => v && setPriority(v as IssuePriority)}
                  disabled={isPending}
                >
                  <SelectTrigger className="w-full h-9 text-sm">
                    <SelectValue>
                      {
                        {
                          LOW: 'Low - General Feedback',
                          MEDIUM: 'Medium - Attention Needed',
                          HIGH: 'High - Urgent Resolution',
                          URGENT: 'Urgent - Critical Escalation',
                        }[priority]
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">Low - General Feedback</SelectItem>
                    <SelectItem value="MEDIUM">Medium - Attention Needed</SelectItem>
                    <SelectItem value="HIGH">High - Urgent Resolution</SelectItem>
                    <SelectItem value="URGENT">Urgent - Critical Escalation</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Description */}
            <div className="grid gap-2">
              <Label htmlFor="issue-desc" className="text-xs font-semibold">
                Complaint / Incident Description *
              </Label>
              <Textarea
                id="issue-desc"
                placeholder="Detail the issue reported by the customer. E.g. Chicken pizza arrived cold, crust was burnt..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isPending}
                rows={3}
                required
              />
            </div>

            {/* Staff Assignment */}
            <div className="grid gap-2">
              <Label className="flex items-center gap-1.5 text-xs font-semibold">
                <User className="size-3.5 text-muted-foreground" /> Assign to Branch Staff (Optional)
              </Label>
              <Select
                value={assignedTo || '__unassigned__'}
                onValueChange={(v) => setAssignedTo(!v || v === '__unassigned__' ? '' : v)}
                disabled={isPending}
              >
                <SelectTrigger className="w-full h-9 text-sm">
                  <SelectValue>
                    {assignedTo
                      ? (() => {
                          const emp = staffList.find((e) => e.id === assignedTo);
                          return emp
                            ? `${emp.name} — ${emp.designation}`
                            : 'Unassigned (Queue for Branch Supervisor)';
                        })()
                      : 'Unassigned (Queue for Branch Supervisor)'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__unassigned__">Unassigned (Queue for Branch Supervisor)</SelectItem>
                  {staffList.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.name} — {emp.designation}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Branch security prohibits cross-branch assignment. Only active employees belonging to the selected branch are listed.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="gap-1.5">
              {isPending && <Loader2 className="size-4 animate-spin" />}
              Log Issue
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
