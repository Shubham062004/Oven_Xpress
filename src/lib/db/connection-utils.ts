const RETRYABLE_PRISMA_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017']);

/**
 * Ensures Neon/Postgres URLs include sensible connect/pool timeouts (20s vs Prisma's
 * 5s default) so free-tier scale-to-zero cold starts don't drop during builds or bursts.
 */
export function buildRuntimeDatabaseUrl(rawUrl: string | undefined): string | undefined {
  const raw = rawUrl?.trim();
  if (!raw || (!raw.startsWith('postgres://') && !raw.startsWith('postgresql://'))) {
    return undefined;
  }

  try {
    const parsed = new URL(raw);
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '20');
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '20');
    }
    return parsed.toString();
  } catch {
    return raw;
  }
}

export function isRetryableDbConnectionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  const maybeError = error as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
  };

  if (typeof maybeError.code === 'string' && RETRYABLE_PRISMA_CODES.has(maybeError.code)) {
    return true;
  }

  if (maybeError.name === 'PrismaClientInitializationError') {
    return true;
  }

  const msg = typeof maybeError.message === 'string' ? maybeError.message : '';
  return (
    msg.includes("Can't reach database server") ||
    msg.includes('Timed out fetching a new connection') ||
    msg.includes('Connection terminated') ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('ENOTFOUND') ||
    msg.includes('DNS operation refused')
  );
}
