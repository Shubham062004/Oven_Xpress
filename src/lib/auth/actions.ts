'use server';

import { redirect } from 'next/navigation';
import { headers } from 'next/headers';

import { prisma } from '@/lib/db/prisma';
import { verifyPassword, hashPassword, DUMMY_BCRYPT_HASH } from '@/lib/auth/password';
import { createSession, destroySession } from '@/lib/auth/session';
import { getCurrentUser } from '@/lib/auth/guards';
import {
  loginSchema,
  registerSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from '@/lib/validations/auth';
import type { ActionResult } from '@/lib/auth/types';
import { createAuditLog, getClientContext } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import {
  createPasswordResetToken,
  consumePasswordResetToken,
  createEmailVerificationToken,
  consumeEmailVerificationToken,
} from '@/lib/auth/tokens';

import { sanitizeRedirectUrl } from '@/lib/security/url-validation';
import { getRoleHomePath, isOperationalRole, ROLES } from '@/lib/permissions/definitions';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { logAuthAttempt, logTrafficAnomaly } from '@/lib/security/security-logger';
import {
  checkAccountCreationRateLimit,
  checkLoginAbuse,
  resetLoginRateLimit,
  validateHoneypot,
} from '@/lib/security/abuse-protection';
import { ensureLoginSecuritySchema } from '@/lib/auth/security-schema-ensure';
import { getRemainingLockSeconds } from '@/lib/auth/login-security-core';
import { extractRequestSystemDetails } from '@/lib/auth/system-details';
import {
  clearLoginFailuresOnSuccess,
  handleFailedPasswordAttempt,
} from '@/lib/auth/login-security';
import {
  buildPhoneMatchVariants,
  normalizeEmailAddress,
  normalizeIndianPhone,
} from '@/lib/utils/phone';
import {
  sendEmailVerificationEmail,
  sendPasswordResetEmail,
} from '@/lib/mail/mailer';
import { maskEmail } from '@/lib/security/pii-mask';
import { issueLoginMfaChallengeCookie } from '@/lib/auth/mfa-service';
import { ensureSessionHistorySchema } from '@/lib/auth/session-schema';

export interface LoginFormState extends ActionResult {
  redirectTo?: string;
  fieldErrors?: {
    email?: string[];
    password?: string[];
  };
  unverified?: boolean;
  mfaRequired?: boolean;
  mfaHint?: string;
  lockedUntilIso?: string;
  lockRemainingSeconds?: number;
  flaggedEvent?: boolean;
  flaggedDetails?: {
    attemptCount: number;
    ipAddress: string;
    deviceLabel: string;
    geoLocation: string;
    timestampIst: string;
    resetApplied: boolean;
  };
}

export interface RegisterFormState extends ActionResult {
  redirectTo?: string;
  fieldErrors?: {
    name?: string[];
    email?: string[];
    phone?: string[];
    password?: string[];
    confirmPassword?: string[];
  };
}

export interface PasswordResetFormState extends ActionResult<{ devResetUrl?: string }> {
  fieldErrors?: {
    email?: string[];
    token?: string[];
    password?: string[];
    confirmPassword?: string[];
  };
}

export interface EmailVerificationFormState extends ActionResult<{ devVerifyUrl?: string; email?: string }> {
  fieldErrors?: {
    email?: string[];
    token?: string[];
  };
}

function getAppBaseUrl(): string {
  return (
    process.env.NEXTAUTH_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'http://localhost:3000'
  ).replace(/\/+$/, '');
}

/**
 * Server Action for authenticating users.
 * Validates credentials, checks account status, enforces rate limiting,
 * mitigates user enumeration timing attacks with dummy bcrypt hashing,
 * checks email verification status, establishes a session, and redirects safely.
 */
function buildIdentifierWhereClause(identifier: string) {
  const clean = identifier.trim();
  const digits = clean.replace(/\D/g, '');
  if (!clean.includes('@') && digits.length >= 10) {
    const tenDigit = digits.slice(-10);
    return {
      OR: [
        { phone: tenDigit },
        { phone: `+91${tenDigit}` },
        { phone: `+91 ${tenDigit.slice(0, 5)} ${tenDigit.slice(5)}` },
        { phone: clean },
      ],
    };
  }
  return { email: clean.toLowerCase() };
}

export async function loginAction(
  _prevState: LoginFormState | null,
  formData: FormData
): Promise<LoginFormState> {
  const email = formData.get('email');
  const password = formData.get('password');
  const callbackUrl = (formData.get('callbackUrl') as string) || '';
  const portal = (formData.get('portal') as string) || 'customer';
  const clientSystemMetaRaw = (formData.get('clientSystemMeta') as string) || null;
  const clientCtx = await getClientContext();

  let headerList: Headers = new Headers();
  try {
    headerList = await headers();
  } catch {
    // Fallback empty headers outside HTTP request context
  }

  // 1. Anti-Bot Honeypot Protection
  if (!validateHoneypot(formData)) {
    logTrafficAnomaly({
      type: 'BOT_HONEYPOT_TRIGGERED',
      path: '/login',
      method: 'POST',
      clientIp: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
      statusCode: 400,
      reason: 'Automated script completed hidden honeypot trap field',
    });

    return {
      success: false,
      error: 'Invalid login request.',
    };
  }

  // 2. Validate form fields
  const validationResult = loginSchema.safeParse({
    email,
    password,
    callbackUrl,
    portal,
  });

  if (!validationResult.success) {
    const errorFormatted = validationResult.error.flatten();
    return {
      success: false,
      error: 'Please fix the errors below.',
      fieldErrors: {
        email: errorFormatted.fieldErrors.email,
        password: errorFormatted.fieldErrors.password,
      },
    };
  }

  const { email: cleanIdentifier, password: cleanPassword, portal: activePortal } =
    validationResult.data;

  const systemDetails = extractRequestSystemDetails({
    headerList,
    portal: activePortal,
    clientMetaRaw: clientSystemMetaRaw,
    attemptedIdentifier: cleanIdentifier,
  });

  // 3. IP-level anti-stuffing guard (per-account progressive locks are enforced atomically via PostgreSQL)
  if (clientCtx.ipAddress) {
    const ipLimit = await checkRateLimit(`login-ip:${clientCtx.ipAddress}`, {
      windowMs: 15 * 60 * 1000,
      maxRequests: 60,
    });
    if (!ipLimit.allowed) {
      logAuthAttempt({
        event: 'AUTH_LOGIN_THROTTLED',
        success: false,
        email: cleanIdentifier,
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
        reason: 'IP address throttled due to excessive authentication attempts',
        details: { retryAfterSeconds: ipLimit.retryAfterSeconds },
      });
      const minutesLeft = Math.max(1, Math.ceil(ipLimit.retryAfterSeconds / 60));
      return {
        success: false,
        error: `Too many login attempts from your network. Please try again in ${minutesLeft} minute(s).`,
      };
    }
  }

  try {
    await ensureSessionHistorySchema();
    await ensureLoginSecuritySchema();
    // 4. Query user by email or phone
    const user = await prisma.user.findFirst({
      where: buildIdentifierWhereClause(cleanIdentifier),
      include: {
        role: { select: { name: true } },
        employee: { select: { branchId: true } },
      },
    });

    const cleanEmail = user?.email || cleanIdentifier;

    if (!user) {
      // Rate-limit unknown identifier probing while preserving timing invariance
      const unknownCheck = await checkRateLimit(
        `login-unknown:${cleanIdentifier.trim().toLowerCase()}`,
        {
          windowMs: 15 * 60 * 1000,
          maxRequests: 5,
        }
      );

      // Execute dummy bcrypt comparison to guarantee constant-time response against timing enumeration
      await verifyPassword(cleanPassword, DUMMY_BCRYPT_HASH);

      logAuthAttempt({
        event: unknownCheck.allowed ? 'AUTH_LOGIN_FAILURE' : 'AUTH_LOGIN_THROTTLED',
        success: false,
        email: cleanEmail,
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
        reason: 'USER_NOT_FOUND',
      });

      await createAuditLog({
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        entityType: AUDIT_ENTITY_TYPES.SESSION,
        description: 'Failed login attempt: User not found',
        ipAddress: systemDetails.ipAddress,
        userAgent: systemDetails.userAgent,
        metadata: {
          attemptedEmail: cleanEmail.toLowerCase(),
          reason: 'USER_NOT_FOUND',
          systemDetails,
        },
      }).catch((e) => console.error('Failed to create audit log for failed login:', e));

      if (!unknownCheck.allowed) {
        const minutesLeft = Math.max(1, Math.ceil(unknownCheck.retryAfterSeconds / 60));
        return {
          success: false,
          error: `Too many login attempts. Please try again in ${minutesLeft} minute(s).`,
        };
      }

      return {
        success: false,
        error: 'Invalid email or password.',
      };
    }

    // 5. Verify user active status
    if (!user.isActive) {
      // Execute dummy compare to preserve timing invariance
      await verifyPassword(cleanPassword, DUMMY_BCRYPT_HASH);

      logAuthAttempt({
        event: 'AUTH_LOGIN_FAILURE',
        success: false,
        email: cleanEmail,
        userId: user.id,
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
        reason: 'ACCOUNT_DEACTIVATED',
      });

      await createAuditLog({
        actorUserId: user.id,
        branchId: user.employee?.branchId ?? null,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        entityType: AUDIT_ENTITY_TYPES.SESSION,
        description: `Failed login attempt: Account deactivated for ${user.email}`,
        ipAddress: systemDetails.ipAddress,
        userAgent: systemDetails.userAgent,
        metadata: { email: user.email, reason: 'ACCOUNT_DEACTIVATED', systemDetails },
      }).catch((e) => console.error('Failed to create audit log for deactivated login:', e));

      return {
        success: false,
        error: 'Your account is deactivated. Please contact your restaurant administrator.',
      };
    }

    // 6. Enforce active login lockout window BEFORE verifying password
    const lockRemainingSeconds = getRemainingLockSeconds(user.loginLockedUntil);
    if (lockRemainingSeconds > 0) {
      await verifyPassword(cleanPassword, DUMMY_BCRYPT_HASH);
      const minutesLeft = Math.max(1, Math.ceil(lockRemainingSeconds / 60));

      logAuthAttempt({
        event: 'AUTH_LOGIN_THROTTLED',
        success: false,
        email: cleanEmail,
        userId: user.id,
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
        reason: 'ACCOUNT_LOGIN_LOCKED',
        details: {
          lockRemainingSeconds,
          failedLoginAttempts: user.failedLoginAttempts,
        },
      });

      return {
        success: false,
        error: `Login is temporarily locked due to repeated failed attempts. Please try again in ${minutesLeft} minute(s).`,
        lockedUntilIso: user.loginLockedUntil?.toISOString(),
        lockRemainingSeconds,
      };
    }

    // 7. Verify password hash & handle progressive lockout / Owner 10th-attempt default reset
    const isPasswordValid = await verifyPassword(cleanPassword, user.passwordHash);
    if (!isPasswordValid) {
      const failureResult = await handleFailedPasswordAttempt({
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          failedLoginAttempts: user.failedLoginAttempts,
          loginLockedUntil: user.loginLockedUntil,
        },
        systemDetails,
        portal: activePortal,
        branchId: user.employee?.branchId ?? null,
      });

      return {
        success: false,
        error: failureResult.loginErrorMessage,
        flaggedEvent: failureResult.flaggedEvent,
        flaggedDetails: failureResult.flaggedDetails,
        lockedUntilIso: failureResult.lockedUntilIso,
        lockRemainingSeconds: failureResult.lockRemainingSeconds,
      };
    }

    // 7b. Enforce portal separation (/staff/login rejects Customer credentials)
    const roleUpper = (user.role?.name || 'STAFF').toUpperCase();
    if (activePortal === 'staff' && roleUpper === ROLES.CUSTOMER) {
      return {
        success: false,
        error:
          'Customer accounts cannot sign in to the Staff Portal. Please use Customer Sign In (/login).',
      };
    }

    // 8. Enforce email verification if required
    const requireEmailVerification = process.env.REQUIRE_EMAIL_VERIFICATION === 'true';
    if (requireEmailVerification && !user.emailVerified) {
      return {
        success: false,
        error: 'Your email address is not verified yet. Please check your email inbox or request a new verification link.',
        unverified: true,
      };
    }

    // Success: clear failure counters & rate limiter
    await Promise.all([
      clearLoginFailuresOnSuccess(user.id),
      resetLoginRateLimit(cleanIdentifier, clientCtx.ipAddress ?? undefined),
    ]);

    // 5b. Require TOTP 2FA challenge if enrolled on this account
    if (user.totpEnabled && user.totpSecretEnc) {
      await issueLoginMfaChallengeCookie({
        userId: user.id,
        portal: activePortal === 'staff' ? 'staff' : 'customer',
        callbackUrl,
      });

      return {
        success: false,
        mfaRequired: true,
        mfaHint:
          'Enter the 6-digit code from your authenticator app or a single-use 8-character backup code.',
      };
    }

    // 6. Create persistent session and set HTTP-only cookies
    await createSession(user.id, {
      ipAddress: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
    });

    // 7. Record successful login audit
    const employee = await prisma.employee.findUnique({
      where: { userId: user.id },
      select: { branchId: true },
    });

    logAuthAttempt({
      event: 'AUTH_LOGIN_SUCCESS',
      success: true,
      email: cleanEmail,
      userId: user.id,
      clientIp: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
      details: { roleId: user.roleId, branchId: employee?.branchId ?? null },
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId: employee?.branchId ?? null,
      action: AUDIT_ACTIONS.AUTH_LOGIN,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: user.id,
      description: `User ${user.name} (${user.email}) signed in successfully`,
      metadata: { roleId: user.roleId },
    }).catch((e) => console.error('Failed to create login audit log:', e));

    const isCustomer = roleUpper === ROLES.CUSTOMER;
    const defaultRolePath = getRoleHomePath(roleUpper);

    // Force password change on first operational login if flagged (Owner, Manager, Staff)
    if (user.mustChangePassword && isOperationalRole(roleUpper)) {
      return {
        success: true,
        redirectTo: `${defaultRolePath}/profile/password?force=1`,
      };
    }

    // 8. Safe redirect on success to role-specific destination or authorized callback
    let targetUrl: string;
    if (isCustomer) {
      targetUrl =
        callbackUrl && callbackUrl !== '/dashboard' && callbackUrl !== '/'
          ? sanitizeRedirectUrl(callbackUrl, defaultRolePath)
          : defaultRolePath;
    } else {
      const sanitized = callbackUrl
        ? sanitizeRedirectUrl(callbackUrl, defaultRolePath)
        : defaultRolePath;
      const belongsToDifferentWorkspace =
        (sanitized.startsWith('/owner') && roleUpper !== ROLES.OWNER) ||
        (sanitized.startsWith('/manager') && roleUpper !== ROLES.MANAGER && roleUpper !== ROLES.OWNER) ||
        (sanitized.startsWith('/staff') && roleUpper !== ROLES.STAFF && roleUpper !== ROLES.OWNER);
      targetUrl =
        !callbackUrl ||
        sanitized === '/' ||
        sanitized === '/dashboard' ||
        sanitized === '/account' ||
        belongsToDifferentWorkspace
          ? defaultRolePath
          : sanitized;
    }

    return {
      success: true,
      redirectTo: targetUrl,
    };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'digest' in error &&
      typeof (error as { digest?: unknown }).digest === 'string' &&
      (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
    ) {
      throw error;
    }
    console.error('Authentication error:', error);
    return {
      success: false,
      error: 'An unexpected authentication error occurred. Please try again later.',
    };
  }
}

