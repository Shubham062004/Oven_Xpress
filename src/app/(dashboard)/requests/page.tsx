import type { Metadata } from 'next';
import { requireRole } from '@/lib/auth/guards';
import { getBranchRequests } from '@/lib/requests/actions';
import { getBranches } from '@/lib/branches/actions';
import { getExpenseCategories } from '@/lib/expenses/actions';
import { OwnerBranchRequestsClient } from '@/components/requests/owner-branch-requests-client';

export const metadata: Metadata = {
  title: 'Branch Requests',
  description: 'Review and approve branch manager maintenance, repair, supply, and utility bill requests.',
};

export default async function OwnerBranchRequestsPage() {
  await requireRole(['OWNER']);

  const [reqRes, branchesRes, catRes] = await Promise.all([
    getBranchRequests(),
    getBranches({ status: 'ACTIVE' }),
    getExpenseCategories(false),
  ]);

  const requests = reqRes.success && reqRes.data ? reqRes.data : [];
  const branches =
    branchesRes.success && branchesRes.data
      ? branchesRes.data.map((b) => ({ id: b.id, name: b.name, code: b.code }))
      : [];
  const categories =
    catRes.success && catRes.data
      ? catRes.data.map((c) => ({ id: c.id, name: c.name }))
      : [];

  return (
    <OwnerBranchRequestsClient
      initialRequests={requests}
      branches={branches}
      categories={categories}
    />
  );
}
