import React from 'react';
import Link from 'next/link';
import { ArrowLeft, UtensilsCrossed } from 'lucide-react';
import { DEFAULT_BRANCH_SLUG } from '@/lib/customer/branch-utils';

interface InfoPageShellProps {
  badge: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function InfoPageShell({ badge, title, subtitle, children }: InfoPageShellProps) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-primary transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to Home</span>
        </Link>
        <Link
          href={`/b/${DEFAULT_BRANCH_SLUG}/menu`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
        >
          <UtensilsCrossed className="size-3.5" />
          <span>Explore Menu</span>
        </Link>
      </div>

      <header className="space-y-2 border-b border-border/60 pb-6">
        <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-primary/10 text-primary">
          {badge}
        </span>
        <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-foreground">
          {title}
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
          {subtitle}
        </p>
      </header>

      <div className="space-y-6 text-xs sm:text-sm text-foreground/90 leading-relaxed">
        {children}
      </div>
    </div>
  );
}
