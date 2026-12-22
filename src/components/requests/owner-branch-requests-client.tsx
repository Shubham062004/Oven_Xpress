'use client';

import { useState, useTransition, useRef } from 'react';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  AlertTriangle,
  ClipboardList,
  CheckCheck,
  ImagePlus,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  BranchRequestStatus,
  BranchRequestType,
  BranchRequestUrgency,
  PaymentMethod,
} from '@prisma/client';

import {
  getBranchRequests,
  approveBranchRequest,
  rejectBranchRequest,
  completeBranchRequest,
  type BranchRequestItem,
} from '@/lib/requests/actions';
import { formatDateIST } from '@/lib/reports/ist-date-utils';

import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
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

interface OwnerBranchRequestsClientProps {
  initialRequests: BranchRequestItem[];
  branches: Array<{ id: string; name: string; code: string }>;
  categories: Array<{ id: string; name: string }>;
}

const TYPE_LABELS: Record<BranchRequestType, string> = {
  MAINTENANCE: 'Maintenance',
  REPAIR: 'Repair',
  EQUIPMENT: 'Equipment',
  UTILITY_BILL: 'Utility/Bill',
  SUPPLIES: 'Supplies',
  OTHER: 'Other',
};

const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
];

function getStatusBadgeClass(status: BranchRequestStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30';
    case 'COMPLETED':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30';
    case 'REJECTED':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30';
    case 'CANCELLED':
      return 'bg-muted text-muted-foreground border';
    case 'PENDING':
    default:
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30';
  }
}

function getUrgencyBadgeClass(urgency: BranchRequestUrgency): string {
  switch (urgency) {
    case 'URGENT':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/40';
    case 'MEDIUM':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30';
    case 'LOW':
    default:
      return 'bg-muted text-muted-foreground border';
  }
}

