'use client';

import { useState, useTransition, useRef } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Loader2,
  ImagePlus,
  X,
  ClipboardList,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  BranchRequestStatus,
  BranchRequestType,
  BranchRequestUrgency,
} from '@prisma/client';

import {
  createBranchRequest,
  updateBranchRequest,
  cancelBranchRequest,
  getBranchRequests,
  type BranchRequestItem,
} from '@/lib/requests/actions';

import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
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

const TYPE_OPTIONS: Array<{ value: BranchRequestType; label: string }> = [
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'REPAIR', label: 'Repair' },
  { value: 'EQUIPMENT', label: 'Equipment' },
  { value: 'UTILITY_BILL', label: 'Utility/Bill' },
  { value: 'SUPPLIES', label: 'Supplies' },
  { value: 'OTHER', label: 'Other' },
];

const URGENCY_OPTIONS: Array<{ value: BranchRequestUrgency; label: string }> = [
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'URGENT', label: 'Urgent' },
];

function getTypeLabel(t: BranchRequestType): string {
  return TYPE_OPTIONS.find((o) => o.value === t)?.label ?? t;
}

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

interface ManagerBranchRequestsClientProps {
  initialRequests: BranchRequestItem[];
}

export function ManagerBranchRequestsClient({
  initialRequests,
}: ManagerBranchRequestsClientProps) {
  const [requests, setRequests] = useState<BranchRequestItem[]>(initialRequests);
  const [isPending, startTransition] = useTransition();
  const [uploading, setUploading] = useState(false);

  // Dialog state
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BranchRequestItem | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BranchRequestItem | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  // Form fields
  const [type, setType] = useState<BranchRequestType>('REPAIR');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [urgency, setUrgency] = useState<BranchRequestUrgency>('MEDIUM');
  const [photos, setPhotos] = useState<string[]>([]);
  const [estimatedCost, setEstimatedCost] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshList = () => {
    startTransition(async () => {
      const res = await getBranchRequests();
      if (res.success && res.data) {
        setRequests(res.data);
      }
    });
  };

  const openCreate = () => {
    setEditing(null);
    setType('REPAIR');
    setTitle('');
    setDescription('');
    setUrgency('MEDIUM');
    setPhotos([]);
    setEstimatedCost('');
    setFormOpen(true);
  };

  const openEdit = (req: BranchRequestItem) => {
    setEditing(req);
    setType(req.type);
    setTitle(req.title);
    setDescription(req.description);
    setUrgency(req.urgency);
    setPhotos(req.photos);
    setEstimatedCost(req.estimatedCost !== null ? String(req.estimatedCost) : '');
    setFormOpen(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    if (photos.length + files.length > 5) {
      toast.error('Maximum 5 photos allowed.');
      return;
    }

    setUploading(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of files) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/uploads/receipt', {
          method: 'POST',
          body: fd,
        });
        const data = (await res.json()) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          throw new Error(data.error || 'Upload failed.');
        }
        uploadedUrls.push(data.url);
      }
      setPhotos((prev) => [...prev, ...uploadedUrls].slice(0, 5));
      toast.success(`${uploadedUrls.length} photo(s) uploaded.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to upload photo.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (type !== 'UTILITY_BILL' && photos.length === 0) {
      toast.error('Please upload at least 1 photo (optional only for Utility/Bill).');
      return;
    }

    const parsedCost = estimatedCost.trim() ? Number(estimatedCost) : null;
    if (parsedCost !== null && (Number.isNaN(parsedCost) || parsedCost < 0)) {
      toast.error('Please enter a valid estimated cost.');
      return;
    }

    startTransition(async () => {
      const payload = {
        type,
        title: title.trim(),
        description: description.trim(),
        urgency,
        photos,
        estimatedCost: parsedCost,
      };
      const res = editing
        ? await updateBranchRequest(editing.id, payload)
        : await createBranchRequest(payload);
      if (res.success) {
        toast.success(res.message || 'Saved.');
        setFormOpen(false);
        refreshList();
      } else {
        toast.error(res.error || 'Failed to save request.');
      }
    });
  };

  const handleCancel = () => {
    if (!cancelTarget) return;
    startTransition(async () => {
      const res = await cancelBranchRequest(cancelTarget.id);
      setCancelTarget(null);
      if (res.success) {
        toast.success(res.message || 'Request cancelled.');
        refreshList();
      } else {
        toast.error(res.error || 'Failed to cancel request.');
      }
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Branch Requests"
        description="Submit maintenance, repair, equipment, supply, or utility bill requests for owner approval."
      >
        <Button size="sm" onClick={openCreate} className="gap-1.5">
          <Plus className="size-4" />
          New Request
        </Button>
      </PageHeader>

      {requests.length === 0 ? (
        <Card className="p-12 text-center space-y-3">
          <ClipboardList className="size-8 mx-auto text-muted-foreground/40" />
          <div>
            <p className="font-semibold text-foreground">No requests yet</p>
            <p className="text-xs text-muted-foreground mt-1">
              Submit your first branch request for owner review and approval.
            </p>
          </div>
          <Button size="sm" onClick={openCreate} className="gap-1.5 mx-auto w-fit">
            <Plus className="size-4" />
            New Request
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.map((req) => (
            <Card key={req.id} className="p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">
                      {req.requestNumber}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {getTypeLabel(req.type)}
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
                    {req.estimatedCost !== null && (
                      <span>
                        Est. Cost:{' '}
                        <strong className="font-mono text-foreground">
                          ₹{req.estimatedCost.toLocaleString('en-IN')}
                        </strong>
                      </span>
                    )}
                    <span>
                      Submitted:{' '}
                      {new Date(req.createdAt).toLocaleDateString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                    {req.expenseNumber && (
                      <span>
                        Recorded Expense:{' '}
                        <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                          {req.expenseNumber} (₹
                          {(req.expenseAmount ?? 0).toLocaleString('en-IN')})
                        </strong>
                      </span>
                    )}
                  </div>
                </div>

                {req.status === 'PENDING' && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1 text-xs"
                      onClick={() => openEdit(req)}
                    >
                      <Pencil className="size-3.5" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 gap-1 text-xs text-destructive hover:bg-destructive/10"
                      onClick={() => setCancelTarget(req)}
                    >
                      <Trash2 className="size-3.5" />
                      Cancel
                    </Button>
                  </div>
                )}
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
                  <span className="font-semibold text-foreground">Owner&apos;s Note: </span>
                  <span className="text-muted-foreground">{req.ownerNote}</span>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* New / Edit Request Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Branch Request' : 'New Request'}</DialogTitle>
            <DialogDescription className="text-xs">
              Describe the exact issue and attach 1–5 photos (optional for Utility/Bill).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Type</Label>
                <Select
                  value={type}
                  onValueChange={(v) => setType((v as BranchRequestType) || 'REPAIR')}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TYPE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Urgency</Label>
                <Select
                  value={urgency}
                  onValueChange={(v) =>
                    setUrgency((v as BranchRequestUrgency) || 'MEDIUM')
                  }
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {URGENCY_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="req-title" className="text-xs">
                Title <span className="text-destructive">*</span>
              </Label>
              <Input
                id="req-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Oven deck 2 heating element faulty"
                required
                minLength={3}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="req-desc" className="text-xs">
                Exact Issue <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="req-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe exactly what is broken, missing, or due..."
                required
                minLength={5}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="req-cost" className="text-xs">
                Estimated Cost (₹) <span className="text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="req-cost"
                type="number"
                min="0"
                step="1"
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                placeholder="e.g. 2500"
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs">
                  Photos ({photos.length}/5){' '}
                  {type !== 'UTILITY_BILL' ? (
                    <span className="text-destructive">*</span>
                  ) : (
                    <span className="text-muted-foreground">(optional for bills)</span>
                  )}
                </Label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  disabled={uploading || photos.length >= 5}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="size-3.5" />
                  )}
                  Upload
                </Button>
              </div>
              {photos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {photos.map((url, idx) => (
                    <div
                      key={`${url}-${idx}`}
                      className="relative size-16 overflow-hidden rounded-md border bg-muted"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt={`Photo ${idx + 1}`} className="size-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setPhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute top-0.5 right-0.5 rounded-full bg-background/80 p-0.5 hover:bg-destructive hover:text-destructive-foreground"
                        aria-label="Remove photo"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFormOpen(false)}
                disabled={isPending}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending || uploading}>
                {isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                {editing ? 'Save Changes' : 'Submit Request'}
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

      {/* Cancel Confirmation */}
      <ConfirmDialog
        open={!!cancelTarget}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="Cancel Request?"
        description={`Are you sure you want to cancel ${cancelTarget?.requestNumber}?`}
        confirmLabel="Cancel Request"
        onConfirm={handleCancel}
      />
    </div>
  );
}
