'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';

export function SentryRoleContext({
  role,
  branchId,
}: {
  role: string;
  branchId?: string | null;
}) {
  useEffect(() => {
    Sentry.setTag('role', role);
    Sentry.setTag('branchId', branchId || 'all');
  }, [role, branchId]);

  return null;
}