/**
 * Server Action for self-service customer registration.
 * Validates inputs, creates User account with CUSTOMER role, creates/links Customer profile,
 * issues a session, and redirects to callbackUrl or customer homepage.
 */
export async function registerAction(
  _prevState: RegisterFormState | null,
  formData: FormData
): Promise<RegisterFormState> {
  const name = formData.get('name');
  const email = formData.get('email');
  const phone = formData.get('phone');
  const password = formData.get('password');
  const confirmPassword = formData.get('confirmPassword');
  const callbackUrl = (formData.get('callbackUrl') as string) || '/';
  const clientCtx = await getClientContext();

  // 1. Anti-Bot Honeypot Protection
  if (!validateHoneypot(formData)) {
    logTrafficAnomaly({
      type: 'BOT_HONEYPOT_TRIGGERED',
      path: '/register',
      method: 'POST',
      clientIp: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
      statusCode: 400,
      reason: 'Automated script completed hidden honeypot trap field',
    });

    return {
      success: false,
      error: 'Invalid registration request.',
    };
  }

  // 2. Validate form fields
  const validationResult = registerSchema.safeParse({
    name,
    email,
    phone,
    password,
    confirmPassword,
  });

  if (!validationResult.success) {
    const errorFormatted = validationResult.error.flatten();
    return {
      success: false,
      error: 'Please fix the errors below.',
      fieldErrors: {
        name: errorFormatted.fieldErrors.name,
        email: errorFormatted.fieldErrors.email,
        phone: errorFormatted.fieldErrors.phone,
        password: errorFormatted.fieldErrors.password,
        confirmPassword: errorFormatted.fieldErrors.confirmPassword,
      },
    };
  }

  const cleanName = validationResult.data.name;
  const cleanEmail = normalizeEmailAddress(validationResult.data.email);
  const cleanPhone =
    normalizeIndianPhone(validationResult.data.phone) ?? validationResult.data.phone;
  const cleanPassword = validationResult.data.password;

  // 3. Abuse check / Rate limiting (both per-IP account creation cap + identifier abuse)
  const ipRateCheck = await checkAccountCreationRateLimit(clientCtx.ipAddress || 'unknown');
  if (!ipRateCheck.allowed) {
    return {
      success: false,
      error: 'Too many registration attempts from your network. Please try again later.',
    };
  }

  const abuseCheck = await checkLoginAbuse({
    email: cleanEmail,
    clientIp: clientCtx.ipAddress ?? undefined,
  });

  if (!abuseCheck.allowed) {
    return {
      success: false,
      error: 'Too many registration attempts. Please try again later.',
    };
  }

  try {
    const phoneVariants = buildPhoneMatchVariants(cleanPhone);

    // 4. Check if user already exists with this email or phone
    const [existingUserByEmail, existingUserByPhone] = await Promise.all([
      prisma.user.findFirst({
        where: { email: { equals: cleanEmail, mode: 'insensitive' } },
        select: { id: true },
      }),
      prisma.user.findFirst({
        where: { phone: { in: phoneVariants } },
        select: { id: true },
      }),
    ]);

    if (existingUserByEmail) {
      return {
        success: false,
        error: 'An account with this email address already exists. Please log in.',
        fieldErrors: {
          email: ['Email address is already registered'],
        },
      };
    }

    if (existingUserByPhone) {
      return {
        success: false,
        error: 'An account with this phone number already exists. Please log in.',
        fieldErrors: {
          phone: ['Phone number is already registered'],
        },
      };
    }

    // 5. Query or seed CUSTOMER role
    let customerRole = await prisma.role.findUnique({
      where: { name: 'CUSTOMER' },
    });

    if (!customerRole) {
      customerRole = await prisma.role.create({
        data: {
          name: 'CUSTOMER',
          description: 'Self-service customer ordering account',
        },
      });
    }

    // 6. Check if customer profile exists with any variant of this phone
    const existingCustomer = await prisma.customer.findFirst({
      where: { phone: { in: phoneVariants } },
    });

    if (existingCustomer && existingCustomer.userId) {
      return {
        success: false,
        error: 'An account with this phone number is already registered. Please log in.',
        fieldErrors: {
          phone: ['Phone number is already associated with an account'],
        },
      };
    }

    // 7. Hash password
    const hashedPassword = await hashPassword(cleanPassword);

    // 8. Create User and link or create Customer in a transaction
    const newUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          passwordHash: hashedPassword,
          roleId: customerRole.id,
          isActive: true,
          emailVerified: new Date(),
        },
      });

      if (existingCustomer) {
        await tx.customer.update({
          where: { id: existingCustomer.id },
          data: {
            userId: user.id,
            phone: cleanPhone,
            email: existingCustomer.email || cleanEmail,
            name: cleanName,
          },
        });
      } else {
        await tx.customer.create({
          data: {
            name: cleanName,
            email: cleanEmail.toLowerCase(),
            phone: cleanPhone,
            userId: user.id,
            status: 'ACTIVE',
          },
        });
      }

      return user;
    });

    // 9. Log audit
    await createAuditLog({
      actorUserId: newUser.id,
      action: AUDIT_ACTIONS.AUTH_LOGIN,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: newUser.id,
      description: `Customer account registered: ${newUser.name} (${newUser.email})`,
      metadata: { role: 'CUSTOMER' },
    }).catch((e) => console.error('Failed to log registration audit:', e));

    // 10. Automatically establish customer session
    await createSession(newUser.id, {
      ipAddress: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
    });

    // 11. Safe redirect target on client (avoids Next.js client form RSC redirect race)
    const targetUrl =
      callbackUrl && callbackUrl !== '/dashboard'
        ? sanitizeRedirectUrl(callbackUrl, '/')
        : '/';

    return {
      success: true,
      redirectTo: targetUrl,
    };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'digest' in error &&
      typeof (error as { digest?: unknown }).digest === 'string' &&
      (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
    ) {
      throw error;
    }
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002'
    ) {
      return {
        success: false,
        error: 'An account with this email or mobile number already exists. Please sign in instead.',
      };
    }
    console.error('Registration error:', error);
    return {
      success: false,
      error: 'An unexpected error occurred during registration. Please try again.',
    };
  }
}

