import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { Geist_Mono } from 'next/font/google';

import { ThemeProvider } from '@/providers/theme-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import './globals.css';

const inter = Inter({
  variable: '--font-sans',
  subsets: ['latin'],
  display: 'swap',
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

const APP_SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://ovenxpress.in');

export const metadata: Metadata = {
  metadataBase: new URL(APP_SITE_URL),
  title: {
    default: 'Oven Xpress',
    template: '%s | Oven Xpress',
  },
  description:
    'Freshly baked artisanal pizzas, stuffed garlic breads, crispy burgers, and student value combos at Food Square, LPU Phagwara.',
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    siteName: 'Oven Xpress',
    title: 'Oven Xpress — Food Square, LPU Campus Kitchen',
    description:
      'Student-friendly artisanal pizzas from ₹149, crispy veg & chicken burgers, and fast ~15-min Xpress pickup or hostel delivery at LPU Phagwara.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Oven Xpress — Food Square, LPU Campus Kitchen',
    description:
      'Fresh between classes at LPU Food Square. Pizzas, garlic breads, burgers, and student combos from ₹89.',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon.png', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: [
      { url: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <TooltipProvider delay={300}>
            {children}
          </TooltipProvider>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
