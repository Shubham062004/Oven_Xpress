'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Ban,
  ShieldCheck,
  Trash2,
  Mail,
  Phone,
  Calendar,
  Building2,
  Briefcase,
  ShoppingBag,
  Heart,
  Tag,
  Star,
  Bug,
  History,
  HardDrive,
  Clock,
  Laptop,
  Smartphone,
  MapPin,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  UserX,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/utils/currency';
import {
  toggleUserBlockAction,
  deleteSystemUserAction,
  resetUserMfaAction,
  type AdminUserDetail,
} from '@/lib/users/actions';

function formatIst(dt: Date | string | null | undefined): string {
  if (!dt) return '—';
  const date = typeof dt === 'string' ? new Date(dt) : dt;
  return `${date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })} IST`;
}

function parseDeviceLabel(userAgent?: string | null): { name: string; isMobile: boolean } {
  if (!userAgent) return { name: 'Unknown Device', isMobile: false };
  const ua = userAgent.toLowerCase();
  const isMobile = ua.includes('mobile') || ua.includes('android') || ua.includes('iphone');
  let browser = 'Browser';
  if (ua.includes('brave')) browser = 'Brave';
  else if (ua.includes('chrome')) browser = 'Chrome';
  else if (ua.includes('firefox')) browser = 'Firefox';
  else if (ua.includes('safari') && !ua.includes('chrome')) browser = 'Safari';
  else if (ua.includes('edg')) browser = 'Edge';
  let os = 'OS';
  if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('mac')) os = 'macOS';
  else if (ua.includes('android')) os = 'Android';
  else if (ua.includes('iphone') || ua.includes('ios')) os = 'iOS';
  else if (ua.includes('linux')) os = 'Linux';
  return { name: `${browser} on ${os}`, isMobile };
}

interface UserDetailClientProps {
  detail: AdminUserDetail;
  actorRole: string;
  actorUserId: string;
  backHref: string;
}

