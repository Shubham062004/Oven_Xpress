'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import * as Sentry from '@sentry/nextjs';
import { AlertTriangle, Home, RefreshCw, UtensilsCrossed } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DEFAULT_BRANCH_SLUG } from '@/lib/customer/branch-utils';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
    console.error('Unhandled storefront error:', error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-muted/30 p-4 sm:p-8">
      <div className="w-full max-w-md rounded-3xl bg-card border border-border/80 p-6 sm:p-8 text-center shadow-lg space-y-5">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <AlertTriangle className="size-7" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-black tracking-tight text-foreground">
            Something went wrong
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            An unexpected error occurred while loading this page. Your cart items remain safely saved.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <Button onClick={() => reset()} className="flex-1 gap-2">
            <RefreshCw className="size-4" />
            <span>Try Again</span>
          </Button>
          <Link href="/" className="flex-1">
            <Button variant="outline" className="w-full gap-2">
              <Home className="size-4" />
              <span>Home</span>
            </Button>
          </Link>
        </div>
        <Link
          href={`/b/${DEFAULT_BRANCH_SLUG}/menu`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
        >
          <UtensilsCrossed className="size-3.5" />
          <span>Explore Food Square Menu</span>
        </Link>
      </div>
    </div>
  );
}
