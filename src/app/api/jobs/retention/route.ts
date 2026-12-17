import { NextRequest, NextResponse } from 'next/server';
import { verifyCronOrQStashRequest } from '@/lib/jobs/job-auth';
import { runDataRetentionCleanup } from '@/lib/privacy/retention-service';

async function handleRetentionCron(request: NextRequest) {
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

  try {
    const summary = await runDataRetentionCleanup();
    return NextResponse.json({
      success: true,
      source: auth.source,
      ...summary,
    });
  } catch (error) {
    console.error('[Cron /api/jobs/retention] Retention cleanup failed:', error);
    return NextResponse.json(
      { success: false, error: 'Data retention job failed.' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleRetentionCron(request);
}

export async function POST(request: NextRequest) {
  return handleRetentionCron(request);
}
