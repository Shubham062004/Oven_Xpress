'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Users,
  Copy,
  Check,
  Lock,
  Unlock,
  Plus,
  Minus,
  Trash2,
  ShoppingBag,
  ArrowRight,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import type { BranchMenuData, PublicMenuItem } from '@/lib/customer/menu-utils';
import type { GroupCartRoomClientDto } from '@/lib/group-cart/group-cart-service';
import { useCart } from '@/context/cart-context';
import { formatCurrency } from '@/lib/utils/currency';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

function getOrCreateLocalParticipantToken(code: string): string {
  if (typeof window === 'undefined') return '';
  const key = `ox_gc_part_${code}`;
  let existing = localStorage.getItem(key);
  if (!existing) {
    existing = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(key, existing);
  }
  return existing;
}

export function GroupCartRoomClient({
  initialRoom,
  menuData,
}: {
  initialRoom: GroupCartRoomClientDto;
  menuData: BranchMenuData | null;
}) {
  const router = useRouter();
  const { reorderItems } = useCart();

  const [room, setRoom] = useState<GroupCartRoomClientDto>(initialRoom);
  const [participantName, setParticipantName] = useState<string>('');
  const [nameConfirmed, setNameConfirmed] = useState<boolean>(false);
  const [searchMenu, setSearchMenu] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<boolean>(false);
  const etagRef = useRef<string | null>(null);
  const hostTokenRef = useRef<string>('');
  const partTokenRef = useRef<string>('');

  const syncHeaders = useCallback(() => {
    const h: Record<string, string> = {};
    if (hostTokenRef.current) h['x-group-host-token'] = hostTokenRef.current;
    if (partTokenRef.current) h['x-group-participant-token'] = partTokenRef.current;
    return h;
  }, []);

  const refreshRoom = useCallback(
    async (force: boolean = false) => {
      try {
        const headers = syncHeaders();
        if (!force && etagRef.current) {
          headers['If-None-Match'] = etagRef.current;
        }
        const res = await fetch(`/api/group-cart/${encodeURIComponent(room.code)}`, {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        if (res.status === 304) return;
        const json = (await res.json()) as {
          success: boolean;
          data?: GroupCartRoomClientDto;
        };
        if (json.success && json.data) {
          const nextEtag = res.headers.get('etag');
          if (nextEtag) etagRef.current = nextEtag;
          setRoom(json.data);
        }
      } catch {
        // Retry cleanly on next 5s poll
      }
    },
    [room.code, syncHeaders]
  );

  // Hydrate browser tokens & saved display name asynchronously
  useEffect(() => {
    hostTokenRef.current = localStorage.getItem(`ox_gc_host_${room.code}`) || '';
    partTokenRef.current = getOrCreateLocalParticipantToken(room.code);
    const savedName = localStorage.getItem('ox_gc_display_name') || '';
    const timer = setTimeout(() => {
      if (savedName) {
        setParticipantName(savedName);
        setNameConfirmed(true);
      }
      void refreshRoom(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [room.code, refreshRoom]);

  // 5-second live ETag polling while room is OPEN or LOCKED
  useEffect(() => {
    if (room.status === 'EXPIRED' || room.status === 'ORDERED') return;
    const timer = setInterval(() => {
      void refreshRoom(false);
    }, 5000);
    return () => clearInterval(timer);
  }, [room.status, refreshRoom]);

  const callMutate = async (payload: Record<string, unknown>) => {
    setBusyAction(true);
    try {
      const res = await fetch(`/api/group-cart/${encodeURIComponent(room.code)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...syncHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        success: boolean;
        data?: GroupCartRoomClientDto;
        error?: string;
      };
      if (json.success && json.data) {
        etagRef.current = null;
        setRoom(json.data);
        return true;
      }
      toast.error(json.error || 'Could not update group cart');
      return false;
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveParticipantName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = participantName.trim();
    if (!cleaned) return;
    localStorage.setItem('ox_gc_display_name', cleaned);
    setNameConfirmed(true);
  };

  const handleAddItem = async (item: PublicMenuItem) => {
    const cleanName = participantName.trim();
    if (!cleanName) {
      toast.error('Enter your name first before adding items.');
      return;
    }
    const defaultVariant =
      item.variants.length > 0
        ? item.variants.find((v) => v.isDefault) || item.variants[0]
        : null;
    const ok = await callMutate({
      action: 'add_item',
      participantName: cleanName,
      menuItemId: item.id,
      variantName: defaultVariant?.name,
      quantity: 1,
    });
    if (ok) {
      toast.success(`Added ${item.name} for ${cleanName}`);
    }
  };

  const handleCopyLink = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      toast.success('Group cart share link copied!');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.info(`Share link: ${url}`);
    }
  };

  const handleHostCheckout = async () => {
    if (room.items.length === 0) {
      toast.error('Add at least one item before checking out.');
      return;
    }
    if (room.status === 'OPEN') {
      await callMutate({ action: 'lock' });
    }
    reorderItems(
      room.items.map((it) => ({
        id: it.menuItemId,
        name: it.itemName,
        price: it.unitPrice,
        quantity: it.quantity,
        variantName: it.variantName ?? undefined,
        addOns: it.addOns,
      })),
      {
        id: room.branchId,
        name: room.branchName,
        slug: room.branchSlug,
      },
      room.orderType
    );
    localStorage.setItem('ox_active_group_cart_code', room.code);
    router.push('/checkout');
  };

  const allMenuItems = (menuData?.categories ?? []).flatMap((c) => c.items);
  const filteredMenuItems = allMenuItems
    .filter((it) => it.isAvailable)
    .filter((it) => {
      const q = searchMenu.trim().toLowerCase();
      return !q || it.name.toLowerCase().includes(q) || it.categoryName.toLowerCase().includes(q);
    })
    .slice(0, 24);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header Banner */}
      <Card className="border-primary/30 bg-card">
        <CardContent className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-primary/15 text-primary border-primary/30 text-xs font-bold">
                <Users className="size-3.5 mr-1" />
                Group Cart
              </Badge>
              <Badge
                variant={
                  room.status === 'OPEN'
                    ? 'default'
                    : room.status === 'LOCKED'
                      ? 'secondary'
                      : 'destructive'
                }
                className="text-xs font-bold"
              >
                {room.status}
              </Badge>
              {room.isHost && (
                <Badge variant="outline" className="text-xs text-emerald-600 dark:text-emerald-400">
                  You are Host
                </Badge>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-foreground">{room.title}</h1>
            <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-3">
              <span>Hosted by {room.hostName} • {room.branchName}</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3" />
                Expires{' '}
                {new Date(room.expiresAt).toLocaleTimeString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                IST
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void refreshRoom(true)} className="h-9 text-xs gap-1.5">
              <RefreshCw className="size-3.5" />
              Sync
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => void handleCopyLink()} className="h-9 text-xs gap-1.5">
              {copiedLink ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
              {copiedLink ? 'Link Copied' : 'Copy Invite Link'}
            </Button>
            {room.isHost && (room.status === 'OPEN' || room.status === 'LOCKED') && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busyAction}
                  onClick={() =>
                    void callMutate({ action: room.status === 'OPEN' ? 'lock' : 'unlock' })
                  }
                  className="h-9 text-xs gap-1.5"
                >
                  {room.status === 'OPEN' ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                  {room.status === 'OPEN' ? 'Lock Cart' : 'Unlock'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busyAction || room.items.length === 0}
                  onClick={() => void handleHostCheckout()}
                  className="h-9 text-xs font-bold gap-1.5"
                >
                  Checkout ({formatCurrency(room.subtotal)})
                  <ArrowRight className="size-3.5" />
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {room.status === 'EXPIRED' && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive font-semibold flex items-center justify-between gap-3">
          <span>This group cart link expired after 2 hours of inactivity.</span>
          <Link href={`/b/${room.branchSlug}/menu`} className="underline">
            Start a fresh order
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Friend Join + Menu Picker */}
        <div className="lg:col-span-7 space-y-4">
          {room.status === 'OPEN' && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {nameConfirmed ? `Adding items as ${participantName}` : 'Join This Group Order'}
                </CardTitle>
                <CardDescription className="text-xs">
                  No sign-up needed — enter your name so your friends know whose items are yours.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleSaveParticipantName} className="flex items-center gap-2">
                  <Input
                    required
                    maxLength={40}
                    placeholder="Your name (e.g. Rohan / BH-3)"
                    value={participantName}
                    onChange={(e) => {
                      setParticipantName(e.target.value);
                      if (nameConfirmed) setNameConfirmed(false);
                    }}
                    className="h-9 text-xs flex-1"
                  />
                  <Button type="submit" size="sm" variant={nameConfirmed ? 'outline' : 'default'} className="h-9 text-xs">
                    {nameConfirmed ? 'Update Name' : 'Join Cart'}
                  </Button>
                </form>

                {nameConfirmed && (
                  <div className="space-y-3 pt-2 border-t border-border/60">
                    <Input
                      type="search"
                      placeholder="Search pizzas, burgers, drinks to add..."
                      value={searchMenu}
                      onChange={(e) => setSearchMenu(e.target.value)}
                      className="h-9 text-xs"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
                      {filteredMenuItems.map((item) => {
                        const lowest =
                          item.variants.length > 0
                            ? Math.min(...item.variants.map((v) => v.price))
                            : item.price;
                        return (
                          <div
                            key={item.id}
                            className="rounded-xl border border-border/80 bg-muted/20 p-3 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-xs text-foreground truncate">
                                {item.name}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {item.categoryName} • {formatCurrency(lowest)}
                              </div>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              disabled={busyAction}
                              onClick={() => void handleAddItem(item)}
                              className="h-7 px-2.5 text-xs shrink-0 gap-1"
                            >
                              <Plus className="size-3" />
                              Add
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: Shared Items & Friend Split Totals */}
        <div className="lg:col-span-5 space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <ShoppingBag className="size-4 text-primary" />
                  Shared Items ({room.totalUnits})
                </span>
                <span className="font-mono text-base font-black">{formatCurrency(room.subtotal)}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {room.items.length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">
                  No dishes added yet. Enter your name and add the first item!
                </p>
              ) : (
                <div className="divide-y max-h-[360px] overflow-y-auto">
                  {room.items.map((item) => {
                    const canEdit = room.status === 'OPEN' && (item.isMine || room.isHost);
                    return (
                      <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold text-foreground truncate">{item.itemName}</div>
                          <div className="text-[11px] text-muted-foreground">
                            Added by <span className="font-semibold text-foreground">{item.participantName}</span>
                            {item.variantName ? ` • ${item.variantName}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold">
                            {formatCurrency(item.lineTotal)}
                          </span>
                          {canEdit ? (
                            <div className="flex items-center gap-1 border rounded-lg px-1 py-0.5">
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() =>
                                  void callMutate({
                                    action: item.quantity <= 1 ? 'remove_item' : 'update_qty',
                                    itemId: item.id,
                                    quantity: item.quantity - 1,
                                  })
                                }
                                className="p-1 hover:text-destructive cursor-pointer"
                                aria-label={`Decrease quantity for ${item.itemName}`}
                              >
                                {item.quantity <= 1 ? <Trash2 className="size-3" /> : <Minus className="size-3" />}
                              </button>
                              <span className="font-mono font-bold px-1">{item.quantity}</span>
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() =>
                                  void callMutate({
                                    action: 'update_qty',
                                    itemId: item.id,
                                    quantity: item.quantity + 1,
                                  })
                                }
                                className="p-1 hover:text-primary cursor-pointer"
                                aria-label={`Increase quantity for ${item.itemName}`}
                              >
                                <Plus className="size-3" />
                              </button>
                            </div>
                          ) : (
                            <Badge variant="outline" className="font-mono text-[10px]">
                              x{item.quantity}
                            </Badge>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Split Summary */}
              {room.splits.length > 0 && (
                <div className="pt-3 border-t border-border space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Split By Person (Pre-Tax Share)
                  </div>
                  <div className="space-y-1.5">
                    {room.splits.map((s, i) => (
                      <div key={`${s.participantName}-${i}`} className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                          {s.participantName} ({s.itemCount} item{s.itemCount > 1 ? 's' : ''})
                        </span>
                        <span className="font-mono font-bold text-foreground">
                          {formatCurrency(s.subtotal)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
