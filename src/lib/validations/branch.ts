import { z } from 'zod';

/**
 * Time format validation: HH:mm (24-hour)
 */
const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Phone validation: allows digits, spaces, dashes, parentheses, plus sign.
 * Intentionally permissive to support international formats.
 */
const phoneRegex = /^[+]?[\d\s\-()]{7,20}$/;

/**
 * Branch code: uppercase letters, digits, and hyphens only.
 */
const branchCodeRegex = /^[A-Z0-9][A-Z0-9-]*[A-Z0-9]$|^[A-Z0-9]$/;

export const createBranchSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { message: 'Branch name is required' })
    .max(100, { message: 'Branch name must be 100 characters or less' }),
  code: z
    .string()
    .trim()
    .min(1, { message: 'Branch code is required' })
    .max(20, { message: 'Branch code must be 20 characters or less' })
    .transform((val) => val.toUpperCase())
    .pipe(
      z.string().regex(branchCodeRegex, {
        message: 'Branch code must contain only uppercase letters, digits, and hyphens',
      })
    ),
  description: z
    .string()
    .trim()
    .max(500, { message: 'Description must be 500 characters or less' })
    .optional()
    .or(z.literal('')),
  address: z
    .string()
    .trim()
    .min(1, { message: 'Address is required' })
    .max(250, { message: 'Address must be 250 characters or less' }),
  city: z
    .string()
    .trim()
    .min(1, { message: 'City is required' })
    .max(100, { message: 'City must be 100 characters or less' }),
  state: z
    .string()
    .trim()
    .max(100, { message: 'State must be 100 characters or less' })
    .optional()
    .or(z.literal('')),
  postalCode: z
    .string()
    .trim()
    .max(20, { message: 'Postal code must be 20 characters or less' })
    .optional()
    .or(z.literal('')),
  phone: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .refine((val) => !val || phoneRegex.test(val), {
      message: 'Please enter a valid phone number',
    }),
  email: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .refine((val) => !val || z.string().email().safeParse(val).success, {
      message: 'Please enter a valid email address',
    }),
  openingTime: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .refine((val) => !val || timeRegex.test(val), {
      message: 'Opening time must be in HH:mm format (e.g. 09:00)',
    }),
  closingTime: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .refine((val) => !val || timeRegex.test(val), {
      message: 'Closing time must be in HH:mm format (e.g. 22:00)',
    }),
  deliveryEnabled: z.coerce.boolean().optional().default(true),
  pickupEnabled: z.coerce.boolean().optional().default(true),
  deliveryFee: z.coerce.number().int().min(0).max(500).optional().default(25),
  freeDeliveryAbove: z.coerce.number().int().min(0).max(5000).optional().default(399),
  minOrderValue: z.coerce.number().int().min(0).max(5000).optional().default(99),
  serviceArea: z
    .string()
    .trim()
    .max(250, { message: 'Service area must be 250 characters or less' })
    .optional()
    .or(z.literal('')),
  estimatedPickupMinutes: z.coerce.number().int().min(5).max(120).optional().default(15),
  estimatedDeliveryMinutes: z.coerce.number().int().min(10).max(180).optional().default(30),
  maxConcurrentOrders: z.coerce.number().int().min(1).max(200).optional().default(15),
  surgeExtraMinutesPerOrders: z.coerce.number().int().min(0).max(60).optional().default(5),
  slotLengthMinutes: z.coerce.number().int().min(5).max(60).optional().default(15),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  managerId: z.string().trim().nullable().optional(),
});

export const branchCapacitySchema = z.object({
  branchId: z.string().trim().min(1, 'Branch ID is required'),
  maxConcurrentOrders: z.coerce.number().int().min(1, 'Minimum 1 concurrent order').max(200, 'Maximum 200 concurrent orders'),
  surgeExtraMinutesPerOrders: z.coerce.number().int().min(0, 'Cannot be negative').max(60, 'Maximum 60 extra minutes'),
  slotLengthMinutes: z.coerce.number().int().refine((v) => [10, 15, 20, 30, 60].includes(v), {
    message: 'Slot length must be 10, 15, 20, 30, or 60 minutes',
  }),
});

export type BranchCapacityInput = z.infer<typeof branchCapacitySchema>;

/**
 * Update schema: allows updating all supported fields including code, status, and managerId.
 */
export const updateBranchSchema = createBranchSchema.partial().extend({
  name: z
    .string()
    .trim()
    .min(1, { message: 'Branch name is required' })
    .max(100, { message: 'Branch name must be 100 characters or less' }),
  address: z
    .string()
    .trim()
    .min(1, { message: 'Address is required' })
    .max(250, { message: 'Address must be 250 characters or less' }),
  city: z
    .string()
    .trim()
    .min(1, { message: 'City is required' })
    .max(100, { message: 'City must be 100 characters or less' }),
  code: z
    .string()
    .trim()
    .min(1, { message: 'Branch code is required' })
    .max(20, { message: 'Branch code must be 20 characters or less' })
    .transform((val) => val.toUpperCase())
    .pipe(
      z.string().regex(branchCodeRegex, {
        message: 'Branch code must contain only uppercase letters, digits, and hyphens',
      })
    )
    .optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  managerId: z.string().trim().nullable().optional(),
});

export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
