import type { Metadata } from 'next';
import { requireAuthentication } from '@/lib/auth/guards';
import { getCustomerPrivacySnapshot } from '@/lib/privacy/privacy-service';
import { AccountPrivacyClient } from '@/components/customer/account-privacy-client';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Privacy & Personal Data',
  description:
    'Manage your cookie and WhatsApp consents, export personal data JSON, or request DPDP account erasure.',
};

export default async function CustomerPrivacySettingsPage() {
  const user = await requireAuthentication('/account/privacy');
  const snapshot = await getCustomerPrivacySnapshot(user.id);

  return <AccountPrivacyClient initialSnapshot={snapshot} userEmail={user.email} />;
}
