import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/guards';
import { prisma } from '@/lib/db/prisma';
import { createAuditLog } from '@/lib/audit/audit-service';
import {
  CRITICAL_BACKUP_DATASETS,
  isCriticalBackupDataset,
} from '@/lib/backup/critical-export-core';
import { streamCriticalBackupCsv } from '@/lib/backup/critical-export-stream';
import { getISTDateParts } from '@/lib/customer/branch-utils';

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  if (user.role !== 'OWNER') {
    return NextResponse.json(
      { error: 'Forbidden: Only the Owner may trigger critical offline data backups.' },
      { status: 403 }
    );
  }

  const { searchParams } = request.nextUrl;
  const datasetParam = (searchParams.get('dataset') || '').trim();
  if (!isCriticalBackupDataset(datasetParam)) {
    return NextResponse.json(
      {
        error: `Invalid dataset. Supported values: ${CRITICAL_BACKUP_DATASETS.join(', ')}`,
      },
      { status: 400 }
    );
  }

  const branchId = searchParams.get('branchId')?.trim() || null;

  await createAuditLog({
    actorUserId: user.id,
    branchId,
    action: 'EXPORT',
    entityType: 'CRITICAL_BACKUP',
    entityId: datasetParam,
    description: `Owner triggered streaming CSV backup export for ${datasetParam}${branchId ? ` (branch ${branchId})` : ' (all branches)'}`,
    metadata: { dataset: datasetParam, branchId },
  });

  const encoder = new TextEncoder();
  const generator = streamCriticalBackupCsv(prisma, {
    dataset: datasetParam,
    branchId,
    includeUtf8Bom: true,
  });

  const ist = getISTDateParts();
  const dateStamp = `${ist.year}-${String(ist.month).padStart(2, '0')}-${String(ist.day).padStart(2, '0')}`;
  const filename = `oven-xpress-${datasetParam}-backup-${dateStamp}.csv`;

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await generator.next();
        if (next.done) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(next.value));
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await generator.return(undefined);
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
