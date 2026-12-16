import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIMARY_OWNER_EMAIL,
  isDemoOrNonPrimarySeedUser,
} from '../src/lib/users/cleanup-rules';
import { DEFAULT_EMPLOYEE_INITIAL_PASSWORD } from '../src/lib/validations/employee';
import { getForcedPasswordChangeRedirectPath } from '../src/lib/auth/password-policy';
import { isMissingSessionColumnError } from '../src/lib/auth/session-error-utils';

describe('User cleanup rules, employee default login & profile password policy', () => {
  it('never marks CUSTOMER accounts or primary owner as demo/seeded accounts', () => {
    assert.equal(PRIMARY_OWNER_EMAIL, 'owner@ovenxpress.com');

    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'owner@ovenxpress.com',
        roleName: 'OWNER',
      }),
      false
    );
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'progamershubham80@gmail.com',
        roleName: 'CUSTOMER',
      }),
      false
    );
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'customer@ovenxpress.com',
        roleName: 'CUSTOMER',
      }),
      false
    );
  });

  it('flags demo non-customer accounts and extra owners cleanly while keeping created staff', () => {
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'demo.owner@ovenxpress.local',
        roleName: 'OWNER',
      }),
      true
    );
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'other.owner@gmail.com',
        roleName: 'OWNER',
      }),
      true
    );
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'manager@ovenxpress.com',
        roleName: 'MANAGER',
      }),
      true
    );
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'staff@ovenxpress.com',
        roleName: 'STAFF',
      }),
      true
    );
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'inactive@ovenxpress.com',
        roleName: 'STAFF',
      }),
      true
    );
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'demo.chef.bandra@ovenxpress.local',
        roleName: 'STAFF',
      }),
      true
    );
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'branchmanagerbm1@gmail.com',
        roleName: 'MANAGER',
      }),
      false
    );
    assert.equal(
      isDemoOrNonPrimarySeedUser({
        email: 'staff101@gmail.com',
        roleName: 'STAFF',
      }),
      false
    );
  });

  it('provides a strong default initial password meeting complexity rules', () => {
    assert.ok(DEFAULT_EMPLOYEE_INITIAL_PASSWORD.length >= 8);
    assert.match(DEFAULT_EMPLOYEE_INITIAL_PASSWORD, /[A-Z]/);
    assert.match(DEFAULT_EMPLOYEE_INITIAL_PASSWORD, /[a-z]/);
    assert.match(DEFAULT_EMPLOYEE_INITIAL_PASSWORD, /[0-9]/);
    assert.match(DEFAULT_EMPLOYEE_INITIAL_PASSWORD, /[^A-Za-z0-9]/);
  });

  it('allows profile and password settings paths when mustChangePassword is true', () => {
    assert.equal(
      getForcedPasswordChangeRedirectPath(
        { role: 'STAFF', mustChangePassword: true },
        '/staff/profile'
      ),
      null
    );
    assert.equal(
      getForcedPasswordChangeRedirectPath(
        { role: 'MANAGER', mustChangePassword: true },
        '/manager/profile'
      ),
      null
    );
    assert.equal(
      getForcedPasswordChangeRedirectPath(
        { role: 'STAFF', mustChangePassword: true },
        '/staff/kitchen'
      ),
      '/staff/profile/password?force=1'
    );
  });

  it('detects missing Session history columns (P2022) without masking unrelated errors', () => {
    assert.equal(
      isMissingSessionColumnError({
        code: 'P2022',
        message: 'The column `Session.revokedAt` does not exist in the current database.',
      }),
      true
    );
    assert.equal(
      isMissingSessionColumnError({
        message: 'column "endReason" does not exist',
      }),
      true
    );
    assert.equal(
      isMissingSessionColumnError({
        code: 'P2002',
        message: 'Unique constraint failed on email',
      }),
      false
    );
  });
});
