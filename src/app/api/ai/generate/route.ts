import { NextResponse } from 'next/server';

/**
 * Legacy mock AI generation endpoint intentionally disabled (Task A3.5)
 * until Task B7.1 replaces it with feature-flagged Gemini Flash Copilot.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      code: 'AI_COPILOT_DISABLED',
      error:
        'AI generation endpoint is temporarily disabled until Gemini Flash Copilot is enabled by Owner settings.',
    },
    {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
