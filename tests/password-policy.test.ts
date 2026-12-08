import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getForcedPasswordChangeRedirectPath } from '../src/lib/auth/password-policy';

describe('Mandatory password change enforcement across operational roles', () => {
  it('redirects OWNER, MANAGER, and STAFF with mustChangePassword=true to their role-scoped password page', () => {
    assert.equal(
      getForcedPasswordChangeRedirectPath({ role: 'OWNER', mustChangePassword: true }, '/owner'),
      '/owner/profile/password?force=1'
    );
    assert.equal(
      getForcedPasswordChangeRedirectPath({ role: 'MANAGER', mustChangePassword: true }, '/manager/orders'),
      '/manager/profile/password?force=1'
    );
    assert.equal(
      getForcedPasswordChangeRedirectPath({ role: 'STAFF', mustChangePassword: true }, '/kitchen'),
      '/staff/profile/password?force=1'
    );
  });

  it('does NOT loop when already on /profile/password or role-prefixed /profile/password', () => {
    assert.equal(
      getForcedPasswordChangeRedirectPath({ role: 'STAFF', mustChangePassword: true }, '/profile/password'),
      null
    );
    assert.equal(
      getForcedPasswordChangeRedirectPath(
        { role: 'MANAGER', mustChangePassword: true },
        '/manager/profile/password'
      ),
      null
    );
  });

  it('allows access normally once mustChangePassword is false or for non-operational CUSTOMER accounts', () => {
    assert.equal(
      getForcedPasswordChangeRedirectPath({ role: 'STAFF', mustChangePassword: false }, '/kitchen'),
      null
    );
    assert.equal(
      getForcedPasswordChangeRedirectPath({ role: 'CUSTOMER', mustChangePassword: true }, '/account'),
      null
    );
  });
});
