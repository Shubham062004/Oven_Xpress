'use client';

import { useState, useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import type { BranchWithManager } from '@/lib/branches/actions';
import { createBranch, updateBranch } from '@/lib/branches/actions';
import { createBranchSchema, updateBranchSchema } from '@/lib/validations/branch';
import { sanitizePhoneInput, sanitizePincodeInput } from '@/lib/utils/phone';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

// ─── Props ──────────────────────────────────────────────────────────────────

interface BranchFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branch?: BranchWithManager | null; // If provided, the form is in "edit" mode
  onSuccess: (updatedBranch?: BranchWithManager) => void;
}

// ─── Component ──────────────────────────────────────────────────────────────

export function BranchFormDialog({
  open,
  onOpenChange,
  branch,
  onSuccess,
}: BranchFormDialogProps) {
  const isEditing = !!branch;
  const [isPending, startTransition] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // ─── Form State ─────────────────────────────────────────────────────────

  const [formData, setFormData] = useState({
    name: branch?.name ?? '',
    code: branch?.code ?? '',
    description: branch?.description ?? '',
    address: branch?.address ?? '',
    city: branch?.city ?? '',
    state: branch?.state ?? '',
    postalCode: branch?.postalCode ?? '',
    phone: branch?.phone ?? '',
    email: branch?.email ?? '',
    openingTime: branch?.openingTime ?? '11:00',
    closingTime: branch?.closingTime ?? '23:00',
    deliveryEnabled: branch?.deliveryEnabled ?? true,
    pickupEnabled: branch?.pickupEnabled ?? true,
    deliveryFee: branch?.deliveryFee ?? 25,
    freeDeliveryAbove: branch?.freeDeliveryAbove ?? 399,
    minOrderValue: branch?.minOrderValue ?? 99,
    serviceArea: branch?.serviceArea ?? '',
    estimatedPickupMinutes: branch?.estimatedPickupMinutes ?? 15,
    estimatedDeliveryMinutes: branch?.estimatedDeliveryMinutes ?? 30,
    maxConcurrentOrders: branch?.maxConcurrentOrders ?? 15,
    surgeExtraMinutesPerOrders: branch?.surgeExtraMinutesPerOrders ?? 5,
    slotLengthMinutes: branch?.slotLengthMinutes ?? 15,
    status: (branch?.status ?? 'ACTIVE') as 'ACTIVE' | 'INACTIVE',
  });

  const [prevBranch, setPrevBranch] = useState(branch);
  const [prevOpen, setPrevOpen] = useState(open);

  // Adjust form state during render when branch or open changes
  if (branch !== prevBranch || open !== prevOpen) {
    setPrevBranch(branch);
    setPrevOpen(open);
    if (branch) {
      setFormData({
        name: branch.name ?? '',
        code: branch.code ?? '',
        description: branch.description ?? '',
        address: branch.address ?? '',
        city: branch.city ?? '',
        state: branch.state ?? '',
        postalCode: branch.postalCode ?? '',
        phone: branch.phone ? sanitizePhoneInput(branch.phone) : '',
        email: branch.email ?? '',
        openingTime: branch.openingTime ?? '11:00',
        closingTime: branch.closingTime ?? '23:00',
        deliveryEnabled: branch.deliveryEnabled ?? true,
        pickupEnabled: branch.pickupEnabled ?? true,
        deliveryFee: branch.deliveryFee ?? 25,
        freeDeliveryAbove: branch.freeDeliveryAbove ?? 399,
        minOrderValue: branch.minOrderValue ?? 99,
        serviceArea: branch.serviceArea ?? '',
        estimatedPickupMinutes: branch.estimatedPickupMinutes ?? 15,
        estimatedDeliveryMinutes: branch.estimatedDeliveryMinutes ?? 30,
        maxConcurrentOrders: branch.maxConcurrentOrders ?? 15,
        surgeExtraMinutesPerOrders: branch.surgeExtraMinutesPerOrders ?? 5,
        slotLengthMinutes: branch.slotLengthMinutes ?? 15,
        status: branch.status ?? 'ACTIVE',
      });
    } else {
      setFormData({
        name: '',
        code: '',
        description: '',
        address: '',
        city: '',
        state: '',
        postalCode: '',
        phone: '',
        email: '',
        openingTime: '11:00',
        closingTime: '23:00',
        deliveryEnabled: true,
        pickupEnabled: true,
        deliveryFee: 25,
        freeDeliveryAbove: 399,
        minOrderValue: 99,
        serviceArea: '',
        estimatedPickupMinutes: 15,
        estimatedDeliveryMinutes: 30,
        maxConcurrentOrders: 15,
        surgeExtraMinutesPerOrders: 5,
        slotLengthMinutes: 15,
        status: 'ACTIVE',
      });
    }
    setFieldErrors({});
    setFormError(null);
  }

  const updateField = (field: string, value: string | number | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }));

    // Clear field error on change
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (formError) setFormError(null);
  };

  // ─── Client-side Validation ─────────────────────────────────────────────

  const validateClient = (): boolean => {
    const payload = {
      ...formData,
      managerId: null,
    };
    const schema = isEditing ? updateBranchSchema : createBranchSchema;
    const result = schema.safeParse(payload);

    if (!result.success) {
      const errors: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const key = issue.path[0]?.toString() ?? '_form';
        if (!errors[key]) errors[key] = [];
        errors[key].push(issue.message);
      }
      setFieldErrors(errors);
      return false;
    }

    setFieldErrors({});
    return true;
  };

  // ─── Submit ─────────────────────────────────────────────────────────────

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    // Client validation first
    if (!validateClient()) return;

    const payload = {
      ...formData,
      managerId: null,
    };

    startTransition(async () => {
      const result = isEditing
        ? await updateBranch(branch.id, payload)
        : await createBranch(payload);

      if (result.success) {
        toast.success(
          isEditing
            ? `Branch "${formData.name}" updated successfully.`
            : `Branch "${formData.name}" created successfully.`
        );
        onSuccess(result.data);
        onOpenChange(false);
      } else {
        setFormError(result.error ?? 'An unexpected error occurred.');
        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors);
        }
      }
    });
  };

  // ─── Field Helper ───────────────────────────────────────────────────────

  const getFieldError = (field: string) => fieldErrors[field]?.[0];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? 'Edit Branch' : 'Add New Branch'}
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Update branch information, location, contact, and operating status.'
              : 'Fill in the details to create a new restaurant branch.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} id="branch-form" className="space-y-4">
          {/* Form Error */}
          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </div>
          )}

          {/* Branch Status */}
          <div className="space-y-1.5">
            <Label htmlFor="branch-status">Branch Status</Label>
            <Select
              value={formData.status}
              onValueChange={(val) =>
                updateField('status', (val as 'ACTIVE' | 'INACTIVE') ?? 'ACTIVE')
              }
              disabled={isPending}
            >
              <SelectTrigger id="branch-status" className="w-full">
                <SelectValue placeholder="Select status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ACTIVE">Active</SelectItem>
                <SelectItem value="INACTIVE">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Branch Name */}
          <div className="space-y-1.5">
            <Label htmlFor="branch-name">
              Branch Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="branch-name"
              placeholder="e.g. Food Square LPU"
              value={formData.name}
              onChange={(e) => updateField('name', e.target.value)}
              aria-invalid={!!getFieldError('name')}
              disabled={isPending}
            />
            {getFieldError('name') && (
              <p className="text-xs text-destructive">{getFieldError('name')}</p>
            )}
          </div>

          {/* Branch Code */}
          <div className="space-y-1.5">
            <Label htmlFor="branch-code">
              Branch Code <span className="text-destructive">*</span>
            </Label>
            <Input
              id="branch-code"
              placeholder="e.g. DT-MAIN"
              value={formData.code}
              onChange={(e) => updateField('code', e.target.value.toUpperCase())}
              aria-invalid={!!getFieldError('code')}
              disabled={isPending}
            />
            {getFieldError('code') && (
              <p className="text-xs text-destructive">{getFieldError('code')}</p>
            )}
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label htmlFor="branch-description">Description</Label>
            <Input
              id="branch-description"
              placeholder="Brief description of the branch"
              value={formData.description}
              onChange={(e) => updateField('description', e.target.value)}
              disabled={isPending}
            />
          </div>

          {/* Address */}
          <div className="space-y-1.5">
            <Label htmlFor="branch-address">
              Address <span className="text-destructive">*</span>
            </Label>
            <Input
              id="branch-address"
              placeholder="Street address"
              value={formData.address}
              onChange={(e) => updateField('address', e.target.value)}
              aria-invalid={!!getFieldError('address')}
              disabled={isPending}
            />
            {getFieldError('address') && (
              <p className="text-xs text-destructive">{getFieldError('address')}</p>
            )}
          </div>

          {/* City & State */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="branch-city">
                City <span className="text-destructive">*</span>
              </Label>
              <Input
                id="branch-city"
                placeholder="e.g. Mumbai"
                value={formData.city}
                onChange={(e) => updateField('city', e.target.value)}
                aria-invalid={!!getFieldError('city')}
                disabled={isPending}
              />
              {getFieldError('city') && (
                <p className="text-xs text-destructive">{getFieldError('city')}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="branch-state">State</Label>
              <Input
                id="branch-state"
                placeholder="e.g. Maharashtra"
                value={formData.state}
                onChange={(e) => updateField('state', e.target.value)}
                disabled={isPending}
              />
            </div>
          </div>

          {/* Postal Code */}
          <div className="space-y-1.5">
            <Label htmlFor="branch-postalCode">Postal Code</Label>
            <Input
              id="branch-postalCode"
              inputMode="numeric"
              maxLength={6}
              placeholder="6-digit PIN (e.g. 144411)"
              value={formData.postalCode}
              onChange={(e) => updateField('postalCode', sanitizePincodeInput(e.target.value))}
              disabled={isPending}
            />
          </div>

          {/* Phone & Email */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="branch-phone">Phone</Label>
              <Input
                id="branch-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                placeholder="10-digit number (e.g. 8005497014)"
                value={formData.phone}
                onChange={(e) => updateField('phone', sanitizePhoneInput(e.target.value))}
                aria-invalid={!!getFieldError('phone')}
                disabled={isPending}
              />
              {getFieldError('phone') && (
                <p className="text-xs text-destructive">{getFieldError('phone')}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="branch-email">Email</Label>
              <Input
                id="branch-email"
                type="email"
                placeholder="e.g. branch@ovenxpress.com"
                value={formData.email}
                onChange={(e) => updateField('email', e.target.value)}
                aria-invalid={!!getFieldError('email')}
                disabled={isPending}
              />
              {getFieldError('email') && (
                <p className="text-xs text-destructive">{getFieldError('email')}</p>
              )}
            </div>
          </div>

          {/* Opening & Closing Hours */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="branch-openingTime">Opening Time</Label>
              <Input
                id="branch-openingTime"
                type="time"
                value={formData.openingTime}
                onChange={(e) => updateField('openingTime', e.target.value)}
                aria-invalid={!!getFieldError('openingTime')}
                disabled={isPending}
              />
              {getFieldError('openingTime') && (
                <p className="text-xs text-destructive">{getFieldError('openingTime')}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="branch-closingTime">Closing Time</Label>
              <Input
                id="branch-closingTime"
                type="time"
                value={formData.closingTime}
                onChange={(e) => updateField('closingTime', e.target.value)}
                aria-invalid={!!getFieldError('closingTime')}
                disabled={isPending}
              />
              {getFieldError('closingTime') && (
                <p className="text-xs text-destructive">{getFieldError('closingTime')}</p>
              )}
            </div>
          </div>

          {/* Fulfillment & Delivery Settings */}
          <div className="rounded-lg border border-border p-3 space-y-3 bg-muted/20">
            <span className="text-xs font-semibold text-foreground block">
              Order Modes, Delivery Fees &amp; ETAs
            </span>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.pickupEnabled}
                  onChange={(e) => updateField('pickupEnabled', e.target.checked)}
                  disabled={isPending}
                />
                Pickup Enabled
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.deliveryEnabled}
                  onChange={(e) => updateField('deliveryEnabled', e.target.checked)}
                  disabled={isPending}
                />
                Campus / Block Delivery Enabled
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="branch-pickupEta" className="text-[11px]">Pickup ETA (min)</Label>
                <Input
                  id="branch-pickupEta"
                  type="number"
                  min="5"
                  value={formData.estimatedPickupMinutes}
                  onChange={(e) => updateField('estimatedPickupMinutes', parseInt(e.target.value, 10) || 15)}
                  disabled={isPending || !formData.pickupEnabled}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="branch-deliveryEta" className="text-[11px]">Delivery ETA (min)</Label>
                <Input
                  id="branch-deliveryEta"
                  type="number"
                  min="10"
                  value={formData.estimatedDeliveryMinutes}
                  onChange={(e) => updateField('estimatedDeliveryMinutes', parseInt(e.target.value, 10) || 30)}
                  disabled={isPending || !formData.deliveryEnabled}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="branch-deliveryFee" className="text-[11px]">Delivery Fee (₹)</Label>
                <Input
                  id="branch-deliveryFee"
                  type="number"
                  min="0"
                  value={formData.deliveryFee}
                  onChange={(e) => updateField('deliveryFee', parseInt(e.target.value, 10) || 0)}
                  disabled={isPending || !formData.deliveryEnabled}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="branch-minOrder" className="text-[11px]">Min Order (₹)</Label>
                <Input
                  id="branch-minOrder"
                  type="number"
                  min="0"
                  value={formData.minOrderValue}
                  onChange={(e) => updateField('minOrderValue', parseInt(e.target.value, 10) || 0)}
                  disabled={isPending || !formData.deliveryEnabled}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="branch-freeAbove" className="text-[11px]">Free Delivery Above (₹)</Label>
                <Input
                  id="branch-freeAbove"
                  type="number"
                  min="0"
                  value={formData.freeDeliveryAbove}
                  onChange={(e) => updateField('freeDeliveryAbove', parseInt(e.target.value, 10) || 0)}
                  disabled={isPending || !formData.deliveryEnabled}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="branch-maxConcurrent" className="text-[11px]">Max Concurrent Orders</Label>
                <Input
                  id="branch-maxConcurrent"
                  type="number"
                  min="1"
                  max="200"
                  value={formData.maxConcurrentOrders}
                  onChange={(e) => updateField('maxConcurrentOrders', Math.max(1, parseInt(e.target.value, 10) || 15))}
                  disabled={isPending}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="branch-surgeExtra" className="text-[11px]">Rush Surge +min / 5 orders</Label>
                <Input
                  id="branch-surgeExtra"
                  type="number"
                  min="0"
                  max="60"
                  value={formData.surgeExtraMinutesPerOrders}
                  onChange={(e) => updateField('surgeExtraMinutesPerOrders', Math.max(0, parseInt(e.target.value, 10) || 0))}
                  disabled={isPending}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="branch-slotLen" className="text-[11px]">Slot Length (min)</Label>
                <Select
                  value={String(formData.slotLengthMinutes)}
                  onValueChange={(val) =>
                    updateField('slotLengthMinutes', parseInt(val || '15', 10) || 15)
                  }
                  disabled={isPending}
                >
                  <SelectTrigger id="branch-slotLen" className="h-8 w-full text-xs">
                    <SelectValue placeholder="Slot length" />
                  </SelectTrigger>
                  <SelectContent>
                    {[10, 15, 20, 30, 60].map((m) => (
                      <SelectItem key={m} value={String(m)}>
                        {m} mins
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="branch-serviceArea" className="text-[11px]">Delivery Service Area</Label>
              <Input
                id="branch-serviceArea"
                placeholder="e.g. LPU Campus Hostels (BH1-BH8, GH1-GH6) & Academic Blocks"
                value={formData.serviceArea}
                onChange={(e) => updateField('serviceArea', e.target.value)}
                disabled={isPending}
                className="h-8 text-xs"
              />
            </div>
          </div>

          {/* Footer Actions */}
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} id="submit-branch-btn">
              {isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
              {isEditing ? 'Save Changes' : 'Create Branch'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