/**
 * Server Action for signing out the current user.
 * Terminates the session in DB, deletes the session cookie, and redirects to /login.
 */
export async function logoutAction(): Promise<void> {
  const clientCtx = await getClientContext();
  let currentUserId: string | undefined;

  try {
    const user = await getCurrentUser();
    if (user) {
      currentUserId = user.id;
      const employee = await prisma.employee.findUnique({
        where: { userId: user.id },
        select: { branchId: true },
      });
      await createAuditLog({
        actorUserId: user.id,
        branchId: employee?.branchId ?? null,
        action: AUDIT_ACTIONS.AUTH_LOGOUT,
        entityType: AUDIT_ENTITY_TYPES.SESSION,
        entityId: user.id,
        description: `User ${user.name} (${user.email}) signed out`,
      });
    }
  } catch (error) {
    console.error('Failed to create logout audit log:', error);
  }

  logAuthAttempt({
    event: 'AUTH_LOGOUT',
    success: true,
    userId: currentUserId,
    clientIp: clientCtx.ipAddress ?? undefined,
    userAgent: clientCtx.userAgent ?? undefined,
  });

  await destroySession();
  redirect('/login');
}

/**
 * Server Action to request a password reset link.
 * Implements rate limiting, uniform responses to prevent user enumeration,
 * and generates high-entropy 15-minute expiring tokens stored as SHA-256 hashes.
 */
