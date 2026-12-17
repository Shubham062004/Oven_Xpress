import { NextRequest, NextResponse } from 'next/server';
import { verifyCronOrQStashRequest } from '@/lib/jobs/job-auth';
import { processNotificationOutboxBatch } from '@/lib/notifications/order-alert-dispatcher';

async function handleNotificationOutboxJob(request: NextRequest) {
  const rawBody = request.method === 'POST' ? await request.text().catch(() => '') : '';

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
    const stats = await processNotificationOutboxBatch({ limit: 50 });
    return NextResponse.json({
      success: true,
      source: auth.source,
      ...stats,
    });
  } catch (error) {
    console.error(
      '[Cron /api/jobs/notifications] Batch processing error:',
      error instanceof Error ? error.message : 'Unknown error'
    );
    return NextResponse.json(
      { success: false, error: 'Outbox batch failed.' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleNotificationOutboxJob(request);
}

export async function POST(request: NextRequest) {
  return handleNotificationOutboxJob(request);
}
