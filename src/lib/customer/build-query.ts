import 'server-only';
import { isRetryableDbConnectionError } from '@/lib/db/connection-utils';
import { isDummyBuildDatabase } from './cache-tags';

export { isRetryableDbConnectionError };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes a public catalog query with:
 * 1. Short cold-start retry on transient Neon/Postgres wake-up errors.
 * 2. Build-time resilience: during `next build` (`NEXT_PHASE === 'phase-production-build'`),
 *    if the database cannot be reached after retry, logs a warning and returns `fallback`
 *    instead of failing the entire Vercel deployment on static pages like `/about`.
 *    (Outside build phase, rethrows so live outages are surfaced honestly.)
 */
export async function runBuildSafePublicQuery<T>(
  fn: () => Promise<T>,
  fallback: T,
  label: string
): Promise<{ data: T; buildFallback: boolean }> {
  const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';

  if (isDummyBuildDatabase()) {
    return { data: fallback, buildFallback: false };
  }

  try {
    const data = await fn();
    return { data, buildFallback: false };
  } catch (firstError) {
    if (!isRetryableDbConnectionError(firstError)) {
      throw firstError;
    }

    // Neon free-tier computes can take 2-6s to resume from scale-to-zero; retry once.
    await sleep(1500);

    try {
      const data = await fn();
      return { data, buildFallback: false };
    } catch (retryError) {
      if (isBuildPhase && isRetryableDbConnectionError(retryError)) {
        console.warn(
          `[build-fallback] ${label}: database unreachable during Next.js production build; using fallback so static build completes.`
        );
        return { data: fallback, buildFallback: true };
      }
      throw retryError;
    }
  }
}
