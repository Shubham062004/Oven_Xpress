import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  generateNumericOtp,
  hashOtpCode,
  verifyOtpHash,
  checkOtpRequestThrottle,
  evaluateOtpAttempt,
  OTP_MAX_REQUESTS_PER_WINDOW,
  OTP_MAX_VERIFY_ATTEMPTS,
} from '../src/lib/auth/otp-core';
import { toE164IndianPhone } from '../src/lib/utils/phone';
import { createMsg91SmsProvider } from '../src/lib/sms/sms-provider';

const SECRET = 'unit-test-otp-secret-key';

test('OTP generation and E.164 phone normalization produce strict valid formats', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateNumericOtp();
    assert.match(code, /^\d{6}$/);
  }
  assert.equal(toE164IndianPhone('9876543210'), '+919876543210');
  assert.equal(toE164IndianPhone('+91 98765 43210'), '+919876543210');
  assert.equal(toE164IndianPhone('09876543210'), '+919876543210');
  assert.equal(toE164IndianPhone('12345'), null);
});

test('OTP salted HMAC hashing uses timing-safe equality and rejects mismatched or malformed hashes', () => {
  const hash = hashOtpCode('482910', SECRET);
  assert.equal(verifyOtpHash('482910', hash, SECRET), true);
  assert.equal(verifyOtpHash('482911', hash, SECRET), false);
  assert.equal(verifyOtpHash('482910', 'malformed-no-salt', SECRET), false);
  assert.equal(verifyOtpHash('482910', 'salt:shorthex', SECRET), false);
});

test('OTP request throttling enforces max 3 per 15 min window and 30s cooldown', () => {
  const now = new Date('2026-12-17T12:00:00Z');

  assert.equal(
    checkOtpRequestThrottle({
      recentCountInWindow: 0,
      latestCreatedAt: null,
      now,
    }).allowed,
    true
  );

  // Within 30s cooldown
  const cooldownRes = checkOtpRequestThrottle({
    recentCountInWindow: 1,
    latestCreatedAt: new Date(now.getTime() - 10_000),
    now,
  });
  assert.equal(cooldownRes.allowed, false);
  assert.equal(cooldownRes.reason, 'COOLDOWN');
  assert.ok((cooldownRes.retryAfterSeconds ?? 0) >= 19);

  // Past 30s cooldown and under 3 limit
  assert.equal(
    checkOtpRequestThrottle({
      recentCountInWindow: 2,
      latestCreatedAt: new Date(now.getTime() - 35_000),
      now,
    }).allowed,
    true
  );

  // Reached 3 requests in 15 min window
  const windowRes = checkOtpRequestThrottle({
    recentCountInWindow: OTP_MAX_REQUESTS_PER_WINDOW,
    latestCreatedAt: new Date(now.getTime() - 120_000),
    now,
  });
  assert.equal(windowRes.allowed, false);
  assert.equal(windowRes.reason, 'WINDOW_LIMIT');
});

