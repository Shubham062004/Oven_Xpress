import React from 'react';
import Link from 'next/link';
import { MapPin, ArrowRight, Home, UtensilsCrossed } from 'lucide-react';
import { getPublicBranchMenu } from '@/lib/customer/menu-service';
import { getPublicBranches } from '@/lib/customer/branch-service';
import { MenuClient } from '@/components/customer/menu-client';
import type { Metadata } from 'next';

interface MenuPageProps {
  params: Promise<{
    branchSlug: string;
  }>;
  searchParams: Promise<{
    category?: string;
  }>;
}

export async function generateMetadata({ params }: MenuPageProps): Promise<Metadata> {
  const { branchSlug } = await params;
  const data = await getPublicBranchMenu(branchSlug);

  if (!data) {
    return {
      title: 'Branch Not Found',
      description: 'Requested Oven Xpress kitchen branch was not found. Browse our active locations.',
    };
  }

  return {
    title: `${data.branch.name} Menu`,
    description: `Explore pizzas, garlic breads, burgers, sides, beverages, desserts, and student combos at Oven Xpress ${data.branch.name}.`,
  };
}

export default async function BranchMenuPage({ params, searchParams }: MenuPageProps) {
  const { branchSlug } = await params;
  const resolvedSearchParams = await searchParams;
  const data = await getPublicBranchMenu(branchSlug);

  if (!data) {
    const activeBranches = await getPublicBranches();
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14 space-y-6">
        <div className="rounded-3xl bg-card border border-border/80 p-6 sm:p-8 text-center space-y-4 shadow-sm">
          <div className="mx-auto size-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
            <UtensilsCrossed className="size-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-black text-foreground">Branch Not Found</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              We couldn&apos;t find an active kitchen for &ldquo;{branchSlug}&rdquo;. Choose an active Oven Xpress kitchen below:
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left pt-2">
            {activeBranches.map((b) => (
              <Link
                key={b.id}
                href={`/b/${b.slug}/menu`}
                className="p-4 rounded-2xl bg-muted/40 hover:bg-primary/5 border border-border/70 hover:border-primary/40 transition-all flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-bold text-sm text-foreground flex items-center gap-1.5">
                    <MapPin className="size-3.5 text-primary shrink-0" />
                    <span className="truncate">{b.name}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                    {b.address}, {b.city}
                  </p>
                </div>
                <ArrowRight className="size-4 text-primary shrink-0" />
              </Link>
            ))}
          </div>
          <div className="pt-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs shadow-sm"
            >
              <Home className="size-4" />
              <span>Return Home</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
      <MenuClient data={data} initialCategorySlug={resolvedSearchParams.category} />
    </div>
  );
}
