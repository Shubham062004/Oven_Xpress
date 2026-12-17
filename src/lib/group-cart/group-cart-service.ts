import { prisma } from '@/lib/db/prisma';
import { getSetting } from '@/lib/settings/settings-service';
import type { OrderType, Prisma } from '@prisma/client';
import { ensureGroupCartSchema } from './group-cart-schema-ensure';
import {
  computeParticipantSplits,
  generateGroupCartShareCode,
  generateParticipantSecretToken,
  GROUP_CART_MAX_NAME_LEN,
  GROUP_CART_MAX_NOTE_LEN,
  hashGroupCartToken,
  isGroupCartExpired,
  nextGroupCartExpiry,
  safeHashMatches,
  sanitizeGroupDisplayText,
  validateGroupCartCapacityBeforeAdd,
  type ParticipantSplitTotal,
} from './group-cart-core';

export interface GroupCartItemClientDto {
  id: string;
  participantName: string;
  isMine: boolean;
  menuItemId: string;
  itemName: string;
  variantName: string | null;
  addOns: Array<{ id: string; name: string; price: number }>;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  note: string | null;
}

export interface GroupCartRoomClientDto {
  code: string;
  branchId: string;
  branchName: string;
  branchSlug: string;
  hostName: string;
  title: string;
  orderType: 'DELIVERY' | 'TAKEAWAY' | 'DINE_IN';
  status: 'OPEN' | 'LOCKED' | 'ORDERED' | 'EXPIRED';
  expiresAt: string;
  lastActivityAt: string;
  convertedOrderNumber: string | null;
  isHost: boolean;
  totalUnits: number;
  subtotal: number;
  items: GroupCartItemClientDto[];
  splits: ParticipantSplitTotal[];
  versionKey: string;
}

export async function isGroupCartFeatureEnabled(): Promise<boolean> {
  const val = await getSetting<boolean>('GROUP_CART_ENABLED');
  return Boolean(val);
}

export async function createGroupCart(params: {
  branchId: string;
  hostName: string;
  title?: string;
  orderType?: 'DELIVERY' | 'TAKEAWAY' | 'DINE_IN';
  hostUserId?: string | null;
  initialItems?: Array<{
    menuItemId: string;
    quantity: number;
    variantName?: string;
    addOnIds?: string[];
    note?: string;
  }>;
}): Promise<{
  success: boolean;
  error?: string;
  code?: string;
  hostToken?: string;
  participantToken?: string;
}> {
  if (!(await isGroupCartFeatureEnabled())) {
    return {
      success: false,
      error: 'Group Cart Links are currently disabled by Owner settings.',
    };
  }

  await ensureGroupCartSchema();

  const branch = await prisma.branch.findUnique({
    where: { id: params.branchId },
    select: { id: true, status: true, name: true },
  });
  if (!branch || branch.status !== 'ACTIVE') {
    return { success: false, error: 'Selected branch is unavailable.' };
  }

  const hostName =
    sanitizeGroupDisplayText(params.hostName, GROUP_CART_MAX_NAME_LEN) || 'Host';
  const title =
    sanitizeGroupDisplayText(params.title || `${hostName}'s Group Order`, 60) ||
    `${hostName}'s Group Order`;

  const code = generateGroupCartShareCode();
  const hostToken = generateParticipantSecretToken();
  const participantToken = generateParticipantSecretToken();
  const hostTokenHash = hashGroupCartToken(hostToken);
  const participantTokenHash = hashGroupCartToken(participantToken);
  const now = new Date();
  const expiresAt = nextGroupCartExpiry(now);

  // Authoritatively look up initial items from DB (never trust client price!)
  const seedItems = params.initialItems ?? [];
  const preparedSeedItems: Array<{
    menuItemId: string;
    itemName: string;
    variantName: string | null;
    addOns: Prisma.InputJsonValue | undefined;
    unitPrice: number;
    quantity: number;
    note: string | null;
  }> = [];

  if (seedItems.length > 0) {
    const ids = [...new Set(seedItems.map((i) => i.menuItemId))];
    const dbItems = await prisma.menuItem.findMany({
      where: { id: { in: ids }, status: 'ACTIVE', isAvailable: true },
      include: { branchAvailability: { where: { branchId: branch.id } } },
    });

    for (const seed of seedItems) {
      const db = dbItems.find((m) => m.id === seed.menuItemId);
      if (!db) continue;
      const override = db.branchAvailability[0];
      if (override && !override.isAvailable) continue;
      const basePrice = Math.round(Number(override?.price ?? db.price));
      let effectivePrice = basePrice;
      let resolvedVariantName: string | null = null;

      if (seed.variantName && Array.isArray(db.variants)) {
        const matchVar = (db.variants as Array<Record<string, unknown>>).find(
          (v) =>
            typeof v?.name === 'string' &&
            v.name.toLowerCase() === seed.variantName!.toLowerCase()
        );
        if (matchVar && Number(matchVar.price) > 0) {
          resolvedVariantName = String(matchVar.name);
          effectivePrice = Math.round(Number(matchVar.price));
        }
      }

      const resolvedAddOns: Array<{ id: string; name: string; price: number }> = [];
      if (Array.isArray(seed.addOnIds) && Array.isArray(db.addOns)) {
        for (const aId of seed.addOnIds) {
          const matchAddon = (db.addOns as Array<Record<string, unknown>>).find(
            (a) => a && (String(a.id) === aId || String(a.name) === aId)
          );
          if (matchAddon && typeof matchAddon.name === 'string') {
            const p = Math.max(0, Math.round(Number(matchAddon.price ?? 0)));
            resolvedAddOns.push({ id: String(matchAddon.id || aId), name: matchAddon.name, price: p });
            effectivePrice += p;
          }
        }
      }

      preparedSeedItems.push({
        menuItemId: db.id,
        itemName: db.name,
        variantName: resolvedVariantName,
        addOns: resolvedAddOns.length > 0 ? (resolvedAddOns as unknown as Prisma.InputJsonValue) : undefined,
        unitPrice: effectivePrice,
        quantity: Math.max(1, Math.min(20, Math.round(seed.quantity))),
        note: sanitizeGroupDisplayText(seed.note || '', GROUP_CART_MAX_NOTE_LEN) || null,
      });
    }
  }

  await prisma.groupCart.create({
    data: {
      code,
      branchId: branch.id,
      hostTokenHash,
      hostUserId: params.hostUserId ?? null,
      hostName,
      title,
      orderType: (params.orderType || 'TAKEAWAY') as OrderType,
      status: 'OPEN',
      expiresAt,
      lastActivityAt: now,
      ...(preparedSeedItems.length > 0
        ? {
            items: {
              create: preparedSeedItems.map((it) => ({
                participantTokenHash,
                participantName: hostName,
                menuItemId: it.menuItemId,
                itemName: it.itemName,
                variantName: it.variantName,
                addOns: it.addOns,
                unitPrice: it.unitPrice,
                quantity: it.quantity,
                note: it.note,
              })),
            },
          }
        : {}),
    },
  });

  return {
    success: true,
    code,
    hostToken,
    participantToken,
  };
}

