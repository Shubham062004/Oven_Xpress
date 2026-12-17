import 'server-only';
import { cookies } from 'next/headers';
import QRCode from 'qrcode';
import { prisma } from '@/lib/db/prisma';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { verifyPassword } from '@/lib/auth/password';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { maskEmail } from '@/lib/security/pii-mask';
import { getSetting } from '@/lib/settings/settings-service';
import { ensureSessionHistorySchema } from '@/lib/auth/session-schema';
import {
  buildTotpOtpAuthUri,
  consumeBackupRecoveryCode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupRecoveryCodes,
  generateTotpBase32Secret,
  verifyTotpTokenCode,
} from './mfa-core';
import {
  MFA_CHALLENGE_COOKIE_NAME,
  signMfaChallengeToken,
  verifyMfaChallengeToken,
} from './mfa-challenge';

export async function beginTotpSetupForUser(userId: string): Promise<{
  success: boolean;
  qrDataUrl?: string;
  manualSecret?: string;
  error?: string;
}> {
  await ensureSessionHistorySchema();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, isActive: true, totpEnabled: true },
  });

  if (!user || !user.isActive) {
    return { success: false, error: 'Account unavailable.' };
  }

  const secret = generateTotpBase32Secret();
  const encryptedPending = encryptTotpSecret(secret);
  const otpauthUri = buildTotpOtpAuthUri({
    email: user.email,
    secret,
    issuer: 'Oven Xpress',
  });
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 1,
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { totpPendingSecretEnc: encryptedPending },
  });

  return {
    success: true,
    qrDataUrl,
    manualSecret: secret,
  };
}

export async function confirmTotpEnrollmentForUser(params: {
  userId: string;
  code: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{
  success: boolean;
  backupCodes?: string[];
  error?: string;
}> {
  await ensureSessionHistorySchema();

  const rl = await checkRateLimit(`mfa-enroll:${params.userId}`, {
    windowMs: 15 * 60 * 1000,
    maxRequests: 10,
  });
  if (!rl.allowed) {
    return {
      success: false,
      error: `Too many attempts. Please wait ${rl.retryAfterSeconds}s and try again.`,
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: {
      id: true,
      email: true,
      totpPendingSecretEnc: true,
    },
  });

  if (!user?.totpPendingSecretEnc) {
    return {
      success: false,
      error: 'No pending 2FA setup found. Click Generate QR Code to start.',
    };
  }

  const secret = decryptTotpSecret(user.totpPendingSecretEnc);
  if (!verifyTotpTokenCode(secret, params.code)) {
    await createAuditLog({
      actorUserId: user.id,
      action: 'MFA_ENROLL_FAILED',
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: user.id,
      description: `Failed TOTP verification while enrolling 2FA for ${maskEmail(user.email)}`,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
    }).catch(() => {});

    return {
      success: false,
      error: 'Invalid 6-digit authenticator code. Check device clock and try again.',
    };
  }

  const { plaintextCodes, hashedCodes } = generateBackupRecoveryCodes(10);
  await prisma.user.update({
    where: { id: user.id },
    data: {
      totpEnabled: true,
      totpSecretEnc: user.totpPendingSecretEnc,
      totpPendingSecretEnc: null,
      totpBackupHashes: hashedCodes,
      totpEnrolledAt: new Date(),
    },
  });

  await createAuditLog({
    actorUserId: user.id,
    action: 'MFA_ENROLLED',
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: user.id,
    description: `User (${maskEmail(user.email)}) enabled TOTP Two-Factor Authentication with 10 backup codes.`,
    ipAddress: params.ipAddress ?? null,
    userAgent: params.userAgent ?? null,
  });

  return {
    success: true,
    backupCodes: plaintextCodes,
  };
}

export async function disableOwnTotpForUser(params: {
  userId: string;
  currentPassword: string;
  code: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  await ensureSessionHistorySchema();

  const rl = await checkRateLimit(`mfa-disable:${params.userId}`, {
    windowMs: 15 * 60 * 1000,
    maxRequests: 6,
  });
  if (!rl.allowed) {
    return {
      success: false,
      error: `Too many verification attempts. Try again in ${rl.retryAfterSeconds}s.`,
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    include: { role: { select: { name: true } } },
  });

  if (!user || !user.totpEnabled || !user.totpSecretEnc) {
    return { success: false, error: 'Two-factor authentication is not enabled.' };
  }

  const mfaRequiredForStaff = await getSetting<boolean>('MFA_REQUIRED_FOR_STAFF');
  const roleUpper = user.role.name.toUpperCase();
  if (mfaRequiredForStaff && (roleUpper === 'OWNER' || roleUpper === 'MANAGER')) {
    return {
      success: false,
      error:
        'Mandatory 2FA is active for Owner and Manager roles. Contact Owner or disable MFA_REQUIRED_FOR_STAFF in Settings.',
    };
  }

  const pwOk = await verifyPassword(params.currentPassword, user.passwordHash);
  if (!pwOk) {
    return { success: false, error: 'Current password is incorrect.' };
  }

  const secret = decryptTotpSecret(user.totpSecretEnc);
  const totpOk = verifyTotpTokenCode(secret, params.code);
  let backupOk = false;
  if (!totpOk) {
    const hashes = Array.isArray(user.totpBackupHashes)
      ? (user.totpBackupHashes as string[])
      : [];
    backupOk = consumeBackupRecoveryCode({
      inputCode: params.code,
      storedHashes: hashes,
    }).matched;
  }

  if (!totpOk && !backupOk) {
    await createAuditLog({
      actorUserId: user.id,
      action: 'MFA_DISABLE_FAILED',
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: user.id,
      description: `Failed 2FA code check during disable attempt for ${maskEmail(user.email)}`,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
    }).catch(() => {});
    return { success: false, error: 'Invalid 6-digit authenticator or backup code.' };
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      totpEnabled: false,
      totpSecretEnc: null,
      totpPendingSecretEnc: null,
      totpBackupHashes: [],
      totpEnrolledAt: null,
    },
  });

  await createAuditLog({
    actorUserId: user.id,
    action: 'MFA_DISABLED',
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: user.id,
    description: `User (${maskEmail(user.email)}) disabled Two-Factor Authentication.`,
    ipAddress: params.ipAddress ?? null,
    userAgent: params.userAgent ?? null,
  });

  return { success: true };
}

export async function issueLoginMfaChallengeCookie(params: {
  userId: string;
  portal: 'customer' | 'staff';
  callbackUrl: string;
}): Promise<void> {
  const token = signMfaChallengeToken(params);
  const cookieStore = await cookies();
  cookieStore.set(MFA_CHALLENGE_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 5 * 60,
  });
}

