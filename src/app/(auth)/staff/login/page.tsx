import { Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import type { Metadata } from 'next';
import { ShieldCheck } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ThemeToggle } from '@/components/theme-toggle';
import { LoginForm } from '@/components/auth/login-form';

export const metadata: Metadata = {
  title: 'Staff Portal Sign In',
  description: 'Staff, Manager, and Owner authentication terminal for Oven Xpress operations.',
};

export default function StaffLoginPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-8 sm:px-6 lg:px-8">
      <div className="absolute top-4 inset-x-4 flex justify-between items-center max-w-4xl mx-auto">
        <Link
          href="/"
          className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition-colors"
        >
          &larr; Storefront Home
        </Link>
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md space-y-6 pt-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <Link href="/" className="group flex items-center gap-2">
            <div className="relative flex size-12 items-center justify-center rounded-xl overflow-hidden bg-white/95 dark:bg-card border border-border p-1">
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
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-primary/12 text-primary border border-primary/25">
            <ShieldCheck className="size-3.5" />
            <span>Team Operations Portal</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Oven Xpress Staff</h1>
        </div>

        <Card className="border-border bg-card shadow-sm">
          <CardHeader className="space-y-1 pb-3 text-center">
            <CardTitle className="text-lg font-semibold">Team Sign In</CardTitle>
            <CardDescription className="text-xs">
              Authorized staff, manager &amp; owner access
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense
              fallback={
                <div className="h-48 flex items-center justify-center text-xs text-muted-foreground">
                  Loading portal login...
                </div>
              }
            >
              <LoginForm portal="staff" />
            </Suspense>
          </CardContent>
        </Card>

        <div className="text-center">
          <p className="text-xs text-muted-foreground">
            Ordering food as a customer?{' '}
            <Link href="/login" className="font-semibold text-primary hover:underline">
              Customer Sign In &rarr;
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
