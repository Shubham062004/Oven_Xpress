'use client';

import { useActionState, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';

import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from 'cn';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { loginAction, type LoginFormState } from '@/lib/auth/actions';
import { verifyLoginMfaAction } from '@/lib/auth/mfa-actions';
import { PhoneOtpForm } from '@/components/auth/phone-otp-form';

const INITIAL_STATE: LoginFormState = {
  success: false,
};

interface LoginFormProps {
  portal?: 'customer' | 'staff';
  otpLoginEnabled?: boolean;
}

export function LoginForm({ portal = 'customer', otpLoginEnabled = false }: LoginFormProps) {
  const searchParams = useSearchParams();
  const rawCallback = searchParams.get('callbackUrl') || searchParams.get('returnTo');
  const callbackUrl = rawCallback || '';
  const googleCallbackUrl = rawCallback || '/account';
  const resetSuccess = searchParams.get('reset') === 'success';
  const isSessionExpired =
    searchParams.get('reason') === 'session-expired' || searchParams.get('reason') === 'expired';
  const isAccountInactive = searchParams.get('error') === 'account-inactive';
  const isGoogleNotConfigured = searchParams.get('error') === 'google-not-configured';
  const isGoogleAuthFailed = [
    'google-auth-failed',
    'google-token-failed',
    'invalid-state',
    'google-profile-failed',
    'google-missing-email',
  ].includes(searchParams.get('error') || '');

  const [state, formAction, isPending] = useActionState(loginAction, INITIAL_STATE);
  const [mfaState, mfaFormAction, isMfaPending] = useActionState(
    verifyLoginMfaAction,
    INITIAL_STATE
  );
  const [mfaCancelled, setMfaCancelled] = useState(false);
  const [authMethod, setAuthMethod] = useState<'password' | 'otp'>('password');
  const [showPassword, setShowPassword] = useState(false);
  const [emailValue, setEmailValue] = useState('');
  const [passwordValue, setPasswordValue] = useState('');
  const [lockCountdownSec, setLockCountdownSec] = useState<number>(0);
  const canUsePhoneOtp = portal === 'customer' && otpLoginEnabled;
  const showMfaStep = Boolean((state?.mfaRequired || mfaState?.mfaRequired) && !mfaCancelled);
  const activeLockCountdownSec = state?.lockedUntilIso ? lockCountdownSec : 0;

  useEffect(() => {
    if (!state?.lockedUntilIso) return;
    const targetMs = new Date(state.lockedUntilIso).getTime();
    const updateRemaining = () => {
      const rem = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
      setLockCountdownSec(rem);
    };
    const initTimer = setTimeout(updateRemaining, 0);
    const interval = setInterval(updateRemaining, 1000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, [state?.lockedUntilIso]);

  const collectClientSystemMeta = (): string => {
    if (typeof window === 'undefined') return '{}';
    try {
      const nav = window.navigator as Navigator & { deviceMemory?: number };
      const payload = {
        screenResolution: `${window.screen.width}x${window.screen.height}`,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
        language: nav.language || null,
        platform: nav.platform || null,
        hardwareConcurrency:
          typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
        deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
        touchSupport: (nav.maxTouchPoints ?? 0) > 0,
      };
      return JSON.stringify(payload);
    } catch {
      return '{}';
    }
  };

  useEffect(() => {
    const redirect = mfaState?.success
      ? mfaState.redirectTo
      : state?.success
        ? state.redirectTo
        : undefined;
    if (redirect) {
      window.location.assign(redirect);
    }
  }, [state, mfaState]);

  return (
    <div className="space-y-4">
      {isSessionExpired && (
        <Alert className="border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200">
          <Clock className="size-4 text-amber-600 dark:text-amber-400" />
          <AlertTitle>Session Expired</AlertTitle>
          <AlertDescription className="text-xs">
            Your session expired for security. Please log in again to continue.
          </AlertDescription>
        </Alert>
      )}

      {isGoogleNotConfigured && (
        <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300">
          <AlertCircle className="size-4 text-amber-600 dark:text-amber-400" />
          <AlertTitle>Google Sign-In Unavailable</AlertTitle>
          <AlertDescription className="text-xs">
            Google sign-in is currently unavailable. Please sign in using your email and password.
          </AlertDescription>
        </Alert>
      )}

      {isGoogleAuthFailed && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>Google Authentication Failed</AlertTitle>
          <AlertDescription className="text-xs">
            Unable to sign in with Google. Please try again or use your email and password.
          </AlertDescription>
        </Alert>
      )}

      {isAccountInactive && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>Account Inactive</AlertTitle>
          <AlertDescription className="text-xs">
            Your account is currently inactive. Please contact your restaurant administrator.
          </AlertDescription>
        </Alert>
      )}

      {resetSuccess && (
        <Alert className="border-emerald-500/50 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
          <AlertTitle>Password Reset Successfully</AlertTitle>
          <AlertDescription className="text-xs">
            Your password has been updated and all active sessions were terminated. Please sign in with your new password.
          </AlertDescription>
        </Alert>
      )}

      {canUsePhoneOtp && (
        <div className="grid grid-cols-2 rounded-lg border border-border bg-muted/40 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setAuthMethod('password')}
            className={cn(
              'rounded-md py-1.5 transition-colors',
              authMethod === 'password'
                ? 'bg-background text-foreground shadow-xs font-semibold'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Email &amp; Password
          </button>
          <button
            type="button"
            onClick={() => setAuthMethod('otp')}
            className={cn(
              'rounded-md py-1.5 transition-colors',
              authMethod === 'otp'
                ? 'bg-background text-foreground shadow-xs font-semibold'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Phone OTP
          </button>
        </div>
      )}

      {canUsePhoneOtp && authMethod === 'otp' ? (
        <PhoneOtpForm mode="login" callbackUrl={googleCallbackUrl} />
      ) : showMfaStep ? (
        <form action={mfaFormAction} className="space-y-4">
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <ShieldCheck className="size-4 text-primary" />
              <span>Two-Factor Authentication Required</span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {state?.mfaHint ||
                'Enter the 6-digit code from your authenticator app or an 8-character backup code.'}
            </p>
          </div>

          {mfaState?.error && (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertTitle>2FA Verification Failed</AlertTitle>
              <AlertDescription className="text-xs">{mfaState.error}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Label htmlFor="mfa-code" className="text-sm font-medium">
              Authenticator or Backup Code
            </Label>
            <Input
              id="mfa-code"
              name="code"
              type="text"
              autoComplete="one-time-code"
              required
              autoFocus
              placeholder="123456 or XXXX-XXXX"
              className="h-10 font-mono tracking-widest text-center uppercase"
            />
          </div>

          <Button
            type="submit"
            disabled={isMfaPending || Boolean(mfaState?.success && mfaState?.redirectTo)}
            className="w-full h-10 font-medium text-sm"
          >
            {isMfaPending ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                <span>Verifying 2FA...</span>
              </>
            ) : (
              <span>Verify &amp; Sign In</span>
            )}
          </Button>

          <button
            type="button"
            onClick={() => setMfaCancelled(true)}
            className="w-full text-center text-xs text-muted-foreground hover:text-foreground hover:underline cursor-pointer"
          >
            &larr; Back to Email &amp; Password
          </button>
        </form>
      ) : (
        <>
          {state?.flaggedEvent ? (
            <Alert variant="destructive" className="border-destructive bg-destructive/10">
              <ShieldAlert className="size-4" />
              <AlertTitle className="font-bold">Flagged this event.</AlertTitle>
              <AlertDescription className="text-xs space-y-2 mt-1">
                <p>{state.error}</p>
                {state.flaggedDetails && (
                  <div className="rounded-lg border border-destructive/30 bg-background/70 p-2.5 text-[11px] space-y-1 text-foreground">
                    <div>
                      <strong>Attempts:</strong> {state.flaggedDetails.attemptCount} ·{' '}
                      <strong>Time:</strong> {state.flaggedDetails.timestampIst}
                    </div>
                    <div>
                      <strong>IP:</strong> <span className="font-mono">{state.flaggedDetails.ipAddress}</span> ·{' '}
                      <strong>Location:</strong> {state.flaggedDetails.geoLocation}
                    </div>
                    <div>
                      <strong>Device:</strong> {state.flaggedDetails.deviceLabel}
                    </div>
                  </div>
                )}
              </AlertDescription>
            </Alert>
          ) : state?.error ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertTitle>
                {activeLockCountdownSec > 0 ? 'Account Login Locked' : 'Authentication Failed'}
              </AlertTitle>
              <AlertDescription className="text-xs space-y-1">
                <p>{state.error}</p>
                {activeLockCountdownSec > 0 && (
                  <p className="font-mono text-[11px] font-semibold">
                    Retry available in {Math.floor(activeLockCountdownSec / 60)}:
                    {String(activeLockCountdownSec % 60).padStart(2, '0')}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : null}

          {state?.unverified && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
              <p className="font-semibold">Email Verification Required</p>
              <p>Your email address must be confirmed before you can access the operational dashboard.</p>
              <Link
                href="/verify-email"
                className="inline-block font-medium text-primary underline hover:text-primary/80"
              >
                Go to email verification page &rarr;
              </Link>
            </div>
          )}

          <form
            action={(fd) => {
              setMfaCancelled(false);
              fd.set('clientSystemMeta', collectClientSystemMeta());
              formAction(fd);
            }}
            className="space-y-4"
          >
        <input type="hidden" name="callbackUrl" value={callbackUrl} />
        <input type="hidden" name="portal" value={portal} />
        {/* Anti-bot honeypot trap */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="sr-only"
        />

        {/* Email / Phone Field */}
        <div className="space-y-2">
          <Label htmlFor="email" className="text-sm font-medium">
            {portal === 'staff' ? 'Staff Email Address' : 'Email or Phone Number'}
          </Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              id="email"
              name="email"
              type={portal === 'staff' ? 'email' : 'text'}
              autoComplete={portal === 'staff' ? 'email' : 'username'}
              required
              value={emailValue}
              onChange={(e) => setEmailValue(e.target.value)}
              placeholder={portal === 'staff' ? 'staff@ovenxpress.in' : 'Email or Phone Number'}
              className="pl-9 h-10"
              aria-describedby={state?.fieldErrors?.email ? 'email-error' : undefined}
            />
          </div>
          {state?.fieldErrors?.email && (
            <p id="email-error" className="text-xs text-destructive mt-1">
              {state.fieldErrors.email[0]}
            </p>
          )}
        </div>

        {/* Password Field */}
        <div className="space-y-2">
          <Label htmlFor="password" className="text-sm font-medium">
            Password
          </Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={passwordValue}
              onChange={(e) => setPasswordValue(e.target.value)}
              placeholder="••••••••"
              className="pl-9 pr-10 h-10"
              aria-describedby={state?.fieldErrors?.password ? 'password-error' : undefined}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </button>
          </div>
          {state?.fieldErrors?.password && (
            <p id="password-error" className="text-xs text-destructive mt-1">
              {state.fieldErrors.password[0]}
            </p>
          )}
          <div className="flex justify-end">
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-primary hover:underline"
            >
              Forgot password?
            </Link>
          </div>
        </div>

        {/* Submit Button */}
        <Button
          type="submit"
          disabled={isPending || Boolean(state?.success && state?.redirectTo)}
          className="w-full h-10 font-medium text-sm transition-all"
        >
          {isPending || (state?.success && state?.redirectTo) ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              <span>
                {state?.success && state?.redirectTo
                  ? 'Opening your workspace...'
                  : 'Verifying credentials...'}
              </span>
            </>
          ) : (
            <span>Sign In</span>
          )}
        </Button>
          </form>
        </>
      )}

      {/* Customer-only Google OAuth */}
      {portal === 'customer' && (
        <div className="space-y-3">
          <div className="relative flex items-center justify-center">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border/70" />
            </div>
            <span className="relative bg-card px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Or
            </span>
          </div>

          <a
            href={`/api/auth/google?callbackUrl=${encodeURIComponent(googleCallbackUrl)}`}
            className={cn(
              buttonVariants({ variant: 'outline' }),
              'w-full h-10 font-medium text-sm flex items-center justify-center gap-2.5 border-border/80 hover:bg-muted/50 hover:border-border transition-all shadow-sm'
            )}
          >
            <GoogleIcon className="size-4" />
            <span>Continue with Google</span>
          </a>
        </div>
      )}
    </div>
  );
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="18" height="18" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
        fill="#EA4335"
      />
    </svg>
  );
}
