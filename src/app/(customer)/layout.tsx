import React, { Suspense } from 'react';
import { getPublicBranches } from '@/lib/customer/branch-service';
import { getPublicBusinessInfo } from '@/lib/settings/business-info';
import { CartProvider } from '@/context/cart-context';
import { WishlistProvider } from '@/context/wishlist-context';
import { CustomerHeader } from '@/components/customer/customer-header';
import { CustomerFooter } from '@/components/customer/customer-footer';
import { FloatingCartBar } from '@/components/customer/floating-cart-bar';
import { MobileBottomNav } from '@/components/customer/mobile-bottom-nav';
import { UtmAttributionTracker } from '@/components/customer/utm-attribution-tracker';
import { CookieConsentBanner } from '@/components/customer/cookie-consent-banner';
import { CampusPwaShell } from '@/components/customer/campus-pwa-shell';

export default async function CustomerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [branches, businessInfo] = await Promise.all([
    getPublicBranches(),
    getPublicBusinessInfo(),
  ]);

  return (
    <CartProvider>
      <WishlistProvider>
        <Suspense fallback={null}>
          <UtmAttributionTracker />
        </Suspense>
        <div className="min-h-screen flex flex-col bg-background text-foreground antialiased selection:bg-primary/20 selection:text-primary">
          {/* Sticky Storefront Header */}
          <CustomerHeader branches={branches} />

          {/* Main Content Area */}
          <main className="flex-1 pb-10 md:pb-8">{children}</main>

          {/* Storefront Footer */}
          <CustomerFooter branches={branches} businessInfo={businessInfo} />

          {/* Floating Cart bar for Mobile */}
          <FloatingCartBar />

          {/* Mobile Sticky Bottom Navigation */}
          <MobileBottomNav />

          {/* DPDP Privacy & Analytics Consent Banner */}
          <CookieConsentBanner />

          {/* Installable Campus PWA Shell & Offline Banner */}
          <CampusPwaShell />
        </div>
      </WishlistProvider>
    </CartProvider>
  );
}
