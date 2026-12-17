import type { Metadata } from 'next';
import { requireRole } from '@/lib/auth/guards';
import { getRolePermissionMatrixAction } from '@/lib/permissions/matrix-actions';
import { PermissionMatrixClient } from '@/components/permissions/permission-matrix-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Role Permission Matrix',
  description: 'Configure granular Manager and Staff permissions with security guardrails and audit trails.',
};

export default async function OwnerPermissionsPage() {
  await requireRole(['OWNER']);
  const res = await getRolePermissionMatrixAction();

  if (!res.success || !res.data) {
    return (
      <div className="p-8 text-center text-xs text-destructive">
        {res.error || 'Failed to load permission matrix.'}
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <PermissionMatrixClient initial={res.data} />
    </div>
  );
}
