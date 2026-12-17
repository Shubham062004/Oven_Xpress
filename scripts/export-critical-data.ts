#!/usr/bin/env tsx
/**
 * Streaming Offline Critical Data Exporter (Block H3)
 *
 * Streams orders, GST invoices, employees, and inventory stock ledgers
 * to UTF-8 CSV files using cursor pagination + Node WriteStream backpressure,
 * keeping heap usage flat regardless of historical database size.
 *
 * Usage:
 *   pnpm exec tsx scripts/export-critical-data.ts
 *   pnpm exec tsx scripts/export-critical-data.ts --out=./backups/manual-check --datasets=orders,invoices
 *   pnpm exec tsx scripts/export-critical-data.ts --branch=<branchId> --actor-email=owner@ovenxpress.com
 *   pnpm exec tsx scripts/export-critical-data.ts --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { PrismaClient } from '@prisma/client';
import {
  CRITICAL_BACKUP_DATASETS,
  isCriticalBackupDataset,
  type CriticalBackupDataset,
} from '../src/lib/backup/critical-export-core';
import { streamCriticalBackupCsv } from '../src/lib/backup/critical-export-stream';

function parseArg(flag: string): string | undefined {
  const prefix = `--${flag}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(`--${flag}`);
}

async function writeChunkWithBackpressure(
  stream: fs.WriteStream,
  chunk: string
): Promise<void> {
  if (!stream.write(chunk, 'utf8')) {
    await once(stream, 'drain');
  }
}

async function closeStream(stream: fs.WriteStream): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    stream.once('error', reject);
    stream.end(() => resolve());
  });
}

async function main() {
  const isDryRun = hasFlag('dry-run');
  const branchId = parseArg('branch') || null;
  const actorEmail = parseArg('actor-email') || process.env.EXPORT_OWNER_EMAIL || null;
  const datasetArg = parseArg('datasets');

  const selectedDatasets: CriticalBackupDataset[] = datasetArg
    ? datasetArg
        .split(',')
        .map((s) => s.trim())
        .filter((s): s is CriticalBackupDataset => {
          if (!isCriticalBackupDataset(s)) {
            throw new Error(
              `Unknown dataset "${s}". Allowed: ${CRITICAL_BACKUP_DATASETS.join(', ')}`
            );
          }
          return true;
        })
    : [...CRITICAL_BACKUP_DATASETS];

  if (selectedDatasets.length === 0) {
    throw new Error('At least one dataset must be selected.');
  }

  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = path.resolve(
    parseArg('out') || path.join(process.cwd(), 'backups', `export-${stamp}`)
  );

  const prisma = new PrismaClient();

  try {
    const ownerUser = await prisma.user.findFirst({
      where: actorEmail
        ? { email: actorEmail.toLowerCase(), role: { name: 'OWNER' }, isActive: true }
        : { role: { name: 'OWNER' }, isActive: true },
      select: { id: true, email: true, fullName: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!ownerUser) {
      throw new Error(
        actorEmail
          ? `Active OWNER account not found for --actor-email=${actorEmail}.`
          : 'No active OWNER user found to authorize critical backup export.'
      );
    }

    if (branchId) {
      const branch = await prisma.branch.findUnique({
        where: { id: branchId },
        select: { id: true, code: true, name: true },
      });
      if (!branch) {
        throw new Error(`Branch not found: ${branchId}`);
      }
      console.log(`Branch filter: ${branch.name} (${branch.code})`);
    }

    if (isDryRun) {
      const branchWhere = branchId ? { branchId } : {};
      const counts = await Promise.all([
        prisma.order.count({ where: branchWhere }),
        prisma.invoice.count({ where: branchWhere }),
        prisma.employee.count({ where: branchWhere }),
        prisma.stockTransaction.count({ where: branchWhere }),
      ]);
      console.log('[DRY RUN] Authorized Owner:', ownerUser.email);
      console.log('[DRY RUN] Target directory:', outDir);
      console.log(
        '[DRY RUN] Row counts:',
        JSON.stringify({
          orders: counts[0],
          invoices: counts[1],
          employees: counts[2],
          inventory_ledger: counts[3],
        })
      );
      return;
    }

    fs.mkdirSync(outDir, { recursive: true });
    console.log(`Streaming offline backup for Owner ${ownerUser.email} -> ${outDir}`);

    const exportedFiles: Array<{ dataset: CriticalBackupDataset; file: string; bytes: number }> = [];

    for (const dataset of selectedDatasets) {
      const filePath = path.join(outDir, `${dataset}.csv`);
      const writeStream = fs.createWriteStream(filePath, { encoding: 'utf8' });
      let bytesWritten = 0;

      for await (const chunk of streamCriticalBackupCsv(prisma, {
        dataset,
        branchId,
        includeUtf8Bom: true,
      })) {
        bytesWritten += Buffer.byteLength(chunk, 'utf8');
        await writeChunkWithBackpressure(writeStream, chunk);
      }

      await closeStream(writeStream);
      exportedFiles.push({ dataset, file: filePath, bytes: bytesWritten });
      console.log(`  ✓ ${dataset}.csv (${bytesWritten.toLocaleString()} bytes)`);
    }

    await prisma.auditLog.create({
      data: {
        actorUserId: ownerUser.id,
        branchId,
        action: 'EXPORT',
        entityType: 'CRITICAL_BACKUP_CLI',
        entityId: selectedDatasets.join(','),
        description: `Owner CLI streaming backup exported ${selectedDatasets.length} datasets to ${path.basename(outDir)}`,
        metadata: {
          datasets: selectedDatasets,
          branchId,
          files: exportedFiles.map((f) => ({ dataset: f.dataset, bytes: f.bytes })),
        },
      },
    });

    console.log('Offline backup complete and audit-logged.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[export-critical-data] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
