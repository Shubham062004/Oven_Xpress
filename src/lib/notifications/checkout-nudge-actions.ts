'use server';

import { recordCheckoutIntent } from './checkout-nudge-service';

export async function recordCheckoutIntentAction(params: {
  branchId: string;
  branchSlug: string;
  sessionKey: string;
  customerPhone?: string | null;
  whatsappOptIn?: boolean;
  itemCount: number;
  subtotalInr: number;
}): Promise<{ recorded: boolean }> {
  return recordCheckoutIntent(params);
}
