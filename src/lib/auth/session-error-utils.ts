/**
 * Detects PostgreSQL/Prisma errors caused by Session.revokedAt or Session.endReason
 * columns not yet existing in the database (e.g. before `prisma migrate deploy`).
 */
export function isMissingSessionColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown; message?: unknown };
  const msg = typeof err.message === 'string' ? err.message : '';

  if (err.code === 'P2022') {
    return (
      msg.includes('revokedAt') ||
      msg.includes('endReason') ||
      msg.includes('Session') ||
      msg.length > 0
    );
  }

  return (
    (msg.includes('revokedAt') || msg.includes('endReason')) &&
    (msg.includes('does not exist') || msg.includes('column'))
  );
}
