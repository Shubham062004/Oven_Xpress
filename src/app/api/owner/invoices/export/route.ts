import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/guards';
import { prisma } from '@/lib/db/prisma';
import { getMonthlyInvoicesForCsvExport } from '@/lib/invoices/invoice-service';
import { formatMonthlyInvoicesCsv } from '@/lib/invoices/invoice-core';
import { getISTDateParts } from '@/lib/customer/branch-utils';

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  if (user.role !== 'OWNER' && user.role !== 'MANAGER') {
    return NextResponse.json({ error: 'Forbidden: Insufficient role for GST export.' }, { status: 403 });
  }

  const { searchParams } = request.nextUrl;
  const istNow = getISTDateParts();
  const yearParam = Number.parseInt(searchParams.get('year') || String(istNow.year), 10);
  const monthParam = Number.parseInt(searchParams.get('month') || String(istNow.month), 10);
  const requestedBranchId = searchParams.get('branchId')?.trim() || null;

  const year = Number.isFinite(yearParam) && yearParam >= 2020 && yearParam <= 2100 ? yearParam : istNow.year;
  const month = Number.isFinite(monthParam) && monthParam >= 1 && monthParam <= 12 ? monthParam : istNow.month;

  let scopedBranchId: string | null = requestedBranchId;
  if (user.role === 'MANAGER') {
    const emp = await prisma.employee.findUnique({
      where: { userId: user.id },
      select: { branchId: true },
    });
    scopedBranchId = emp?.branchId ?? null;
    if (!scopedBranchId) {
      return NextResponse.json({ error: 'Manager branch assignment missing.' }, { status: 403 });
    }
  }

  const rows = await getMonthlyInvoicesForCsvExport({
    year,
    month,
    branchId: scopedBranchId,
  });

  const csvContent = formatMonthlyInvoicesCsv(rows);
  const mm = String(month).padStart(2, '0');

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="oven-xpress-gst-invoices-${year}-${mm}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
