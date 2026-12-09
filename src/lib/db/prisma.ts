import 'server-only';
import { PrismaClient } from '@prisma/client';
import { assertSecureEnvironment } from '@/lib/security/env-validation';
import { buildRuntimeDatabaseUrl } from './connection-utils';

// Enforce environment security (SSL connection, secret entropy, zero client leakage)
if (process.env.NODE_ENV === 'production' && typeof window === 'undefined') {
  assertSecureEnvironment();
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const runtimeDatabaseUrl = buildRuntimeDatabaseUrl(process.env.DATABASE_URL);

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(runtimeDatabaseUrl
      ? {
          datasources: {
            db: { url: runtimeDatabaseUrl },
          },
        }
      : {}),
    log:
      process.env.NODE_ENV === 'development'
        ? ['error', 'warn']
        : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
