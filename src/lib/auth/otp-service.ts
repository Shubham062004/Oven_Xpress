import 'server-only';
import crypto from 'crypto';
import { prisma } from '@/lib/db/prisma';
import { getSetting } from '@/lib/settings/settings-service';
import { getSmsProvider, type SmsProvider } from '@/lib/sms/sms-provider';
import {
  buildPhoneMatchVariants,
  normalizeIndianPhone,
  toE164IndianPhone,
} from '@/lib/utils/phone';
import { hashPassword } from '@/lib/auth/password';
import { createSession } from '@/lib/auth/session';
import { createAuditLog, getClientContext } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { maskPhone } from '@/lib/security/pii-mask';
import { sanitizeRedirectUrl } from '@/lib/security/url-validation';
import { logAuthAttempt } from '@/lib/security/security-logger';
import { ensureOtpSchema } from '@/lib/auth/otp-schema-ensure';
import {
  OTP_EXPIRY_MS,
  OTP_EXPIRY_SECONDS,
  OTP_MAX_VERIFY_ATTEMPTS,
  OTP_REQUEST_WINDOW_MS,
  OTP_RESEND_COOLDOWN_SECONDS,
  checkOtpRequestThrottle,
  evaluateOtpAttempt,
  generateNumericOtp,
  hashOtpCode,
  hashOtpIdentifier,
} from '@/lib/auth/otp-core';

function getOtpSigningSecret(): string {
  return (
    process.env.AUTH_COOKIE_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim() ||
    'dev-oven-xpress-otp-secret'
  );
}

export interface RequestOtpResult {
  success: boolean;
  error?: string;
  message?: string;
  cooldownSeconds?: number;
  expiresInSeconds?: number;
}

export interface VerifyOtpResult {
  success: boolean;
  error?: string;
  redirectTo?: string;
}

export async function requestCustomerOtpService(
  params: {
    phone: string;
    purpose?: 'LOGIN' | 'PHONE_VERIFY';
  },
  deps?: {
    smsProvider?: SmsProvider;
    bypassFeatureFlag?: boolean;
  }
): Promise<RequestOtpResult> {
  const isEnabled =
    deps?.bypassFeatureFlag || Boolean(await getSetting<boolean>('OTP_LOGIN_ENABLED'));
  if (!isEnabled) {
    return {
      success: false,
      error: 'Phone OTP sign-in is currently disabled. Please sign in with email or Google.',
    };
  }

  const tenDigit = normalizeIndianPhone(params.phone);
  const phoneE164 = toE164IndianPhone(params.phone);
  if (!tenDigit || !phoneE164) {
    return {
      success: false,
      error: 'Please enter a valid 10-digit Indian mobile number.',
    };
  }

  await ensureOtpSchema();

  const clientCtx = await getClientContext();
  const secret = getOtpSigningSecret();
  const phoneHash = hashOtpIdentifier(phoneE164, secret);
  const ipHash = hashOtpIdentifier(clientCtx.ipAddress || 'unknown', secret);
  const purpose = params.purpose ?? 'LOGIN';

  // Per-IP anti-abuse throttle (15 requests per 15 minutes)
  const ipRate = await checkRateLimit(`otp-req-ip:${ipHash}`, {
    windowMs: OTP_REQUEST_WINDOW_MS,
    maxRequests: 15,
  });
  if (!ipRate.allowed) {
    return {
      success: false,
      error: 'Too many OTP attempts from your network. Please try again later.',
    };
  }

  const now = new Date();
  const windowStart = new Date(now.getTime() - OTP_REQUEST_WINDOW_MS);

  const recentTokens = await prisma.otpToken.findMany({
    where: {
      phoneHash,
      purpose,
      createdAt: { gte: windowStart },
    },
    orderBy: { createdAt: 'desc' },
    take: 5,
    select: { id: true, createdAt: true },
  });

  const throttle = checkOtpRequestThrottle({
    recentCountInWindow: recentTokens.length,
    latestCreatedAt: recentTokens[0]?.createdAt ?? null,
    now,
  });

  if (!throttle.allowed) {
    return {
      success: false,
      error: throttle.error,
      cooldownSeconds: throttle.retryAfterSeconds,
    };
  }

  // Enforce strict customer-only scope (Staff, Manager, Owner stay email+password only)
  const phoneVariants = buildPhoneMatchVariants(phoneE164);
  const existingUser = await prisma.user.findFirst({
    where: { phone: { in: phoneVariants } },
    select: {
      id: true,
      isActive: true,
      role: { select: { name: true } },
    },
  });

  const genericMessage =
    'If this mobile number is eligible for customer OTP sign-in, a 6-digit code has been sent.';

  if (existingUser && (existingUser.role.name.toUpperCase() !== 'CUSTOMER' || !existingUser.isActive)) {
    await createAuditLog({
      actorUserId: existingUser.id,
      action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      description: `Blocked OTP generation for ineligible account (${maskPhone(phoneE164)})`,
      metadata: {
        method: 'PHONE_OTP',
        maskedPhone: maskPhone(phoneE164),
        reason: !existingUser.isActive ? 'ACCOUNT_INACTIVE' : 'NON_CUSTOMER_ROLE',
      },
    }).catch(() => {});

    return {
      success: true,
      message: genericMessage,
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      expiresInSeconds: OTP_EXPIRY_SECONDS,
    };
  }

  const otp = generateNumericOtp();
  const otpHash = hashOtpCode(otp, secret);
  const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MS);

  await prisma.otpToken.create({
    data: {
      phoneE164,
      phoneHash,
      otpHash,
      purpose,
      userId: existingUser?.id ?? null,
      expiresAt,
      attempts: 0,
      ipHash,
    },
  });

  // Non-blocking fail-safe SMS dispatch
  const smsProvider = deps?.smsProvider ?? getSmsProvider();
  try {
    const smsRes = await smsProvider.sendOtp({
      phoneE164,
      otp,
      purpose,
    });
    if (!smsRes.sent && process.env.NODE_ENV === 'production') {
      await createAuditLog({
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        entityType: AUDIT_ENTITY_TYPES.SESSION,
        description: `OTP SMS delivery failed for ${maskPhone(phoneE164)}`,
        metadata: {
          method: 'PHONE_OTP',
          provider: smsRes.provider,
          error: smsRes.error || 'SMS send failed',
        },
      }).catch(() => {});
    }
  } catch (err) {
    console.error(
      `[OTP] Non-blocking SMS dispatch exception for ${maskPhone(phoneE164)}:`,
      err instanceof Error ? err.message : 'Unknown error'
    );
  }

  return {
    success: true,
    message: genericMessage,
    cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    expiresInSeconds: OTP_EXPIRY_SECONDS,
  };
}

