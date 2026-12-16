'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CalendarOff,
  ChefHat,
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
    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
    : isCompleted
      ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300'
      : isLeave
        ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
        : isProfileIssue
          ? 'border-red-500/40 bg-red-500/15 text-red-300'
          : 'border-orange-500/40 bg-orange-500/15 text-orange-300';

  const iconContainerTone = isLunch
    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
    : isCompleted
      ? 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30'
      : isLeave
        ? 'bg-sky-500/15 text-sky-400 border-sky-500/30'
        : isProfileIssue
          ? 'bg-red-500/15 text-red-400 border-red-500/30'
          : 'bg-orange-500/15 text-orange-400 border-orange-500/30';

  const primaryCtaLabel = isLunch
    ? 'Mark End Break on Staff Hub'
    : isCompleted
      ? 'Back to Staff Shift Hub'
      : 'Go to Shift Check-In';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Minimal Top Bar */}
      <header className="h-14 border-b border-slate-800/80 px-4 sm:px-6 flex items-center justify-between bg-slate-950/90 backdrop-blur-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/25">
            <ChefHat className="size-4" />
          </div>
          <div>
            <p className="text-xs font-bold tracking-wider uppercase text-slate-200">
              Oven Xpress • KDS
            </p>
            <p className="text-[11px] text-slate-400">
              {userName ? `Signed in as ${userName}` : 'Staff Kitchen Gate'}
            </p>
          </div>
        </div>

        <form action={logoutAction}>
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 text-xs text-slate-300 hover:text-red-300 hover:bg-red-500/10 cursor-pointer"
          >
            <LogOut className="size-3.5" />
            <span>Logout</span>
          </Button>
        </form>
      </header>

      {/* Center Lock Card */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-6 sm:p-7 shadow-2xl space-y-5 text-center">
          <div className="flex flex-col items-center gap-3">
            <div
              className={cn(
                'relative flex size-16 items-center justify-center rounded-2xl border',
                iconContainerTone
              )}
            >
              <Icon className="size-7" />
              <span className="absolute -bottom-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-slate-950 border border-slate-700 text-slate-200">
                <Lock className="size-3" />
              </span>
            </div>

            <Badge variant="outline" className={cn('text-xs font-semibold px-2.5 py-0.5', badgeTone)}>
              {badgeLabel}
            </Badge>
          </div>

          <div className="space-y-2">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
              {access.title}
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              {access.message}
            </p>
          </div>

          {/* Relevant Today Shift Timestamps */}
          {(access.checkInTime || access.lunchOutTime || access.checkOutTime) && (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-left text-xs">
              {access.checkInTime && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">
                    Morning In
                  </p>
                  <p className="font-mono font-semibold text-emerald-400 mt-0.5">
                    {access.checkInTime}
                  </p>
                </div>
              )}
              {access.lunchOutTime && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">
                    Lunch Out
                  </p>
                  <p className="font-mono font-semibold text-amber-400 mt-0.5">
                    {access.lunchOutTime}
                  </p>
                </div>
              )}
              {access.lunchInTime && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">
                    Evening In
                  </p>
                  <p className="font-mono font-semibold text-emerald-400 mt-0.5">
                    {access.lunchInTime}
                  </p>
                </div>
              )}
              {access.checkOutTime && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">
                    Night Out
                  </p>
                  <p className="font-mono font-semibold text-indigo-400 mt-0.5">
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
                  'w-full h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm gap-2 shadow-lg shadow-amber-500/15',
              })}
            >
              <span>{primaryCtaLabel}</span>
              <ArrowRight className="size-4" />
            </Link>

            <Button
              type="button"
              variant="outline"
              onClick={() => router.refresh()}
              className="w-full h-10 rounded-xl border-slate-700 bg-slate-900/60 text-slate-200 hover:bg-slate-800 hover:text-white gap-2 text-xs font-semibold cursor-pointer"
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
