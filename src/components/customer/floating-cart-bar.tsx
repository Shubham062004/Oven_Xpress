'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShoppingBag, ArrowRight } from 'lucide-react';
import { useCart } from '@/context/cart-context';
import { formatCurrency } from '@/lib/utils/currency';

export function FloatingCartBar() {
  const { itemCount, subtotal, branch } = useCart();
  const pathname = usePathname();

  if (
    pathname === '/cart' ||
    pathname === '/checkout' ||
    pathname.startsWith('/track/') ||
    pathname.startsWith('/account') ||
    pathname.startsWith('/profile') ||
    pathname.startsWith('/report-bug') ||
    itemCount === 0
  ) {
    return null;
  }

  return (
    <div
      className="fixed bottom-[68px] md:bottom-6 inset-x-0 z-40 px-3 sm:px-4 pointer-events-none"
      role="region"
      aria-label="Shopping cart quick bar"
    >
      <div className="max-w-md mx-auto pointer-events-auto">
        <Link
          href="/cart"
          className="group flex items-center justify-between px-4 py-3 sm:p-4 rounded-2xl bg-linear-to-r from-[#E15227] via-[#EA632B] to-[#F17E34] text-white shadow-xl shadow-[#E15227]/35 hover:shadow-2xl hover:shadow-[#E15227]/45 border border-white/20 transform hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-9 rounded-xl bg-white/20 backdrop-blur-xs border border-white/25 flex items-center justify-center font-bold text-sm shadow-xs shrink-0">
              <ShoppingBag className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black tracking-tight truncate">
                {itemCount} {itemCount === 1 ? 'item' : 'items'} • {formatCurrency(subtotal)}
              </div>
              {branch && (
                <div className="text-[10px] opacity-85 truncate">
                  {branch.name}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 font-extrabold text-xs sm:text-sm pl-3 shrink-0">
            <span>View Cart</span>
            <ArrowRight className="size-4 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
          </div>
        </Link>
      </div>
    </div>
  );
}
