import { generateTemporaryEmployeePassword } from '@/lib/validations/employee';

export interface ResolvedDefaultPassword {
  password: string;
  source: 'ROLE_DEFAULT_ENV' | 'GENERATED_TEMP';
  envVarName: string | null;
}

function readEnvPassword(key: string): string | null {
  if (typeof process === 'undefined') return null;
  const val = process.env[key]?.trim();
  return val && val.length >= 8 ? val : null;
}

/**
 * Resolves the configured environment default password for a given role
 * (`SEED_OWNER_PASSWORD`, `SEED_MANAGER_PASSWORD`, `SEED_STAFF_PASSWORD`,
 * `DEFAULT_EMPLOYEE_PASSWORD`, `SEED_CUSTOMER_PASSWORD`).
 * Never embeds hardcoded passwords in source code.
 */
export function resolveConfiguredRoleDefaultPassword(
  roleName: string,
  envLookup: (key: string) => string | null = readEnvPassword
): { password: string; envVarName: string } | null {
  const upper = (roleName || '').trim().toUpperCase();

  if (upper === 'OWNER') {
    const pwd = envLookup('SEED_OWNER_PASSWORD');
    return pwd ? { password: pwd, envVarName: 'SEED_OWNER_PASSWORD' } : null;
  }

  if (upper === 'MANAGER') {
    const managerPwd = envLookup('SEED_MANAGER_PASSWORD');
    if (managerPwd) {
      return { password: managerPwd, envVarName: 'SEED_MANAGER_PASSWORD' };
    }
    const empFallback = envLookup('DEFAULT_EMPLOYEE_PASSWORD');
    return empFallback
      ? { password: empFallback, envVarName: 'DEFAULT_EMPLOYEE_PASSWORD' }
      : null;
  }

  if (upper === 'STAFF') {
    const staffPwd = envLookup('SEED_STAFF_PASSWORD');
    if (staffPwd) {
      return { password: staffPwd, envVarName: 'SEED_STAFF_PASSWORD' };
    }
    const empFallback = envLookup('DEFAULT_EMPLOYEE_PASSWORD');
    return empFallback
      ? { password: empFallback, envVarName: 'DEFAULT_EMPLOYEE_PASSWORD' }
      : null;
  }

  if (upper === 'CUSTOMER') {
    const custPwd = envLookup('SEED_CUSTOMER_PASSWORD');
    if (custPwd) {
      return { password: custPwd, envVarName: 'SEED_CUSTOMER_PASSWORD' };
    }
    const custFallback = envLookup('DEFAULT_CUSTOMER_PASSWORD');
    return custFallback
      ? { password: custFallback, envVarName: 'DEFAULT_CUSTOMER_PASSWORD' }
      : null;
  }

  return null;
}

/**
 * Resolves the password used when an Owner clicks "Reset to Default Password"
 * in User Management. Falls back to a high-entropy temporary password if the
 * role's SEED_*_PASSWORD environment variable is unset.
 */
export function resolveResetToDefaultPasswordForRole(
  roleName: string,
  envLookup?: (key: string) => string | null
): ResolvedDefaultPassword {
  const configured = resolveConfiguredRoleDefaultPassword(roleName, envLookup);
  if (configured) {
    return {
      password: configured.password,
      source: 'ROLE_DEFAULT_ENV',
      envVarName: configured.envVarName,
    };
  }

  return {
    password: generateTemporaryEmployeePassword(),
    source: 'GENERATED_TEMP',
    envVarName: null,
  };
}
