'use client';

import React, { useState, useMemo, useTransition } from 'react';
import { Shield, Lock, RotateCcw, Save, Search, AlertTriangle, Check } from 'lucide-react';
import { toast } from 'sonner';
import {
  computePermissionMatrixDiff,
  getDefaultPermissionsForEditableRole,
  isPermissionBlockedForRole,
  PERMISSION_GROUPS,
  type EditableMatrixRole,
} from '@/lib/permissions/matrix-core';
import {
  resetRolePermissionsToDefaultAction,
  updateRolePermissionsAction,
  type RoleMatrixStateDto,
} from '@/lib/permissions/matrix-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function PermissionMatrixClient({ initial }: { initial: RoleMatrixStateDto }) {
  const [savedState, setSavedState] = useState(initial.rolePermissions);
  const [draftManager, setDraftManager] = useState<string[]>(initial.rolePermissions.MANAGER);
  const [draftStaff, setDraftStaff] = useState<string[]>(initial.rolePermissions.STAFF);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmSaveRole, setConfirmSaveRole] = useState<EditableMatrixRole | null>(null);
  const [confirmResetRole, setConfirmResetRole] = useState<EditableMatrixRole | null>(null);
  const [isPending, startTransition] = useTransition();

  const managerDiff = useMemo(
    () => computePermissionMatrixDiff(savedState.MANAGER, draftManager),
    [savedState.MANAGER, draftManager]
  );
  const staffDiff = useMemo(
    () => computePermissionMatrixDiff(savedState.STAFF, draftStaff),
    [savedState.STAFF, draftStaff]
  );

  const togglePermission = (role: EditableMatrixRole, code: string) => {
    const check = isPermissionBlockedForRole(role, code);
    if (check.blocked) {
      toast.error(check.reason || 'This permission cannot be modified for this role.');
      return;
    }

    const setter = role === 'MANAGER' ? setDraftManager : setDraftStaff;
    setter((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code].sort()
    );
  };

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return PERMISSION_GROUPS.map((grp) => ({
      ...grp,
      permissions: grp.permissions.filter(
        (p) =>
          !q ||
          p.code.toLowerCase().includes(q) ||
          p.label.toLowerCase().includes(q) ||
          grp.label.toLowerCase().includes(q)
      ),
    })).filter((grp) => grp.permissions.length > 0);
  }, [searchQuery]);

  const handleConfirmSave = () => {
    if (!confirmSaveRole) return;
    const role = confirmSaveRole;
    const nextCodes = role === 'MANAGER' ? draftManager : draftStaff;
    startTransition(async () => {
      const res = await updateRolePermissionsAction({
        roleName: role,
        permissionCodes: nextCodes,
      });
      if (res.success && res.data) {
        setSavedState((prev) => ({
          ...prev,
          [role]: res.data!.updatedCodes,
        }));
        if (role === 'MANAGER') setDraftManager(res.data.updatedCodes);
        else setDraftStaff(res.data.updatedCodes);
        toast.success(
          `Updated ${role} permissions (+${res.data.added.length} / -${res.data.removed.length}). Active sessions refreshed.`
        );
        setConfirmSaveRole(null);
      } else {
        toast.error(res.error || 'Failed to update role permissions.');
      }
    });
  };

  const handleConfirmReset = () => {
    if (!confirmResetRole) return;
    const role = confirmResetRole;
    startTransition(async () => {
      const res = await resetRolePermissionsToDefaultAction({ roleName: role });
      if (res.success && res.data) {
        setSavedState((prev) => ({
          ...prev,
          [role]: res.data!.updatedCodes,
        }));
        if (role === 'MANAGER') setDraftManager(res.data.updatedCodes);
        else setDraftStaff(res.data.updatedCodes);
        toast.success(`Reset ${role} permissions to system defaults.`);
        setConfirmResetRole(null);
      } else {
        toast.error(res.error || 'Failed to reset permissions.');
      }
    });
  };

  const activeSaveDiff =
    confirmSaveRole === 'MANAGER' ? managerDiff : confirmSaveRole === 'STAFF' ? staffDiff : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2">
            <Shield className="size-6 text-primary" />
            <span>Role Permission Matrix</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
            Owner retains locked full control ({initial.activeUserCounts.OWNER} active Owner).
            Adjust MANAGER ({initial.activeUserCounts.MANAGER} active) and STAFF ({initial.activeUserCounts.STAFF} active) permissions with immediate server enforcement and audit logging.
          </p>
        </div>
      </div>

      {/* Role Controls Bar */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(['MANAGER', 'STAFF'] as const).map((role) => {
          const diff = role === 'MANAGER' ? managerDiff : staffDiff;
          const hasChanges = diff.added.length > 0 || diff.removed.length > 0;
          const defaultCount = getDefaultPermissionsForEditableRole(role).length;
          const currentCount = role === 'MANAGER' ? draftManager.length : draftStaff.length;

          return (
            <Card key={role} className={hasChanges ? 'border-primary/50' : ''}>
              <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm flex items-center gap-2">
                    <span>{role}</span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {currentCount} enabled (default {defaultCount})
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-[11px] mt-0.5">
                    {role === 'STAFF'
                      ? 'Audit, Settings, User Admin, Salaries & Orders remain locked off for Staff safety.'
                      : 'Branch-scoped operations; Owner-only Audit, Coupons & Bug Reports remain locked.'}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2 pt-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={!hasChanges || isPending}
                  onClick={() => setConfirmSaveRole(role)}
                  className="h-8 text-xs gap-1.5"
                >
                  <Save className="size-3.5" />
                  Save {role} Changes
                  {hasChanges && ` (+${diff.added.length}/-${diff.removed.length})`}
                </Button>
                {hasChanges && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isPending}
                    onClick={() =>
                      role === 'MANAGER'
                        ? setDraftManager(savedState.MANAGER)
                        : setDraftStaff(savedState.STAFF)
                    }
                    className="h-8 text-xs"
                  >
                    Discard
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => setConfirmResetRole(role)}
                  className="h-8 text-xs gap-1.5 ml-auto"
                >
                  <RotateCcw className="size-3.5" />
                  Reset to Defaults
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Filter */}
      <div className="relative max-w-sm">
        <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <Input
          placeholder="Search permission code or domain..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9 h-9 text-xs"
        />
      </div>

      {/* Matrix Groups */}
      <div className="space-y-4">
        {filteredGroups.map((group) => (
          <Card key={group.id}>
            <CardHeader className="py-3 border-b border-border/60 bg-muted/20">
              <CardTitle className="text-sm font-bold">{group.label}</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground text-left bg-muted/10">
                    <th className="py-2.5 px-4 font-semibold">Permission</th>
                    <th className="py-2.5 px-4 text-center font-semibold w-28">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="size-3 text-amber-500" />
                        OWNER
                      </span>
                    </th>
                    <th className="py-2.5 px-4 text-center font-semibold w-32">MANAGER</th>
                    <th className="py-2.5 px-4 text-center font-semibold w-32">STAFF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {group.permissions.map((perm) => {
                    const managerBlock = isPermissionBlockedForRole('MANAGER', perm.code);
                    const staffBlock = isPermissionBlockedForRole('STAFF', perm.code);
                    const hasManager = draftManager.includes(perm.code);
                    const hasStaff = draftStaff.includes(perm.code);

                    return (
                      <tr key={perm.code} className="hover:bg-muted/20">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-foreground">{perm.label}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {perm.code}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <span
                            className="inline-flex items-center justify-center size-6 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            title="Locked for OWNER"
                          >
                            <Check className="size-3.5" />
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          {managerBlock.blocked ? (
                            <span
                              title={managerBlock.reason}
                              className="inline-flex items-center justify-center size-6 rounded bg-muted text-muted-foreground"
                            >
                              <Lock className="size-3" />
                            </span>
                          ) : (
                            <input
                              type="checkbox"
                              aria-label={`MANAGER ${perm.code}`}
                              checked={hasManager}
                              onChange={() => togglePermission('MANAGER', perm.code)}
                              className="size-4 accent-primary cursor-pointer"
                            />
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          {staffBlock.blocked ? (
                            <span
                              title={staffBlock.reason}
                              className="inline-flex items-center justify-center size-6 rounded bg-muted text-muted-foreground"
                            >
                              <Lock className="size-3" />
                            </span>
                          ) : (
                            <input
                              type="checkbox"
                              aria-label={`STAFF ${perm.code}`}
                              checked={hasStaff}
                              onChange={() => togglePermission('STAFF', perm.code)}
                              className="size-4 accent-primary cursor-pointer"
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Save Diff Confirmation Modal */}
      <Dialog
        open={confirmSaveRole !== null}
        onOpenChange={(open) => !open && setConfirmSaveRole(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">
              Confirm {confirmSaveRole} Permission Changes
            </DialogTitle>
            <DialogDescription className="text-xs">
              Changes take effect immediately on the next server request and are recorded in Audit Logs.
            </DialogDescription>
          </DialogHeader>

          {activeSaveDiff && (
            <div className="space-y-3 text-xs max-h-60 overflow-y-auto">
              {activeSaveDiff.added.length > 0 && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="font-bold text-emerald-700 dark:text-emerald-300 mb-1">
                    Adding ({activeSaveDiff.added.length})
                  </div>
                  <div className="font-mono text-[11px] space-y-0.5">
                    {activeSaveDiff.added.map((c) => (
                      <div key={c}>+ {c}</div>
                    ))}
                  </div>
                </div>
              )}
              {activeSaveDiff.removed.length > 0 && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3">
                  <div className="font-bold text-red-700 dark:text-red-300 mb-1">
                    Removing ({activeSaveDiff.removed.length})
                  </div>
                  <div className="font-mono text-[11px] space-y-0.5">
                    {activeSaveDiff.removed.map((c) => (
                      <div key={c}>- {c}</div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => setConfirmSaveRole(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={handleConfirmSave}
            >
              {isPending ? 'Saving...' : 'Confirm & Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset to Defaults Confirmation Modal */}
      <Dialog
        open={confirmResetRole !== null}
        onOpenChange={(open) => !open && setConfirmResetRole(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2 text-amber-600">
              <AlertTriangle className="size-4" />
              Reset {confirmResetRole} to Default Permissions?
            </DialogTitle>
            <DialogDescription className="text-xs">
              This restores factory default permissions for {confirmResetRole} and records an audit log entry.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => setConfirmResetRole(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={isPending}
              onClick={handleConfirmReset}
            >
              {isPending ? 'Resetting...' : 'Reset to Defaults'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