export async function getGroupCartRoomView(params: {
  code: string;
  rawHostToken?: string | null;
  rawParticipantToken?: string | null;
  callerUserId?: string | null;
}): Promise<GroupCartRoomClientDto | null> {
  await ensureGroupCartSchema();

  const cart = await prisma.groupCart.findUnique({
    where: { code: params.code.trim() },
    include: {
      branch: { select: { id: true, name: true, slug: true } },
      items: { orderBy: { createdAt: 'asc' } },
    },
  });

  if (!cart) return null;

  const now = new Date();
  let effectiveStatus = cart.status;
  if (
    (cart.status === 'OPEN' || cart.status === 'LOCKED') &&
    isGroupCartExpired(cart.expiresAt, now)
  ) {
    effectiveStatus = 'EXPIRED';
    await prisma.groupCart.update({
      where: { id: cart.id },
      data: { status: 'EXPIRED' },
    });
  }

  const isHost =
    safeHashMatches(cart.hostTokenHash, params.rawHostToken) ||
    Boolean(params.callerUserId && cart.hostUserId === params.callerUserId);

  const callerParticipantHash = params.rawParticipantToken
    ? hashGroupCartToken(params.rawParticipantToken)
    : null;

  const items: GroupCartItemClientDto[] = cart.items.map((item) => {
    const parsedAddOns = Array.isArray(item.addOns)
      ? (item.addOns as Array<{ id: string; name: string; price: number }>)
      : [];
    const isMine =
      callerParticipantHash !== null &&
      item.participantTokenHash === callerParticipantHash;
    return {
      id: item.id,
      participantName: item.participantName,
      isMine,
      menuItemId: item.menuItemId,
      itemName: item.itemName,
      variantName: item.variantName,
      addOns: parsedAddOns,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.unitPrice * item.quantity,
      note: item.note,
    };
  });

  const splits = computeParticipantSplits(
    cart.items.map((i) => ({
      id: i.id,
      participantTokenHash: i.participantTokenHash,
      participantName: i.participantName,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
    })),
    callerParticipantHash
  );

  const totalUnits = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const versionKey = `${effectiveStatus}:${cart.updatedAt.getTime()}:${totalUnits}:${subtotal}:${items.length}`;

  return {
    code: cart.code,
    branchId: cart.branch.id,
    branchName: cart.branch.name,
    branchSlug: cart.branch.slug || 'fs-lpu',
    hostName: cart.hostName,
    title: cart.title,
    orderType: cart.orderType,
    status: effectiveStatus,
    expiresAt: cart.expiresAt.toISOString(),
    lastActivityAt: cart.lastActivityAt.toISOString(),
    convertedOrderNumber: cart.convertedOrderNumber,
    isHost,
    totalUnits,
    subtotal,
    items,
    splits,
    versionKey,
  };
}

