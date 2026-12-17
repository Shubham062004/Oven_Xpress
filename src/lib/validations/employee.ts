import { z } from 'zod';
import {
  isValidIndianMobile,
  normalizeEmailAddress,
  normalizeIndianPhone,
} from '@/lib/utils/phone';

/**
 * Generates a high-entropy random temporary initial password satisfying strongPasswordSchema
 * whenever an explicit password or DEFAULT_EMPLOYEE_PASSWORD env var is not supplied.
 * Never embeds any static hardcoded default password in source code.
 */
export function generateTemporaryEmployeePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '!@#$%^&*';
  const all = upper + lower + digits + special;

  const bytes = new Uint8Array(14);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  const chars = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    special[bytes[3] % special.length],
  ];
  for (let i = 4; i < bytes.length; i++) {
    chars.push(all[bytes[i] % all.length]);
  }
  // Fisher-Yates shuffle with remaining entropy
  for (let i = chars.length - 1; i > 0; i--) {
    const j = bytes[i % bytes.length] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function resolveEmployeeInitialPassword(roleName?: string): string {
  const upper = (roleName || '').trim().toUpperCase();
  if (typeof process !== 'undefined') {
    if (upper === 'MANAGER') {
      const managerPwd = process.env.SEED_MANAGER_PASSWORD?.trim();
      if (managerPwd && managerPwd.length >= 8) return managerPwd;
    }
    if (upper === 'STAFF') {
      const staffPwd = process.env.SEED_STAFF_PASSWORD?.trim();
      if (staffPwd && staffPwd.length >= 8) return staffPwd;
    }
    const envPwd = process.env.DEFAULT_EMPLOYEE_PASSWORD?.trim();
    if (envPwd && envPwd.length >= 8) {
      return envPwd;
    }
  }
  return generateTemporaryEmployeePassword();
}

/**
 * Dynamically resolved per-runtime onboarding initial password (never hardcoded).
 */
export const DEFAULT_EMPLOYEE_INITIAL_PASSWORD = generateTemporaryEmployeePassword();

export const APPROVED_DESIGNATIONS = [
  'Kitchen',
  'Delivery',
  'Branch Manager',
  'Cleaner',
] as const;

export type ApprovedDesignation = (typeof APPROVED_DESIGNATIONS)[number];

const INDIAN_MOBILE_ERR = 'Please enter a valid 10-digit mobile number starting with 6-9';

/**
 * Employee code: uppercase letters, digits, and hyphens only (e.g. EMP-0001).
 */
const employeeCodeRegex = /^[A-Z0-9][A-Z0-9-]*[A-Z0-9]$|^[A-Z0-9]$/;

export const baseEmployeeSchema = z.object({
  // Personal
  firstName: z
    .string()
    .trim()
    .min(1, { message: 'Name is required' })
    .max(50, { message: 'First name must be 50 characters or less' }),
  lastName: z
    .string()
    .trim()
    .max(50, { message: 'Last name must be 50 characters or less' })
    .optional()
    .default(''),
  phone: z
    .string()
    .trim()
    .min(1, { message: 'Phone number is required' })
    .refine((val) => isValidIndianMobile(val), {
      message: INDIAN_MOBILE_ERR,
    })
    .transform((val) => normalizeIndianPhone(val) ?? val),
  email: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .refine((val) => !val || z.string().email().safeParse(val).success, {
      message: 'Please enter a valid email address',
    })
    .transform((val) => (val ? normalizeEmailAddress(val) : '')),
  dateOfBirth: z
    .string()
    .trim()
    .optional()
    .or(z.literal('')),
  address: z
    .string()
    .trim()
    .max(250, { message: 'Address must be 250 characters or less' })
    .optional()
    .or(z.literal('')),

  // Employment
  employeeCode: z
    .string()
    .trim()
    .min(2, { message: 'Employee code is required (at least 2 characters)' })
    .max(20, { message: 'Employee code must be 20 characters or less' })
    .transform((val) => val.toUpperCase())
    .pipe(
      z.string().regex(employeeCodeRegex, {
        message: 'Employee code must contain only uppercase letters, digits, and hyphens',
      })
    ),
  designation: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .default('Unassigned'),
  branchId: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .nullable(),
  joiningDate: z
    .string()
    .trim()
    .min(1, { message: 'Joining date is required' }),
  employmentStatus: z
    .enum(['ACTIVE', 'INACTIVE'], {
      message: 'Employment status must be ACTIVE or INACTIVE',
    })
    .default('ACTIVE'),

  // Compensation
  salary: z.coerce
    .number({ message: 'Salary must be a valid number' })
    .min(0, { message: 'Salary cannot be negative' }),
  salaryType: z.enum(['MONTHLY', 'DAILY', 'HOURLY'], {
    message: 'Salary type must be MONTHLY, DAILY, or HOURLY',
  }).default('MONTHLY'),

  // Emergency Contact
  emergencyContactName: z
    .string()
    .trim()
    .max(100, { message: 'Emergency contact name must be 100 characters or less' })
    .optional()
    .or(z.literal('')),
  emergencyContactPhone: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .refine((val) => !val || isValidIndianMobile(val), {
      message: INDIAN_MOBILE_ERR,
    })
    .transform((val) => (val ? (normalizeIndianPhone(val) ?? val) : '')),

  // Optional System User Account Linking
  userId: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .nullable(),

  // Create System Login Account (Optional inline account creation)
  createLoginAccount: z.boolean().optional(),
  loginEmail: z
    .string()
    .trim()
    .optional()
    .or(z.literal('')),
  loginPassword: z
    .string()
    .optional()
    .or(z.literal('')),
  confirmPassword: z
    .string()
    .optional()
    .or(z.literal('')),
});

export const createEmployeeSchema = baseEmployeeSchema.superRefine((data, ctx) => {
  const shouldCreateLogin =
    data.createLoginAccount !== false && Boolean(data.loginEmail || data.email);

  if (data.createLoginAccount === true && !data.loginEmail && !data.email) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['email'],
      message: 'Email address is required to create the staff login account',
    });
  }

  if (shouldCreateLogin) {
    const targetEmail = (data.loginEmail || data.email || '').trim();
    if (!targetEmail || !z.string().email().safeParse(targetEmail).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'A valid email address is required for system login credentials',
      });
    }

    const effectivePwd = data.loginPassword || resolveEmployeeInitialPassword();
    if (effectivePwd.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['loginPassword'],
        message: 'Default password must be at least 8 characters long',
      });
    }

    if (
      data.confirmPassword !== undefined &&
      data.confirmPassword.length > 0 &&
      data.confirmPassword !== effectivePwd
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Password confirmation does not match',
      });
    }
  }
});

