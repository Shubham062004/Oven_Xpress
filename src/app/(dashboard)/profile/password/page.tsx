import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { validateSession } from '@/lib/auth/session';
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
  const sessionResult = await validateSession();
  if (!sessionResult.user) {
    redirect('/staff/login');
  }

  const user = sessionResult.user;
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