export async function verifyCustomerOtpService(
  params: {
    phone: string;
    otp: string;
    name?: string;
    callbackUrl?: string;
    purpose?: 'LOGIN' | 'PHONE_VERIFY';
  },
  deps?: {
    bypassFeatureFlag?: boolean;
  }
): Promise<VerifyOtpResult> {
  const isEnabled =
    deps?.bypassFeatureFlag || Boolean(await getSetting<boolean>('OTP_LOGIN_ENABLED'));
  if (!isEnabled) {
    return {
      success: false,
      error: 'Phone OTP sign-in is currently disabled.',
    };
  }

  const tenDigit = normalizeIndianPhone(params.phone);
  const phoneE164 = toE164IndianPhone(params.phone);
  if (!tenDigit || !phoneE164) {
    return {
      success: false,
      error: 'Please enter a valid 10-digit Indian mobile number.',
    };
  }

  await ensureOtpSchema();

  const clientCtx = await getClientContext();
  const secret = getOtpSigningSecret();
  const phoneHash = hashOtpIdentifier(phoneE164, secret);
  const ipHash = hashOtpIdentifier(clientCtx.ipAddress || 'unknown', secret);
  const purpose = params.purpose ?? 'LOGIN';

  // Per-IP verification throttle
  const ipRate = await checkRateLimit(`otp-ver-ip:${ipHash}`, {
    windowMs: OTP_REQUEST_WINDOW_MS,
    maxRequests: 25,
  });
  if (!ipRate.allowed) {
    return {
      success: false,
      error: 'Too many verification attempts. Please wait a few minutes and try again.',
    };
  }

  const now = new Date();
  const latestToken = await prisma.otpToken.findFirst({
    where: { phoneHash, purpose },
    orderBy: { createdAt: 'desc' },
  });

  const phoneVariants = buildPhoneMatchVariants(phoneE164);
  const existingUser = await prisma.user.findFirst({
    where: { phone: { in: phoneVariants } },
    include: { role: { select: { name: true } } },
  });

  const evaluation = evaluateOtpAttempt({
    otp: params.otp,
    token: latestToken,
    userRoleName: existingUser?.role?.name ?? null,
    userIsActive: existingUser?.isActive,
    now,
    secret,
  });

  if (!evaluation.valid) {
    if (evaluation.incrementAttempt && latestToken) {
      await prisma.otpToken
        .update({
          where: { id: latestToken.id },
          data: { attempts: { increment: 1 } },
        })
        .catch(() => {});
    }

    logAuthAttempt({
      event: 'AUTH_LOGIN_FAILURE',
      success: false,
      email: maskPhone(phoneE164),
      userId: existingUser?.id,
      clientIp: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
      reason: `OTP_${evaluation.reason}`,
    });

    return {
      success: false,
      error: evaluation.error,
    };
  }

  if (!latestToken) {
    return {
      success: false,
      error: 'Invalid or expired verification code.',
    };
  }

  const requestedName = (params.name || '').trim().slice(0, 80);

  try {
    const signedInUser = await prisma.$transaction(async (tx) => {
      // Atomic single-use consume check prevents concurrent replay
      const consumed = await tx.otpToken.updateMany({
        where: {
          id: latestToken.id,
          verifiedAt: null,
          attempts: { lt: OTP_MAX_VERIFY_ATTEMPTS },
          expiresAt: { gt: now },
        },
        data: {
          verifiedAt: now,
          attempts: { increment: 1 },
        },
      });

      if (consumed.count !== 1) {
        throw new Error('OTP_ALREADY_USED');
      }

      if (existingUser) {
        if (existingUser.role.name.toUpperCase() !== 'CUSTOMER') {
          throw new Error('OTP_ROLE_FORBIDDEN');
        }
        if (!existingUser.isActive) {
          throw new Error('OTP_ACCOUNT_INACTIVE');
        }

        const updatedUser = await tx.user.update({
          where: { id: existingUser.id },
          data: {
            phoneVerified: now,
            ...(existingUser.phone ? {} : { phone: phoneE164 }),
          },
          select: { id: true, name: true, email: true },
        });

        const linkedCustomer = await tx.customer.findFirst({
          where: {
            OR: [{ userId: updatedUser.id }, { phone: { in: phoneVariants } }],
          },
        });

        if (linkedCustomer && !linkedCustomer.userId) {
          await tx.customer.update({
            where: { id: linkedCustomer.id },
            data: { userId: updatedUser.id },
          });
        } else if (!linkedCustomer) {
          await tx.customer.create({
            data: {
              name: updatedUser.name,
              phone: phoneE164,
              email: updatedUser.email.endsWith('.local') ? null : updatedUser.email,
              userId: updatedUser.id,
              status: 'ACTIVE',
            },
          });
        }

        return updatedUser;
      }

      // First-time OTP user -> provision CUSTOMER account with phone verified
      let customerRole = await tx.role.findUnique({ where: { name: 'CUSTOMER' } });
      if (!customerRole) {
        customerRole = await tx.role.create({
          data: {
            name: 'CUSTOMER',
            description: 'Self-service customer ordering account',
          },
        });
      }

      const existingCustomer = await tx.customer.findFirst({
        where: { phone: { in: phoneVariants } },
      });

      if (existingCustomer && existingCustomer.userId) {
        const ownerUser = await tx.user.findUnique({
          where: { id: existingCustomer.userId },
          include: { role: { select: { name: true } } },
        });
        if (ownerUser) {
          if (ownerUser.role.name.toUpperCase() !== 'CUSTOMER') {
            throw new Error('OTP_ROLE_FORBIDDEN');
          }
          if (!ownerUser.isActive) {
            throw new Error('OTP_ACCOUNT_INACTIVE');
          }
          return await tx.user.update({
            where: { id: ownerUser.id },
            data: { phoneVerified: now },
            select: { id: true, name: true, email: true },
          });
        }
      }

      const syntheticEmail = `phone.${tenDigit}.${crypto.randomBytes(3).toString('hex')}@otp.ovenxpress.local`;
      const randomPasswordHash = await hashPassword(crypto.randomBytes(32).toString('hex'));
      const displayName =
        requestedName || existingCustomer?.name || `Guest ${tenDigit.slice(-4)}`;

      const createdUser = await tx.user.create({
        data: {
          name: displayName,
          email: syntheticEmail,
          phone: phoneE164,
          phoneVerified: now,
          passwordHash: randomPasswordHash,
          roleId: customerRole.id,
          isActive: true,
        },
        select: { id: true, name: true, email: true },
      });

      if (existingCustomer) {
        await tx.customer.update({
          where: { id: existingCustomer.id },
          data: {
            userId: createdUser.id,
            phone: phoneE164,
            name: existingCustomer.name || displayName,
          },
        });
      } else {
        await tx.customer.create({
          data: {
            name: displayName,
            phone: phoneE164,
            userId: createdUser.id,
            status: 'ACTIVE',
          },
        });
      }

      return createdUser;
    });

    await createSession(signedInUser.id, {
      ipAddress: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
    });

    await createAuditLog({
      actorUserId: signedInUser.id,
      action: AUDIT_ACTIONS.AUTH_LOGIN,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: signedInUser.id,
      description: `Customer signed in via phone OTP (${maskPhone(phoneE164)})`,
      metadata: {
        method: 'PHONE_OTP',
        role: 'CUSTOMER',
        maskedPhone: maskPhone(phoneE164),
      },
    }).catch(() => {});

    const targetUrl =
      params.callbackUrl && params.callbackUrl !== '/dashboard'
        ? sanitizeRedirectUrl(params.callbackUrl, '/account')
        : '/account';

    return {
      success: true,
      redirectTo: targetUrl,
    };
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'OTP_ALREADY_USED') {
      return {
        success: false,
        error: 'This verification code has already been used. Please request a new OTP.',
      };
    }
    if (code === 'OTP_ROLE_FORBIDDEN') {
      return {
        success: false,
        error: 'Staff, manager, and owner accounts must sign in using email and password.',
      };
    }
    if (code === 'OTP_ACCOUNT_INACTIVE') {
      return {
        success: false,
        error: 'Your account is deactivated. Please contact your restaurant administrator.',
      };
    }
    console.error('[OTP] Verification error:', error instanceof Error ? error.message : 'Unknown error');
    return {
      success: false,
      error: 'Unable to verify OTP right now. Please try again.',
    };
  }
}
