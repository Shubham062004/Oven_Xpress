'use client';

import { useState, useTransition, useRef } from 'react';
import {
  UsersRound,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  Upload,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  Wand2,
  KeyRound,
} from 'lucide-react';
import { toast } from 'sonner';

import { massHireEmployees, type MassHireResult } from '@/lib/employees/actions';
import {
  DEFAULT_EMPLOYEE_INITIAL_PASSWORD,
  quickEmployeeInputSchema,
} from '@/lib/validations/employee';
import {
  normalizeEmailAddress,
  normalizeEmployeeCode,
  normalizeIndianPhone,
  sanitizePhoneInput,
} from '@/lib/utils/phone';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface MassHireRow {
  localId: string;
  name: string;
  email: string;
  phone: string;
  employeeCode: string;
  joiningDate: string;
  salary: string;
}

interface MassHireDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingCodes?: string[];
  onSuccess: () => void;
}

function makeEmptyRow(joiningDate: string): MassHireRow {
  return {
    localId: Math.random().toString(36).slice(2, 10),
    name: '',
    email: '',
    phone: '',
    employeeCode: '',
    joiningDate,
    salary: '',
  };
}

function parseSpreadsheetLines(raw: string, fallbackJoiningDate: string): MassHireRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const parsedRows: MassHireRow[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Support tab-delimited (Excel / Google Sheets paste) or comma-delimited CSV
    const delimiter = line.includes('\t') ? '\t' : ',';
    const cells =
      delimiter === '\t'
        ? line.split('\t').map((c) => c.trim().replace(/^"(.*)"$/, '$1'))
        : line
            .split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/)
            .map((c) => c.trim().replace(/^"(.*)"$/, '$1'));

    // Auto-skip header line
    if (
      i === 0 &&
      cells[0]?.toLowerCase().includes('name') &&
      (cells[1]?.toLowerCase().includes('email') || cells[3]?.toLowerCase().includes('id'))
    ) {
      continue;
    }

    const [name = '', email = '', phone = '', code = '', joining = '', salary = ''] = cells;
    if (!name && !email && !phone && !code) continue;

    parsedRows.push({
      localId: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      email,
      phone: sanitizePhoneInput(phone),
      employeeCode: code.toUpperCase(),
      joiningDate: /^\d{4}-\d{2}-\d{2}$/.test(joining) ? joining : fallbackJoiningDate,
      salary: salary.replace(/[^\d.]/g, ''),
    });
  }

  return parsedRows;
}

