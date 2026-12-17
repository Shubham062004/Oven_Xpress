import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  runRepoSecretAndSeedAudit,
  scanTextForSecretViolations,
} from '../src/lib/security/ci-secret-scan';

test('scanTextForSecretViolations detects banned default passwords and active script ROLES.ADMIN', () => {
  const pwHit = scanTextForSecretViolations(
    'src/lib/auth/demo.ts',
    `const fallback = 'Staff123!';`
  );
  assert.equal(pwHit.length, 1);
  assert.equal(pwHit[0].rule, 'BANNED_DEFAULT_PASSWORD_STAFF');

  const ovenHit = scanTextForSecretViolations(
    'src/lib/validations/employee.ts',
    `const pwd = "OvenXpress@123";`
  );
  assert.equal(ovenHit.length, 1);
  assert.equal(ovenHit[0].rule, 'BANNED_DEFAULT_PASSWORD_OVENXPRESS');

  const adminHit = scanTextForSecretViolations(
    'scripts/verify-something.ts',
    `if (role === ROLES.ADMIN) return true;`
  );
  assert.equal(adminHit.length, 1);
  assert.equal(adminHit[0].rule, 'LEGACY_ADMIN_ROLE_IN_ACTIVE_SCRIPT');
});

test('repository passes clean security & seed-safety audit with zero violations', () => {
  const repoRoot = path.resolve(__dirname, '..');
  const violations = runRepoSecretAndSeedAudit(repoRoot);
  assert.deepEqual(violations, []);
});