export function OwnerBranchRequestsClient({
  initialRequests,
  branches,
  categories,
}: OwnerBranchRequestsClientProps) {
  const [requests, setRequests] = useState<BranchRequestItem[]>(initialRequests);
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isPending, startTransition] = useTransition();

  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  // Reject dialog
  const [rejectTarget, setRejectTarget] = useState<BranchRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Complete dialog
  const [completeTarget, setCompleteTarget] = useState<BranchRequestItem | null>(null);
  const [actualAmount, setActualAmount] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [expenseDate, setExpenseDate] = useState(formatDateIST(new Date()));
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [completeNote, setCompleteNote] = useState('');
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const receiptInputRef = useRef<HTMLInputElement>(null);

  const loadRequests = (nextBranch?: string, nextStatus?: string) => {
    const b = nextBranch ?? branchFilter;
    const s = nextStatus ?? statusFilter;
    startTransition(async () => {
      const res = await getBranchRequests({
        branchId: b === 'ALL' ? undefined : b,
        status: s === 'ALL' ? undefined : (s as BranchRequestStatus),
      });
      if (res.success && res.data) {
        setRequests(res.data);
      } else {
        toast.error(res.error || 'Failed to load requests.');
      }
    });
  };

  const handleApprove = (req: BranchRequestItem) => {
    startTransition(async () => {
      const res = await approveBranchRequest(req.id);
      if (res.success) {
        toast.success(res.message || 'Request approved.');
        loadRequests();
      } else {
        toast.error(res.error || 'Failed to approve.');
      }
    });
  };

  const handleRejectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    startTransition(async () => {
      const res = await rejectBranchRequest(rejectTarget.id, rejectReason);
      if (res.success) {
        toast.success(res.message || 'Request rejected.');
        setRejectTarget(null);
        setRejectReason('');
        loadRequests();
      } else {
        toast.error(res.error || 'Failed to reject.');
      }
    });
  };

  const openComplete = (req: BranchRequestItem) => {
    setCompleteTarget(req);
    setActualAmount(req.estimatedCost !== null ? String(req.estimatedCost) : '');
    setCategoryId(categories[0]?.id ?? '');
    setPaymentMethod('UPI');
    setExpenseDate(formatDateIST(new Date()));
    setReceiptUrl(null);
    setCompleteNote('');
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingReceipt(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/uploads/receipt', { method: 'POST', body: fd });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error || 'Upload failed.');
      setReceiptUrl(data.url);
      toast.success('Receipt uploaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to upload receipt.');
    } finally {
      setUploadingReceipt(false);
      if (receiptInputRef.current) receiptInputRef.current.value = '';
    }
  };

  const handleCompleteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeTarget) return;
    const amt = Number(actualAmount);
    if (!amt || amt <= 0) {
      toast.error('Please enter a valid actual amount.');
      return;
    }
    startTransition(async () => {
      const res = await completeBranchRequest({
        requestId: completeTarget.id,
        amount: amt,
        categoryId,
        paymentMethod,
        expenseDate,
        receiptUrl,
        note: completeNote.trim() || undefined,
      });
      if (res.success) {
        toast.success(res.message || 'Completed and expense recorded.');
        setCompleteTarget(null);
        loadRequests();
      } else {
        toast.error(res.error || 'Failed to complete request.');
      }
    });
  };

  const pendingCount = requests.filter((r) => r.status === 'PENDING').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Branch Requests"
        description="Review maintenance, repair, equipment, supply, and bill requests from all branches (Urgent first)."
      >
        <div className="flex flex-wrap items-center gap-2">
          {pendingCount > 0 && (
            <Badge variant="destructive" className="text-xs px-2 py-1">
              {pendingCount} Pending
            </Badge>
          )}
          <Select
            value={branchFilter}
            onValueChange={(v) => {
              const next = v || 'ALL';
              setBranchFilter(next);
              loadRequests(next, statusFilter);
            }}
          >
            <SelectTrigger className="w-44 h-9 text-xs">
              <SelectValue placeholder="All Branches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Branches</SelectItem>
              {branches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={statusFilter}
            onValueChange={(v) => {
              const next = v || 'ALL';
              setStatusFilter(next);
              loadRequests(branchFilter, next);
            }}
          >
            <SelectTrigger className="w-36 h-9 text-xs">
              <SelectValue placeholder="All Statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Statuses</SelectItem>
              <SelectItem value="PENDING">Pending</SelectItem>
              <SelectItem value="APPROVED">Approved</SelectItem>
              <SelectItem value="COMPLETED">Completed</SelectItem>
              <SelectItem value="REJECTED">Rejected</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </PageHeader>

      {requests.length === 0 ? (
        <Card className="p-12 text-center space-y-2">
          <ClipboardList className="size-8 mx-auto text-muted-foreground/40" />
          <p className="font-semibold text-foreground">No requests found</p>
          <p className="text-xs text-muted-foreground">
            Branch manager requests will appear here sorted by urgency.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.map((req) => (
            <Card key={req.id} className="p-4 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">
                      {req.requestNumber}
                    </span>
                    <Badge variant="secondary" className="text-[10px]">
                      {req.branchName}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {TYPE_LABELS[req.type]}
                    </Badge>
                    <Badge className={`text-[10px] ${getUrgencyBadgeClass(req.urgency)}`}>
                      {req.urgency === 'URGENT' && (
                        <AlertTriangle className="size-2.5 mr-1" />
                      )}
                      {req.urgency}
                    </Badge>
                    <Badge className={`text-[10px] ${getStatusBadgeClass(req.status)}`}>
                      {req.status}
                    </Badge>
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">{req.title}</h3>
                  <p className="text-xs text-muted-foreground whitespace-pre-line">
                    {req.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground pt-1">
                    <span>
                      By: <strong className="text-foreground">{req.requestedByName}</strong>
                    </span>
                    {req.estimatedCost !== null && (
                      <span>
                        Est. Cost:{' '}
                        <strong className="font-mono text-foreground">
                          ₹{req.estimatedCost.toLocaleString('en-IN')}
                        </strong>
                      </span>
                    )}
                    {req.expenseNumber && (
                      <span>
                        Expense:{' '}
                        <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                          {req.expenseNumber} (₹
                          {(req.expenseAmount ?? 0).toLocaleString('en-IN')})
                        </strong>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {req.status === 'PENDING' && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
                        disabled={isPending}
                        onClick={() => handleApprove(req)}
                      >
                        <CheckCircle2 className="size-3.5" />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1 border-destructive/40 text-destructive hover:bg-destructive/10"
                        disabled={isPending}
                        onClick={() => {
                          setRejectTarget(req);
                          setRejectReason('');
                        }}
                      >
                        <XCircle className="size-3.5" />
                        Reject
                      </Button>
                    </>
                  )}
                  {req.status === 'APPROVED' && (
                    <Button
                      size="sm"
                      className="h-8 gap-1.5"
                      disabled={isPending}
                      onClick={() => openComplete(req)}
                    >
                      <CheckCheck className="size-3.5" />
                      Complete &amp; Record Expense
                    </Button>
                  )}
                </div>
              </div>

              {req.photos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {req.photos.map((url, idx) => (
                    <button
                      key={`${url}-${idx}`}
                      type="button"
                      onClick={() => setPreviewPhoto(url)}
                      className="size-16 overflow-hidden rounded-md border bg-muted hover:opacity-80 transition-opacity"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={url}
                        alt={`Request photo ${idx + 1}`}
                        className="size-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              {req.ownerNote && (
                <div className="rounded-md border border-border/70 bg-muted/40 px-3 py-2 text-xs">
                  <span className="font-semibold text-foreground">Note: </span>
                  <span className="text-muted-foreground">{req.ownerNote}</span>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Reject Dialog (reason required) */}
      <Dialog open={!!rejectTarget} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject Request</DialogTitle>
            <DialogDescription className="text-xs">
              Provide a reason for rejecting {rejectTarget?.requestNumber}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRejectSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="reject-reason" className="text-xs">
                Rejection Reason <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="reject-reason"
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Explain why this request is rejected..."
                required
                minLength={3}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRejectTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="destructive"
                disabled={isPending || rejectReason.trim().length < 3}
              >
                {isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                Reject Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Complete Dialog (creates 1 approved expense) */}
      <Dialog open={!!completeTarget} onOpenChange={(o) => !o && setCompleteTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Complete Request &amp; Record Expense</DialogTitle>
            <DialogDescription className="text-xs">
              Creates one approved branch expense linked to{' '}
              <strong>{completeTarget?.requestNumber}</strong>.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCompleteSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="cmp-amt" className="text-xs">
                  Actual Amount (₹) <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="cmp-amt"
                  type="number"
                  min="1"
                  step="0.01"
                  value={actualAmount}
                  onChange={(e) => setActualAmount(e.target.value)}
                  className="font-mono"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cmp-date" className="text-xs">
                  Expense Date <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="cmp-date"
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Expense Category</Label>
                <Select
                  value={categoryId}
                  onValueChange={(v) => setCategoryId(v || '')}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Payment Method</Label>
                <Select
                  value={paymentMethod}
                  onValueChange={(v) => setPaymentMethod((v as PaymentMethod) || 'UPI')}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((pm) => (
                      <SelectItem key={pm.value} value={pm.value}>
                        {pm.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs">
                  Receipt <span className="text-muted-foreground">(optional)</span>
                </Label>
                <input
                  ref={receiptInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleReceiptUpload}
                  className="hidden"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  disabled={uploadingReceipt}
                  onClick={() => receiptInputRef.current?.click()}
                >
                  {uploadingReceipt ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="size-3.5" />
                  )}
                  {receiptUrl ? 'Replace' : 'Upload'}
                </Button>
              </div>
              {receiptUrl && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  Receipt attached.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cmp-note" className="text-xs">
                Note <span className="text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="cmp-note"
                value={completeNote}
                onChange={(e) => setCompleteNote(e.target.value)}
                placeholder="Payment ref or completion remarks..."
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCompleteTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isPending || uploadingReceipt || !categoryId}
              >
                {isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                Complete &amp; Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Photo Preview Dialog */}
      <Dialog open={!!previewPhoto} onOpenChange={(o) => !o && setPreviewPhoto(null)}>
        <DialogContent className="max-w-2xl p-2">
          {previewPhoto && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewPhoto}
              alt="Request photo preview"
              className="w-full max-h-[80vh] object-contain rounded-md"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
