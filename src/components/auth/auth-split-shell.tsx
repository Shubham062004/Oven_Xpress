import type { ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Clock, Flame, MapPin, ShoppingBag } from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';

interface AuthSplitShellProps {
  children: ReactNode;
  title: string;
  subtitle?: string;
  alignHeader?: 'left' | 'center';
  badgeText?: string;
  pitchTitle?: string;
  pitchDescription?: string;
  imageSrc?: string;
  imageAlt?: string;
  bottomNotice?: ReactNode;
}

/**
 * Shared 50/50 fit-to-screen authentication shell.
 * Keeps the left 50% showcase panel locked to viewport height on desktop while
 * allowing only the right 50% form panel to scroll when forms grow tall.
 */
export function AuthSplitShell({
  children,
  title,
  subtitle,
  alignHeader = 'left',
  badgeText = 'Baked Fresh On Campus',
  pitchTitle = 'Hot pizza & burgers ready right between your lectures.',
  pitchDescription = 'Save campus delivery hostels, track your order live from oven to counter, and redeem student combo offers.',
  imageSrc = '/images/hero-pizza.jpg',
  imageAlt = 'Freshly baked artisan pizza from the Oven Xpress kitchen',
  bottomNotice,
}: AuthSplitShellProps) {
  return (
    <div className="min-h-dvh lg:h-dvh lg:overflow-hidden grid grid-cols-1 lg:grid-cols-2 bg-background">
      {/* Left 50% Fixed Visual Showcase Panel */}
      <aside className="relative hidden lg:flex flex-col justify-between h-full overflow-hidden bg-zinc-950 p-10 xl:p-12 border-r border-border/40">
        <Image
          src={imageSrc}
          alt={imageAlt}
          fill
          sizes="50vw"
          className="object-cover object-center"
          priority
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/35"
          aria-hidden="true"
        />

        {/* Top Brand Badge */}
        <div className="relative z-10 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-3 rounded-2xl bg-black/45 backdrop-blur-md border border-white/15 px-3.5 py-2 transition-transform hover:scale-[1.02]"
          >
            <div className="relative size-9 rounded-xl overflow-hidden bg-white/95 border border-white/20 p-0.5 shrink-0">
              <Image
                src="/logo.png"
                alt="Oven Xpress"
                fill
                sizes="36px"
                className="object-contain p-0.5"
                priority
              />
            </div>
            <div className="text-left">
              <div className="text-sm font-bold tracking-tight text-white">Oven Xpress</div>
              <div className="text-[11px] text-white/75 flex items-center gap-1">
                <MapPin className="size-3 text-orange-400" />
                <span>Food Square • LPU Campus</span>
              </div>
            </div>
          </Link>
        </div>

        {/* Bottom Editorial Pitch */}
        <div className="relative z-10 space-y-5 max-w-lg">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/20 border border-orange-400/35 px-3 py-1 text-xs font-semibold text-orange-200 backdrop-blur-sm">
            <Flame className="size-3.5 text-orange-400" />
            <span>{badgeText}</span>
          </div>

          <div className="space-y-2.5">
            <h2 className="text-3xl xl:text-4xl font-extrabold tracking-tight text-white leading-[1.15]">
              {pitchTitle}
            </h2>
            <p className="text-sm text-white/80 leading-relaxed">
              {pitchDescription}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="rounded-xl bg-white/10 backdrop-blur-md border border-white/15 p-3">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <Clock className="size-3.5 text-orange-400" />
                <span>Xpress Pickup</span>
              </div>
              <p className="text-[11px] text-white/75 mt-1">
                Order ahead and grab from the Food Square counter with zero line.
              </p>
            </div>
            <div className="rounded-xl bg-white/10 backdrop-blur-md border border-white/15 p-3">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <ShoppingBag className="size-3.5 text-orange-400" />
                <span>Live Tracking</span>
              </div>
              <p className="text-[11px] text-white/75 mt-1">
                Follow every stage in real time from preparation to ready pickup.
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Top-right corner Theme Toggle */}
      <div className="fixed top-4 right-4 sm:top-5 sm:right-6 z-30">
        <ThemeToggle />
      </div>

      {/* Right 50% Independently Scrollable Form Panel */}
      <main className="relative flex flex-col min-h-dvh lg:min-h-0 lg:h-full lg:overflow-y-auto px-4 pt-8 pb-4 sm:px-8 sm:py-5 lg:px-12 xl:px-16">
        {/* Centered Form Stack (scrolls gracefully if taller than viewport) */}
        <div className="w-full max-w-md mx-auto my-auto py-2 space-y-4 shrink-0">
          <div
            className={
              alignHeader === 'center'
                ? 'flex flex-col items-center text-center space-y-1.5'
                : 'flex flex-col items-center lg:items-start text-center lg:text-left space-y-1.5'
            }
          >
            <Link href="/" className="group flex items-center gap-2.5 lg:hidden">
              <div className="relative flex size-12 items-center justify-center rounded-2xl overflow-hidden bg-white/95 dark:bg-zinc-900 border border-border/60 shadow-lg shadow-orange-500/10 group-hover:scale-105 transition-transform p-1">
                <Image
                  src="/logo.png"
                  alt="Oven Xpress"
                  fill
                  sizes="48px"
                  className="object-contain p-1"
                  priority
                />
              </div>
            </Link>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              {title}
            </h1>
            {subtitle && (
              <p className="text-xs sm:text-sm text-muted-foreground">
                {subtitle}
              </p>
            )}
          </div>

          {children}
        </div>

        {/* Bottom Legal / Brand Footer */}
        <div className="w-full max-w-md mx-auto text-center text-[11px] text-muted-foreground/75 shrink-0 pt-2">
          {bottomNotice ?? 'Oven Xpress'}
        </div>
      </main>
    </div>
  );
}
