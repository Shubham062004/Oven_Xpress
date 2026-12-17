'use client';

import { useState, useTransition } from 'react';
import Image from 'next/image';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  beginMfaEnrollmentAction,
  confirmMfaEnrollmentAction,
  disableOwnMfaAction,
} from '@/lib/auth/mfa-actions';
import { toast } from 'sonner';

export function MfaSecurityCard({
  totpEnabled: initialEnabled,
  totpEnrolledAt,
  backupCodesRemaining,
  mfaRequiredNotice,
  userRole,
}: {
  totpEnabled: boolean;
  totpEnrolledAt: Date | string | null;
  backupCodesRemaining: number;
  mfaRequiredNotice: boolean;
  userRole: string;
}) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [remainingCodes, setRemainingCodes] = useState(backupCodesRemaining);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [freshBackupCodes, setFreshBackupCodes] = useState<string[] | null>(null);

  const [disableMode, setDisableMode] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');

  const [isPending, startTransition] = useTransition();

  const isMandatoryRole =
    userRole.toUpperCase() === 'OWNER' || userRole.toUpperCase() === 'MANAGER';

  function handleBeginSetup() {
    startTransition(async () => {
      const res = await beginMfaEnrollmentAction();
      if (!res.success || !res.qrDataUrl || !res.manualSecret) {
        toast.error(res.error || 'Could not start 2FA setup.');
        return;
      }
      setQrDataUrl(res.qrDataUrl);
      setManualSecret(res.manualSecret);
      setFreshBackupCodes(null);
      setVerifyCode('');
    });
  }

  function handleConfirmSetup(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await confirmMfaEnrollmentAction(verifyCode);
      if (!res.success || !res.backupCodes) {
        toast.error(res.error || 'Invalid verification code.');
        return;
      }
      setEnabled(true);
      setRemainingCodes(res.backupCodes.length);
      setFreshBackupCodes(res.backupCodes);
      setQrDataUrl(null);
      setManualSecret(null);
      setVerifyCode('');
      toast.success('Two-Factor Authentication enabled! Save your 10 backup codes now.');
    });
  }

  function handleDisable(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await disableOwnMfaAction({
        currentPassword: disablePassword,
        code: disableCode,
      });
      if (!res.success) {
        toast.error(res.error || 'Could not disable 2FA.');
        return;
      }
      setEnabled(false);
      setRemainingCodes(0);
      setDisableMode(false);
      setDisablePassword('');
      setDisableCode('');
      toast.success('Two-Factor Authentication has been disabled.');
    });
  }

  return (
    <section className="rounded-xl border border-border/75 bg-card/60">
      <div className="px-5 py-3 border-b border-border/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="size-4 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">
            Two-Factor Authentication (TOTP 2FA)
          </h2>
        </div>
        <Badge variant={enabled ? 'default' : 'secondary'} className="gap-1">
          {enabled ? <ShieldCheck className="size-3" /> : <ShieldOff className="size-3" />}
          <span>{enabled ? 'Enabled' : 'Not Enrolled'}</span>
        </Badge>
      </div>

      <div className="p-5 space-y-4 text-xs">
        {mfaRequiredNotice && !enabled && isMandatoryRole && (
          <div
            role="alert"
            className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-amber-800 dark:text-amber-200 flex items-center gap-2"
          >
            <ShieldAlert className="size-4 shrink-0" />
            <span>
              Two-Factor Authentication is mandatory for Owner &amp; Manager roles. Scan the QR code below with Google Authenticator or 1Password to continue.
            </span>
          </div>
        )}

        {freshBackupCodes && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="size-4" />
                Save Your 10 One-Time Backup Codes
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(freshBackupCodes.join('\n'));
                  toast.success('Copied all 10 backup codes');
                }}
                className="h-7 text-[11px] gap-1"
              >
                <Copy className="size-3" />
                Copy All
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Shown once only. Each code works once if you lose your authenticator phone.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {freshBackupCodes.map((code) => (
                <code
                  key={code}
                  className="px-2 py-1.5 rounded bg-background border border-border font-mono font-semibold text-center text-foreground"
                >
                  {code}
                </code>
              ))}
            </div>
          </div>
        )}

        {!enabled && !qrDataUrl && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-muted-foreground max-w-xl leading-relaxed">
              Protect your account with an RFC 6238 authenticator app (Google Authenticator, Authy, 1Password). Recommended for all staff and mandatory for Owner/Manager when enforced.
            </p>
            <Button
              type="button"
              onClick={handleBeginSetup}
              disabled={isPending}
              className="gap-2 shrink-0 cursor-pointer"
            >
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <QrCode className="size-4" />}
              <span>Set Up Authenticator 2FA</span>
            </Button>
          </div>
        )}

        {!enabled && qrDataUrl && (
          <form onSubmit={handleConfirmSetup} className="space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <div className="bg-white p-2.5 rounded-xl border border-border shrink-0">
                <Image
                  src={qrDataUrl}
                  alt="TOTP Authenticator Setup QR Code"
                  width={168}
                  height={168}
                  unoptimized
                  className="size-42 block"
                />
              </div>
              <div className="space-y-2 max-w-md">
                <p className="font-semibold text-foreground">
                  Step 1: Scan QR or enter setup key
                </p>
                {manualSecret && (
                  <div className="flex items-center gap-2">
                    <code className="px-2.5 py-1 rounded bg-muted font-mono text-[11px] break-all">
                      {manualSecret}
                    </code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(manualSecret);
                        toast.success('Setup key copied');
                      }}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                  </div>
                )}
                <p className="text-muted-foreground">
                  Step 2: Enter the 6-digit code shown in your app to verify and generate 10 backup codes.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="totp-confirm-code" className="text-xs">
                  6-Digit Code
                </Label>
                <Input
                  id="totp-confirm-code"
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="123456"
                  maxLength={8}
                  required
                  className="h-9 w-40 font-mono tracking-widest"
                />
              </div>
              <Button type="submit" size="sm" disabled={isPending} className="cursor-pointer">
                {isPending ? 'Verifying...' : 'Activate 2FA'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQrDataUrl(null);
                  setManualSecret(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}

        {enabled && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-muted-foreground space-y-0.5">
                <p className="text-foreground font-medium">
                  Authenticator 2FA is active
                  {totpEnrolledAt
                    ? ` (enrolled ${new Date(totpEnrolledAt).toLocaleDateString('en-IN')})`
                    : ''}
                  .
                </p>
                <p>{remainingCodes} unused one-time backup code(s) remaining.</p>
              </div>

              {!disableMode && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDisableMode(true)}
                  className="text-destructive border-destructive/30 hover:bg-destructive/10 cursor-pointer"
                >
                  Disable 2FA
                </Button>
              )}
            </div>

            {disableMode && (
              <form
                onSubmit={handleDisable}
                className="rounded-xl border border-border bg-muted/30 p-4 space-y-3 max-w-md"
              >
                <p className="font-semibold text-foreground">
                  Confirm password &amp; current 2FA code to turn off 2FA
                </p>
                <Input
                  type="password"
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Current password"
                  required
                  className="h-9"
                />
                <Input
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value)}
                  placeholder="6-digit code or backup code"
                  required
                  className="h-9 font-mono"
                />
                <div className="flex gap-2">
                  <Button type="submit" variant="destructive" size="sm" disabled={isPending}>
                    {isPending ? 'Disabling...' : 'Confirm Disable'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDisableMode(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
