'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { cn } from 'cn';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { mainNavItems, getRoleNavItems } from '@/config/navigation';
import { useSidebar } from '@/providers/sidebar-provider';
import type { AuthUser } from '@/lib/auth/types';
import { hasPermission } from '@/lib/permissions/check';

interface MobileSidebarProps {
  user?: AuthUser | null;
  pendingRequestsCount?: number;
}

export function MobileSidebar({
  user,
  pendingRequestsCount = 0,
}: MobileSidebarProps) {
  const { isMobileOpen, setMobileOpen } = useSidebar();
  const pathname = usePathname();
  const userRole = (user?.role || 'staff').toLowerCase();

  const roleMainNav = getRoleNavItems(userRole, mainNavItems);

  const visibleMainNavItems = roleMainNav.filter((item) => {
    if (
      userRole === 'manager' &&
      (item.href === '/manager/attendance' ||
        item.href === '/manager/reviews' ||
        item.href === '/manager/feedback')
    ) {
      return false;
    }
    if (!item.requiredPermission) return true;
    return hasPermission(user, item.requiredPermission);
  });

  return (
    <Sheet open={isMobileOpen} onOpenChange={setMobileOpen}>
      <SheetContent side="left" className="w-72 p-0 bg-sidebar text-sidebar-foreground border-sidebar-border">
        <SheetHeader className="flex h-14 flex-row items-center gap-2 border-b border-sidebar-border px-4">
          <Link
            href={`/${userRole}`}
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2"
          >
            <div className="relative flex size-8 shrink-0 items-center justify-center rounded-lg overflow-hidden bg-white/90 dark:bg-card border border-sidebar-border">
              <Image
                src="/logo.png"
                alt="Oven Xpress"
                fill
                sizes="32px"
                className="object-contain p-0.5"
                priority
              />
            </div>
            <div className="flex flex-col text-left">
              <SheetTitle className="text-sm font-semibold">
                Oven Xpress
              </SheetTitle>
              <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                {user?.role || 'Portal'}
              </span>
            </div>
          </Link>
        </SheetHeader>

        <nav
          className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3"
          aria-label="Mobile navigation"
        >
          {visibleMainNavItems.map((item, idx) => {
            const prevGroup = idx > 0 ? visibleMainNavItems[idx - 1]?.group : undefined;
            const showGroupHeader = item.group && item.group !== prevGroup && idx > 0;
            const isActive =
              pathname === item.href ||
              (item.href !== `/${userRole}` && pathname.startsWith(`${item.href}/`));
            return (
              <div key={item.href}>
                {showGroupHeader && (
                  <div className="px-3 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                    {userRole === 'manager' && item.group === 'Analytics & System'
                      ? 'System'
                      : item.group}
                  </div>
                )}
                <Link
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    'flex items-center gap-3 rounded-lg px-3 py-2.5 min-h-11 text-sm font-medium transition-colors',
                    'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                    isActive
                      ? 'bg-sidebar-accent text-sidebar-primary'
                      : 'text-sidebar-foreground/75'
                  )}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <item.icon className="size-4 shrink-0" />
                  <span className="truncate flex-1">
                    {userRole === 'manager' && item.href === '/manager/expenses'
                      ? 'Branch Requests'
                      : item.label}
                  </span>
                  {userRole === 'owner' &&
                    item.href === '/owner/requests' &&
                    pendingRequestsCount > 0 && (
                      <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                        {pendingRequestsCount}
                      </span>
                    )}
                </Link>
              </div>
            );
          })}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