export function UserDetailClient({
  detail: initialDetail,
  actorRole,
  actorUserId,
  backHref,
}: UserDetailClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [detail, setDetail] = useState(initialDetail);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const isOwnerActor = actorRole === 'OWNER';
  const isSelf = detail.user.id === actorUserId;
  const isCustomer = detail.user.role === 'CUSTOMER';
  const totalSpent = detail.orders
    .filter((o) => o.status !== 'CANCELLED' && o.status !== 'REFUNDED')
    .reduce((acc, o) => acc + o.totalAmount, 0);

  const savedAddresses: Array<{ label?: string; line1?: string; hostel?: string; notes?: string }> =
    Array.isArray(detail.user.addresses)
      ? (detail.user.addresses as Array<{ label?: string; line1?: string; hostel?: string; notes?: string }>)
      : [];

  const handleToggleBlock = () => {
    startTransition(async () => {
      const res = await toggleUserBlockAction(detail.user.id);
      if (res.success && res.data) {
        toast.success(res.data.message);
        setDetail((prev) => ({
          ...prev,
          user: { ...prev.user, isActive: res.data!.isActive },
        }));
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to update block status.');
      }
    });
  };

  const handleDeleteUser = () => {
    startTransition(async () => {
      const res = await deleteSystemUserAction(detail.user.id);
      if (res.success && res.data) {
        toast.success(res.data.message);
        router.push(backHref);
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to delete user.');
      }
    });
  };

  const handleResetUserMfa = () => {
    startTransition(async () => {
      const res = await resetUserMfaAction(detail.user.id);
      if (res.success) {
        toast.success('Two-Factor Authentication reset for user.');
        setDetail((prev) => ({
          ...prev,
          user: { ...prev.user, totpEnabled: false },
        }));
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to reset 2FA.');
      }
    });
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Back to System Users
        </Link>

        {!isSelf && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={handleToggleBlock}
              className={
                detail.user.isActive
                  ? 'gap-1.5 text-xs border-amber-500/40 text-amber-600 hover:bg-amber-500/10'
                  : 'gap-1.5 text-xs border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10'
              }
            >
              {detail.user.isActive ? <Ban className="size-3.5" /> : <ShieldCheck className="size-3.5" />}
              {detail.user.isActive ? 'Block User' : 'Unblock User'}
            </Button>

            {isOwnerActor && detail.user.totpEnabled && (
              <Button
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={handleResetUserMfa}
                className="gap-1.5 text-xs border-amber-500/40 text-amber-600 hover:bg-amber-500/10"
              >
                <ShieldCheck className="size-3.5" />
                Reset 2FA
              </Button>
            )}

            {isOwnerActor && (
              <Button
                size="sm"
                variant="destructive"
                disabled={isPending}
                onClick={() => setDeleteDialogOpen(true)}
                className="gap-1.5 text-xs"
              >
                <Trash2 className="size-3.5" />
                Delete User
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Header Summary Card */}
      <Card>
        <CardContent className="p-5 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-foreground">
                  {detail.user.name}
                </h1>
                <Badge variant={detail.user.role === 'MANAGER' ? 'outline' : 'secondary'}>
                  {detail.user.role}
                </Badge>
                {detail.user.isActive ? (
                  <Badge variant="outline" className="border-emerald-500/30 text-emerald-600 bg-emerald-500/10 text-[11px] gap-1">
                    <CheckCircle2 className="size-3" /> Active
                  </Badge>
                ) : (
                  <Badge variant="destructive" className="text-[11px] gap-1">
                    <UserX className="size-3" /> Blocked
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5 font-mono">
                  <Mail className="size-3.5" /> {detail.user.email}
                </span>
                {detail.user.phone && (
                  <span className="flex items-center gap-1.5 font-mono">
                    <Phone className="size-3.5" /> {detail.user.phone}
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <Calendar className="size-3.5" /> Joined: {formatIst(detail.user.createdAt)}
                </span>
              </div>

              {detail.employeeProfile && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-1 text-foreground">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Briefcase className="size-3.5 text-primary" />
                    {detail.employeeProfile.employeeCode} • {detail.employeeProfile.designation}
                  </span>
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Building2 className="size-3.5" />
                    {detail.employeeProfile.branch
                      ? `${detail.employeeProfile.branch.name} (${detail.employeeProfile.branch.code})`
                      : 'Unassigned Branch'}
                  </span>
                </div>
              )}
            </div>

            {/* Key KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0">
              {isCustomer ? (
                <>
                  <div className="rounded-xl border bg-muted/30 p-2.5 text-center min-w-20">
                    <div className="text-lg font-black">{detail.orders.length}</div>
                    <div className="text-[10px] text-muted-foreground uppercase">Orders</div>
                  </div>
                  <div className="rounded-xl border bg-muted/30 p-2.5 text-center min-w-20">
                    <div className="text-lg font-black">{formatCurrency(totalSpent)}</div>
                    <div className="text-[10px] text-muted-foreground uppercase">Total Spend</div>
                  </div>
                  <div className="rounded-xl border bg-muted/30 p-2.5 text-center min-w-20">
                    <div className="text-lg font-black">{detail.wishlist.length}</div>
                    <div className="text-[10px] text-muted-foreground uppercase">Wishlist</div>
                  </div>
                  <div className="rounded-xl border bg-muted/30 p-2.5 text-center min-w-20">
                    <div className="text-lg font-black">{detail.couponUsages.length}</div>
                    <div className="text-[10px] text-muted-foreground uppercase">Coupons</div>
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-xl border bg-muted/30 p-2.5 text-center min-w-20">
                    <div className="text-lg font-black">{detail.activeSessions.length}</div>
                    <div className="text-[10px] text-muted-foreground uppercase">Active Sess.</div>
                  </div>
                  <div className="rounded-xl border bg-muted/30 p-2.5 text-center min-w-20">
                    <div className="text-lg font-black">{detail.pastSessions.length}</div>
                    <div className="text-[10px] text-muted-foreground uppercase">Past Sess.</div>
                  </div>
                  <div className="rounded-xl border bg-muted/30 p-2.5 text-center min-w-20">
                    <div className="text-lg font-black">{detail.activityTimeline.length}</div>
                    <div className="text-[10px] text-muted-foreground uppercase">Actions</div>
                  </div>
                  <div className="rounded-xl border bg-muted/30 p-2.5 text-center min-w-20">
                    <div className="text-lg font-black">
                      {detail.employeeProfile?.attendances.length ?? 0}
                    </div>
                    <div className="text-[10px] text-muted-foreground uppercase">Attendance</div>
                  </div>
                </>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Detailed Tabs */}
      <Tabs defaultValue={isCustomer ? 'orders' : 'activity'} className="space-y-4">
        <TabsList className="flex flex-wrap h-auto p-1 bg-muted/60">
          {isCustomer && (
            <>
              <TabsTrigger value="orders" className="text-xs gap-1.5">
                <ShoppingBag className="size-3.5" /> Orders ({detail.orders.length})
              </TabsTrigger>
              <TabsTrigger value="wishlist" className="text-xs gap-1.5">
                <Heart className="size-3.5" /> Wishlist ({detail.wishlist.length})
              </TabsTrigger>
              <TabsTrigger value="coupons" className="text-xs gap-1.5">
                <Tag className="size-3.5" /> Coupons Used ({detail.couponUsages.length})
              </TabsTrigger>
            </>
          )}
          {detail.employeeProfile && (
            <TabsTrigger value="employment" className="text-xs gap-1.5">
              <Briefcase className="size-3.5" /> Branch &amp; Attendance ({detail.employeeProfile.attendances.length})
            </TabsTrigger>
          )}
          <TabsTrigger value="activity" className="text-xs gap-1.5">
            <History className="size-3.5" /> Sessions &amp; Activity ({detail.activityTimeline.length})
          </TabsTrigger>
          <TabsTrigger value="profile" className="text-xs gap-1.5">
            <Mail className="size-3.5" /> Profile &amp; Feedback
          </TabsTrigger>
        </TabsList>

        {/* Customer Orders Tab */}
        {isCustomer && (
          <TabsContent value="orders" className="space-y-3">
            <Card>
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base">Past Orders &amp; Timestamps</CardTitle>
                <CardDescription className="text-xs">
                  Complete order history with lifecycle timestamps, payment method, and status.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4 space-y-3">
                {detail.orders.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">No orders placed yet.</p>
                ) : (
                  detail.orders.map((order) => (
                    <div key={order.id} className="rounded-xl border p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-sm text-foreground">
                            {order.orderNumber}
                          </span>
                          <Badge variant="outline">{order.orderType}</Badge>
                          <Badge variant="secondary">{order.status}</Badge>
                          {order.couponCode && (
                            <Badge variant="outline" className="text-primary border-primary/40">
                              Coupon: {order.couponCode}
                            </Badge>
                          )}
                        </div>
                        <div className="font-bold text-sm text-foreground">
                          {formatCurrency(order.totalAmount)}
                        </div>
                      </div>
                      <div className="text-muted-foreground">
                        <strong>{order.branchName}</strong> ({order.branchCode}) • {order.itemsSummary || `${order.itemsCount} item(s)`}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground border-t pt-2">
                        <span>Placed: {formatIst(order.createdAt)}</span>
                        {order.confirmedAt && <span>Confirmed: {formatIst(order.confirmedAt)}</span>}
                        {order.preparingAt && <span>Preparing: {formatIst(order.preparingAt)}</span>}
                        {order.readyAt && <span>Ready: {formatIst(order.readyAt)}</span>}
                        {order.completedAt && <span>Completed: {formatIst(order.completedAt)}</span>}
                        {order.cancelledAt && <span className="text-destructive">Cancelled: {formatIst(order.cancelledAt)}</span>}
                        {order.paymentMethod && (
                          <span>
                            Payment: {order.paymentMethod} ({order.paymentStatus})
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Wishlist Tab */}
        {isCustomer && (
          <TabsContent value="wishlist">
            <Card>
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base">Saved Wishlist Items</CardTitle>
                <CardDescription className="text-xs">
                  Dishes bookmarked by this user with timestamps.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4 divide-y">
                {detail.wishlist.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">Wishlist is empty.</p>
                ) : (
                  detail.wishlist.map((w) => (
                    <div key={w.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-sm text-foreground">{w.itemName}</div>
                        <div className="text-muted-foreground">
                          {w.categoryName} • Added {formatIst(w.addedAt)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-foreground">{formatCurrency(w.price)}</div>
                        <Badge variant={w.isAvailable ? 'outline' : 'destructive'} className="text-[10px]">
                          {w.isAvailable ? 'Available' : 'Sold Out'}
                        </Badge>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Coupons Used Tab */}
        {isCustomer && (
          <TabsContent value="coupons">
            <Card>
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base">Coupons Redeemed</CardTitle>
                <CardDescription className="text-xs">
                  Discount codes redeemed by this customer with order reference and timestamp.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4 divide-y">
                {detail.couponUsages.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">No coupons redeemed yet.</p>
                ) : (
                  detail.couponUsages.map((cu) => (
                    <div key={cu.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <Badge className="font-mono">{cu.couponCode}</Badge>
                          <span className="font-semibold text-foreground">{cu.couponTitle}</span>
                        </div>
                        <div className="text-muted-foreground mt-1">
                          {cu.orderNumber ? `Order #${cu.orderNumber} • ` : ''}
                          Used {formatIst(cu.usedAt)}
                          {cu.instruction ? ` • Note: ${cu.instruction}` : ''}
                        </div>
                      </div>
                      <div className="font-bold text-emerald-600">
                        -{formatCurrency(cu.discountAmount)}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Employee Branch & Attendance Tab */}
        {detail.employeeProfile && (
          <TabsContent value="employment">
            <Card>
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base">Branch Assignment &amp; Recent Attendance</CardTitle>
                <CardDescription className="text-xs">
                  Code {detail.employeeProfile.employeeCode} • Joined {formatIst(detail.employeeProfile.joiningDate)} • {detail.employeeProfile.salaryType} ({formatCurrency(detail.employeeProfile.salary)})
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4 divide-y">
                {detail.employeeProfile.attendances.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">No attendance entries logged yet.</p>
                ) : (
                  detail.employeeProfile.attendances.map((a) => (
                    <div key={a.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-semibold text-foreground">
                          {new Date(a.date).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                        {a.shiftName && (
                          <span className="text-muted-foreground ml-2">({a.shiftName})</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-muted-foreground">
                          In: {a.checkIn ? formatIst(a.checkIn) : '—'} • Out: {a.checkOut ? formatIst(a.checkOut) : '—'}
                        </span>
                        <Badge variant="outline">{a.status}</Badge>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Sessions & Activity Timeline Tab */}
        <TabsContent value="activity" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base flex items-center gap-2">
                  <HardDrive className="size-4 text-primary" />
                  Active Sessions ({detail.activeSessions.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4 space-y-2.5">
                {detail.activeSessions.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No active login sessions right now.</p>
                ) : (
                  detail.activeSessions.map((s) => {
                    const dev = parseDeviceLabel(s.userAgent);
                    return (
                      <div key={s.id} className="rounded-lg border p-2.5 text-xs flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          {dev.isMobile ? <Smartphone className="size-4 text-muted-foreground" /> : <Laptop className="size-4 text-muted-foreground" />}
                          <div>
                            <div className="font-semibold">{dev.name}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {s.ipAddress ? `IP: ${s.ipAddress} • ` : ''}Started {formatIst(s.createdAt)}
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] text-muted-foreground">Expires {formatIst(s.expiresAt)}</span>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base flex items-center gap-2">
                  <Clock className="size-4 text-primary" />
                  Past Sessions ({detail.pastSessions.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4 space-y-2.5 max-h-96 overflow-y-auto">
                {detail.pastSessions.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No past sessions recorded yet.</p>
                ) : (
                  detail.pastSessions.map((ps) => (
                    <div key={ps.id} className="rounded-lg border p-2.5 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          {ps.id === 'historical-activity' ? 'Earlier Sessions' : parseDeviceLabel(ps.userAgent).name}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {ps.endReason} ({ps.events.length} action{ps.events.length === 1 ? '' : 's'})
                        </Badge>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {ps.ipAddress ? `IP: ${ps.ipAddress} • ` : ''}
                        {formatIst(ps.createdAt)} → {formatIst(ps.endedAt)}
                      </div>
                      {ps.events.length > 0 && (
                        <div className="border-l-2 border-primary/30 pl-2 space-y-1 pt-1">
                          {ps.events.slice(0, 5).map((ev) => (
                            <div key={ev.id} className="text-[11px]">
                              <span className="font-mono text-primary mr-1">[{ev.action}]</span>
                              <span>{ev.description}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-3 border-b">
              <CardTitle className="text-base">Full Audit &amp; Activity Log</CardTitle>
              <CardDescription className="text-xs">
                Chronological actions executed by this user account with timestamps.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 divide-y max-h-96 overflow-y-auto">
              {detail.activityTimeline.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  No recorded audit actions for this user yet.
                </p>
              ) : (
                detail.activityTimeline.map((log) => (
                  <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                    <div>
                      <Badge variant="outline" className="font-mono text-[10px] mr-2">
                        {log.action}
                      </Badge>
                      <span className="text-foreground">{log.description}</span>
                    </div>
                    <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                      {formatIst(log.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Profile, Addresses, Reviews & Bug Reports Tab */}
        <TabsContent value="profile" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base">Account Metadata &amp; Addresses</CardTitle>
              </CardHeader>
              <CardContent className="pt-4 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Email Verified</span>
                  <span className="font-medium">
                    {detail.user.emailVerified ? formatIst(detail.user.emailVerified) : 'Not verified'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Password Last Changed</span>
                  <span className="font-medium">
                    {detail.user.passwordChangedAt
                      ? formatIst(detail.user.passwordChangedAt)
                      : 'Default initial password'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Last Updated</span>
                  <span className="font-medium">{formatIst(detail.user.updatedAt)}</span>
                </div>
                {detail.customerProfile?.address && (
                  <div className="pt-2 border-t">
                    <div className="font-semibold text-foreground mb-1 flex items-center gap-1">
                      <MapPin className="size-3.5 text-primary" /> Primary Address
                    </div>
                    <p className="text-muted-foreground">{detail.customerProfile.address}</p>
                  </div>
                )}
                {savedAddresses.length > 0 && (
                  <div className="pt-2 border-t space-y-1.5">
                    <div className="font-semibold text-foreground">Saved Addresses</div>
                    {savedAddresses.map((addr, idx) => (
                      <div key={idx} className="rounded border p-2 text-muted-foreground">
                        <strong className="text-foreground">{addr.label || `Address ${idx + 1}`}:</strong>{' '}
                        {addr.line1 || addr.hostel || JSON.stringify(addr)}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base">Reviews &amp; Bug Reports</CardTitle>
              </CardHeader>
              <CardContent className="pt-4 space-y-3 text-xs">
                {detail.reviews.length === 0 && detail.bugReports.length === 0 ? (
                  <p className="text-muted-foreground text-center py-4">
                    No reviews or bug reports submitted.
                  </p>
                ) : (
                  <>
                    {detail.reviews.map((r) => (
                      <div key={r.id} className="rounded-lg border p-2.5 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold flex items-center gap-1">
                            <Star className="size-3.5 text-amber-500 fill-amber-500" />
                            {r.rating}/5 {r.itemName ? `on ${r.itemName}` : ''}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {formatIst(r.createdAt)}
                          </span>
                        </div>
                        {r.comment && <p className="text-muted-foreground">{r.comment}</p>}
                      </div>
                    ))}
                    {detail.bugReports.map((br) => (
                      <div key={br.id} className="rounded-lg border p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold flex items-center gap-1.5">
                            <Bug className="size-3.5 text-primary" />
                            {br.reportNumber}: {br.title}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {br.category} • {formatIst(br.createdAt)}
                          </div>
                        </div>
                        <Badge variant="outline">{br.status}</Badge>
                      </div>
                    ))}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-5" />
              Delete User Account
            </DialogTitle>
            <DialogDescription className="text-xs">
              Permanently delete <strong className="text-foreground">{detail.user.name}</strong> ({detail.user.email})? Historical order and financial records stay preserved.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setDeleteDialogOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={handleDeleteUser} disabled={isPending}>
              {isPending && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
              Delete User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