export async function requestPasswordResetAction(
  _prevState: PasswordResetFormState | null,
  formData: FormData
): Promise<PasswordResetFormState> {
  const email = formData.get('email');
  const clientCtx = await getClientContext();

  const validationResult = forgotPasswordSchema.safeParse({ email });
  if (!validationResult.success) {
    const errorFormatted = validationResult.error.flatten();
    return {
      success: false,
      error: 'Please enter a valid email address.',
      fieldErrors: {
        email: errorFormatted.fieldErrors.email,
      },
    };
  }

  const cleanEmail = validationResult.data.email.toLowerCase();
  const ipKey = clientCtx.ipAddress || 'unknown';

  // Dual rate limiting (per-IP & per-email) before DB lookup to prevent spam and enumeration
  const [ipLimitResult, rateLimitResult] = await Promise.all([
    checkRateLimit(`pwd-reset-ip:${ipKey}`, {
      windowMs: 15 * 60 * 1000,
      maxRequests: 10,
    }),
    checkRateLimit(`pwd-reset-req:${cleanEmail}`, {
      windowMs: 15 * 60 * 1000,
      maxRequests: 3,
    }),
  ]);

  if (!ipLimitResult.allowed || !rateLimitResult.allowed) {
    const blockedResult = !ipLimitResult.allowed ? ipLimitResult : rateLimitResult;
    logAuthAttempt({
      event: 'AUTH_PASSWORD_RESET_FAILED',
      success: false,
      email: maskEmail(cleanEmail),
      clientIp: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
      reason: !ipLimitResult.allowed
        ? 'Per-IP rate limit exceeded on password reset request'
        : 'Rate limit exceeded on password reset request',
    });

    const minutesLeft = Math.max(1, Math.ceil(blockedResult.retryAfterSeconds / 60));
    return {
      success: false,
      error: `Too many password reset requests. Please wait ${minutesLeft} minute(s) before trying again.`,
    };
  }

  let devResetUrl: string | undefined;

  try {
    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });

    if (user && user.isActive) {
      const rawToken = await createPasswordResetToken(user.id);
      const baseUrl = getAppBaseUrl();
      const resetUrl = `${baseUrl}/reset-password?token=${rawToken}`;

      // Non-blocking transactional dispatch (falls back to dev console only when NODE_ENV !== 'production')
      await sendPasswordResetEmail({
        to: user.email,
        recipientName: user.name,
        resetUrl,
        expiresMinutes: 15,
      });

      logAuthAttempt({
        event: 'AUTH_PASSWORD_RESET_REQUESTED',
        success: true,
        email: maskEmail(cleanEmail),
        userId: user.id,
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
      });

      await createAuditLog({
        actorUserId: user.id,
        action: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_REQUESTED,
        entityType: AUDIT_ENTITY_TYPES.USER,
        entityId: user.id,
        description: `Password reset requested for ${maskEmail(user.email)}`,
      }).catch((e) => console.error('Failed to create password reset requested audit log:', e));

      // In non-production only, preserve UI convenience preview without failing or leaking in prod
      if (process.env.NODE_ENV !== 'production') {
        devResetUrl = resetUrl;
      }
    } else {
      // Execute dummy bcrypt to balance execution timing
      await verifyPassword('dummy_pass', DUMMY_BCRYPT_HASH);

      logAuthAttempt({
        event: 'AUTH_PASSWORD_RESET_REQUESTED',
        success: true, // Non-revealing
        email: maskEmail(cleanEmail),
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
        reason: 'User not found or inactive (blinded response)',
      });
    }
  } catch (error) {
    console.error('Failed to process password reset request:', error);
    return {
      success: false,
      error: 'Failed to process request. Please try again later.',
    };
  }

  // Always return the exact same generic message to prevent account enumeration
  return {
    success: true,
    error: undefined,
    data: devResetUrl ? { devResetUrl } : undefined,
  };
}

