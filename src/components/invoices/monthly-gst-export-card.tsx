'use client';

import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function MonthlyGstExportCard({
  defaultYear,
  defaultMonth,
}: {
  defaultYear: number;
  defaultMonth: number;
}) {
  const [year, setYear] = useState(defaultYear);
  const [month, setMonth] = useState(defaultMonth);

  const exportUrl = `/api/owner/invoices/export?year=${year}&month=${month}`;

  return (
    <div className="rounded-2xl border border-border bg-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-sm font-bold text-foreground">
          <FileSpreadsheet className="size-4 text-primary" />
          <span>Monthly GST Invoice Register (CSV)</span>
        </div>
        <p className="text-xs text-muted-foreground">
          Export sequential tax invoices with SAC codes, taxable values, and CGST / SGST splits for monthly GSTR-1 reconciliation.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <select
          aria-label="GST export month"
          value={month}
          onChange={(e) => setMonth(Number(e.target.value))}
          className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium"
        >
          {[
            'Jan',
            'Feb',
            'Mar',
            'Apr',
            'May',
            'Jun',
            'Jul',
            'Aug',
            'Sep',
            'Oct',
            'Nov',
            'Dec',
          ].map((label, idx) => (
            <option key={label} value={idx + 1}>
              {label}
            </option>
          ))}
        </select>

        <select
          aria-label="GST export year"
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium"
        >
          {[defaultYear - 1, defaultYear, defaultYear + 1].map((yr) => (
            <option key={yr} value={yr}>
              {yr}
            </option>
          ))}
        </select>

        <a href={exportUrl} download>
          <Button type="button" size="sm" className="h-9 text-xs gap-1.5 font-semibold">
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </Button>
        </a>
      </div>
    </div>
  );
}