/**
 * Update schema: employeeCode is immutable after creation.
 */
export const updateEmployeeSchema = baseEmployeeSchema
  .omit({ employeeCode: true })
  .superRefine((data, ctx) => {
    if (data.createLoginAccount) {
      if (!data.loginEmail || !z.string().email().safeParse(data.loginEmail).success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['loginEmail'],
          message: 'A valid email address is required for system login credentials',
        });
      }

      if (!data.loginPassword || data.loginPassword.length < 8) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['loginPassword'],
          message: 'Temporary password must be at least 8 characters long',
        });
      }

      if (data.confirmPassword !== undefined && data.confirmPassword !== data.loginPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmPassword'],
          message: 'Password confirmation does not match',
        });
      }
    }
  });

/**
 * Schema for resetting an employee's system password
 */
export const resetEmployeePasswordSchema = z
  .object({
    employeeId: z.string().min(1, 'Employee ID is required'),
    newPassword: z.string().min(8, 'Password must be at least 8 characters long'),
    confirmPassword: z.string().min(8, 'Password confirmation is required'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

/**
 * Schema for creating a system login account for an existing employee
 */
export const createLoginAccountSchema = z
  .object({
    employeeId: z.string().min(1, 'Employee ID is required'),
    email: z.string().email('Please enter a valid login email address'),
    password: z.string().min(8, 'Password must be at least 8 characters long'),
    confirmPassword: z.string().min(8, 'Password confirmation is required'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

/**
 * Filter schema for searching and filtering employees
 */
export const employeeFilterSchema = z.object({
  search: z.string().optional(),
  branchId: z.string().optional(),
  designation: z.string().optional(),
});

export const assignBranchWorkSchema = z.object({
  employeeId: z.string().min(1, 'Employee ID is required'),
  branchId: z.string().min(1, 'Please select a branch'),
  designation: z.string().min(1, 'Please select or enter a job designation/work'),
});

/**
 * Streamlined 6-field schema for "Add New Employee" and "Mass Hire" rows:
 * Owner provides Name, Email, Phone, Employee ID, Date of Joining, Salary.
 * Remaining personal details (DOB, residential address, emergency contact) are completed by staff from Edit Profile.
 */
export const quickEmployeeInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { message: 'Name is required' })
    .max(100, { message: 'Name must be 100 characters or less' }),
  email: z
    .string()
    .trim()
    .min(1, { message: 'Email address is required' })
    .email({ message: 'Please enter a valid email address' })
    .transform((val) => normalizeEmailAddress(val)),
  phone: z
    .string()
    .trim()
    .min(1, { message: 'Phone number is required' })
    .refine((val) => isValidIndianMobile(val), {
      message: INDIAN_MOBILE_ERR,
    })
    .transform((val) => normalizeIndianPhone(val) ?? val),
  employeeCode: z
    .string()
    .trim()
    .min(2, { message: 'Employee ID is required (at least 2 characters)' })
    .max(20, { message: 'Employee ID must be 20 characters or less' })
    .transform((val) => val.toUpperCase())
    .pipe(
      z.string().regex(employeeCodeRegex, {
        message: 'Employee ID must contain only uppercase letters, digits, and hyphens',
      })
    ),
  joiningDate: z
    .string()
    .trim()
    .min(1, { message: 'Date of joining is required' }),
  salary: z.coerce
    .number({ message: 'Salary must be a valid number' })
    .min(0, { message: 'Salary cannot be negative' }),
});

export const massHireSchema = z
  .array(quickEmployeeInputSchema)
  .min(1, { message: 'Please add at least one employee row' })
  .max(100, { message: 'You can hire up to 100 employees per batch' });

export const massFireSchema = z.object({
  employeeIds: z
    .array(z.string().min(1))
    .min(1, { message: 'Select at least one employee to fire' })
    .max(100, { message: 'You can process up to 100 employees per batch' }),
  mode: z.enum(['DEACTIVATE', 'REMOVE']).default('DEACTIVATE'),
  reason: z
    .string()
    .trim()
    .max(250, { message: 'Reason must be 250 characters or less' })
    .optional(),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;
export type EmployeeFilterInput = z.infer<typeof employeeFilterSchema>;
export type AssignBranchWorkInput = z.infer<typeof assignBranchWorkSchema>;
export type QuickEmployeeInput = z.infer<typeof quickEmployeeInputSchema>;
export type MassFireInput = z.infer<typeof massFireSchema>;
export type ResetEmployeePasswordInput = z.infer<typeof resetEmployeePasswordSchema>;
export type CreateLoginAccountInput = z.infer<typeof createLoginAccountSchema>;
