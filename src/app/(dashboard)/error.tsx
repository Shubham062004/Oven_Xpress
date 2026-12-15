'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Dashboard page error:', error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-md rounded-2xl border border-border/80 bg-card p-6 text-center shadow-sm space-y-4">
        <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <AlertTriangle className="size-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold text-foreground">Unable to load page</h2>
          <p className="text-xs text-muted-foreground">
            Something interrupted loading this workspace view. You can retry or return to login.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <Button onClick={() => reset()} size="sm" className="flex-1 gap-1.5">
            <RefreshCw className="size-3.5" />
            Try Again
          </Button>
          <Link href="/staff/login" className="flex-1">
            <Button variant="outline" size="sm" className="w-full gap-1.5">
              <Home className="size-3.5" />
              Staff Login
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
