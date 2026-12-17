'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import {
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Globe,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  ShieldAlert,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  type ProfileDetails,
  acknowledgeAllSecurityEventsAction,
  acknowledgeSecurityEventAction,
  changePasswordAction,
  revokeOtherSessionsAction,
  updateProfileAction,
} from '@/lib/profile/profile-actions';
import { updateUserPreferencesAction } from '@/lib/settings/actions';
import { logoutAction } from '@/lib/auth/actions';
import { MfaSecurityCard } from '@/components/profile/mfa-security-card';
import { sanitizePhoneInput } from '@/lib/utils/phone';
import { cn } from '@/lib/utils';

interface ProfileClientProps {
  initialData: ProfileDetails;
  initialTab?: string;
  allBranches?: { id: string; name: string }[];
}

const DATE_RANGE_LABELS: Record<string, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
};

const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  MANAGER: 'Branch Manager',
  STAFF: 'Staff',
  CUSTOMER: 'Customer',
};

const SESSIONS_PER_PAGE = 5;
const INITIAL_EVENTS_SHOWN = 5;

function getInitials(name?: string): string {
  if (!name) return 'OX';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function formatShortDate(value: Date | string): string {
  return new Date(value).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatIstDateTime(value: Date | string): string {
  return new Date(value).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatIstTimeOnly(value: Date | string): string {
  return new Date(value).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function parseDevice(userAgent?: string | null): { name: string; isMobile: boolean } {
  if (!userAgent) return { name: 'Unknown device', isMobile: false };
  const ua = userAgent.toLowerCase();
  const isMobile =
    ua.includes('mobile') || ua.includes('android') || ua.includes('iphone');

  let browser = 'Browser';
  if (ua.includes('brave')) browser = 'Brave';
  else if (ua.includes('edg')) browser = 'Edge';
  else if (ua.includes('chrome')) browser = 'Chrome';
  else if (ua.includes('firefox')) browser = 'Firefox';
  else if (ua.includes('safari') && !ua.includes('chrome')) browser = 'Safari';

  let os = 'Desktop';
  if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('macintosh') || ua.includes('mac os')) os = 'macOS';
  else if (ua.includes('linux') && !ua.includes('android')) os = 'Linux';
  else if (ua.includes('android')) os = 'Android';
  else if (ua.includes('ios') || ua.includes('iphone')) os = 'iOS';

  return { name: `${browser} on ${os}`, isMobile };
}

function formatActionLabel(action: string): string {
  switch (action) {
    case 'AUTH_LOGIN':
      return 'Sign in';
    case 'AUTH_LOGOUT':
      return 'Sign out';
    case 'PASSWORD_CHANGED':
      return 'Password';
    case 'PROFILE_UPDATED':
      return 'Profile';
    case 'ATTENDANCE_MARKED':
      return 'Check-in';
    case 'ATTENDANCE_UPDATED':
      return 'Attendance';
    case 'OTHER_SESSIONS_REVOKED':
      return 'Sessions';
    default:
      return action
        .toLowerCase()
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

function getActionImportanceWeight(action: string): number {
  const upper = action.toUpperCase();
  if (
    upper === 'PASSWORD_CHANGED' ||
    upper === 'OTHER_SESSIONS_REVOKED' ||
    upper === 'USER_DEACTIVATED'
  ) {
    return 0;
  }
  if (upper.startsWith('ATTENDANCE_') || upper.startsWith('PROFILE_')) {
    return 1;
  }
  if (upper.startsWith('ORDER_')) {
    return 2;
  }
  if (upper !== 'AUTH_LOGIN' && upper !== 'AUTH_LOGOUT') {
    return 3;
  }
  return 4;
}

function cleanEventDescription(desc: string): string {
  // Remove repetitive "User Staff 201 (staff201@gmail.com) " prefix from audit strings
  const stripped = desc.replace(/^User\s+[^(\n]+\([^)]+\)\s+/i, '').trim();
  const formatted = stripped || desc.trim();
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function ProfileClient({
  initialData,
  initialTab = 'overview',
  allBranches = [],
}: ProfileClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryTab = searchParams.get('tab') || initialTab;

  const validTabs = ['overview', 'edit', 'security', 'preferences', 'account'];
  const initialActiveTab = validTabs.includes(queryTab)
    ? queryTab === 'account'
      ? 'overview'
      : queryTab
    : 'overview';

  const [tab, setTab] = useState<string>(initialActiveTab);
  const [profileData, setProfileData] = useState<ProfileDetails>(initialData);
  const [isPending, startTransition] = useTransition();
  const { theme, setTheme } = useTheme();

  const nameParts = (profileData.user.name || '').trim().split(/\s+/);
  const initialFirstName = nameParts[0] || '';
  const initialLastName = nameParts.slice(1).join(' ') || '';

  // Edit Profile form state
  const [firstName, setFirstName] = useState(initialFirstName);
  const [lastName, setLastName] = useState(initialLastName);
  const [phone, setPhone] = useState(profileData.user.phone || '');
  const [avatarUrl, setAvatarUrl] = useState(profileData.user.avatarUrl || '');
  const [dateOfBirth, setDateOfBirth] = useState(
    profileData.employee?.dateOfBirth
      ? new Date(profileData.employee.dateOfBirth).toISOString().split('T')[0]
      : ''
  );
  const [address, setAddress] = useState(profileData.employee?.address || '');
  const [emergencyContactName, setEmergencyContactName] = useState(
    profileData.employee?.emergencyContactName || ''
  );
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(
    profileData.employee?.emergencyContactPhone || ''
  );
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Preferences state
  const [tableDensity, setTableDensity] = useState(
    profileData.preferences.tableDensity || 'comfortable'
  );
  const [defaultDateRange, setDefaultDateRange] = useState(
    profileData.preferences.defaultDateRange || '30d'
  );
  const [preferredBranchId, setPreferredBranchId] = useState<string | null>(
    profileData.preferences.preferredBranchId
  );

  // Past sessions: all timelines collapsed by default + paginated
  const [expandedSessionIds, setExpandedSessionIds] = useState<
    Record<string, boolean>
  >({});
  const [showAllEventsIds, setShowAllEventsIds] = useState<
    Record<string, boolean>
  >({});
  const [sessionPage, setSessionPage] = useState(1);

  const toggleSessionRow = (id: string) => {
    setExpandedSessionIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleShowAllEvents = (id: string) => {
    setShowAllEventsIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleTabChange = (newTab: string) => {
    setTab(newTab);
    router.replace(`${pathname || '/profile'}?tab=${newTab}`, { scroll: false });
  };

  // Password complexity rules
  const hasMinLength = newPassword.length >= 8;
  const hasUppercase = /[A-Z]/.test(newPassword);
  const hasLowercase = /[a-z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const hasSpecial = /[^A-Za-z0-9]/.test(newPassword);
  const isDifferent =
    currentPassword !== '' && newPassword !== '' && currentPassword !== newPassword;
  const passwordsMatch = newPassword !== '' && newPassword === confirmPassword;

  const isPasswordFormValid =
    hasMinLength &&
    hasUppercase &&
    hasLowercase &&
    hasNumber &&
    hasSpecial &&
    isDifferent &&
    passwordsMatch &&
    currentPassword.length > 0;

  const otherSessionsCount = profileData.activeSessions.filter(
    (s) => !s.isCurrent
  ).length;
  const isStaffOnly = profileData.user.role.toUpperCase() === 'STAFF';
  const isOwnerUser = profileData.user.role.toUpperCase() === 'OWNER';
  const missingFields = profileData.employee?.missingFields ?? [];
  const unresolvedOwnEvents = profileData.securityEvents.filter(
    (e) => e.isFlagged && !e.isAcknowledged
  );
  const unresolvedSystemEvents = isOwnerUser
    ? profileData.systemSecurityEvents.filter((e) => e.isFlagged && !e.isAcknowledged)
    : [];
  const totalUnresolvedSecurityCount = isOwnerUser
    ? new Set([...unresolvedOwnEvents, ...unresolvedSystemEvents].map((e) => e.id)).size
    : unresolvedOwnEvents.length;

  const totalSessionPages = Math.max(
    1,
    Math.ceil(profileData.pastSessions.length / SESSIONS_PER_PAGE)
  );
  const safeSessionPage = Math.min(sessionPage, totalSessionPages);
  const paginatedPastSessions = useMemo(() => {
    const start = (safeSessionPage - 1) * SESSIONS_PER_PAGE;
    return profileData.pastSessions.slice(start, start + SESSIONS_PER_PAGE);
  }, [profileData.pastSessions, safeSessionPage]);

  // Avatar upload handler
  const handleAvatarFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please upload a JPG, PNG, or WEBP image.');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error('Photo size cannot exceed 2 MB.');
      return;
    }

    setIsUploadingAvatar(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch('/api/uploads/avatar', {
        method: 'POST',
        body: formData,
      });
      const res = await response.json();
      if (!response.ok || !res.success) {
        throw new Error(res.error || 'Failed to upload photo.');
      }

      setAvatarUrl(res.url);
      const updateResult = await updateProfileAction({
        firstName,
        lastName,
        phone,
        avatarUrl: res.url,
      });

      if (updateResult.success) {
        setProfileData((prev) => ({
          ...prev,
          user: { ...prev.user, avatarUrl: res.url },
        }));
        toast.success('Profile photo updated.');
        router.refresh();
      } else {
        toast.error(updateResult.error || 'Failed to save photo.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    setIsUploadingAvatar(true);
    try {
      const updateResult = await updateProfileAction({
        firstName,
        lastName,
        phone,
        avatarUrl: null,
      });
      if (updateResult.success) {
        setAvatarUrl('');
        setProfileData((prev) => ({
          ...prev,
          user: { ...prev.user, avatarUrl: null },
        }));
        toast.success('Profile photo removed.');
        router.refresh();
      } else {
        toast.error(updateResult.error || 'Failed to remove photo.');
      }
    } catch {
      toast.error('Failed to remove photo.');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleProfileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim()) {
      toast.error('First name is required.');
      return;
    }

    startTransition(async () => {
      const res = await updateProfileAction({
        firstName,
        lastName,
        phone,
        avatarUrl,
        ...(profileData.employee
          ? {
              dateOfBirth: dateOfBirth || null,
              address: address || null,
              emergencyContactName: emergencyContactName || null,
              emergencyContactPhone: emergencyContactPhone || null,
            }
          : {}),
      });

      if (!res.success) {
        toast.error(res.error || 'Failed to update profile.');
        return;
      }

      const updatedFullName = `${firstName.trim()} ${lastName.trim()}`.trim();
      setProfileData((prev) => ({
        ...prev,
        user: {
          ...prev.user,
          name: updatedFullName,
          phone: res.data?.phone || null,
          avatarUrl: res.data?.avatarUrl || null,
          updatedAt: new Date(),
        },
        employee: prev.employee
          ? {
              ...prev.employee,
              firstName: firstName.trim(),
              lastName: lastName.trim(),
              phone: res.data?.phone || prev.employee.phone,
              dateOfBirth: res.data?.dateOfBirth ?? prev.employee.dateOfBirth,
              address: res.data?.address ?? null,
              emergencyContactName: res.data?.emergencyContactName ?? null,
              emergencyContactPhone: res.data?.emergencyContactPhone ?? null,
              missingFields: res.data?.missingFields ?? [],
            }
          : null,
      }));

      toast.success('Profile updated.');
      router.refresh();
    });
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPasswordFormValid) {
      toast.error('Please satisfy all password requirements.');
      return;
    }

    startTransition(async () => {
      const res = await changePasswordAction({
        currentPassword,
        newPassword,
        confirmPassword,
      });

      if (!res.success) {
        toast.error(res.error || 'Failed to update password.');
        return;
      }

      toast.success('Password updated. Other sessions signed out.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setProfileData((prev) => ({
        ...prev,
        user: {
          ...prev.user,
          passwordChangedAt: new Date(),
          mustChangePassword: false,
        },
        activeSessions: prev.activeSessions.filter((s) => s.isCurrent),
      }));
      router.refresh();
    });
  };

  const handleRevokeOtherSessions = () => {
    startTransition(async () => {
      const res = await revokeOtherSessionsAction();
      if (!res.success) {
        toast.error(res.error || 'Failed to sign out other sessions.');
        return;
      }

      const count = res.data?.revokedCount || 0;
      toast.success(`Signed out of ${count} other session${count === 1 ? '' : 's'}.`);
      setProfileData((prev) => ({
        ...prev,
        activeSessions: prev.activeSessions.filter((s) => s.isCurrent),
      }));
      router.refresh();
    });
  };

  const handleAcknowledgeEvent = (eventId: string) => {
    startTransition(async () => {
      const res = await acknowledgeSecurityEventAction(eventId);
      if (res.success) {
        const ackIso = new Date().toISOString();
        setProfileData((prev) => ({
          ...prev,
          securityEvents: prev.securityEvents.map((ev) =>
            ev.id === eventId ? { ...ev, isAcknowledged: true, acknowledgedAt: ackIso } : ev
          ),
          systemSecurityEvents: prev.systemSecurityEvents.map((ev) =>
            ev.id === eventId ? { ...ev, isAcknowledged: true, acknowledgedAt: ackIso } : ev
          ),
        }));
        toast.success('Security alert acknowledged.');
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to acknowledge alert.');
      }
    });
  };

  const handleAcknowledgeAllEvents = () => {
    startTransition(async () => {
      const res = await acknowledgeAllSecurityEventsAction();
      if (res.success) {
        const ackIso = new Date().toISOString();
        setProfileData((prev) => ({
          ...prev,
          securityEvents: prev.securityEvents.map((ev) => ({
            ...ev,
            isAcknowledged: true,
            acknowledgedAt: ev.acknowledgedAt ?? ackIso,
          })),
          systemSecurityEvents: prev.systemSecurityEvents.map((ev) => ({
            ...ev,
            isAcknowledged: true,
            acknowledgedAt: ev.acknowledgedAt ?? ackIso,
          })),
        }));
        toast.success('All security alerts marked as reviewed.');
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to mark alerts as reviewed.');
      }
    });
  };

  const handlePreferencesSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateUserPreferencesAction({
        theme: (theme as 'light' | 'dark' | 'system') || 'system',
        tableDensity: tableDensity as 'compact' | 'comfortable',
        defaultDateRange: defaultDateRange as
          | 'today'
          | 'yesterday'
          | '7d'
          | '30d'
          | '90d',
        preferredBranchId: preferredBranchId || null,
      });

      if (!res.success) {
        toast.error(res.error || 'Failed to save preferences.');
        return;
      }

      toast.success('Preferences saved.');
      router.refresh();
    });
  };

  const roleLabel =
    ROLE_LABELS[profileData.user.role.toUpperCase()] ?? profileData.user.role;
  const designationOrRole = profileData.employee?.designation
    ? `${roleLabel} · ${profileData.employee.designation}`
    : roleLabel;
  const branchText = profileData.employee
    ? profileData.employee.branch?.name ?? 'Unassigned'
    : 'All branches';

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-12">
      {/* Compact Profile Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-border/70">
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <div className="relative shrink-0">
            <div className="size-16 rounded-full border border-border bg-primary/10 text-primary text-lg font-bold flex items-center justify-center overflow-hidden">
              {profileData.user.avatarUrl ? (
                <Image
                  src={profileData.user.avatarUrl}
                  alt={profileData.user.name}
                  width={64}
                  height={64}
                  className="size-full object-cover"
                  unoptimized
                />
              ) : (
                getInitials(profileData.user.name)
              )}
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploadingAvatar}
              aria-label="Upload profile photo"
              title="Upload photo"
              className="absolute -bottom-0.5 -right-0.5 size-6 rounded-full bg-card border border-border text-foreground hover:border-primary hover:text-primary flex items-center justify-center shadow-xs transition-colors cursor-pointer"
            >
              {isUploadingAvatar ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Camera className="size-3" />
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleAvatarFileSelected}
            />
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold tracking-tight text-foreground truncate">
                {profileData.user.name}
              </h1>
              <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-muted text-foreground border border-border/70">
                {designationOrRole}
              </span>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md border',
                  profileData.user.isActive
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                    : 'bg-destructive/10 text-destructive border-destructive/30'
                )}
              >
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    profileData.user.isActive ? 'bg-emerald-500' : 'bg-destructive'
                  )}
                />
                {profileData.user.isActive ? 'Active' : 'Inactive'}
              </span>
            </div>

            <p className="text-xs sm:text-sm text-muted-foreground truncate">
              {profileData.user.email}
              {profileData.user.phone ? ` · ${profileData.user.phone}` : ''}
              {` · ${branchText}`}
            </p>
          </div>
        </div>

        <form action={logoutAction} className="shrink-0 self-start sm:self-center">
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="h-8 px-2.5 text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1.5 cursor-pointer"
          >
            <LogOut className="size-3.5" />
            <span>Logout</span>
          </Button>
        </form>
      </header>

      {/* Suspicious Activity Alert Banner */}
      {totalUnresolvedSecurityCount > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/45 bg-destructive/10 px-4 py-3 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="size-4 shrink-0 text-destructive mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold text-destructive">
                Suspicious Login Activity Flagged ({totalUnresolvedSecurityCount} unreviewed)
              </p>
              <p className="text-foreground/90">
                {isOwnerUser
                  ? 'Failed login lockouts or flagged Owner recovery resets were detected. Review captured IP, device, and system details in Active Security & History.'
                  : 'Repeated failed login attempts locked your account for 5 minutes. Review device/IP details and change your password if this wasn’t you.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {tab !== 'security' && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => handleTabChange('security')}
                className="h-7 px-2.5 text-xs"
              >
                Inspect Activity
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={handleAcknowledgeAllEvents}
              className="h-7 px-2.5 text-xs bg-background/80"
            >
              Mark Reviewed
            </Button>
          </div>
        </div>
      )}

      {/* Compact Profile Completion Notification */}
      {missingFields.length > 0 && tab !== 'edit' && (
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs"
          title={`Missing: ${missingFields.join(', ')}`}
        >
          <span className="inline-flex items-center gap-2 font-medium text-amber-800 dark:text-amber-200">
            <ShieldAlert className="size-3.5 shrink-0 text-amber-500" />
            <span>
              Complete your profile · {missingFields.length} detail
              {missingFields.length === 1 ? '' : 's'} missing
            </span>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleTabChange('edit')}
            className="h-7 px-2.5 text-xs font-medium border-amber-500/40 bg-background/80 text-amber-800 dark:text-amber-200 hover:bg-background cursor-pointer"
          >
            Complete Profile
          </Button>
        </div>
      )}

      {/* Clean Underline Tabs */}
      <Tabs value={tab} onValueChange={handleTabChange} className="space-y-5">
        <TabsList
          variant="line"
          className="w-full justify-start border-b border-border/70 group-data-horizontal/tabs:h-auto p-0 gap-4 sm:gap-6 overflow-x-auto"
        >
          <TabsTrigger
            value="overview"
            className="flex-none px-1.5 py-2.5 text-xs sm:text-sm font-medium rounded-none group-data-horizontal/tabs:after:bottom-0 cursor-pointer"
          >
            Overview
          </TabsTrigger>
          <TabsTrigger
            value="edit"
            className="flex-none px-1.5 py-2.5 text-xs sm:text-sm font-medium rounded-none group-data-horizontal/tabs:after:bottom-0 cursor-pointer"
          >
            Edit Profile
          </TabsTrigger>
          <TabsTrigger
            value="security"
            className="flex-none px-1.5 py-2.5 text-xs sm:text-sm font-medium rounded-none group-data-horizontal/tabs:after:bottom-0 gap-1.5 cursor-pointer"
          >
            <span>Password &amp; Security</span>
            {(otherSessionsCount > 0 ||
              profileData.user.mustChangePassword ||
              totalUnresolvedSecurityCount > 0) && (
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  totalUnresolvedSecurityCount > 0
                    ? 'bg-destructive'
                    : profileData.user.mustChangePassword
                      ? 'bg-amber-500'
                      : 'bg-primary'
                )}
              />
            )}
          </TabsTrigger>
          <TabsTrigger
            value="preferences"
            className="flex-none px-1.5 py-2.5 text-xs sm:text-sm font-medium rounded-none group-data-horizontal/tabs:after:bottom-0 cursor-pointer"
          >
            Preferences
          </TabsTrigger>
        </TabsList>

        {/* ───────────────────────────────────────────────────────────── */}
        {/* TAB 1: PROFILE OVERVIEW                                       */}
        {/* ───────────────────────────────────────────────────────────── */}
        <TabsContent value="overview" className="space-y-5 outline-none">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Personal Information */}
            <section className="rounded-xl border border-border/75 bg-card/60">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border/60">
                <h2 className="text-sm font-semibold text-foreground">
                  Personal Information
                </h2>
                <button
                  type="button"
                  onClick={() => handleTabChange('edit')}
                  className="text-xs font-medium text-primary hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <dl className="divide-y divide-border/50 px-4 text-sm">
                <div className="py-2.5 grid grid-cols-2 gap-4">
                  <div>
                    <dt className="text-xs text-muted-foreground">First name</dt>
                    <dd className="font-medium text-foreground mt-0.5">
                      {initialFirstName || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Last name</dt>
                    <dd className="font-medium text-foreground mt-0.5">
                      {initialLastName || '—'}
                    </dd>
                  </div>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-xs text-muted-foreground shrink-0">Email</dt>
                  <dd className="font-medium text-foreground flex items-center gap-2 min-w-0">
                    <span className="truncate">{profileData.user.email}</span>
                    {profileData.user.emailVerified ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                        <Check className="size-3" /> Verified
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                        Unverified
                      </span>
                    )}
                  </dd>
                </div>

                <div className="py-2.5 flex items-baseline justify-between gap-4">
                  <dt className="text-xs text-muted-foreground shrink-0">Phone</dt>
                  <dd className="font-mono text-xs sm:text-sm font-medium text-foreground text-right">
                    {profileData.user.phone || '—'}
                  </dd>
                </div>

                {profileData.employee && (
                  <>
                    <div className="py-2.5 flex items-baseline justify-between gap-4">
                      <dt className="text-xs text-muted-foreground shrink-0">
                        Date of birth
                      </dt>
                      <dd className="font-medium text-foreground text-right">
                        {profileData.employee.dateOfBirth
                          ? formatShortDate(profileData.employee.dateOfBirth)
                          : '—'}
                      </dd>
                    </div>

                    <div className="py-2.5 flex items-baseline justify-between gap-4">
                      <dt className="text-xs text-muted-foreground shrink-0">
                        Emergency contact
                      </dt>
                      <dd className="font-medium text-foreground text-right">
                        {profileData.employee.emergencyContactName
                          ? `${profileData.employee.emergencyContactName}${
                              profileData.employee.emergencyContactPhone
                                ? ` · ${profileData.employee.emergencyContactPhone}`
                                : ''
                            }`
                          : '—'}
                      </dd>
                    </div>

                    <div className="py-2.5 flex items-baseline justify-between gap-4">
                      <dt className="text-xs text-muted-foreground shrink-0">
                        Residential address
                      </dt>
                      <dd className="font-medium text-foreground text-right max-w-56">
                        {profileData.employee.address || '—'}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            </section>

            {/* Employment Information */}
            <section className="rounded-xl border border-border/75 bg-card/60">
              <div className="px-4 py-3 border-b border-border/60">
                <h2 className="text-sm font-semibold text-foreground">
                  {profileData.employee
                    ? 'Employment Information'
                    : 'Organization Information'}
                </h2>
              </div>
              {profileData.employee ? (
                <dl className="divide-y divide-border/50 px-4 text-sm">
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-xs text-muted-foreground shrink-0">
                      Employee code
                    </dt>
                    <dd className="font-mono font-semibold text-foreground text-right">
                      {profileData.employee.employeeCode}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-xs text-muted-foreground shrink-0">
                      Designation
                    </dt>
                    <dd className="font-medium text-foreground text-right">
                      {profileData.employee.designation}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-xs text-muted-foreground shrink-0">
                      Assigned branch
                    </dt>
                    <dd className="text-right">
                      <span className="font-medium text-foreground block">
                        {profileData.employee.branch
                          ? `${profileData.employee.branch.name} (${profileData.employee.branch.code})`
                          : 'Unassigned'}
                      </span>
                      {profileData.employee.branch?.address && (
                        <span className="text-xs text-muted-foreground block">
                          {profileData.employee.branch.address},{' '}
                          {profileData.employee.branch.city}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-xs text-muted-foreground shrink-0">
                      Joining date
                    </dt>
                    <dd className="font-medium text-foreground text-right">
                      {formatShortDate(profileData.employee.joiningDate)}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-xs text-muted-foreground shrink-0">
                      Employment status
                    </dt>
                    <dd>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 capitalize">
                        <span className="size-1.5 rounded-full bg-emerald-500" />
                        {profileData.employee.employmentStatus.toLowerCase()}
                      </span>
                    </dd>
                  </div>
                </dl>
              ) : (
                <dl className="divide-y divide-border/50 px-4 text-sm">
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-xs text-muted-foreground shrink-0">Role</dt>
                    <dd className="font-medium text-foreground text-right">{roleLabel}</dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-xs text-muted-foreground shrink-0">
                      Branch access
                    </dt>
                    <dd className="font-medium text-foreground text-right">
                      All branches
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-xs text-muted-foreground shrink-0">Status</dt>
                    <dd>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                        <span className="size-1.5 rounded-full bg-emerald-500" />
                        Active
                      </span>
                    </dd>
                  </div>
                </dl>
              )}
            </section>
          </div>

          {/* Account Information */}
          <section className="rounded-xl border border-border/60 bg-card/40">
            <div className="px-4 py-2.5 border-b border-border/50">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Account Information
              </h2>
            </div>
            <dl className="px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <dt className="text-muted-foreground">Account created</dt>
                <dd className="font-medium text-foreground mt-0.5">
                  {formatShortDate(profileData.user.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Last updated</dt>
                <dd className="font-medium text-foreground mt-0.5">
                  {formatShortDate(profileData.user.updatedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Password changed</dt>
                <dd className="font-medium text-foreground mt-0.5">
                  {profileData.user.passwordChangedAt
                    ? formatShortDate(profileData.user.passwordChangedAt)
                    : 'Initial password'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Active sessions</dt>
                <dd className="mt-0.5">
                  <button
                    type="button"
                    onClick={() => handleTabChange('security')}
                    className="font-medium text-primary hover:underline cursor-pointer"
                  >
                    {profileData.activeSessions.length} active
                  </button>
                </dd>
              </div>
            </dl>
          </section>
        </TabsContent>

        {/* ───────────────────────────────────────────────────────────── */}
        {/* TAB 2: EDIT PROFILE                                           */}
        {/* ───────────────────────────────────────────────────────────── */}
        <TabsContent value="edit" className="outline-none">
          <form
            onSubmit={handleProfileSubmit}
            className="rounded-xl border border-border/75 bg-card/60"
          >
            <div className="p-5 sm:p-6 space-y-6">
              {/* Photo Row */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="size-14 rounded-full border border-border bg-primary/10 text-primary text-base font-bold flex items-center justify-center overflow-hidden shrink-0">
                    {avatarUrl ? (
                      <Image
                        src={avatarUrl}
                        alt="Avatar"
                        width={56}
                        height={56}
                        className="size-full object-cover"
                        unoptimized
                      />
                    ) : (
                      getInitials(`${firstName} ${lastName}`)
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Profile photo</p>
                    <p className="text-xs text-muted-foreground">
                      JPG, PNG or WEBP · Max 2 MB
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploadingAvatar || isPending}
                    className="h-8 text-xs gap-1.5 cursor-pointer"
                  >
                    <Camera className="size-3.5" />
                    <span>{isUploadingAvatar ? 'Uploading...' : 'Upload photo'}</span>
                  </Button>
                  {avatarUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleRemoveAvatar}
                      disabled={isUploadingAvatar || isPending}
                      className="h-8 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive gap-1 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                      <span>Remove</span>
                    </Button>
                  )}
                </div>
              </div>

              <Separator />

              {/* Editable vs Read-only Contact Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="firstName" className="text-xs font-medium">
                    First name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="firstName"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name"
                    required
                    maxLength={50}
                    className="h-9"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="lastName" className="text-xs font-medium">
                    Last name
                  </Label>
                  <Input
                    id="lastName"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name"
                    maxLength={50}
                    className="h-9"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="text-xs font-medium">
                    Phone number
                  </Label>
                  <Input
                    id="phone"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
                    placeholder="10-digit mobile number"
                    className="h-9"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="email" className="text-xs font-medium">
                      Email address
                    </Label>
                    <span
                      className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
                      title="Contact an administrator to change your login email"
                    >
                      <Lock className="size-3" />
                      Read-only
                    </span>
                  </div>
                  <Input
                    id="email"
                    value={profileData.user.email}
                    disabled
                    className="h-9 bg-muted/60 text-muted-foreground cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Staff Emergency & Personal Details */}
              {profileData.employee && (
                <>
                  <Separator />
                  <div className="space-y-4">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Emergency &amp; Personal
                    </h2>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <Label htmlFor="dateOfBirth" className="text-xs font-medium">
                          Date of birth
                        </Label>
                        <Input
                          id="dateOfBirth"
                          type="date"
                          value={dateOfBirth}
                          onChange={(e) => setDateOfBirth(e.target.value)}
                          className="h-9"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="address" className="text-xs font-medium">
                          Residential address
                        </Label>
                        <Input
                          id="address"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Hostel / street, city, PIN"
                          maxLength={250}
                          className="h-9"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label
                          htmlFor="emergencyContactName"
                          className="text-xs font-medium"
                        >
                          Emergency contact name
                        </Label>
                        <Input
                          id="emergencyContactName"
                          value={emergencyContactName}
                          onChange={(e) => setEmergencyContactName(e.target.value)}
                          placeholder="Parent or guardian name"
                          maxLength={100}
                          className="h-9"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label
                          htmlFor="emergencyContactPhone"
                          className="text-xs font-medium"
                        >
                          Emergency contact phone
                        </Label>
                        <Input
                          id="emergencyContactPhone"
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          value={emergencyContactPhone}
                          onChange={(e) =>
                            setEmergencyContactPhone(sanitizePhoneInput(e.target.value))
                          }
                          placeholder="10-digit mobile number"
                          className="h-9"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="px-5 sm:px-6 py-3.5 border-t border-border/60 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                Role, branch, and employee code are admin-managed.
              </span>
              <div className="flex items-center gap-2 ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={() => {
                    setFirstName(initialFirstName);
                    setLastName(initialLastName);
                    setPhone(profileData.user.phone || '');
                    setDateOfBirth(
                      profileData.employee?.dateOfBirth
                        ? new Date(profileData.employee.dateOfBirth)
                            .toISOString()
                            .split('T')[0]
                        : ''
                    );
                    setAddress(profileData.employee?.address || '');
                    setEmergencyContactName(
                      profileData.employee?.emergencyContactName || ''
                    );
                    setEmergencyContactPhone(
                      profileData.employee?.emergencyContactPhone || ''
                    );
                    handleTabChange('overview');
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={isPending}>
                  {isPending ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </div>
          </form>
        </TabsContent>

        {/* ───────────────────────────────────────────────────────────── */}
        {/* TAB 3: PASSWORD & SECURITY                                    */}
        {/* ───────────────────────────────────────────────────────────── */}
        <TabsContent value="security" className="space-y-5 outline-none">
          {profileData.user.mustChangePassword && (
            <div
              role="alert"
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200"
            >
              Update your temporary password below before continuing.
            </div>
          )}

          {/* Change Password */}
          <form
            onSubmit={handlePasswordSubmit}
            className="rounded-xl border border-border/75 bg-card/60"
          >
            <div className="px-5 py-3 border-b border-border/60">
              <h2 className="text-sm font-semibold text-foreground">Change Password</h2>
            </div>

            <div className="p-5 space-y-4 max-w-lg">
              <div className="space-y-1.5">
                <Label htmlFor="currentPassword" className="text-xs font-medium">
                  Current password <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Input
                    id="currentPassword"
                    type={showCurrentPassword ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    required
                    autoComplete="current-password"
                    className="h-9 pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    aria-label="Toggle current password visibility"
                  >
                    {showCurrentPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="newPassword" className="text-xs font-medium">
                  New password <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Input
                    id="newPassword"
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password"
                    required
                    autoComplete="new-password"
                    className="h-9 pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    aria-label="Toggle new password visibility"
                  >
                    {showNewPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
                {newPassword.length > 0 && currentPassword !== '' && !isDifferent && (
                  <p className="text-[11px] text-destructive">
                    Must differ from your current password.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword" className="text-xs font-medium">
                  Confirm password <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Input
                    id="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    required
                    autoComplete="new-password"
                    className="h-9 pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    aria-label="Toggle confirm password visibility"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
                {confirmPassword.length > 0 && !passwordsMatch && (
                  <p className="text-[11px] text-destructive">
                    Passwords do not match.
                  </p>
                )}
              </div>

              {/* Compact password requirements checklist */}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {(
                  [
                    { ok: hasMinLength, label: '8+ chars' },
                    { ok: hasUppercase, label: 'A–Z' },
                    { ok: hasLowercase, label: 'a–z' },
                    { ok: hasNumber, label: '0–9' },
                    { ok: hasSpecial, label: 'Symbol' },
                    { ok: passwordsMatch, label: 'Match' },
                  ] as const
                ).map((rule) => (
                  <span
                    key={rule.label}
                    className={cn(
                      'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors',
                      rule.ok
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                        : 'bg-muted/40 text-muted-foreground border-border/60'
                    )}
                  >
                    {rule.ok && <Check className="size-3" />}
                    <span>{rule.label}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-border/60 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                Updating revokes other active sessions.
              </span>
              <Button
                type="submit"
                size="sm"
                disabled={!isPasswordFormValid || isPending}
              >
                {isPending ? 'Updating...' : 'Update Password'}
              </Button>
            </div>
          </form>

          {/* Two-Factor Authentication */}
          <MfaSecurityCard
            totpEnabled={profileData.user.totpEnabled}
            totpEnrolledAt={profileData.user.totpEnrolledAt}
            backupCodesRemaining={profileData.user.totpBackupCodesRemaining}
            mfaRequiredNotice={profileData.user.mfaRequiredForUser}
            userRole={profileData.user.role}
          />

          {/* Active Sessions */}
          <section className="rounded-xl border border-border/75 bg-card/60">
            <div className="px-5 py-3 border-b border-border/60 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  Active Sessions ({profileData.activeSessions.length})
                </h2>
                {totalUnresolvedSecurityCount > 0 && (
                  <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                    {totalUnresolvedSecurityCount} Security Alert{totalUnresolvedSecurityCount === 1 ? '' : 's'}
                  </Badge>
                )}
              </div>
              {otherSessionsCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRevokeOtherSessions}
                  disabled={isPending}
                  className="h-8 text-xs text-destructive border-destructive/25 hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                >
                  Sign Out Other Sessions ({otherSessionsCount})
                </Button>
              )}
            </div>

            {unresolvedOwnEvents.length > 0 && (
              <div className="px-5 py-3 border-b border-destructive/30 bg-destructive/5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-destructive flex items-center gap-1.5">
                    <ShieldAlert className="size-3.5" />
                    Recent Flagged Activity on This Account
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Active Security Window
                  </span>
                </div>
                {unresolvedOwnEvents.slice(0, 3).map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-destructive/30 bg-background/80 p-2.5 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {ev.eventType.replace(/_/g, ' ')} ({ev.attemptCount} attempts)
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {formatIstDateTime(ev.createdAt)} IST
                      </span>
                    </div>
                    <p className="text-muted-foreground text-[11px]">{ev.message}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span>IP: <strong className="font-mono text-foreground">{ev.ipAddress || '—'}</strong></span>
                      <span>Location: <strong className="text-foreground">{ev.geoLocation || '—'}</strong></span>
                      <span>Device: <strong className="text-foreground">{ev.deviceLabel || '—'}</strong></span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="divide-y divide-border/50 px-5">
              {profileData.activeSessions.map((session) => {
                const device = parseDevice(session.userAgent);
                return (
                  <div
                    key={session.id}
                    className="py-3 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="size-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground shrink-0">
                        {device.isMobile ? (
                          <Smartphone className="size-4" />
                        ) : (
                          <Laptop className="size-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-foreground">
                            {device.name}
                          </span>
                          {session.isCurrent && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                              <span className="size-1.5 rounded-full bg-emerald-500" />
                              Current
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {session.ipAddress ? `${session.ipAddress} · ` : ''}
                          {formatIstDateTime(session.createdAt)} IST
                        </p>
                      </div>
                    </div>

                    <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">
                      Expires {formatShortDate(session.expiresAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Past Sessions & Activity Timeline (Collapsed by default + Paginated) */}
          <section className="rounded-xl border border-border/75 bg-card/60">
            <div className="px-5 py-3 border-b border-border/60 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                Past Sessions &amp; Activity ({profileData.pastSessions.length})
              </h2>
              {totalSessionPages > 1 && (
                <span className="text-xs text-muted-foreground">
                  Page {safeSessionPage} of {totalSessionPages}
                </span>
              )}
            </div>

            {profileData.pastSessions.length === 0 ? (
              <p className="px-5 py-6 text-xs text-muted-foreground text-center">
                No ended sessions recorded yet.
              </p>
            ) : (
              <>
                <div className="divide-y divide-border/50">
                  {paginatedPastSessions.map((ps) => {
                    const device =
                      ps.id === 'historical-activity'
                        ? { name: 'Earlier activity', isMobile: false }
                        : parseDevice(ps.userAgent);
                    const isOpen = Boolean(expandedSessionIds[ps.id]);
                    const showAllEvents = Boolean(showAllEventsIds[ps.id]);
                    const reasonLabel =
                      ps.endReason === 'LOGOUT'
                        ? 'Logged out'
                        : ps.endReason === 'PASSWORD_RESET'
                          ? 'Password reset'
                          : ps.endReason === 'USER_INACTIVE'
                            ? 'Deactivated'
                            : ps.endReason === 'REVOKED'
                              ? 'Revoked'
                              : ps.endReason === 'HISTORICAL'
                                ? 'History'
                                : 'Expired';

                    const prioritizedEvents = [...ps.events].sort((a, b) => {
                      const diff =
                        getActionImportanceWeight(a.action) -
                        getActionImportanceWeight(b.action);
                      if (diff !== 0) return diff;
                      return (
                        new Date(b.createdAt).getTime() -
                        new Date(a.createdAt).getTime()
                      );
                    });

                    const visibleEvents = showAllEvents
                      ? prioritizedEvents
                      : prioritizedEvents.slice(0, INITIAL_EVENTS_SHOWN);

                    return (
                      <div key={ps.id}>
                        <button
                          type="button"
                          onClick={() => toggleSessionRow(ps.id)}
                          aria-expanded={isOpen}
                          className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-muted/25 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {isOpen ? (
                              <ChevronDown className="size-4 text-muted-foreground shrink-0" />
                            ) : (
                              <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-foreground">
                                  {device.name}
                                </span>
                                <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                  {reasonLabel}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground truncate mt-0.5">
                                {ps.ipAddress ? `${ps.ipAddress} · ` : ''}
                                {formatIstDateTime(ps.createdAt)} –{' '}
                                {formatIstDateTime(ps.endedAt)} IST
                              </p>
                            </div>
                          </div>

                          <span className="text-xs text-primary font-medium shrink-0">
                            {ps.events.length === 0
                              ? '0 actions'
                              : isOpen
                                ? 'Hide'
                                : `View actions (${ps.events.length})`}
                          </span>
                        </button>

                        {isOpen && (
                          <div className="px-5 pb-3.5 pl-12 space-y-2">
                            {prioritizedEvents.length === 0 ? (
                              <p className="text-xs text-muted-foreground py-1">
                                No recorded actions during this session.
                              </p>
                            ) : (
                              <>
                                <div className="border-l border-border pl-4 space-y-2 py-1">
                                  {visibleEvents.map((ev) => (
                                    <div
                                      key={ev.id}
                                      className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-medium text-primary mr-2">
                                          {formatActionLabel(ev.action)}
                                        </span>
                                        <span className="text-foreground/90">
                                          {cleanEventDescription(ev.description)}
                                        </span>
                                      </div>
                                      <span className="font-mono text-[11px] text-muted-foreground shrink-0">
                                        {formatIstTimeOnly(ev.createdAt)} IST
                                      </span>
                                    </div>
                                  ))}
                                </div>

                                {prioritizedEvents.length > INITIAL_EVENTS_SHOWN && (
                                  <button
                                    type="button"
                                    onClick={() => toggleShowAllEvents(ps.id)}
                                    className="text-xs font-medium text-primary hover:underline pl-4 cursor-pointer"
                                  >
                                    {showAllEvents
                                      ? 'Show fewer'
                                      : `View all ${prioritizedEvents.length} actions`}
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {totalSessionPages > 1 && (
                  <div className="px-5 py-3 border-t border-border/60 flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">
                      Showing {(safeSessionPage - 1) * SESSIONS_PER_PAGE + 1}–
                      {Math.min(
                        safeSessionPage * SESSIONS_PER_PAGE,
                        profileData.pastSessions.length
                      )}{' '}
                      of {profileData.pastSessions.length}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safeSessionPage <= 1}
                        onClick={() => setSessionPage((p) => Math.max(1, p - 1))}
                        className="h-7 px-2.5 text-xs gap-1"
                      >
                        <ChevronLeft className="size-3.5" />
                        <span>Prev</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safeSessionPage >= totalSessionPages}
                        onClick={() =>
                          setSessionPage((p) => Math.min(totalSessionPages, p + 1))
                        }
                        className="h-7 px-2.5 text-xs gap-1"
                      >
                        <span>Next</span>
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Suspicious Activity & Security History (with System Details) */}
          <section className="rounded-xl border border-border/75 bg-card/60">
            <div className="px-5 py-3 border-b border-border/60 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="size-4 text-amber-600" />
                <h2 className="text-sm font-semibold text-foreground">
                  {isOwnerUser
                    ? `Security & Suspicious Activity History (${profileData.systemSecurityEvents.length})`
                    : `Suspicious Activity & Security Alerts (${profileData.securityEvents.length})`}
                </h2>
              </div>
              {totalUnresolvedSecurityCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isPending}
                  onClick={handleAcknowledgeAllEvents}
                  className="h-7 px-2.5 text-xs gap-1"
                >
                  <CheckCheck className="size-3.5" />
                  Mark All Reviewed
                </Button>
              )}
            </div>

            {(() => {
              const eventsToShow = isOwnerUser
                ? profileData.systemSecurityEvents
                : profileData.securityEvents;
              if (eventsToShow.length === 0) {
                return (
                  <p className="px-5 py-6 text-xs text-muted-foreground text-center">
                    No suspicious login lockouts or flagged security events recorded.
                  </p>
                );
              }

              return (
                <div className="divide-y divide-border/50 max-h-[32rem] overflow-y-auto">
                  {eventsToShow.map((ev) => {
                    const sys = ev.systemDetails || {};
                    const screenRes =
                      typeof sys.screenResolution === 'string' ? sys.screenResolution : null;
                    const viewport =
                      typeof sys.viewport === 'string' ? sys.viewport : null;
                    const clientTz =
                      typeof sys.clientTimezone === 'string' ? sys.clientTimezone : null;
                    const clientLang =
                      typeof sys.clientLanguage === 'string' ? sys.clientLanguage : null;
                    const clientPlat =
                      typeof sys.clientPlatform === 'string' ? sys.clientPlatform : null;

                    return (
                      <div
                        key={ev.id}
                        className={cn(
                          'p-4 sm:px-5 space-y-2 text-xs',
                          !ev.isAcknowledged && ev.isFlagged && 'bg-destructive/5'
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={ev.severity === 'CRITICAL' ? 'destructive' : 'outline'}
                              className="text-[10px]"
                            >
                              {ev.eventType.replace(/_/g, ' ')}
                            </Badge>
                            {ev.isFlagged && (
                              <Badge
                                variant="outline"
                                className="text-[10px] border-amber-500/40 text-amber-600 bg-amber-500/10"
                              >
                                Flagged
                              </Badge>
                            )}
                            {ev.resetToDefault && (
                              <Badge
                                variant="outline"
                                className="text-[10px] border-sky-500/40 text-sky-600 bg-sky-500/10"
                              >
                                Default Reset
                              </Badge>
                            )}
                            <span className="font-semibold text-foreground">
                              {ev.userName || ev.userEmail} ({ev.userRole})
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              · {ev.attemptCount} attempt{ev.attemptCount === 1 ? '' : 's'}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-muted-foreground shrink-0">
                            {formatIstDateTime(ev.createdAt)} IST
                          </span>
                        </div>

                        <p className="text-foreground/90 leading-relaxed">{ev.message}</p>

                        {/* Captured System Details */}
                        <div className="rounded-lg border border-border/60 bg-muted/30 p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 text-[11px] text-muted-foreground">
                          <div className="flex items-center gap-1.5 truncate">
                            <Globe className="size-3 shrink-0 text-primary" />
                            <span>
                              IP: <strong className="font-mono text-foreground">{ev.ipAddress || '—'}</strong>
                            </span>
                          </div>
                          <div className="truncate">
                            Location: <strong className="text-foreground">{ev.geoLocation || '—'}</strong>
                          </div>
                          <div className="flex items-center gap-1.5 truncate">
                            <Monitor className="size-3 shrink-0 text-primary" />
                            <span className="truncate">
                              Device: <strong className="text-foreground">{ev.deviceLabel || '—'}</strong>
                            </span>
                          </div>
                          <div className="truncate">
                            Portal: <strong className="font-mono text-foreground">{ev.portal || '—'}</strong>
                          </div>
                          <div className="truncate">
                            Screen / Viewport:{' '}
                            <strong className="text-foreground">
                              {screenRes || '—'}{viewport ? ` (${viewport})` : ''}
                            </strong>
                          </div>
                          <div className="truncate">
                            Timezone / Lang:{' '}
                            <strong className="text-foreground">
                              {clientTz || '—'} · {clientLang || '—'}
                            </strong>
                          </div>
                          {clientPlat && (
                            <div className="truncate">
                              Platform: <strong className="text-foreground">{clientPlat}</strong>
                            </div>
                          )}
                          <div className="sm:col-span-2 truncate" title={ev.userAgent || ''}>
                            User-Agent: <span className="font-mono">{ev.userAgent || '—'}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                          {isOwnerUser && ev.userId !== profileData.user.id && (
                            <Link
                              href={`/owner/users/${ev.userId}`}
                              className="text-[11px] font-semibold text-primary hover:underline"
                            >
                              Inspect User Account →
                            </Link>
                          )}
                          {!ev.isAcknowledged ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isPending}
                              onClick={() => handleAcknowledgeEvent(ev.id)}
                              className="h-6 px-2 text-[11px]"
                            >
                              Acknowledge
                            </Button>
                          ) : (
                            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                              <Check className="size-3" /> Reviewed
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </section>
        </TabsContent>

        {/* ───────────────────────────────────────────────────────────── */}
        {/* TAB 4: PREFERENCES                                            */}
        {/* ───────────────────────────────────────────────────────────── */}
        <TabsContent value="preferences" className="outline-none">
          <form
            onSubmit={handlePreferencesSubmit}
            className="rounded-xl border border-border/75 bg-card/60"
          >
            <div className="divide-y divide-border/60 px-5">
              {/* Appearance Theme */}
              <div className="py-5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3 items-start">
                <Label className="text-xs font-medium text-muted-foreground sm:pt-2">
                  Appearance
                </Label>
                <div className="grid grid-cols-3 gap-2 max-w-sm">
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'System', icon: Laptop },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = theme === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTheme(item.id)}
                        className={cn(
                          'flex items-center justify-center gap-1.5 h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary/10 text-primary font-semibold'
                            : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted/40'
                        )}
                      >
                        <Icon className="size-3.5" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Analytics & Table Preferences (Manager / Owner) */}
              {!isStaffOnly && (
                <>
                  <div className="py-5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3 items-start">
                    <Label className="text-xs font-medium text-muted-foreground sm:pt-2">
                      Table density
                    </Label>
                    <div className="grid grid-cols-2 gap-2 max-w-xs">
                      {(
                        [
                          { id: 'comfortable', label: 'Comfortable' },
                          { id: 'compact', label: 'Compact' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTableDensity(opt.id)}
                          className={cn(
                            'h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer',
                            tableDensity === opt.id
                              ? 'border-primary bg-primary/10 text-primary font-semibold'
                              : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted/40'
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="py-5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3 items-start">
                    <Label
                      htmlFor="dateRange"
                      className="text-xs font-medium text-muted-foreground sm:pt-2"
                    >
                      Default date range
                    </Label>
                    <Select
                      value={defaultDateRange}
                      onValueChange={(val) => {
                        if (val) setDefaultDateRange(val);
                      }}
                    >
                      <SelectTrigger
                        id="dateRange"
                        className="w-full max-w-xs h-9 text-xs bg-background/80"
                      >
                        <SelectValue>
                          {(val) =>
                            DATE_RANGE_LABELS[String(val)] ?? 'Last 30 days'
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(DATE_RANGE_LABELS).map(([val, label]) => (
                          <SelectItem key={val} value={val} label={label}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {allBranches.length > 1 && (
                    <div className="py-5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3 items-start">
                      <Label
                        htmlFor="preferredBranch"
                        className="text-xs font-medium text-muted-foreground sm:pt-2"
                      >
                        Default branch
                      </Label>
                      <Select
                        value={preferredBranchId || '__all__'}
                        onValueChange={(val) => {
                          setPreferredBranchId(
                            !val || val === '__all__' ? null : val
                          );
                        }}
                      >
                        <SelectTrigger
                          id="preferredBranch"
                          className="w-full max-w-xs h-9 text-xs bg-background/80"
                        >
                          <SelectValue>
                            {(val) => {
                              if (!val || val === '__all__') {
                                return 'All authorized branches';
                              }
                              return (
                                allBranches.find((b) => b.id === String(val))
                                  ?.name ?? 'All authorized branches'
                              );
                            }}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__all__" label="All authorized branches">
                            All authorized branches
                          </SelectItem>
                          {allBranches.map((b) => (
                            <SelectItem key={b.id} value={b.id} label={b.name}>
                              {b.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-border/60 flex justify-end">
              <Button type="submit" size="sm" disabled={isPending}>
                {isPending ? 'Saving...' : 'Save Preferences'}
              </Button>
            </div>
          </form>
        </TabsContent>
      </Tabs>
    </div>
  );
}
