import type { Metadata } from 'next';
import { requireRole } from '@/lib/auth/guards';
import { ROLES } from '@/lib/permissions/definitions';
import { getNightlySummaryOverview } from '@/lib/reports/nightly-summary-service';
import { NightlySummaryClient } from '@/components/reports/nightly-summary-client';

export const metadata: Metadata = {
  title: 'Nightly Owner Summary',
  description:
    'Preview, configure, and manually dispatch automated end-of-day branch closing digests.',
};

export const dynamic = 'force-dynamic';

export default async function NightlySummaryReportPage() {
  await requireRole([ROLES.OWNER], '/reports/nightly');
  const overview = await getNightlySummaryOverview();

  return <NightlySummaryClient initialData={overview} />;
}
