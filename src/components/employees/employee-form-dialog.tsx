'use client';

import { useState, useTransition } from 'react';
import { Loader2, AlertCircle, KeyRound, Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';

import {
  createEmployee,
  updateEmployee,
  type EmployeeItem,
  type BranchOption,
} from '@/lib/employees/actions';
import {
  APPROVED_DESIGNATIONS,
  DEFAULT_EMPLOYEE_INITIAL_PASSWORD,
  createEmployeeSchema,
  updateEmployeeSchema,
} from '@/lib/validations/employee';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

// ─── Props ──────────────────────────────────────────────────────────────────

interface EmployeeFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branches?: BranchOption[];
  employee?: EmployeeItem; // If provided, the form is in "edit" mode
  onSuccess: (createdCredentials?: {
    employeeName: string;
    loginId: string;
    temporaryPassword: string;
  }) => void;
}

// ─── Component ──────────────────────────────────────────────────────────────

export function EmployeeFormDialog({
  open,
  onOpenChange,
  branches = [],
  employee,
  onSuccess,
}: EmployeeFormDialogProps) {
  const isEditing = !!employee;
  const [isPending, startTransition] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [createLoginAccount, setCreateLoginAccount] = useState(!isEditing);
  const [showDefaultPassword, setShowDefaultPassword] = useState(false);

  // ─── Form State ────────────────────────────────────────────────────────────
  const [formData, setFormData] = useState({
    firstName: employee?.firstName ?? '',
    lastName: employee?.lastName ?? '',
    phone: employee?.phone ?? '',
    email: employee?.email ?? '',
    dateOfBirth: employee?.dateOfBirth
      ? new Date(employee.dateOfBirth).toISOString().split('T')[0]
      : '',
    address: employee?.address ?? '',
    employeeCode: employee?.employeeCode ?? '',
    branchId: employee?.branchId ?? '',
    designation: employee?.designation ?? 'Unassigned',
    joiningDate: employee?.joiningDate
      ? new Date(employee.joiningDate).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0],
    employmentStatus: (employee?.employmentStatus ?? 'ACTIVE') as 'ACTIVE' | 'INACTIVE',
    salary: employee?.salary !== undefined ? String(employee.salary) : '',
    salaryType: (employee?.salaryType ?? 'MONTHLY') as 'MONTHLY' | 'DAILY' | 'HOURLY',
    emergencyContactName: employee?.emergencyContactName ?? '',
    emergencyContactPhone: employee?.emergencyContactPhone ?? '',
    loginPassword: DEFAULT_EMPLOYEE_INITIAL_PASSWORD,
  });

  const updateField = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));

    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (formError) setFormError(null);
  };

  // ─── Client-side Validation ───────────────────────────────────────────────

  const validateClient = (): boolean => {
    const cleanEmail = formData.email.trim();
    const payload = {
      ...formData,
      salary: formData.salary ? Number(formData.salary) : 0,
      designation: formData.designation || 'Unassigned',
      branchId: formData.branchId || null,
      createLoginAccount: !isEditing && createLoginAccount,
      loginEmail: !isEditing && createLoginAccount ? cleanEmail : undefined,
      loginPassword: !isEditing && createLoginAccount ? formData.loginPassword : undefined,
      confirmPassword: !isEditing && createLoginAccount ? formData.loginPassword : undefined,
    };

    const schema = isEditing ? updateEmployeeSchema : createEmployeeSchema;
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

  // ─── Submit ───────────────────────────────────────────────────────────────

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateClient()) {
      toast.error('Please resolve the validation errors.');
      return;
    }

    setFormError(null);
    const cleanEmail = formData.email.trim();

    const payload = {
      firstName: formData.firstName.trim(),
      lastName: formData.lastName.trim(),
      phone: formData.phone.trim(),
      email: cleanEmail || undefined,
      dateOfBirth: formData.dateOfBirth || undefined,
      address: formData.address.trim() || undefined,
      employeeCode: formData.employeeCode.trim().toUpperCase(),
      joiningDate: formData.joiningDate,
      employmentStatus: formData.employmentStatus,
      salary: Number(formData.salary) || 0,
      salaryType: formData.salaryType,
      emergencyContactName: formData.emergencyContactName.trim() || undefined,
      emergencyContactPhone: formData.emergencyContactPhone.trim() || undefined,
      designation: formData.designation || 'Unassigned',
      branchId: formData.branchId || null,
      ...(!isEditing && createLoginAccount
        ? {
            createLoginAccount: true,
            loginEmail: cleanEmail,
            loginPassword: formData.loginPassword || DEFAULT_EMPLOYEE_INITIAL_PASSWORD,
            confirmPassword: formData.loginPassword || DEFAULT_EMPLOYEE_INITIAL_PASSWORD,
          }
        : !isEditing
        ? { createLoginAccount: false }
        : {}),
    };

    startTransition(async () => {
      let result;

      if (isEditing && employee) {
        result = await updateEmployee(employee.id, payload);
      } else {
        result = await createEmployee(payload);
      }

      if (result.success) {
        toast.success(
          isEditing
            ? `Employee ${result.data?.firstName} ${result.data?.lastName} updated.`
            : result.createdCredentials
            ? `Employee ${result.data?.firstName} ${result.data?.lastName} and login account created.`
            : `Employee ${result.data?.firstName} ${result.data?.lastName} added successfully.`
        );

        onOpenChange(false);
        onSuccess(
          result.createdCredentials && result.data
            ? {
                employeeName: `${result.data.firstName} ${result.data.lastName}`,
                loginId: result.createdCredentials.loginId,
                temporaryPassword: result.createdCredentials.temporaryPassword,
              }
            : undefined
        );
      } else {
        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors);
        }
        setFormError(result.error ?? 'Failed to save employee.');
        toast.error(result.error ?? 'Failed to save employee.');
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? `Edit Employee (${employee?.employeeCode})` : 'Add New Employee'}
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Update personal details, compensation, and emergency contacts.'
              : 'Add a new employee with personal, joining, compensation, and emergency contact details.'}
          </DialogDescription>
        </DialogHeader>

        {formError && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Section 1: Personal Information */}
          <div className="space-y-3">
            <h3 className="border-b pb-1 text-sm font-semibold text-foreground">
              1. Personal Information
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-firstName">
                  First Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="emp-firstName"
                  value={formData.firstName}
                  onChange={(e) => updateField('firstName', e.target.value)}
                  placeholder="e.g. John"
                  disabled={isPending}
                  aria-invalid={!!fieldErrors.firstName}
                />
                {fieldErrors.firstName && (
                  <p className="text-xs text-destructive">{fieldErrors.firstName[0]}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="emp-lastName">
                  Last Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="emp-lastName"
                  value={formData.lastName}
                  onChange={(e) => updateField('lastName', e.target.value)}
                  placeholder="e.g. Doe"
                  disabled={isPending}
                  aria-invalid={!!fieldErrors.lastName}
                />
                {fieldErrors.lastName && (
                  <p className="text-xs text-destructive">{fieldErrors.lastName[0]}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-phone">
                  Phone Number <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="emp-phone"
                  value={formData.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  placeholder="+91 98765 43210"
                  disabled={isPending}
                  aria-invalid={!!fieldErrors.phone}
                />
                {fieldErrors.phone && (
                  <p className="text-xs text-destructive">{fieldErrors.phone[0]}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="emp-email">
                  Email Address {(!isEditing && createLoginAccount) && <span className="text-destructive">*</span>}
                </Label>
                <Input
                  id="emp-email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  placeholder="staff@ovenxpress.com"
                  disabled={isPending}
                  aria-invalid={!!fieldErrors.email}
                />
                {fieldErrors.email && (
                  <p className="text-xs text-destructive">{fieldErrors.email[0]}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-dob">Date of Birth</Label>
                <Input
                  id="emp-dob"
                  type="date"
                  value={formData.dateOfBirth}
                  onChange={(e) => updateField('dateOfBirth', e.target.value)}
                  disabled={isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="emp-address">Residential Address</Label>
                <Input
                  id="emp-address"
                  value={formData.address}
                  onChange={(e) => updateField('address', e.target.value)}
                  placeholder="Street address, city"
                  disabled={isPending}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Employment Details (ID & Date of Joining) */}
          <div className="space-y-3">
            <h3 className="border-b pb-1 text-sm font-semibold text-foreground">
              2. Employment Information
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-code">
                  Employee ID / Code <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="emp-code"
                  value={formData.employeeCode}
                  onChange={(e) => updateField('employeeCode', e.target.value.toUpperCase())}
                  placeholder="e.g. EMP-0010"
                  disabled={isEditing || isPending}
                  aria-invalid={!!fieldErrors.employeeCode}
                  className="font-mono uppercase"
                />
                {isEditing ? (
                  <p className="text-xs text-muted-foreground">
                    Employee ID is an immutable identifier.
                  </p>
                ) : (
                  fieldErrors.employeeCode && (
                    <p className="text-xs text-destructive">{fieldErrors.employeeCode[0]}</p>
                  )
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="emp-joiningDate">
                  Date of Joining <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="emp-joiningDate"
                  type="date"
                  value={formData.joiningDate}
                  onChange={(e) => updateField('joiningDate', e.target.value)}
                  disabled={isPending}
                  aria-invalid={!!fieldErrors.joiningDate}
                />
                {fieldErrors.joiningDate && (
                  <p className="text-xs text-destructive">{fieldErrors.joiningDate[0]}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-branch">Assigned Branch</Label>
                <Select
                  value={formData.branchId || '__UNASSIGNED__'}
                  onValueChange={(val) =>
                    updateField('branchId', val === '__UNASSIGNED__' ? '' : (val ?? ''))
                  }
                >
                  <SelectTrigger id="emp-branch" className="w-full" disabled={isPending}>
                    <SelectValue placeholder="Unassigned">
                      {(val) => {
                        if (!val || val === '__UNASSIGNED__') return 'Unassigned';
                        const match = branches.find((b) => b.id === val);
                        return match ? `${match.name} (${match.city})` : String(val);
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__UNASSIGNED__">Unassigned</SelectItem>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} ({b.city})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="emp-designation">Work Role / Designation</Label>
                <Select
                  value={formData.designation || 'Unassigned'}
                  onValueChange={(val) => updateField('designation', val ?? 'Unassigned')}
                >
                  <SelectTrigger id="emp-designation" className="w-full" disabled={isPending}>
                    <SelectValue placeholder="Select designation" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Unassigned">Unassigned</SelectItem>
                    {APPROVED_DESIGNATIONS.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {isEditing && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="emp-status">Employment Status</Label>
                  <Select
                    value={formData.employmentStatus}
                    onValueChange={(val) => updateField('employmentStatus', val ?? 'ACTIVE')}
                  >
                    <SelectTrigger id="emp-status" className="w-full" disabled={isPending}>
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ACTIVE">Active</SelectItem>
                      <SelectItem value="INACTIVE">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </div>

          {/* Section 3: Compensation */}
          <div className="space-y-3">
            <h3 className="border-b pb-1 text-sm font-semibold text-foreground">
              3. Compensation
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-salary">
                  Basic Salary Amount <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                    ₹
                  </span>
                  <Input
                    id="emp-salary"
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.salary}
                    onChange={(e) => updateField('salary', e.target.value)}
                    placeholder="0.00"
                    className="pl-7 font-mono"
                    disabled={isPending}
                    aria-invalid={!!fieldErrors.salary}
                  />
                </div>
                {fieldErrors.salary && (
                  <p className="text-xs text-destructive">{fieldErrors.salary[0]}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="emp-salaryType">Salary Type</Label>
                <Select
                  value={formData.salaryType}
                  onValueChange={(val) => updateField('salaryType', val ?? 'MONTHLY')}
                >
                  <SelectTrigger id="emp-salaryType" className="w-full" disabled={isPending}>
                    <SelectValue placeholder="Salary Type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MONTHLY">Monthly</SelectItem>
                    <SelectItem value="DAILY">Daily</SelectItem>
                    <SelectItem value="HOURLY">Hourly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Section 4: Emergency Contact */}
          <div className="space-y-3">
            <h3 className="border-b pb-1 text-sm font-semibold text-foreground">
              4. Emergency Contact
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-emergName">Emergency Contact Name</Label>
                <Input
                  id="emp-emergName"
                  value={formData.emergencyContactName}
                  onChange={(e) => updateField('emergencyContactName', e.target.value)}
                  placeholder="Contact person name"
                  disabled={isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="emp-emergPhone">Emergency Contact Phone</Label>
                <Input
                  id="emp-emergPhone"
                  value={formData.emergencyContactPhone}
                  onChange={(e) => updateField('emergencyContactPhone', e.target.value)}
                  placeholder="+91 98765 12345"
                  disabled={isPending}
                />
              </div>
            </div>
          </div>

          {/* Section 5: System Login Credentials (New Employees) */}
          {!isEditing && (
            <div className="space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createLoginAccount}
                    onChange={(e) => setCreateLoginAccount(e.target.checked)}
                    className="accent-primary size-4 rounded"
                    disabled={isPending}
                  />
                  <KeyRound className="size-3.5 text-primary" />
                  <span>Create System Login Account Automatically</span>
                </label>
              </div>

              {createLoginAccount && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Login Email</Label>
                    <Input
                      value={formData.email.trim().toLowerCase() || 'Uses Email Address above'}
                      readOnly
                      disabled
                      className="h-9 text-xs font-mono bg-muted/60"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="emp-loginPassword" className="text-xs text-muted-foreground">
                      Default Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="emp-loginPassword"
                        type={showDefaultPassword ? 'text' : 'password'}
                        value={formData.loginPassword}
                        onChange={(e) => updateField('loginPassword', e.target.value)}
                        className="h-9 text-xs font-mono pr-8"
                        disabled={isPending}
                      />
                      <button
                        type="button"
                        onClick={() => setShowDefaultPassword((p) => !p)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        aria-label="Toggle default password visibility"
                      >
                        {showDefaultPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                      </button>
                    </div>
                    {fieldErrors.loginPassword && (
                      <p className="text-xs text-destructive">{fieldErrors.loginPassword[0]}</p>
                    )}
                  </div>
                  <p className="sm:col-span-2 text-[11px] text-muted-foreground">
                    Role is assigned automatically (Branch Manager → Manager portal; others → Staff portal). Staff can change their password from their Profile page.
                  </p>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
              {isEditing ? 'Save Changes' : 'Create Employee'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
