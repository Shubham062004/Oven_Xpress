import { NextRequest, NextResponse } from 'next/server';
import { verifyCronOrQStashRequest } from '@/lib/jobs/job-auth';
import { runNightlySummaryJob } from '@/lib/reports/nightly-summary-service';

async function handleNightlyReportJob(request: NextRequest) {
  const rawBody =
    request.method === 'POST' ? await request.text().catch(() => '') : '';

  const auth = verifyCronOrQStashRequest({
    authHeader: request.headers.get('authorization'),
    upstashSignature: request.headers.get('upstash-signature'),
    rawBody,
  });

  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized job invocation.' },
      { status: 401 }
    );
  }

  let parsedBody: { reportDateIST?: string; branchId?: string; force?: boolean } = {};
  if (rawBody.trim().startsWith('{')) {
    try {
      parsedBody = JSON.parse(rawBody) as typeof parsedBody;
    } catch {
      parsedBody = {};
    }
  }

  const url = request.nextUrl;
  const dateParam = parsedBody.reportDateIST || url.searchParams.get('date') || undefined;
  const branchParam =
    parsedBody.branchId || url.searchParams.get('branchId') || undefined;
  const forceParam =
    parsedBody.force === true || url.searchParams.get('force') === '1';

  try {
    const result = await runNightlySummaryJob({
      reportDateIST: dateParam,
      branchId: branchParam,
      forceManual: forceParam,
    });

    return NextResponse.json({
      success: true,
      source: auth.source,
      executed: result.executed,
      skippedReason: result.skippedReason,
      reportDateIST: result.reportDateIST,
      branchesProcessed: result.branchesProcessed,
      branchesSent: result.branchesSent,
      branchesSkippedIdempotent: result.branchesSkippedIdempotent,
      errors: result.errors,
    });
  } catch (error) {
    console.error('[Cron /api/jobs/nightly-report] Dispatch failed:', error);
    return NextResponse.json(
      { success: false, error: 'Nightly report job execution failed.' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleNightlyReportJob(request);
}

export async function POST(request: NextRequest) {
  return handleNightlyReportJob(request);
}
