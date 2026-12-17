import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db/prisma';
import { getCurrentUser } from '@/lib/auth/guards';
import { getAuthorizedBranchScope } from '@/lib/reports/report-service';
import { getSetting } from '@/lib/settings/settings-service';
import { createAuditLog } from '@/lib/audit/audit-service';
import { getISTDateParts } from '@/lib/customer/branch-utils';
import { checkAiGenerationRateLimit } from '@/lib/security/abuse-protection';
import { logApiError, logTrafficAnomaly } from '@/lib/security/security-logger';
import {
  callGeminiFlashCopilot,
  DEFAULT_GEMINI_MODEL,
  stripPiiFromAiContext,
} from '@/lib/ai/gemini-copilot';

const aiGenerationSchema = z.object({
  task: z.enum([
    'MENU_DESCRIPTION',
    'PROMOTION_COPY',
    'REVIEW_THEMES',
    'COMBO_SUGGESTIONS',
  ]),
  branchId: z.string().trim().optional(),
  context: z.record(z.string(), z.unknown()).default({}),
  maxTokens: z.number().int().min(80).max(800).default(350),
});

function getIstDayStartUtc(): Date {
  const { year, month, day } = getISTDateParts();
  const y = String(year);
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return new Date(`${y}-${m}-${d}T00:00:00.000+05:30`);
}

