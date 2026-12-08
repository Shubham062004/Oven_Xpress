import type { Metadata } from 'next';
import { requireAuthentication } from '@/lib/auth/guards';
import { ChangePasswordClient } from '@/components/profile/change-password-client';

export const metadata: Metadata = {
  title: 'Change Password',
  description: 'Update your account login password with enterprise-grade complexity standards.',
};

export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ force?: string }>;
}) {
  const user = await requireAuthentication('/profile/password');
  const resolved = await searchParams;
  const forceChange = resolved?.force === '1' || Boolean(user.mustChangePassword);

  return (
    <ChangePasswordClient
      userName={user.name}
      userRole={user.role}
      forceChange={forceChange}
    />
  );
}