export async function validateAndConsumeLoginMfaCode(params: {
  code: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{
  success: boolean;
  userId?: string;
  email?: string;
  name?: string;
  roleName?: string;
  roleId?: string;
  mustChangePassword?: boolean;
  portal?: 'customer' | 'staff';
  callbackUrl?: string;
  usedBackupCode?: boolean;
  error?: string;
}> {
  await ensureSessionHistorySchema();

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(MFA_CHALLENGE_COOKIE_NAME)?.value;
  const challenge = verifyMfaChallengeToken(rawToken);
  if (!challenge) {
    return {
      success: false,
      error: '2FA verification window expired. Please sign in with your password again.',
    };
  }

  const rlKey = `mfa-login:${challenge.userId}:${params.ipAddress || 'unknown'}`;
  const rl = await checkRateLimit(rlKey, {
    windowMs: 15 * 60 * 1000,
    maxRequests: 6,
  });
  if (!rl.allowed) {
    return {
      success: false,
      error: `Too many failed 2FA attempts. Wait ${Math.ceil(rl.retryAfterSeconds / 60)} minute(s).`,
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: challenge.userId },
    include: { role: { select: { id: true, name: true } } },
  });

  if (!user || !user.isActive || !user.totpEnabled || !user.totpSecretEnc) {
    return {
      success: false,
      error: 'Unable to complete 2FA verification for this account.',
    };
  }

  const secret = decryptTotpSecret(user.totpSecretEnc);
  const totpValid = verifyTotpTokenCode(secret, params.code);

  let usedBackupCode = false;
  if (!totpValid) {
    const hashes = Array.isArray(user.totpBackupHashes)
      ? (user.totpBackupHashes as string[])
      : [];
    const backupCheck = consumeBackupRecoveryCode({
      inputCode: params.code,
      storedHashes: hashes,
    });
    if (!backupCheck.matched) {
      await createAuditLog({
        actorUserId: user.id,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        entityType: AUDIT_ENTITY_TYPES.SESSION,
        entityId: user.id,
        description: `Failed 2FA verification during login for ${maskEmail(user.email)}`,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ?? null,
        metadata: { reason: 'INVALID_MFA_CODE' },
      }).catch(() => {});

      return {
        success: false,
        error: 'Invalid 6-digit authenticator code or backup code.',
      };
    }

    usedBackupCode = true;
    await prisma.user.update({
      where: { id: user.id },
      data: { totpBackupHashes: backupCheck.remainingHashes },
    });
  }

  cookieStore.delete(MFA_CHALLENGE_COOKIE_NAME);

  return {
    success: true,
    userId: user.id,
    email: user.email,
    name: user.name,
    roleName: user.role.name,
    roleId: user.role.id,
    mustChangePassword: user.mustChangePassword,
    portal: challenge.portal,
    callbackUrl: challenge.callbackUrl,
    usedBackupCode,
  };
}

export async function resetUserMfaByOwnerService(params: {
  ownerUserId: string;
  targetUserId: string;
}): Promise<{ success: boolean; error?: string }> {
  await ensureSessionHistorySchema();

  const target = await prisma.user.findUnique({
    where: { id: params.targetUserId },
    include: { role: { select: { name: true } } },
  });

  if (!target) {
    return { success: false, error: 'Target user not found.' };
  }

  if (target.id === params.ownerUserId) {
    return {
      success: false,
      error: 'Use Profile Security tab to manage your own 2FA.',
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: {
        totpEnabled: false,
        totpSecretEnc: null,
        totpPendingSecretEnc: null,
        totpBackupHashes: [],
        totpEnrolledAt: null,
      },
    });
    await tx.session.updateMany({
      where: { userId: target.id, revokedAt: null },
      data: { revokedAt: new Date(), endReason: 'MFA_RESET_BY_OWNER' },
    });
  });

  await createAuditLog({
    actorUserId: params.ownerUserId,
    action: 'MFA_RESET_BY_OWNER',
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: target.id,
    description: `Owner reset TOTP 2FA for ${target.role.name} user ${maskEmail(target.email)}.`,
    metadata: {
      targetRole: target.role.name,
      targetEmailMasked: maskEmail(target.email),
    },
  });

  return { success: true };
}
