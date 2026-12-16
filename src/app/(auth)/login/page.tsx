import { Suspense } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AuthSplitShell } from '@/components/auth/auth-split-shell';
import { LoginForm } from '@/components/auth/login-form';

export const metadata = {
  title: 'Customer Sign In',
  description: 'Sign in with email, mobile number, or Google to track orders and manage saved addresses.',
};

export default function LoginPage() {
  return (
    <AuthSplitShell
      title="Welcome back"
      subtitle="Sign in to order food, reorder favorites, or track live deliveries"
    >
      <Card className="border-border/70 shadow-xl bg-card/95 backdrop-blur">
        <CardHeader className="space-y-1 pb-2">
          <CardTitle className="text-lg font-semibold">Sign In</CardTitle>
          <CardDescription className="text-xs">
            Enter your email or mobile number and password
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense
            fallback={
              <div className="h-44 flex items-center justify-center text-xs text-muted-foreground">
                Loading login form...
              </div>
            }
          >
            <LoginForm portal="customer" />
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