/**
 * Server Action to finalize password reset using an expiring token.
 * Validates token, enforces strong password complexity, checks for password reuse,
 * terminates all active user sessions across all devices, and redirects to /login.
 */
export async function resetPasswordAction(
  _prevState: PasswordResetFormState | null,
  formData: FormData
): Promise<PasswordResetFormState> {
  const token = formData.get('token');
  const password = formData.get('password');
  const confirmPassword = formData.get('confirmPassword');
  const clientCtx = await getClientContext();

  const validationResult = resetPasswordSchema.safeParse({
    token,
    password,
    confirmPassword,
  });

  if (!validationResult.success) {
    const errorFormatted = validationResult.error.flatten();
    return {
      success: false,
      error: 'Please fix the errors below.',
      fieldErrors: {
        token: errorFormatted.fieldErrors.token,
        password: errorFormatted.fieldErrors.password,
        confirmPassword: errorFormatted.fieldErrors.confirmPassword,
      },
    };
  }

  const { token: cleanToken, password: cleanPassword } = validationResult.data;

  // Rate Limiting: 5 attempts per 15 minutes on password reset execution
  const rateLimitKey = `pwd-reset-submit:${cleanToken.slice(0, 16)}`;
  const rateLimitResult = await checkRateLimit(rateLimitKey, {
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
  });

  if (!rateLimitResult.allowed) {
    logAuthAttempt({
      event: 'AUTH_PASSWORD_RESET_FAILED',
      success: false,
      clientIp: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
      reason: 'Rate limit exceeded on password reset submission',
    });

    return {
      success: false,
      error: 'Too many reset attempts for this token. Please request a new password reset link.',
    };
  }

  try {
    const result = await consumePasswordResetToken(cleanToken, cleanPassword);
    if (!result.success) {
      logAuthAttempt({
        event: 'AUTH_PASSWORD_RESET_FAILED',
        success: false,
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
        reason: result.error || 'Token consumption rejected',
      });

      return {
        success: false,
        error: result.error || 'Failed to reset password.',
      };
    }

    logAuthAttempt({
      event: 'AUTH_PASSWORD_RESET_SUCCESS',
      success: true,
      clientIp: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
    });
  } catch (error) {
    console.error('Password reset error:', error);
    return {
      success: false,
      error: 'An unexpected error occurred while resetting your password. Please try again.',
    };
  }

  redirect('/login?reset=success');
}

