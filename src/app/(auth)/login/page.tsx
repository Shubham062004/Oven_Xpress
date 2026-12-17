import { Suspense } from 'react';
import { connection } from 'next/server';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AuthSplitShell } from '@/components/auth/auth-split-shell';
import { LoginForm } from '@/components/auth/login-form';
import { getOtpLoginEnabledWithBuildStatus } from '@/lib/auth/otp-config';

export const revalidate = 300;

export const metadata = {
  title: 'Customer Sign In',
  description: 'Sign in with email, mobile number, or Google to track orders and manage saved addresses.',
};

export default async function LoginPage() {
  const { enabled: otpLoginEnabled, buildFallback } = await getOtpLoginEnabledWithBuildStatus();
  if (buildFallback && process.env.NEXT_PHASE === 'phase-production-build') {
    await connection();
  }

  return (
    <AuthSplitShell title="Welcome back" alignHeader="center">
      <Card className="border-border bg-card shadow-sm">
        <CardHeader className="space-y-1 pb-2 text-center">
          <CardTitle className="text-lg font-semibold text-center">Sign In</CardTitle>
        </CardHeader>
        <CardContent>
          <Suspense
            fallback={
              <div className="h-44 flex items-center justify-center text-xs text-muted-foreground">
                Loading login form...
              </div>
            }
          >
            <LoginForm portal="customer" otpLoginEnabled={otpLoginEnabled} />
          </Suspense>
        </CardContent>
      </Card>

      <p className="text-center text-xs text-muted-foreground">
        Hungry?{' '}
        <Link href="/register" className="font-semibold text-primary hover:underline">
          Create a free account &rarr;
        </Link>
      </p>
    </AuthSplitShell>
  );
}