export function MassHireDialog({
  open,
  onOpenChange,
  existingCodes = [],
  onSuccess,
}: MassHireDialogProps) {
  const todayStr = new Date().toISOString().split('T')[0];
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isPending, startTransition] = useTransition();
  const [activeTab, setActiveTab] = useState<'table' | 'csv'>('table');
  const [defaultJoiningDate, setDefaultJoiningDate] = useState(todayStr);
  const [rows, setRows] = useState<MassHireRow[]>(() => [
    makeEmptyRow(todayStr),
    makeEmptyRow(todayStr),
    makeEmptyRow(todayStr),
  ]);
  const [csvText, setCsvText] = useState('');
  const [rowErrors, setRowErrors] = useState<Record<number, string[]>>({});
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [summaryResult, setSummaryResult] = useState<MassHireResult | null>(null);

  const resetAll = () => {
    setRows([makeEmptyRow(todayStr), makeEmptyRow(todayStr), makeEmptyRow(todayStr)]);
    setCsvText('');
    setRowErrors({});
    setGlobalError(null);
    setSummaryResult(null);
    setActiveTab('table');
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen && !isPending) {
      resetAll();
    }
    onOpenChange(nextOpen);
  };

  const updateRow = (index: number, field: keyof MassHireRow, value: string) => {
    setRows((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
    if (rowErrors[index]) {
      setRowErrors((prev) => {
        const next = { ...prev };
        delete next[index];
        return next;
      });
    }
    if (globalError) setGlobalError(null);
  };

  const addRows = (count: number) => {
    setRows((prev) => [
      ...prev,
      ...Array.from({ length: count }, () => makeEmptyRow(defaultJoiningDate)),
    ]);
  };

  const removeRow = (index: number) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((_, idx) => idx !== index));
    setRowErrors({});
  };

  const applyDefaultDateToAll = () => {
    setRows((prev) => prev.map((r) => ({ ...r, joiningDate: defaultJoiningDate })));
    toast.success(`Applied joining date ${defaultJoiningDate} to all rows.`);
  };

  const autoFillEmployeeIds = () => {
    let maxNum = 100;
    const allCodes = [
      ...existingCodes,
      ...rows.map((r) => r.employeeCode.trim().toUpperCase()).filter(Boolean),
    ];
    for (const c of allCodes) {
      const m = c.match(/(\d+)$/);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= maxNum) maxNum = n;
      }
    }

    setRows((prev) =>
      prev.map((row) => {
        if (row.employeeCode.trim().length > 0) return row;
        maxNum += 1;
        return { ...row, employeeCode: `EMP-${maxNum}` };
      })
    );
  };

  const handleDownloadSampleCsv = () => {
    const sample = [
      'Name,Email,Phone,Employee ID,Date of Joining,Salary',
      `Rahul Sharma,rahul.sharma@ovenxpress.com,9876543210,EMP-301,${defaultJoiningDate},18000`,
      `Priya Verma,priya.verma@ovenxpress.com,9876543211,EMP-302,${defaultJoiningDate},18000`,
      `Aman Singh,aman.singh@ovenxpress.com,9876543212,EMP-303,${defaultJoiningDate},16500`,
    ].join('\n');

    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'oven-xpress-mass-hire-sample.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setCsvText(text);
      const parsed = parseSpreadsheetLines(text, defaultJoiningDate);
      if (parsed.length === 0) {
        toast.error('No valid employee rows found in that CSV file.');
        return;
      }
      setRows(parsed.slice(0, 100));
      setRowErrors({});
      setGlobalError(null);
      setActiveTab('table');
      toast.success(`Loaded ${Math.min(parsed.length, 100)} row(s) from CSV.`);
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleLoadFromPaste = () => {
    const parsed = parseSpreadsheetLines(csvText, defaultJoiningDate);
    if (parsed.length === 0) {
      toast.error('Paste at least one row with Name, Email, Phone, Employee ID, Joining Date, Salary.');
      return;
    }
    setRows(parsed.slice(0, 100));
    setRowErrors({});
    setGlobalError(null);
    setActiveTab('table');
    toast.success(`Loaded ${Math.min(parsed.length, 100)} row(s) into the entry table.`);
  };

  // Skip completely empty trailing rows so unused blank rows don't cause errors
  const nonEmptyEntries = rows
    .map((r, originalIndex) => ({ row: r, originalIndex }))
    .filter(
      ({ row }) =>
        row.name.trim() ||
        row.email.trim() ||
        row.phone.trim() ||
        row.employeeCode.trim() ||
        row.salary.trim()
    );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setGlobalError(null);

    if (nonEmptyEntries.length === 0) {
      setGlobalError('Please fill at least one employee row before submitting.');
      return;
    }

    const clientErrors: Record<number, string[]> = {};
    const seenCodes = new Map<string, number>();
    const seenEmails = new Map<string, number>();
    const seenPhones = new Map<string, number>();

    const payload = nonEmptyEntries.map(({ row, originalIndex }) => {
      const candidate = {
        name: row.name.trim(),
        email: row.email.trim(),
        phone: row.phone.trim(),
        employeeCode: row.employeeCode.trim().toUpperCase(),
        joiningDate: row.joiningDate,
        salary: row.salary === '' ? -1 : Number(row.salary),
      };
      const checked = quickEmployeeInputSchema.safeParse(candidate);
      if (!checked.success) {
        clientErrors[originalIndex] = checked.error.issues.map((i) => i.message);
      }

      const normCode = normalizeEmployeeCode(candidate.employeeCode);
      const normEmail = normalizeEmailAddress(candidate.email);
      const normPhone = normalizeIndianPhone(candidate.phone) ?? candidate.phone;

      if (normCode) {
        if (seenCodes.has(normCode)) {
          clientErrors[originalIndex] = [
            ...(clientErrors[originalIndex] || []),
            `Duplicate Employee ID "${normCode}" (matches row ${(seenCodes.get(normCode) ?? 0) + 1}).`,
          ];
        } else {
          seenCodes.set(normCode, originalIndex);
        }
      }

      if (normEmail) {
        if (seenEmails.has(normEmail)) {
          clientErrors[originalIndex] = [
            ...(clientErrors[originalIndex] || []),
            `Duplicate email "${normEmail}" (matches row ${(seenEmails.get(normEmail) ?? 0) + 1}).`,
          ];
        } else {
          seenEmails.set(normEmail, originalIndex);
        }
      }

      if (normPhone) {
        if (seenPhones.has(normPhone)) {
          clientErrors[originalIndex] = [
            ...(clientErrors[originalIndex] || []),
            `Duplicate phone "${normPhone}" (matches row ${(seenPhones.get(normPhone) ?? 0) + 1}).`,
          ];
        } else {
          seenPhones.set(normPhone, originalIndex);
        }
      }

      return candidate;
    });

    if (Object.keys(clientErrors).length > 0) {
      setRowErrors(clientErrors);
      setGlobalError('Please fix the highlighted rows before submitting.');
      return;
    }

    startTransition(async () => {
      const res = await massHireEmployees(payload);
      if (res.success && res.data) {
        setSummaryResult(res.data);
        toast.success(
          res.message || `Hired ${res.data.createdCount} employee(s) successfully.`
        );
        onSuccess();
      } else {
        // Map server rowErrors (indexed into `payload`) back to original table row indices
        if (res.data?.rowErrors) {
          const mappedErrors: Record<number, string[]> = {};
          Object.entries(res.data.rowErrors).forEach(([payloadIdxStr, msgs]) => {
            const entry = nonEmptyEntries[Number(payloadIdxStr)];
            if (entry) mappedErrors[entry.originalIndex] = msgs;
          });
          setRowErrors(mappedErrors);
        }
        setGlobalError(res.error || 'Failed to mass hire employees.');
        toast.error(res.error || 'Failed to mass hire employees.');
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UsersRound className="size-5 text-primary" />
            Mass Hire Employees
          </DialogTitle>
          <DialogDescription>
            Hire multiple employees at once using only Name, Email, Phone, Employee ID, Joining Date, and Salary. Staff will fill their remaining personal details from Edit Profile.
          </DialogDescription>
        </DialogHeader>

        {summaryResult ? (
          <div className="space-y-4 py-2">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-foreground">
                  {summaryResult.createdCount} employee(s) hired and login accounts activated
                </p>
                <p className="text-xs text-muted-foreground">
                  All new hires can sign in via the Staff Portal using their email and default password{' '}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono font-semibold text-foreground">
                    {summaryResult.defaultPassword}
                  </code>
                  . A non-blocking notification is shown in their account until they finish their profile.
                </p>
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto rounded-lg border divide-y">
              {summaryResult.employees.map((emp) => (
                <div
                  key={emp.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-foreground">
                      {emp.firstName} {emp.lastName}
                    </span>{' '}
                    <Badge variant="outline" className="ml-1 font-mono text-[10px]">
                      {emp.employeeCode}
                    </Badge>
                  </div>
                  <span className="font-mono text-muted-foreground">{emp.email}</span>
                </div>
              ))}
            </div>

            <DialogFooter>
              <Button
                type="button"
                onClick={() => handleClose(false)}
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {globalError && (
              <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
                <AlertCircle className="size-4 shrink-0" />
                <span>{globalError}</span>
              </div>
            )}

            <Tabs
              value={activeTab}
              onValueChange={(v) => setActiveTab(v as 'table' | 'csv')}
              className="w-full"
            >
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="table" className="gap-1.5 text-xs">
                  <Plus className="size-3.5" />
                  Quick Multi-Row Entry ({nonEmptyEntries.length} ready)
                </TabsTrigger>
                <TabsTrigger value="csv" className="gap-1.5 text-xs">
                  <FileSpreadsheet className="size-3.5" />
                  Paste / CSV Upload
                </TabsTrigger>
              </TabsList>

              <TabsContent value="table" className="space-y-3 pt-2">
                {/* Batch Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Label htmlFor="bulk-default-date" className="text-xs text-muted-foreground">
                      Joining Date:
                    </Label>
                    <Input
                      id="bulk-default-date"
                      type="date"
                      value={defaultJoiningDate}
                      onChange={(e) => setDefaultJoiningDate(e.target.value)}
                      className="h-8 w-36 text-xs"
                      disabled={isPending}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={applyDefaultDateToAll}
                      disabled={isPending}
                    >
                      Apply to all rows
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1 text-xs"
                      onClick={autoFillEmployeeIds}
                      disabled={isPending}
                    >
                      <Wand2 className="size-3" />
                      Auto-fill IDs
                    </Button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1 text-xs"
                      onClick={() => addRows(1)}
                      disabled={isPending || rows.length >= 100}
                    >
                      <Plus className="size-3.5" />
                      Add Row
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => addRows(5)}
                      disabled={isPending || rows.length >= 96}
                    >
                      +5 Rows
                    </Button>
                  </div>
                </div>

                {/* Editable Grid */}
                <div className="max-h-[45vh] overflow-auto rounded-lg border">
                  <div className="min-w-[820px] divide-y">
                    <div className="grid grid-cols-[32px_1.3fr_1.5fr_1.1fr_0.9fr_1fr_0.85fr_36px] gap-2 bg-muted/50 px-2.5 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <span>#</span>
                      <span>Name *</span>
                      <span>Email *</span>
                      <span>Phone *</span>
                      <span>Emp ID *</span>
                      <span>Joining Date *</span>
                      <span>Salary (₹) *</span>
                      <span />
                    </div>

                    {rows.map((row, idx) => {
                      const errs = rowErrors[idx];
                      return (
                        <div
                          key={row.localId}
                          className={
                            errs ? 'bg-destructive/5 px-2.5 py-2 space-y-1.5' : 'px-2.5 py-2'
                          }
                        >
                          <div className="grid grid-cols-[32px_1.3fr_1.5fr_1.1fr_0.9fr_1fr_0.85fr_36px] items-center gap-2">
                            <span className="text-xs font-mono text-muted-foreground">
                              {idx + 1}
                            </span>
                            <Input
                              value={row.name}
                              onChange={(e) => updateRow(idx, 'name', e.target.value)}
                              placeholder="Rahul Sharma"
                              className="h-8 text-xs"
                              disabled={isPending}
                              aria-label={`Row ${idx + 1} Name`}
                            />
                            <Input
                              type="email"
                              value={row.email}
                              onChange={(e) => updateRow(idx, 'email', e.target.value)}
                              placeholder="rahul@ovenxpress.com"
                              className="h-8 text-xs"
                              disabled={isPending}
                              aria-label={`Row ${idx + 1} Email`}
                            />
                            <Input
                              type="tel"
                              inputMode="numeric"
                              maxLength={10}
                              value={row.phone}
                              onChange={(e) =>
                                updateRow(idx, 'phone', sanitizePhoneInput(e.target.value))
                              }
                              placeholder="9876543210"
                              className="h-8 text-xs font-mono"
                              disabled={isPending}
                              aria-label={`Row ${idx + 1} Phone`}
                            />
                            <Input
                              value={row.employeeCode}
                              onChange={(e) =>
                                updateRow(idx, 'employeeCode', e.target.value.toUpperCase())
                              }
                              placeholder="EMP-301"
                              className="h-8 font-mono text-xs uppercase"
                              disabled={isPending}
                              aria-label={`Row ${idx + 1} Employee ID`}
                            />
                            <Input
                              type="date"
                              value={row.joiningDate}
                              onChange={(e) => updateRow(idx, 'joiningDate', e.target.value)}
                              className="h-8 text-xs"
                              disabled={isPending}
                              aria-label={`Row ${idx + 1} Joining Date`}
                            />
                            <Input
                              type="number"
                              min="0"
                              step="1"
                              value={row.salary}
                              onChange={(e) => updateRow(idx, 'salary', e.target.value)}
                              placeholder="18000"
                              className="h-8 font-mono text-xs"
                              disabled={isPending}
                              aria-label={`Row ${idx + 1} Salary`}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => removeRow(idx)}
                              disabled={isPending || rows.length <= 1}
                              aria-label={`Remove row ${idx + 1}`}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>

                          {errs && errs.length > 0 && (
                            <p className="pl-8 text-xs text-destructive">
                              {errs.join(' • ')}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="csv" className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-foreground">
                      Paste from Excel / Sheets or upload a `.csv` file
                    </p>
                    <p className="text-[11px] text-muted-foreground font-mono">
                      Columns: Name, Email, Phone, Employee ID, Date of Joining (YYYY-MM-DD), Salary
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadSampleCsv}
                      className="h-8 gap-1.5 text-xs"
                    >
                      <Download className="size-3.5" />
                      Sample CSV
                    </Button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,text/csv"
                      onChange={handleCsvFileUpload}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-8 gap-1.5 text-xs"
                    >
                      <Upload className="size-3.5" />
                      Upload CSV
                    </Button>
                  </div>
                </div>

                <Textarea
                  rows={8}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={`Rahul Sharma, rahul@ovenxpress.com, +91 9876543210, EMP-301, ${defaultJoiningDate}, 18000\nPriya Verma, priya@ovenxpress.com, +91 9876543211, EMP-302, ${defaultJoiningDate}, 18000`}
                  className="font-mono text-xs"
                  disabled={isPending}
                />

                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleLoadFromPaste}
                    disabled={isPending || !csvText.trim()}
                  >
                    Load into Table
                  </Button>
                </div>
              </TabsContent>
            </Tabs>

            <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground">
              <KeyRound className="mt-0.5 size-4 shrink-0 text-primary" />
              <p>
                Login accounts are created automatically for every employee with default password{' '}
                <code className="font-mono font-semibold text-foreground">
                  {DEFAULT_EMPLOYEE_INITIAL_PASSWORD}
                </code>
                . Assign Branch & Work anytime from the table or let staff fill their personal details from Edit Profile.
              </p>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleClose(false)}
                disabled={isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isPending || nonEmptyEntries.length === 0}>
                {isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
                Hire {nonEmptyEntries.length} Employee{nonEmptyEntries.length === 1 ? '' : 's'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
