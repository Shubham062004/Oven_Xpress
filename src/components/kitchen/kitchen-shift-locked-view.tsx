'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CalendarOff,
  Coffee,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { logoutAction } from '@/lib/auth/actions';
import type { StaffKitchenAccessStatus } from '@/lib/kitchen/shift-guard-utils';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

interface KitchenShiftLockedViewProps {
  access: StaffKitchenAccessStatus;
  userName?: string | null;
}

export function KitchenShiftLockedView({
  access,
  userName,
}: KitchenShiftLockedViewProps) {
  const router = useRouter();

  const isLunch = access.reasonCode === 'ON_LUNCH_BREAK';
  const isCompleted = access.reasonCode === 'SHIFT_COMPLETED';
  const isLeave = access.reasonCode === 'ON_LEAVE';
  const isProfileIssue =
    access.reasonCode === 'NO_EMPLOYEE' || access.reasonCode === 'INACTIVE_EMPLOYEE';

  const Icon = isLunch
    ? Coffee
    : isCompleted
      ? LogOut
      : isLeave
        ? CalendarOff
        : isProfileIssue
          ? ShieldAlert
          : Sun;

  const badgeLabel = isLunch
    ? 'Paused on Lunch Break'
    : isCompleted
      ? 'Shift Ended Today'
      : isLeave
        ? 'On Leave Today'
        : isProfileIssue
          ? 'Access Restricted'
          : 'Check-In Required';

  const badgeTone = isLunch
    ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
    : isCompleted
      ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
      : isLeave
        ? 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300'
        : isProfileIssue
          ? 'border-destructive/40 bg-destructive/15 text-destructive'
          : 'border-primary/40 bg-primary/15 text-primary';

  const iconContainerTone = isLunch
    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
    : isCompleted
      ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30'
      : isLeave
        ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30'
        : isProfileIssue
          ? 'bg-destructive/15 text-destructive border-destructive/30'
          : 'bg-primary/15 text-primary border-primary/30';

  const primaryCtaLabel = isLunch
    ? 'Mark End Break on Staff Hub'
    : isCompleted
      ? 'Back to Staff Shift Hub'
      : 'Go to Shift Check-In';

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Minimal Top Bar matching Oven Xpress KDS Header */}
      <header className="h-14 border-b border-border/80 px-4 sm:px-6 flex items-center justify-between bg-card/95 backdrop-blur-md shadow-xs">
        <Link
          href="/staff"
          className="flex items-center gap-2.5 text-foreground hover:opacity-85 transition-opacity min-w-0"
        >
          <div className="relative size-9 rounded-xl overflow-hidden bg-white/95 dark:bg-zinc-900 border border-border/80 shadow-xs shrink-0 flex items-center justify-center">
            <Image
              src="/logo.png"
              alt="Oven Xpress"
              fill
              sizes="36px"
              className="object-contain p-1"
              priority
            />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-black tracking-tight uppercase text-foreground truncate">
              Oven Xpress • KDS
            </p>
            <p className="text-[11px] text-muted-foreground truncate">
              {userName ? `Signed in as ${userName}` : 'Staff Kitchen Gate'}
            </p>
          </div>
        </Link>

        <form action={logoutAction}>
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
          >
            <LogOut className="size-3.5" />
            <span>Logout</span>
          </Button>
        </form>
      </header>

      {/* Center Lock Card */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl border border-border/80 bg-card text-card-foreground p-6 sm:p-7 shadow-xl space-y-5 text-center">
          <div className="flex flex-col items-center gap-3">
            <div
              className={cn(
                'relative flex size-16 items-center justify-center rounded-2xl border',
                iconContainerTone
              )}
            >
              <Icon className="size-7" />
              <span className="absolute -bottom-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-card border border-border text-foreground shadow-xs">
                <Lock className="size-3" />
              </span>
            </div>

            <Badge variant="outline" className={cn('text-xs font-semibold px-2.5 py-0.5', badgeTone)}>
              {badgeLabel}
            </Badge>
          </div>

          <div className="space-y-2">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
              {access.title}
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {access.message}
            </p>
          </div>

          {/* Relevant Today Shift Timestamps */}
          {(access.checkInTime || access.lunchOutTime || access.checkOutTime) && (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-border/70 bg-muted/40 p-3 text-left text-xs">
              {access.checkInTime && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Morning In
                  </p>
                  <p className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {access.checkInTime}
                  </p>
                </div>
              )}
              {access.lunchOutTime && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Lunch Out
                  </p>
                  <p className="font-mono font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
                    {access.lunchOutTime}
                  </p>
                </div>
              )}
              {access.lunchInTime && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Evening In
                  </p>
                  <p className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {access.lunchInTime}
                  </p>
                </div>
              )}
              {access.checkOutTime && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Night Out
                  </p>
                  <p className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5">
                    {access.checkOutTime}
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <Link
              href="/staff"
              className={buttonVariants({
                className:
                  'w-full h-11 rounded-xl font-bold text-sm gap-2 shadow-sm',
              })}
            >
              <span>{primaryCtaLabel}</span>
              <ArrowRight className="size-4" />
            </Link>

            <Button
              type="button"
              variant="outline"
              onClick={() => router.refresh()}
              className="w-full h-10 rounded-xl border-border/80 bg-background/60 text-foreground hover:bg-muted gap-2 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="size-3.5" />
              <span>Re-check Duty Status</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
