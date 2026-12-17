#!/usr/bin/env tsx
/**
 * CI Guardrail: Ensures zero known default passwords, legacy ADMIN role assumptions,
 * or unguarded production seed scripts exist in the repository (Task H6).
 */

import path from 'node:path';
import { runRepoSecretAndSeedAudit } from '../src/lib/security/ci-secret-scan';

const repoRoot = path.resolve(__dirname, '..');
const violations = runRepoSecretAndSeedAudit(repoRoot);

if (violations.length > 0) {
  console.error('❌ Security / Seed-Safety CI check failed:');
  for (const v of violations) {
    console.error(`  - [${v.rule}] ${v.file}:${v.line} -> ${v.snippet}`);
  }
  process.exit(1);
}

console.log('✅ CI security & seed-safety scan passed (0 hardcoded default passwords, 0 unguarded seeds).');
