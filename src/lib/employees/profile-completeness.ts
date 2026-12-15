/**
 * Helpers for employee onboarding profile completeness and full-name splitting.
 * Pure TypeScript — safe to import in both Server and Client components.
 */

export interface EmployeeProfileCompletenessInput {
  dateOfBirth?: Date | string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
}

export const EMPLOYEE_PROFILE_FIELD_LABELS = {
  dateOfBirth: 'Date of Birth',
  address: 'Residential Address',
  emergencyContactName: 'Emergency Contact Name',
  emergencyContactPhone: 'Emergency Contact Phone',
} as const;

/**
 * Splits a single "Full Name" string into firstName and lastName
 * while tolerating single-word names cleanly.
 */
export function splitEmployeeFullName(fullName: string): {
  firstName: string;
  lastName: string;
} {
  const cleaned = fullName.trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { firstName: '', lastName: '' };
  }
  const firstSpace = cleaned.indexOf(' ');
  if (firstSpace === -1) {
    return { firstName: cleaned, lastName: '' };
  }
  return {
    firstName: cleaned.slice(0, firstSpace).trim(),
    lastName: cleaned.slice(firstSpace + 1).trim(),
  };
}

/**
 * Returns human-readable labels for personal fields that staff fill from Edit Profile.
 * Returns an empty array when the employee record is null/undefined (e.g. corporate Owner)
 * or when all personal fields are filled.
 */
export function getMissingEmployeeProfileFields(
  employee?: EmployeeProfileCompletenessInput | null
): string[] {
  if (!employee) return [];

  const missing: string[] = [];
  if (!employee.dateOfBirth) {
    missing.push(EMPLOYEE_PROFILE_FIELD_LABELS.dateOfBirth);
  }
  if (!employee.address || employee.address.trim().length === 0) {
    missing.push(EMPLOYEE_PROFILE_FIELD_LABELS.address);
  }
  if (
    !employee.emergencyContactName ||
    employee.emergencyContactName.trim().length === 0
  ) {
    missing.push(EMPLOYEE_PROFILE_FIELD_LABELS.emergencyContactName);
  }
  if (
    !employee.emergencyContactPhone ||
    employee.emergencyContactPhone.trim().length === 0
  ) {
    missing.push(EMPLOYEE_PROFILE_FIELD_LABELS.emergencyContactPhone);
  }
  return missing;
}

export function isEmployeeProfileComplete(
  employee?: EmployeeProfileCompletenessInput | null
): boolean {
  return getMissingEmployeeProfileFields(employee).length === 0;
}
