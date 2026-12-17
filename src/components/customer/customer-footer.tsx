'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Heart, MapPin, Phone, Mail, ShieldCheck } from 'lucide-react';
import { useCart } from '@/context/cart-context';
import {
  DEFAULT_BRANCH_SLUG,
  formatIndianPhone,
  toTelHref,
} from '@/lib/customer/branch-utils';
import type { PublicBranch } from '@/lib/customer/branch-service';
import type { PublicBusinessInfo } from '@/lib/settings/business-info';

export function CustomerFooter({
  branches = [],
  businessInfo,
}: {
  branches?: PublicBranch[];
  businessInfo?: PublicBusinessInfo;
}) {
  const { branch } = useCart();
  const activeSlug = branch?.slug || branches[0]?.slug || DEFAULT_BRANCH_SLUG;
  const displayPhone =
    businessInfo?.supportPhone || branch?.phone || branches[0]?.phone || null;
  const displayEmail = businessInfo?.supportEmail || null;
  const displayAddress =
    businessInfo?.fullAddress ||
    'Food Square, Block 14 Food Court, LPU Phagwara, Punjab 144411';
  const brandName = businessInfo?.brandName || 'Oven Xpress';
  const legalName = businessInfo?.legalName || null;
  const fssai = businessInfo?.fssai || null;
  const gstin = businessInfo?.gstin || null;
  const regulatoryParts = [
    fssai ? `FSSAI Lic. No.: ${fssai}` : null,
    gstin ? `GSTIN: ${gstin}` : null,
  ].filter(Boolean);

  return (
    <footer className="border-t border-border/60 bg-muted/20 pt-8 sm:pt-10 pb-36 md:pb-12 px-4 sm:px-6 lg:px-8 block mt-auto">
      <div className="max-w-7xl mx-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-6 sm:gap-8 text-xs">
        {/* Brand */}
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="relative size-8 rounded-lg overflow-hidden bg-white/95 dark:bg-zinc-900 border border-border/60 shadow-sm flex items-center justify-center">
              <Image
                src="/logo.png"
                alt="Oven Xpress Logo"
                fill
                sizes="32px"
                className="object-contain p-0.5"
              />
            </div>
            <span className="font-extrabold text-base tracking-tight">Oven Xpress</span>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Artisanal pizzas, stuffed garlic breads, crispy burgers, and campus combos fresh from Food Square, LPU Phagwara.
          </p>
          <div className="space-y-1 text-[11px] text-muted-foreground">
            <div className="flex items-start gap-1.5">
              <MapPin className="size-3.5 text-primary shrink-0 mt-0.5" />
              <span>{displayAddress}</span>
            </div>
            {displayPhone ? (
              <div className="flex items-center gap-1.5">
                <Phone className="size-3.5 text-primary shrink-0" />
                <a
                  href={toTelHref(displayPhone)}
                  className="font-semibold text-foreground hover:text-primary hover:underline"
                >
                  {formatIndianPhone(displayPhone)}
                </a>
              </div>
            ) : null}
            {displayEmail ? (
              <div className="flex items-center gap-1.5">
                <Mail className="size-3.5 text-primary shrink-0" />
                <a
                  href={`mailto:${displayEmail}`}
                  className="hover:text-primary hover:underline break-all"
                >
                  {displayEmail}
                </a>
              </div>
            ) : null}
          </div>
          <p className="text-muted-foreground/80 flex items-center gap-1.5 text-[11px]">
            <span>Made with</span>
            <Heart className="size-3.5 text-rose-500 fill-rose-500 shrink-0" aria-hidden="true" />
            <span className="sr-only">love</span>
            <span>for campus food lovers.</span>
          </p>
        </div>

        {/* Menu Deep Links */}
        <div className="space-y-2.5">
          <h4 className="font-bold text-sm tracking-wide text-foreground">Menu &amp; Order</h4>
          <ul className="space-y-2 text-muted-foreground">
            <li>
              <Link href={`/b/${activeSlug}/menu?category=pizzas`} className="hover:text-primary transition-colors">
                Artisanal Pizzas
              </Link>
            </li>
            <li>
              <Link href={`/b/${activeSlug}/menu?category=breads`} className="hover:text-primary transition-colors">
                Garlic Breads &amp; Sourdough
              </Link>
            </li>
            <li>
              <Link href={`/b/${activeSlug}/menu?category=burgers`} className="hover:text-primary transition-colors">
                Gourmet Burgers
              </Link>
            </li>
            <li>
              <Link href={`/b/${activeSlug}/menu?category=combos-deals`} className="hover:text-primary transition-colors">
                Student Combos &amp; Deals
              </Link>
            </li>
            <li>
              <Link href="/cart" className="hover:text-primary transition-colors">
                View Cart
              </Link>
            </li>
          </ul>
        </div>

        {/* Branches & Company */}
        <div className="space-y-2.5">
          <h4 className="font-bold text-sm tracking-wide text-foreground">Our Kitchens</h4>
          <ul className="space-y-2 text-muted-foreground">
            {branches.slice(0, 3).map((b) => (
              <li key={b.id}>
                <Link
                  href={`/b/${b.slug}/menu`}
                  className="hover:text-primary transition-colors flex items-center gap-1"
                >
                  <MapPin className="size-3 text-muted-foreground/60 shrink-0" />
                  <span>{b.name}</span>
                </Link>
              </li>
            ))}
            <li className="pt-1">
              <Link href="/about" className="hover:text-primary transition-colors">
                About Oven Xpress
              </Link>
            </li>
            <li>
              <Link href="/contact" className="hover:text-primary transition-colors">
                Contact &amp; Directions
              </Link>
            </li>
          </ul>
        </div>

        {/* Account & Policies */}
        <div className="space-y-2.5">
          <h4 className="font-bold text-sm tracking-wide text-foreground">Customer Care</h4>
          <ul className="space-y-2 text-muted-foreground">
            <li>
              <Link href="/account" className="hover:text-primary transition-colors">
                My Account
              </Link>
            </li>
            <li>
              <Link href="/account/orders" className="hover:text-primary transition-colors">
                Past Orders
              </Link>
            </li>
            <li>
              <Link href="/faq" className="hover:text-primary transition-colors">
                FAQ &amp; Help
              </Link>
            </li>
            <li>
              <Link
                href="/report-bug"
                className="hover:text-primary transition-colors flex items-center gap-1.5 text-primary/90 font-medium"
              >
                <span>Report a Bug</span>
              </Link>
            </li>
            <li>
              <Link href="/staff/login" className="hover:text-primary transition-colors">
                Staff Portal
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="max-w-7xl mx-auto border-t border-border/40 mt-8 pt-6 flex flex-col lg:flex-row items-center justify-between gap-4 text-[11px] text-muted-foreground">
        <div className="flex flex-col sm:flex-row items-center gap-2 text-center sm:text-left">
          <span>
            &copy; {new Date().getFullYear()} {legalName ? `${legalName} • ` : ''}
            {brandName}.
          </span>
          {regulatoryParts.length > 0 ? (
            <span className="inline-flex items-center gap-1 font-medium text-foreground/80">
              <ShieldCheck className="size-3.5 text-emerald-600" />
              {regulatoryParts.join(' • ')}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link href="/privacy" className="hover:text-foreground transition-colors">
            Privacy Policy
          </Link>
          <span aria-hidden="true">•</span>
          <Link href="/account/privacy" className="hover:text-foreground transition-colors">
            Your Privacy &amp; Data
          </Link>
          <span aria-hidden="true">•</span>
          <Link href="/terms" className="hover:text-foreground transition-colors">
            Terms of Service
          </Link>
          <span aria-hidden="true">•</span>
          <Link href="/refund-policy" className="hover:text-foreground transition-colors">
            Refund Policy
          </Link>
          <span aria-hidden="true">•</span>
          <Link href="/food-safety" className="hover:text-foreground transition-colors">
            Food Safety &amp; FSSAI
          </Link>
        </div>
      </div>
    </footer>
  );
}