async function resolveScopeBranchId(
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  requestedBranchId?: string
): Promise<{ branchId: string | null; forbidden?: boolean }> {
  const scope = await getAuthorizedBranchScope(user);
  if (scope.isAllBranches) {
    if (requestedBranchId) return { branchId: requestedBranchId };
    const first = await prisma.branch.findFirst({
      where: { status: 'ACTIVE' },
      select: { id: true },
      orderBy: { name: 'asc' },
    });
    return { branchId: first?.id ?? null };
  }
  const assigned = scope.branchIds[0] ?? null;
  if (requestedBranchId && !scope.branchIds.includes(requestedBranchId)) {
    return { branchId: null, forbidden: true };
  }
  return { branchId: assigned };
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (user.role !== 'OWNER' && user.role !== 'MANAGER') {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const requestedBranchId = request.nextUrl.searchParams.get('branchId') || undefined;
  const scoped = await resolveScopeBranchId(user, requestedBranchId);
  if (scoped.forbidden) {
    return NextResponse.json({ success: false, error: 'Forbidden branch scope' }, { status: 403 });
  }

  const [enabled, budget] = await Promise.all([
    getSetting<boolean>('AI_COPILOT_ENABLED', scoped.branchId ?? undefined),
    getSetting<number>('AI_DAILY_BRANCH_BUDGET', scoped.branchId ?? undefined),
  ]);

  const dailyLimit = Math.max(1, Number(budget ?? 30));
  const usedToday = scoped.branchId
    ? await prisma.auditLog.count({
        where: {
          action: 'AI_GENERATE',
          entityType: 'AI_COPILOT',
          branchId: scoped.branchId,
          createdAt: { gte: getIstDayStartUtc() },
        },
      })
    : 0;

  return NextResponse.json({
    success: true,
    data: {
      enabled: Boolean(enabled),
      keyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      model: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
      branchId: scoped.branchId,
      dailyLimit,
      usedToday,
      remainingToday: Math.max(0, dailyLimit - usedToday),
    },
  });
}

export async function POST(request: NextRequest) {
  const clientIp =
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    request.headers.get('x-real-ip') ||
    'unknown';
  const userAgent = request.headers.get('user-agent') || 'unknown';
  const path = request.nextUrl.pathname;

  try {
    const user = await getCurrentUser();
    if (!user || !user.isActive) {
      return NextResponse.json(
        { success: false, code: 'AUTH_SESSION_EXPIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    if (user.role !== 'OWNER' && user.role !== 'MANAGER') {
      logTrafficAnomaly({
        type: 'UNAUTHORIZED_API_ACCESS',
        path,
        method: 'POST',
        clientIp,
        userAgent,
        userId: user.id,
        statusCode: 403,
        reason: `Role ${user.role} denied AI Copilot access`,
      });
      return NextResponse.json(
        { success: false, error: 'AI Copilot is restricted to Owner and Branch Manager roles.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const parseResult = aiGenerationSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        {
          success: false,
          error: parseResult.error.issues[0]?.message || 'Invalid AI request payload.',
        },
        { status: 400 }
      );
    }

    const { task, branchId: reqBranchId, maxTokens } = parseResult.data;
    const scoped = await resolveScopeBranchId(user, reqBranchId);
    if (scoped.forbidden) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: cross-branch AI access blocked.' },
        { status: 403 }
      );
    }

    const [copilotEnabled, budgetSetting] = await Promise.all([
      getSetting<boolean>('AI_COPILOT_ENABLED', scoped.branchId ?? undefined),
      getSetting<number>('AI_DAILY_BRANCH_BUDGET', scoped.branchId ?? undefined),
    ]);

    if (!copilotEnabled) {
      return NextResponse.json(
        {
          success: false,
          code: 'AI_COPILOT_DISABLED',
          error: 'AI Copilot is currently disabled in Owner Settings (AI_COPILOT_ENABLED).',
        },
        { status: 503 }
      );
    }

    if (!process.env.GEMINI_API_KEY?.trim()) {
      return NextResponse.json(
        {
          success: false,
          code: 'AI_KEY_UNCONFIGURED',
          error: 'GEMINI_API_KEY is not configured in server environment variables.',
        },
        { status: 503 }
      );
    }

    // Burst limiter + per-branch daily quota guard
    const burstCheck = await checkAiGenerationRateLimit(user.id);
    if (!burstCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: burstCheck.reason || 'AI rate limit reached. Slow down briefly.',
        },
        {
          status: 429,
          headers: { 'Retry-After': String(burstCheck.retryAfterSeconds) },
        }
      );
    }

    const dailyLimit = Math.max(1, Number(budgetSetting ?? 30));
    const usedToday = scoped.branchId
      ? await prisma.auditLog.count({
          where: {
            action: 'AI_GENERATE',
            entityType: 'AI_COPILOT',
            branchId: scoped.branchId,
            createdAt: { gte: getIstDayStartUtc() },
          },
        })
      : 0;

    if (usedToday >= dailyLimit) {
      return NextResponse.json(
        {
          success: false,
          error: `Daily AI branch quota (${dailyLimit} drafts/day IST) reached for this branch.`,
        },
        { status: 429 }
      );
    }

    // Build zero-PII aggregate context per task
    let enrichedContext = stripPiiFromAiContext(parseResult.data.context);

    if (task === 'REVIEW_THEMES' && scoped.branchId) {
      const reviews = await prisma.review.findMany({
        where: { branchId: scoped.branchId, status: 'PUBLISHED' },
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: {
          rating: true,
          comment: true,
          menuItem: { select: { name: true } },
        },
      });
      enrichedContext = {
        ...enrichedContext,
        sampleCount: reviews.length,
        reviews: reviews.map((r) => ({
          rating: r.rating,
          dish: r.menuItem?.name || 'General',
          comment: (r.comment || '').slice(0, 220),
        })),
      };
      enrichedContext = stripPiiFromAiContext(enrichedContext);
    } else if (task === 'COMBO_SUGGESTIONS') {
      const topDishes = await prisma.menuItem.findMany({
        where: { status: 'ACTIVE', isAvailable: true },
        orderBy: [{ isBestseller: 'desc' }, { name: 'asc' }],
        take: 20,
        select: {
          name: true,
          price: true,
          isVeg: true,
          category: { select: { name: true } },
        },
      });
      enrichedContext = {
        ...enrichedContext,
        catalog: topDishes.map((d) => ({
          name: d.name,
          category: d.category.name,
          priceInr: Number(d.price),
          isVeg: d.isVeg,
        })),
      };
    }

    const aiResponse = await callGeminiFlashCopilot({
      task,
      context: enrichedContext,
      maxOutputTokens: maxTokens,
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId: scoped.branchId,
      action: 'AI_GENERATE',
      entityType: 'AI_COPILOT',
      entityId: task,
      description: `Generated AI Copilot draft (${task}) via ${aiResponse.model}`,
      metadata: {
        task,
        model: aiResponse.model,
        promptTokens: aiResponse.promptTokens,
        completionTokens: aiResponse.completionTokens,
        totalTokens: aiResponse.totalTokens,
      },
    });

    return NextResponse.json({
      success: true,
      task,
      isDraftOnly: true,
      model: aiResponse.model,
      result: aiResponse.text,
      usage: {
        promptTokens: aiResponse.promptTokens,
        completionTokens: aiResponse.completionTokens,
        totalTokens: aiResponse.totalTokens,
      },
      dailyRemaining: Math.max(0, dailyLimit - (usedToday + 1)),
    });
  } catch (error) {
    logApiError({
      path,
      method: 'POST',
      statusCode: 500,
      error,
      clientIp,
      userAgent,
    });

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error && error.name === 'AbortError'
            ? 'Gemini API timed out after 15 seconds. Please retry.'
            : 'Unable to generate AI draft right now.',
      },
      { status: 502 }
    );
  }
}
