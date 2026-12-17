import type { Metadata } from 'next';
import { requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db/prisma';
import { QrPosterBuilder } from '@/components/marketing/qr-poster-builder';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Hostel QR Poster Generator',
  description: 'Build printable A4 campus hostel and food-court QR posters with UTM campaign tracking.',
};

export default async function QrPostersPage() {
  const user = await requireRole(['OWNER', 'MANAGER']);

  let scopedBranchId: string | null = null;
  if (user.role === 'MANAGER') {
    const emp = await prisma.employee.findUnique({
      where: { userId: user.id },
      select: { branchId: true },
    });
    scopedBranchId = emp?.branchId ?? null;
  }

  const rawBranches = await prisma.branch.findMany({
    where: {
      status: 'ACTIVE',
      ...(scopedBranchId ? { id: scopedBranchId } : {}),
    },
    select: {
      id: true,
      name: true,
      slug: true,
      code: true,
    },
    orderBy: { name: 'asc' },
  });

  const branches = rawBranches.map((b) => ({
    id: b.id,
    name: b.name,
    slug: b.slug || b.code.toLowerCase(),
  }));

  const appBaseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://ovenxpress.in')
  ).replace(/\/+$/, '');

  const rolePrefix = user.role ? `/${user.role.toLowerCase()}` : '';

  return (
    <div className="p-4 sm:p-6">
      <QrPosterBuilder
        branches={branches}
        appBaseUrl={appBaseUrl}
        rolePrefix={rolePrefix}
      />
    </div>
  );
}
