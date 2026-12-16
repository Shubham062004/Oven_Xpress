'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  LogOut,
  Menu,
  Search,
  User as UserIcon,
} from 'lucide-react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ThemeToggle } from '@/components/theme-toggle';
import { useSidebar } from '@/providers/sidebar-provider';
import type { AuthUser } from '@/lib/auth/types';
import { logoutAction } from '@/lib/auth/actions';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { getRoleNavItems, mainNavItems } from '@/config/navigation';
import { hasPermission } from '@/lib/permissions/check';

interface HeaderProps {
  user?: AuthUser | null;
}

function getInitials(name?: string): string {
  if (!name) return 'OX';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function Header({ user }: HeaderProps) {
  const { setMobileOpen } = useSidebar();
  const router = useRouter();
  const rolePrefix = `/${(user?.role || 'staff').toLowerCase()}`;
  const isStaff = user?.role?.toUpperCase() === 'STAFF';

  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');

  const searchableItems = useMemo(() => {
    if (isStaff || !user) return [];
    return getRoleNavItems(user.role, mainNavItems).filter((item) =>
      item.requiredPermission ? hasPermission(user, item.requiredPermission) : true
    );
  }, [isStaff, user]);

  const filteredItems = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return searchableItems.slice(0, 10);
    return searchableItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.group && item.group.toLowerCase().includes(q))
    );
  }, [quickQuery, searchableItems]);

  useEffect(() => {
    if (isStaff || !user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickJumpOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isStaff, user]);

  return (
    <>
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-1.5 sm:gap-2 border-b border-border bg-sidebar/95 px-2 sm:px-4 backdrop-blur-sm supports-backdrop-filter:bg-sidebar/80">
      {/* Mobile menu trigger */}
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden min-h-11 min-w-11"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation menu"
      >
        <Menu className="size-5" />
      </Button>

      {/* Mobile branch context badge — visible only on small screens */}
      {user?.branchName && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground truncate max-w-32 sm:max-w-40 lg:hidden">
          <Building2 className="size-3 shrink-0" />
          <span className="truncate">{user.branchName}</span>
        </span>
      )}

      {/* Spacer pushes right-side items */}
      <div className="flex-1" />

      {/* Right side controls */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        {/* Quick route jump (hidden for Staff) */}
        {!isStaff && user && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Quick navigation (Ctrl+K)"
                  onClick={() => {
                    setQuickQuery('');
                    setQuickJumpOpen(true);
                  }}
                  className="hidden sm:inline-flex text-muted-foreground hover:text-foreground"
                >
                  <Search className="size-4" />
                </Button>
              }
            />
            <TooltipContent side="bottom">Quick jump (Ctrl+K)</TooltipContent>
          </Tooltip>
        )}

        {/* Notifications */}
        {user ? <NotificationBell rolePrefix={rolePrefix} /> : null}

        {/* Theme toggle (hidden for Staff) */}
        {!isStaff && <ThemeToggle />}

        {/* Icon-only Logout button in place of Settings */}
        {user ? (
          <form action={logoutAction} className="inline-flex items-center">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="submit"
                    variant="ghost"
                    size="icon"
                    className="size-8 rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
                    aria-label="Logout"
                  >
                    <LogOut className="size-4 shrink-0" />
                  </Button>
                }
              />
              <TooltipContent side="bottom">Logout</TooltipContent>
            </Tooltip>
          </form>
        ) : null}

        {/* User Account / Profile Link (landing on /profile) */}
        {user ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Link
                  href={`${rolePrefix}/profile`}
                  className="flex items-center gap-2 pl-1.5 pr-2 sm:pr-2.5 h-9 rounded-full hover:bg-muted border border-transparent hover:border-border transition-colors group cursor-pointer"
                  aria-label="View user profile"
                >
                  <div className="relative flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary text-xs font-semibold overflow-hidden">
                    {user.avatarUrl ? (
                      <Image
                        src={user.avatarUrl}
                        alt={user.name}
                        width={28}
                        height={28}
                        className="size-full object-cover"
                        unoptimized
                      />
                    ) : (
                      getInitials(user.name)
                    )}
                  </div>
                  <div className="hidden flex-col text-left sm:flex max-w-36 md:max-w-44">
                    <span className="text-xs font-semibold leading-tight truncate group-hover:text-primary transition-colors">
                      {user.name}
                    </span>
                    <span className="text-[10px] text-muted-foreground uppercase leading-tight font-medium mt-0.5 truncate">
                      {user.designation || user.role} {user.branchName ? `• ${user.branchName}` : ''}
                    </span>
                  </div>
                </Link>
              }
            />
            <TooltipContent side="bottom">View Profile</TooltipContent>
          </Tooltip>
        ) : (
          <Button variant="ghost" size="icon" className="rounded-full" aria-label="User profile">
            <UserIcon className="size-4" />
          </Button>
        )}
      </div>
    </header>

    {!isStaff && (
      <Dialog
        open={quickJumpOpen}
        onOpenChange={(open) => {
          setQuickJumpOpen(open);
          if (!open) setQuickQuery('');
        }}
      >
        <DialogContent className="sm:max-w-md p-0 overflow-hidden gap-0" showCloseButton={false}>
          <DialogHeader className="sr-only">
            <DialogTitle>Quick Navigation</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <Input
              autoFocus
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredItems.length > 0) {
                  e.preventDefault();
                  router.push(filteredItems[0].href);
                  setQuickJumpOpen(false);
                }
              }}
              placeholder="Jump to page..."
              className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 h-8"
            />
            <kbd className="hidden sm:inline-flex rounded border border-border bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              ESC
            </kbd>
          </div>
          <div className="max-h-72 overflow-y-auto p-1.5">
            {filteredItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No matching pages found.
              </p>
            ) : (
              filteredItems.map((item) => (
                <button
                  key={item.href}
                  type="button"
                  onClick={() => {
                    router.push(item.href);
                    setQuickJumpOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-foreground hover:bg-secondary transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <item.icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate font-medium">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground shrink-0">
                    {item.group}
                    <ArrowRight className="size-3" />
                  </span>
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    )}
    </>
  );
}