test('OTP verification rejects expired, over-attempts, replayed, and non-customer roles', () => {
  const now = new Date('2026-12-17T12:05:00Z');
  const validHash = hashOtpCode('654321', SECRET);

  // Expired
  const expired = evaluateOtpAttempt({
    otp: '654321',
    token: {
      otpHash: validHash,
      expiresAt: new Date(now.getTime() - 1000),
      attempts: 0,
      verifiedAt: null,
    },
    userRoleName: 'CUSTOMER',
    now,
    secret: SECRET,
  });
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'EXPIRED');

  // Replayed (already verified)
  const replayed = evaluateOtpAttempt({
    otp: '654321',
    token: {
      otpHash: validHash,
      expiresAt: new Date(now.getTime() + 60_000),
      attempts: 1,
      verifiedAt: new Date(now.getTime() - 5000),
    },
    userRoleName: 'CUSTOMER',
    now,
    secret: SECRET,
  });
  assert.equal(replayed.valid, false);
  assert.equal(replayed.reason, 'REPLAYED');

  // Max attempts reached
  const maxAttempts = evaluateOtpAttempt({
    otp: '654321',
    token: {
      otpHash: validHash,
      expiresAt: new Date(now.getTime() + 60_000),
      attempts: OTP_MAX_VERIFY_ATTEMPTS,
      verifiedAt: null,
    },
    userRoleName: 'CUSTOMER',
    now,
    secret: SECRET,
  });
  assert.equal(maxAttempts.valid, false);
  assert.equal(maxAttempts.reason, 'MAX_ATTEMPTS');

  // Wrong code increments attempt count
  const wrongCode = evaluateOtpAttempt({
    otp: '111111',
    token: {
      otpHash: validHash,
      expiresAt: new Date(now.getTime() + 60_000),
      attempts: 2,
      verifiedAt: null,
    },
    userRoleName: 'CUSTOMER',
    now,
    secret: SECRET,
  });
  assert.equal(wrongCode.valid, false);
  assert.equal(wrongCode.reason, 'MISMATCH');
  assert.equal(wrongCode.incrementAttempt, true);

  // Operational role blocked even with valid OTP
  for (const role of ['STAFF', 'MANAGER', 'OWNER']) {
    const blocked = evaluateOtpAttempt({
      otp: '654321',
      token: {
        otpHash: validHash,
        expiresAt: new Date(now.getTime() + 60_000),
        attempts: 0,
        verifiedAt: null,
      },
      userRoleName: role,
      now,
      secret: SECRET,
    });
    assert.equal(blocked.valid, false);
    assert.equal(blocked.reason, 'ROLE_RESTRICTED');
  }

  // Active customer succeeds
  const ok = evaluateOtpAttempt({
    otp: '654321',
    token: {
      otpHash: validHash,
      expiresAt: new Date(now.getTime() + 60_000),
      attempts: 0,
      verifiedAt: null,
    },
    userRoleName: 'CUSTOMER',
    userIsActive: true,
    now,
    secret: SECRET,
  });
  assert.equal(ok.valid, true);
});

test('MSG91 SMS provider dispatches Flow API request cleanly and fails safely on error', async () => {
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const provider = createMsg91SmsProvider({
    env: {
      NODE_ENV: 'production',
      MSG91_AUTH_KEY: 'secret-auth-key',
      MSG91_TEMPLATE_ID: 'tmpl-otp-1',
      MSG91_SENDER_ID: 'OVENXP',
    },
    fetchFn: async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers as Record<string, string>) || {};
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({ type: 'success', request_id: 'req-123' }), {
        status: 200,
      });
    },
  });

  const res = await provider.sendOtp({
    phoneE164: '+919876543210',
    otp: '123456',
    purpose: 'LOGIN',
  });
  assert.equal(res.sent, true);
  assert.equal(res.provider, 'msg91');
  assert.equal(res.requestId, 'req-123');
  assert.equal(capturedUrl, 'https://control.msg91.com/api/v5/flow/');
  assert.equal(capturedHeaders.authkey, 'secret-auth-key');
  assert.equal(capturedBody.template_id, 'tmpl-otp-1');
  assert.equal(capturedBody.sender, 'OVENXP');

  // Non-blocking error handling when network fails
  const failingProvider = createMsg91SmsProvider({
    env: {
      NODE_ENV: 'production',
      MSG91_AUTH_KEY: 'secret-auth-key',
      MSG91_TEMPLATE_ID: 'tmpl-otp-1',
      MSG91_SENDER_ID: 'OVENXP',
    },
    fetchFn: async () => {
      throw new Error('ECONNRESET');
    },
  });

  const failedRes = await failingProvider.sendOtp({
    phoneE164: '+919876543210',
    otp: '123456',
    purpose: 'LOGIN',
  });
  assert.equal(failedRes.sent, false);
  assert.equal(failedRes.provider, 'msg91');
});

test('staff login portal remains email+password only and register form copy no longer promises fake OTP updates', () => {
  const registerSource = fs.readFileSync(
    path.join(process.cwd(), 'src/components/auth/register-form.tsx'),
    'utf8'
  );
  assert.equal(registerSource.includes('Used for order delivery & OTP updates'), false);

  const loginFormSource = fs.readFileSync(
    path.join(process.cwd(), 'src/components/auth/login-form.tsx'),
    'utf8'
  );
  assert.equal(loginFormSource.includes("portal === 'customer' && otpLoginEnabled"), true);
});