/**
 * Server Action to dispatch an email verification link.
 * Uses 24-hour expiring tokens stored as SHA-256 hashes.
 */
export async function requestEmailVerificationAction(
  _prevState: EmailVerificationFormState | null,
  formData: FormData
): Promise<EmailVerificationFormState> {
  const email = formData.get('email');
  const clientCtx = await getClientContext();

  const validationResult = resendVerificationSchema.safeParse({ email });
  if (!validationResult.success) {
    return {
      success: false,
      error: 'Please enter a valid email address.',
    };
  }

  const cleanEmail = validationResult.data.email.toLowerCase();
  const ipKey = clientCtx.ipAddress || 'unknown';

  // Dual rate limiting (per-IP & per-email) before DB lookup
  const [ipLimitResult, rateLimitResult] = await Promise.all([
    checkRateLimit(`email-verify-ip:${ipKey}`, {
      windowMs: 15 * 60 * 1000,
      maxRequests: 10,
    }),
    checkRateLimit(`email-verify-req:${cleanEmail}`, {
      windowMs: 15 * 60 * 1000,
      maxRequests: 3,
    }),
  ]);

  if (!ipLimitResult.allowed || !rateLimitResult.allowed) {
    const blockedResult = !ipLimitResult.allowed ? ipLimitResult : rateLimitResult;
    logAuthAttempt({
      event: 'AUTH_EMAIL_VERIFICATION_FAILED',
      success: false,
      email: maskEmail(cleanEmail),
      clientIp: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
      reason: !ipLimitResult.allowed
        ? 'Per-IP rate limit exceeded on email verification requests'
        : 'Rate limit exceeded on email verification requests',
    });

    const minutesLeft = Math.max(1, Math.ceil(blockedResult.retryAfterSeconds / 60));
    return {
      success: false,
      error: `Too many verification requests. Please wait ${minutesLeft} minute(s) before requesting again.`,
    };
  }

  let devVerifyUrl: string | undefined;

  try {
    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });

    if (user && user.isActive && !user.emailVerified) {
      const rawToken = await createEmailVerificationToken(user.id);
      const baseUrl = getAppBaseUrl();
      const verifyUrl = `${baseUrl}/verify-email?token=${rawToken}`;

      // Non-blocking transactional dispatch (dev console fallback only when NODE_ENV !== 'production')
      await sendEmailVerificationEmail({
        to: user.email,
        recipientName: user.name,
        verifyUrl,
        expiresHours: 24,
      });

      logAuthAttempt({
        event: 'AUTH_EMAIL_VERIFICATION_SENT',
        success: true,
        email: maskEmail(cleanEmail),
        userId: user.id,
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
      });

      await createAuditLog({
        actorUserId: user.id,
        action: AUDIT_ACTIONS.AUTH_EMAIL_VERIFICATION_SENT,
        entityType: AUDIT_ENTITY_TYPES.USER,
        entityId: user.id,
        description: `Email verification dispatched for ${maskEmail(user.email)}`,
      }).catch((e) => console.error('Failed to create verification sent audit log:', e));

      if (process.env.NODE_ENV !== 'production') {
        devVerifyUrl = verifyUrl;
      }
    } else {
      await verifyPassword('dummy_pass', DUMMY_BCRYPT_HASH);
    }
  } catch (error) {
    console.error('Failed to dispatch email verification:', error);
    return {
      success: false,
      error: 'Failed to process request. Please try again later.',
    };
  }

  return {
    success: true,
    data: devVerifyUrl ? { devVerifyUrl, email: cleanEmail } : { email: cleanEmail },
  };
}