export async function mutateGroupCart(params: {
  code: string;
  action: 'add_item' | 'update_qty' | 'remove_item' | 'lock' | 'unlock' | 'mark_ordered';
  rawHostToken?: string | null;
  rawParticipantToken?: string | null;
  callerUserId?: string | null;
  participantName?: string;
  menuItemId?: string;
  variantName?: string;
  addOnIds?: string[];
  quantity?: number;
  note?: string;
  itemId?: string;
  orderNumber?: string;
}): Promise<{ success: boolean; error?: string }> {
  if (!(await isGroupCartFeatureEnabled())) {
    return { success: false, error: 'Group Cart Links are currently disabled.' };
  }

  await ensureGroupCartSchema();

  const cart = await prisma.groupCart.findUnique({
    where: { code: params.code.trim() },
    include: { items: true },
  });

  if (!cart) {
    return { success: false, error: 'Group cart link not found.' };
  }

  const now = new Date();
  if (
    (cart.status === 'OPEN' || cart.status === 'LOCKED') &&
    isGroupCartExpired(cart.expiresAt, now)
  ) {
    await prisma.groupCart.update({ where: { id: cart.id }, data: { status: 'EXPIRED' } });
    return { success: false, error: 'This group cart expired after 2 hours of inactivity.' };
  }

  const isHost =
    safeHashMatches(cart.hostTokenHash, params.rawHostToken) ||
    Boolean(params.callerUserId && cart.hostUserId === params.callerUserId);

  if (params.action === 'lock' || params.action === 'unlock' || params.action === 'mark_ordered') {
    if (!isHost) {
      return { success: false, error: 'Only the group cart host can lock or complete this cart.' };
    }
    if (cart.status === 'EXPIRED' || cart.status === 'ORDERED') {
      return { success: false, error: `Group cart is already ${cart.status.toLowerCase()}.` };
    }

    const nextStatus =
      params.action === 'lock' ? 'LOCKED' : params.action === 'unlock' ? 'OPEN' : 'ORDERED';

    await prisma.groupCart.update({
      where: { id: cart.id },
      data: {
        status: nextStatus,
        lastActivityAt: now,
        expiresAt: nextGroupCartExpiry(now),
        ...(params.action === 'mark_ordered' && params.orderNumber
          ? { convertedOrderNumber: params.orderNumber }
          : {}),
      },
    });
    return { success: true };
  }

  const rawPart = params.rawParticipantToken?.trim();
  if (!rawPart) {
    return { success: false, error: 'Missing friend session token. Enter your name to join first.' };
  }
  const partHash = hashGroupCartToken(rawPart);

  if (params.action === 'add_item') {
    if (cart.status !== 'OPEN') {
      return {
        success: false,
        error:
          cart.status === 'LOCKED'
            ? 'The host has locked this group cart for checkout.'
            : `Cannot modify a ${cart.status.toLowerCase()} group cart.`,
      };
    }

    const cleanName = sanitizeGroupDisplayText(params.participantName, GROUP_CART_MAX_NAME_LEN);
    if (!cleanName) {
      return { success: false, error: 'Please enter your display name (max 40 characters).' };
    }

    if (!params.menuItemId) {
      return { success: false, error: 'Select a valid dish to add.' };
    }

    const qty = Math.max(1, Math.min(10, Math.round(params.quantity ?? 1)));
    const capCheck = validateGroupCartCapacityBeforeAdd({
      existingItems: cart.items.map((i) => ({
        id: i.id,
        participantTokenHash: i.participantTokenHash,
        participantName: i.participantName,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
      })),
      participantTokenHash: partHash,
      addQuantity: qty,
    });
    if (!capCheck.allowed) {
      return { success: false, error: capCheck.error };
    }

    const dbItem = await prisma.menuItem.findFirst({
      where: { id: params.menuItemId, status: 'ACTIVE', isAvailable: true },
      include: { branchAvailability: { where: { branchId: cart.branchId } } },
    });
    if (!dbItem || (dbItem.branchAvailability[0] && !dbItem.branchAvailability[0].isAvailable)) {
      return { success: false, error: 'Selected dish is unavailable at this branch.' };
    }

    let effectivePrice = Math.round(
      Number(dbItem.branchAvailability[0]?.price ?? dbItem.price)
    );
    let resolvedVariantName: string | null = null;

    if (params.variantName && Array.isArray(dbItem.variants)) {
      const matched = (dbItem.variants as Array<Record<string, unknown>>).find(
        (v) =>
          typeof v?.name === 'string' &&
          v.name.toLowerCase() === params.variantName!.toLowerCase()
      );
      if (matched && Number(matched.price) > 0) {
        resolvedVariantName = String(matched.name);
        effectivePrice = Math.round(Number(matched.price));
      }
    }

    const resolvedAddOns: Array<{ id: string; name: string; price: number }> = [];
    if (Array.isArray(params.addOnIds) && Array.isArray(dbItem.addOns)) {
      for (const aId of params.addOnIds) {
        const matched = (dbItem.addOns as Array<Record<string, unknown>>).find(
          (a) => a && (String(a.id) === aId || String(a.name) === aId)
        );
        if (matched && typeof matched.name === 'string') {
          const price = Math.max(0, Math.round(Number(matched.price ?? 0)));
          resolvedAddOns.push({ id: String(matched.id || aId), name: matched.name, price });
          effectivePrice += price;
        }
      }
    }

    const cleanNote = sanitizeGroupDisplayText(params.note || '', GROUP_CART_MAX_NOTE_LEN) || null;

    await prisma.$transaction([
      prisma.groupCartItem.create({
        data: {
          groupCartId: cart.id,
          participantTokenHash: partHash,
          participantName: cleanName,
          menuItemId: dbItem.id,
          itemName: dbItem.name,
          variantName: resolvedVariantName,
          addOns:
            resolvedAddOns.length > 0
              ? (resolvedAddOns as unknown as Prisma.InputJsonValue)
              : undefined,
          unitPrice: effectivePrice,
          quantity: qty,
          note: cleanNote,
        },
      }),
      prisma.groupCart.update({
        where: { id: cart.id },
        data: { lastActivityAt: now, expiresAt: nextGroupCartExpiry(now) },
      }),
    ]);

    return { success: true };
  }

  // update_qty or remove_item
  if (cart.status !== 'OPEN') {
    return { success: false, error: 'Host has locked this cart; items can no longer be changed.' };
  }

  const targetItem = cart.items.find((i) => i.id === params.itemId);
  if (!targetItem) {
    return { success: false, error: 'Item no longer exists in this group cart.' };
  }

  const ownsItem = targetItem.participantTokenHash === partHash;
  if (!ownsItem && !isHost) {
    return {
      success: false,
      error: 'You can only edit or remove items that you added.',
    };
  }

  if (params.action === 'remove_item') {
    await prisma.$transaction([
      prisma.groupCartItem.delete({ where: { id: targetItem.id } }),
      prisma.groupCart.update({
        where: { id: cart.id },
        data: { lastActivityAt: now, expiresAt: nextGroupCartExpiry(now) },
      }),
    ]);
    return { success: true };
  }

  // update_qty
  const nextQty = Math.round(params.quantity ?? targetItem.quantity);
  if (nextQty <= 0) {
    await prisma.$transaction([
      prisma.groupCartItem.delete({ where: { id: targetItem.id } }),
      prisma.groupCart.update({
        where: { id: cart.id },
        data: { lastActivityAt: now, expiresAt: nextGroupCartExpiry(now) },
      }),
    ]);
    return { success: true };
  }

  const delta = nextQty - targetItem.quantity;
  if (delta > 0) {
    const capCheck = validateGroupCartCapacityBeforeAdd({
      existingItems: cart.items.map((i) => ({
        id: i.id,
        participantTokenHash: i.participantTokenHash,
        participantName: i.participantName,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
      })),
      participantTokenHash: partHash,
      addQuantity: delta,
    });
    if (!capCheck.allowed) {
      return { success: false, error: capCheck.error };
    }
  }

  await prisma.$transaction([
    prisma.groupCartItem.update({
      where: { id: targetItem.id },
      data: { quantity: Math.min(20, nextQty) },
    }),
    prisma.groupCart.update({
      where: { id: cart.id },
      data: { lastActivityAt: now, expiresAt: nextGroupCartExpiry(now) },
    }),
  ]);

  return { success: true };
}
