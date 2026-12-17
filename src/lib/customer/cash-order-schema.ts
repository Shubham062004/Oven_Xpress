import { z } from 'zod';

/**
 * Strict schema for JSON Pay-at-Counter / CASH order checkout.
 * Intentionally excludes online payment methods (UPI/ONLINE/CARD) to avoid any
 * interaction with Razorpay payment verification or webhooks.
 */
export const cashOrderSchema = z.object({
  branchId: z.string().trim().min(1, 'branchId is required'),
  orderType: z.enum(['DELIVERY', 'TAKEAWAY', 'DINE_IN']).default('TAKEAWAY'),
  tableNumber: z.string().trim().max(32).optional(),
  customerName: z.string().trim().min(2, 'customerName is required').max(100),
  customerPhone: z.string().trim().min(10, 'Valid phone number required').max(20),
  deliveryAddress: z.string().trim().max(300).optional(),
  deliveryNotes: z.string().trim().max(300).optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().trim().min(1),
        quantity: z.number().int().min(1).max(25),
        variantName: z.string().trim().max(80).optional(),
        addOnIds: z.array(z.string().trim().min(1)).max(20).optional(),
      })
    )
    .min(1, 'At least one cart item is required')
    .max(40),
  couponCode: z.string().trim().max(40).optional(),
  couponInstruction: z.string().trim().max(250).optional(),
  scheduledFor: z.string().trim().max(64).optional(),
  allowDuplicate: z.boolean().optional(),
  whatsappOptIn: z.boolean().optional(),
  buyerGstin: z.string().trim().max(20).optional(),
});

export type CashOrderInput = z.infer<typeof cashOrderSchema>;
