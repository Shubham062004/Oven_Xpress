import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Shopping Cart',
  description: 'Review selected items, apply campus coupon codes, switch Pickup or Delivery mode, and view your full bill breakdown.',
};

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
