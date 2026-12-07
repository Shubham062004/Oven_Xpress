import { redirect } from 'next/navigation';
import { requireAuthentication } from '@/lib/auth/guards';
import { getRoleHomePath } from '@/lib/permissions/definitions';

export default async function DashboardRedirectPage() {
  const user = await requireAuthentication('/dashboard');
  redirect(getRoleHomePath(user.role));
}
