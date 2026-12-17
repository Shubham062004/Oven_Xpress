'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { sanitizePhoneInput } from '@/lib/utils/phone';
import { requestCustomerOtpAction, verifyCustomerOtpAction } from '@/lib/auth/otp-actions';
import { trackFunnelEvent } from '@/lib/analytics/events';

interface PhoneOtpFormProps {
  mode?: 'login' | 'register';
  callbackUrl?: string;
}

export function PhoneOtpForm({ mode = 'login', callbackUrl = '/account' }: PhoneOtpFormProps) {
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [cooldown, setCooldown] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (step === 'otp') {
      inputRefs.current[0]?.focus();
    }
  }, [step]);

  const otpCode = digits.join('');

  async function handleSendOtp(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const cleanedPhone = sanitizePhoneInput(phone);
    if (cleanedPhone.length !== 10) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    setIsSending(true);
    try {
      const res = await requestCustomerOtpAction({
        phone: cleanedPhone,
        honeypot,
      });

      if (!res.success) {
        setError(res.error || 'Unable to send OTP. Please try again.');
        if (res.cooldownSeconds) {
          setCooldown(res.cooldownSeconds);
        }
        return;
      }

      setCooldown(res.cooldownSeconds ?? 30);
      setInfoMessage(res.message || 'Verification code sent.');
      setDigits(['', '', '', '', '', '']);
      setStep('otp');
      void trackFunnelEvent('otp_requested', { portalMode: mode });
    } catch {
      setError('Unable to send OTP right now. Please try again.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!/^\d{6}$/.test(otpCode)) {
      setError('Please enter all 6 digits of your verification code.');
      return;
    }

    setIsVerifying(true);
    try {
      const res = await verifyCustomerOtpAction({
        phone: sanitizePhoneInput(phone),
        otp: otpCode,
        name: name.trim() || undefined,
        callbackUrl,
      });

      if (!res.success) {
        setError(res.error || 'Invalid or expired OTP code.');
        return;
      }

      setIsRedirecting(true);
      void trackFunnelEvent('otp_verified', { portalMode: mode });
      window.location.assign(res.redirectTo || '/account');
    } catch {
      setError('Unable to verify OTP right now. Please try again.');
    } finally {
      setIsVerifying(false);
    }
  }

  function handleDigitChange(index: number, rawValue: string) {
    const cleaned = rawValue.replace(/\D/g, '');

    // Handle SMS autofill / multi-digit paste
    if (cleaned.length > 1) {
      const pasted = cleaned.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      pasted.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setDigits(next);
      const focusIdx = Math.min(pasted.length, 5);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);

    if (cleaned && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleDigitKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = '';
      setDigits(next);
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text').replace(/\D/g, '');
    if (text.length >= 2) {
      e.preventDefault();
      const next = ['', '', '', '', '', ''];
      text
        .slice(0, 6)
        .split('')
        .forEach((ch, idx) => {
          next[idx] = ch;
        });
      setDigits(next);
      inputRefs.current[Math.min(text.length, 6) - 1]?.focus();
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>OTP Verification</AlertTitle>
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}

      {infoMessage && step === 'otp' && !error && (
        <Alert className="border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
          <AlertTitle className="text-xs font-semibold">Code Dispatched</AlertTitle>
          <AlertDescription className="text-xs">{infoMessage}</AlertDescription>
        </Alert>
      )}

      {step === 'phone' ? (
        <form onSubmit={handleSendOtp} className="space-y-4">
          {/* Anti-bot honeypot */}
          <input
            type="text"
            name="website"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="sr-only"
          />

          {mode === 'register' && (
            <div className="space-y-1.5">
              <Label htmlFor="otp-name" className="text-xs font-semibold">
                Full Name (Optional for existing users)
              </Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <Input
                  id="otp-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Aarav Sharma"
                  disabled={isSending}
                  autoComplete="name"
                  className="pl-9 h-10 text-sm"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="otp-phone" className="text-xs font-semibold">
              Mobile Number (Customer Only)
            </Label>
            <div className="relative flex items-center">
              <span className="inline-flex items-center gap-1 px-3 h-10 rounded-l-md border border-r-0 border-input bg-muted/60 text-xs font-semibold text-muted-foreground select-none">
                <Phone className="size-3.5" />
                +91
              </span>
              <Input
                id="otp-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
                placeholder="10-digit mobile number"
                required
                disabled={isSending}
                autoComplete="tel-national"
                className="rounded-l-none h-10 text-sm"
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              We&apos;ll send a 6-digit SMS code valid for 5 minutes. No password required.
            </p>
          </div>

          <Button type="submit" disabled={isSending} className="w-full h-10 text-sm font-semibold">
            {isSending ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                Sending OTP...
              </>
            ) : (
              'Send 6-Digit OTP'
            )}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">
              Sent to <strong className="text-foreground">+91 {phone}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setStep('phone');
                setError(null);
              }}
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              <ArrowLeft className="size-3" />
              Change number
            </button>
          </div>

          <div className="space-y-2">
            <Label htmlFor="otp-box-0" className="text-xs font-semibold">
              Enter 6-Digit OTP
            </Label>
            <div className="grid grid-cols-6 gap-2">
              {digits.map((digit, index) => (
                <Input
                  key={index}
                  id={`otp-box-${index}`}
                  ref={(el) => {
                    inputRefs.current[index] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={index === 0 ? 6 : 1}
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  value={digit}
                  onChange={(e) => handleDigitChange(index, e.target.value)}
                  onKeyDown={(e) => handleDigitKeyDown(index, e)}
                  onPaste={handlePaste}
                  disabled={isVerifying || isRedirecting}
                  aria-label={`Digit ${index + 1} of 6`}
                  className="h-11 text-center text-base font-bold tracking-widest px-0"
                />
              ))}
            </div>
          </div>

          <Button
            type="submit"
            disabled={isVerifying || isRedirecting || otpCode.length !== 6}
            className="w-full h-10 text-sm font-semibold"
          >
            {isVerifying || isRedirecting ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                {isRedirecting ? 'Opening your account...' : 'Verifying OTP...'}
              </>
            ) : (
              <>
                <ShieldCheck className="mr-2 size-4" />
                Verify &amp; Continue
              </>
            )}
          </Button>

          <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
            <span>Didn&apos;t receive the SMS?</span>
            {cooldown > 0 ? (
              <span className="font-medium tabular-nums">Resend OTP in {cooldown}s</span>
            ) : (
              <button
                type="button"
                onClick={() => handleSendOtp()}
                disabled={isSending}
                className="font-semibold text-primary hover:underline disabled:opacity-50"
              >
                {isSending ? 'Sending...' : 'Resend OTP'}
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
