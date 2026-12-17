'use server';

import { revalidatePath } from 'next/cache';
import { ConsentPurpose } from '@prisma/client';
import { requireAuthentication } from '@/lib/auth/guards';
import {
  anonymizeCustomerAccount,
  exportCustomerPersonalData,
  getCustomerPrivacySnapshot,
  recordConsentChoices,
} from './privacy-service';

export async function updateCustomerPrivacyConsentsAction(input: {
  analytics: boolean;
  whatsappUpdates: boolean;
  marketing: boolean;
}) {
  const user = await requireAuthentication('/account/privacy');

  await recordConsentChoices({
    userId: user.id,
    choices: {
      [ConsentPurpose.ESSENTIAL]: true,
      [ConsentPurpose.ANALYTICS]: Boolean(input.analytics),
      [ConsentPurpose.WHATSAPP_UPDATES]: Boolean(input.whatsappUpdates),
      [ConsentPurpose.MARKETING]: Boolean(input.marketing),
    },
  });

  revalidatePath('/account/privacy');
  revalidatePath('/account');
  revalidatePath('/account/profile');
  revalidatePath('/checkout');

  const snapshot = await getCustomerPrivacySnapshot(user.id);
  return { success: true, snapshot };
}

export async function downloadCustomerPersonalDataAction() {
  const user = await requireAuthentication('/account/privacy');
  const exportResult = await exportCustomerPersonalData(user.id);
  return {
    success: true,
    ...exportResult,
  };
}

export async function deleteMyCustomerAccountAction(confirmationText: string) {
  const user = await requireAuthentication('/account/privacy');
  return anonymizeCustomerAccount({
    userId: user.id,
    confirmationText,
  });
}
