'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle, ArrowRight, X } from 'lucide-react';
import { cn } from 'cn';
import { Sidebar } from '@/components/layout/sidebar';
import { MobileSidebar } from '@/components/layout/mobile-sidebar';
import { Header } from '@/components/layout/header';
import { useSidebar } from '@/providers/sidebar-provider';
import type { AuthUser } from '@/lib/auth/types';

interface AppShellProps {
  children: React.ReactNode;
  user?: AuthUser | null;
  pendingRequestsCount?: number;
}

export function AppShell({
  children,
  user,
  pendingRequestsCount = 0,
}: AppShellProps) {
  const { isCollapsed } = useSidebar();
  const pathname = usePathname();
  const [bannerHidden, setBannerHidden] = useState(false);

  const missingFields = user?.missingProfileFields ?? [];
  const rolePrefix = `/${(user?.role || 'staff').toLowerCase()}`;
  const isOnProfileRoute = pathname?.includes('/profile') ?? false;
  const showIncompleteBanner =
    Boolean(user) && missingFields.length > 0 && !isOnProfileRoute && !bannerHidden;

  return (
    <div
      className={cn(
        'relative min-h-screen w-full transition-[padding] duration-200 ease-in-out',
        isCollapsed ? 'lg:pl-16' : 'lg:pl-60'
      )}
    >
      {/* Desktop sidebar with permission-filtered nav */}
      <Sidebar user={user} pendingRequestsCount={pendingRequestsCount} />

      {/* Mobile sidebar (drawer) */}
      <MobileSidebar user={user} pendingRequestsCount={pendingRequestsCount} />

      {/* Main content area */}
      <div className="flex min-h-screen flex-col min-w-0 w-full">
        <Header user={user} />
        {showIncompleteBanner && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 sm:px-6"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="truncate sm:whitespace-normal">
                <strong>Complete your profile:</strong> Missing{' '}
                {missingFields.join(', ')}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                href={`${rolePrefix}/profile?tab=edit`}
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-background/80 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-background transition-colors"
              >
                Complete Profile
                <ArrowRight className="size-3" />
              </Link>
              <button
                type="button"
                onClick={() => setBannerHidden(true)}
                className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-amber-500/20 hover:text-foreground"
                aria-label="Hide profile reminder for now"
                title="Dismiss for this view"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        )}
        <main className="flex-1 min-w-0 w-full px-3 py-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
