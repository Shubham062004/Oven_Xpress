import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTotpOtpAuthUri,
  consumeBackupRecoveryCode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupRecoveryCodes,
  generateCurrentTotpCode,
  generateTotpBase32Secret,
  verifyTotpTokenCode,
} from '../src/lib/auth/mfa-core';
import {
  signMfaChallengeToken,
  verifyMfaChallengeToken,
} from '../src/lib/auth/mfa-challenge';
import { getForcedMfaEnrollRedirectPath } from '../src/lib/auth/password-policy';

describe('TOTP 2FA encryption, RFC 6238 verification, backup codes, and enforcement', () => {
  const testKey = 'unit-test-mfa-encryption-key-32bytes!!';

  it('encrypts and decrypts TOTP secrets with AES-256-GCM and rejects tampered payloads or wrong keys', () => {
    const secret = generateTotpBase32Secret();
    const cipher = encryptTotpSecret(secret, testKey);

    assert.equal(cipher.startsWith('v1:'), true);
    assert.equal(cipher.includes(secret), false);
    assert.equal(decryptTotpSecret(cipher, testKey), secret);

    assert.throws(() => decryptTotpSecret(cipher, 'wrong-key-used-here-32bytes'));
    const parts = cipher.split(':');
    parts[3] = `${parts[3].slice(0, -2)}00`;
    assert.throws(() => decryptTotpSecret(parts.join(':'), testKey));
  });

  it('generates otpauth URI and verifies live TOTP codes via otplib', () => {
    const secret = generateTotpBase32Secret();
    const uri = buildTotpOtpAuthUri({
      email: 'manager@ovenxpress.in',
      secret,
      issuer: 'Oven Xpress',
    });

    assert.match(uri, /^otpauth:\/\/totp\//);
    assert.match(uri, /Oven(%20|\+)Xpress/i);

    const code = generateCurrentTotpCode(secret);
    assert.match(code, /^\d{6}$/);
    assert.equal(verifyTotpTokenCode(secret, code), true);
    assert.equal(verifyTotpTokenCode(secret, '000000'), secret === 'invalid' ? true : code === '000000');
  });

  it('generates 10 single-use backup codes and consumes each exactly once', () => {
    const { plaintextCodes, hashedCodes } = generateBackupRecoveryCodes(10, testKey);
    assert.equal(plaintextCodes.length, 10);
    assert.equal(hashedCodes.length, 10);
    assert.equal(new Set(plaintextCodes).size, 10);

    const targetCode = plaintextCodes[3];
    const firstAttempt = consumeBackupRecoveryCode({
      inputCode: targetCode,
      storedHashes: hashedCodes,
      keyOverride: testKey,
    });
    assert.equal(firstAttempt.matched, true);
    assert.equal(firstAttempt.remainingHashes.length, 9);

    const replayAttempt = consumeBackupRecoveryCode({
      inputCode: targetCode,
      storedHashes: firstAttempt.remainingHashes,
      keyOverride: testKey,
    });
    assert.equal(replayAttempt.matched, false);
    assert.equal(replayAttempt.remainingHashes.length, 9);
  });

  it('validates signed MFA login challenge cookies and enforces expiry', () => {
    const now = 1_765_000_000_000;
    const token = signMfaChallengeToken({
      userId: 'usr_mgr_1',
      portal: 'staff',
      callbackUrl: '/manager',
      nowMs: now,
    });

    const valid = verifyMfaChallengeToken(token, now + 60_000);
    assert.equal(valid?.userId, 'usr_mgr_1');
    assert.equal(valid?.portal, 'staff');

    const expired = verifyMfaChallengeToken(token, now + 6 * 60_000);
    assert.equal(expired, null);

    const tampered = `${token.slice(0, -3)}xxx`;
    assert.equal(verifyMfaChallengeToken(tampered, now + 1000), null);
  });

  it('enforces mandatory 2FA enrollment only on OWNER and MANAGER when MFA_REQUIRED_FOR_STAFF is true', () => {
    assert.equal(
      getForcedMfaEnrollRedirectPath(
        { role: 'MANAGER', totpEnabled: false },
        '/manager/orders',
        true
      ),
      '/manager/profile?tab=security&enrollMfa=1'
    );
    assert.equal(
      getForcedMfaEnrollRedirectPath(
        { role: 'OWNER', totpEnabled: false },
        '/owner',
        true
      ),
      '/owner/profile?tab=security&enrollMfa=1'
    );
    assert.equal(
      getForcedMfaEnrollRedirectPath(
        { role: 'MANAGER', totpEnabled: false },
        '/manager/profile',
        true
      ),
      null
    );
    assert.equal(
      getForcedMfaEnrollRedirectPath(
        { role: 'STAFF', totpEnabled: false },
        '/kitchen',
        true
      ),
      null
    );
    assert.equal(
      getForcedMfaEnrollRedirectPath(
        { role: 'OWNER', totpEnabled: false },
        '/owner',
        false
      ),
      null
    );
  });
});
