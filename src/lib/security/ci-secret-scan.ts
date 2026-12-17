import fs from 'node:fs';
import path from 'node:path';

export interface SecretScanViolation {
  file: string;
  line: number;
  rule: string;
  snippet: string;
}

const BANNED_PASSWORD_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'BANNED_DEFAULT_PASSWORD_OVENXPRESS', regex: /['"]OvenXpress@123['"]/ },
  { name: 'BANNED_DEFAULT_PASSWORD_STAFF', regex: /['"]Staff123!['"]/ },
  { name: 'BANNED_DEFAULT_PASSWORD_OWNER', regex: /['"]Owner123!['"]/ },
  { name: 'BANNED_DEFAULT_PASSWORD_MANAGER', regex: /['"]Manager123!['"]/ },
  { name: 'BANNED_DEFAULT_PASSWORD_ADMIN', regex: /['"]Admin123!['"]/ },
  { name: 'BANNED_DEFAULT_PASSWORD_PASSWORD123', regex: /['"](?:Password123!|SuperSecretPassword123!|admin123|owner123|manager123|staff123)['"]/ },
];

// Explicit allowlist ONLY for files whose security purpose is rejecting weak passwords
const PASSWORD_DENYLIST_ALLOW_FILES = new Set([
  'src/lib/validations/auth.ts',
  'src/lib/security/ci-secret-scan.ts',
]);

const LEGACY_ADMIN_ROLE_ALLOW_FILES = new Set([
  'src/lib/security/ci-secret-scan.ts',
]);

const SCAN_ROOTS = ['src', 'scripts', 'prisma'];
const SCAN_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs']);

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Skip archived legacy ADMIN scripts and build output directories
      if (
        entry.name === 'node_modules' ||
        entry.name === '.next' ||
        entry.name === 'legacy-admin' ||
        entry.name === 'migrations'
      ) {
        continue;
      }
      walkFiles(full, out);
    } else if (SCAN_EXTENSIONS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

export function scanTextForSecretViolations(
  relativePosixPath: string,
  content: string
): SecretScanViolation[] {
  const violations: SecretScanViolation[] = [];
  const lines = content.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];

    if (!PASSWORD_DENYLIST_ALLOW_FILES.has(relativePosixPath)) {
      for (const pattern of BANNED_PASSWORD_PATTERNS) {
        if (pattern.regex.test(line)) {
          violations.push({
            file: relativePosixPath,
            line: idx + 1,
            rule: pattern.name,
            snippet: line.trim().slice(0, 100),
          });
        }
      }
    }

    if (
      relativePosixPath.startsWith('scripts/') &&
      !LEGACY_ADMIN_ROLE_ALLOW_FILES.has(relativePosixPath) &&
      /\bROLES\.ADMIN\b/.test(line)
    ) {
      violations.push({
        file: relativePosixPath,
        line: idx + 1,
        rule: 'LEGACY_ADMIN_ROLE_IN_ACTIVE_SCRIPT',
        snippet: line.trim().slice(0, 100),
      });
    }
  }

  return violations;
}

export function runRepoSecretAndSeedAudit(repoRoot: string): SecretScanViolation[] {
  const violations: SecretScanViolation[] = [];

  // 1. Ensure prisma/seed.ts / seed.js do not exist without explicit production guard
  const prismaSeedCandidates = ['prisma/seed.ts', 'prisma/seed.js', 'prisma/seed.mjs'];
  for (const relPath of prismaSeedCandidates) {
    const absPath = path.join(repoRoot, relPath);
    if (fs.existsSync(absPath)) {
      const content = fs.readFileSync(absPath, 'utf8');
      if (!/NODE_ENV\s*===?\s*['"]production['"]/.test(content)) {
        violations.push({
          file: relPath,
          line: 1,
          rule: 'UNGUARDED_PRISMA_SEED_SCRIPT',
          snippet: 'Seed script exists without NODE_ENV=production abort guard.',
        });
      }
    }
  }

  // 2. Scan active src/, scripts/, and prisma/ source files
  for (const rootDir of SCAN_ROOTS) {
    const absRoot = path.join(repoRoot, rootDir);
    for (const absFile of walkFiles(absRoot)) {
      const relPosix = path.relative(repoRoot, absFile).replace(/\\/g, '/');
      const content = fs.readFileSync(absFile, 'utf8');
      violations.push(...scanTextForSecretViolations(relPosix, content));
    }
  }

  return violations;
}
