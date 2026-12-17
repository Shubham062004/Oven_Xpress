import { Suspense } from 'react';
import { connection } from 'next/server';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AuthSplitShell } from '@/components/auth/auth-split-shell';
import { RegisterForm } from '@/components/auth/register-form';
import { getOtpLoginEnabledWithBuildStatus } from '@/lib/auth/otp-config';

export const revalidate = 300;

export const metadata = {
  title: 'Create Account',
  description: 'Sign up for Oven Xpress to order artisanal pizzas, freshly baked breads, and gourmet treats.',
};

export default async function RegisterPage() {
  const { enabled: otpLoginEnabled, buildFallback } = await getOtpLoginEnabledWithBuildStatus();
  if (buildFallback && process.env.NEXT_PHASE === 'phase-production-build') {
    await connection();
  }

  return (
    <AuthSplitShell
      title="Create your account"
      subtitle="Quick 1-minute sign-up to start ordering on campus"
      badgeText="Fast Campus Sign-Up"
      pitchTitle="Order ahead, skip the queue & earn exclusive student deals."
      pitchDescription="Create your customer account to save hostel addresses, track oven-to-pickup status live, and unlock campus-only combos."
      bottomNotice={
        <>
          By registering, you agree to Oven Xpress{' '}
          <Link href="/terms" className="underline hover:text-foreground">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="underline hover:text-foreground">
            Privacy Policy
          </Link>
          .
        </>
      }
    >
      <Card className="border-border bg-card shadow-sm">
        <CardHeader className="space-y-1 pb-2">
          <CardTitle className="text-lg font-semibold">Customer Registration</CardTitle>
          <CardDescription className="text-xs">
            Fill in your contact details to get started
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense
            fallback={
              <div className="h-48 flex items-center justify-center text-xs text-muted-foreground">
                Loading registration form...
              </div>
            }
          >
            <RegisterForm otpLoginEnabled={otpLoginEnabled} />
          </Suspense>
        </CardContent>
      </Card>
    </AuthSplitShell>
  );
}