/**
 * Server Action to verify email using an expiring token.
 */
export async function verifyEmailAction(
  token: string
): Promise<ActionResult<{ email: string }>> {
  const clientCtx = await getClientContext();
  const validationResult = verifyEmailSchema.safeParse({ token });
  if (!validationResult.success) {
    return {
      success: false,
      error: 'Invalid or missing email verification token.',
    };
  }

  // Rate Limiting: 10 attempts per 15 minutes per token prefix
  const rateLimitKey = `email-verify-submit:${token.slice(0, 16)}`;
  const rateLimitResult = await checkRateLimit(rateLimitKey, {
    windowMs: 15 * 60 * 1000,
    maxRequests: 10,
  });

  if (!rateLimitResult.allowed) {
    logAuthAttempt({
      event: 'AUTH_EMAIL_VERIFICATION_FAILED',
      success: false,
      clientIp: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
      reason: 'Rate limit exceeded on email verification submission',
    });

    return {
      success: false,
      error: 'Too many verification attempts. Please request a new verification email.',
    };
  }

  try {
    const result = await consumeEmailVerificationToken(token);
    if (result.success) {
      logAuthAttempt({
        event: 'AUTH_EMAIL_VERIFIED',
        success: true,
        email: result.data?.email,
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
      });
    } else {
      logAuthAttempt({
        event: 'AUTH_EMAIL_VERIFICATION_FAILED',
        success: false,
        clientIp: clientCtx.ipAddress ?? undefined,
        userAgent: clientCtx.userAgent ?? undefined,
        reason: result.error,
      });
    }
    return result;
  } catch (error) {
    console.error('Email verification error:', error);
    return {
      success: false,
      error: 'An unexpected error occurred during email verification.',
    };
  }
}
