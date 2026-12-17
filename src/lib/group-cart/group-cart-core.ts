import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const GROUP_CART_IDLE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const GROUP_CART_MAX_PARTICIPANTS = 15;
export const GROUP_CART_MAX_ITEMS = 40;
export const GROUP_CART_MAX_NAME_LEN = 40;
export const GROUP_CART_MAX_NOTE_LEN = 120;

export function generateGroupCartShareCode(): string {
  // 8 random bytes -> 16 hex chars (64 bits of entropy, unguessable)
  return randomBytes(8).toString('hex');
}

export function generateParticipantSecretToken(): string {
  return randomBytes(16).toString('hex');
}

export function hashGroupCartToken(token: string): string {
  return createHash('sha256').update(token.trim()).digest('hex');
}

export function safeHashMatches(storedHash: string, candidateRawToken: string | null | undefined): boolean {
  if (!candidateRawToken || !storedHash) return false;
  const candidateHash = hashGroupCartToken(candidateRawToken);
  const a = Buffer.from(storedHash, 'utf8');
  const b = Buffer.from(candidateHash, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Strips HTML tags, angle brackets, control chars, and trims to prevent XSS on shared screens.
 */
export function sanitizeGroupDisplayText(value: unknown, maxLen: number = GROUP_CART_MAX_NAME_LEN): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function nextGroupCartExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + GROUP_CART_IDLE_TTL_MS);
}

export function isGroupCartExpired(expiresAt: Date, now: Date = new Date()): boolean {
  return expiresAt.getTime() <= now.getTime();
}

export interface GroupCartItemParticipantView {
  id: string;
  participantTokenHash: string;
  participantName: string;
  unitPrice: number;
  quantity: number;
}

export interface ParticipantSplitTotal {
  participantName: string;
  itemCount: number;
  subtotal: number;
  isCurrentUser: boolean;
}

export function validateGroupCartCapacityBeforeAdd(params: {
  existingItems: GroupCartItemParticipantView[];
  participantTokenHash: string;
  addQuantity: number;
}): { allowed: true } | { allowed: false; error: string } {
  const qty = Math.max(1, Math.round(params.addQuantity));
  const existingTotalUnits = params.existingItems.reduce((sum, i) => sum + i.quantity, 0);
  if (existingTotalUnits + qty > GROUP_CART_MAX_ITEMS) {
    return {
      allowed: false,
      error: `Group cart limit reached (maximum ${GROUP_CART_MAX_ITEMS} total items per order).`,
    };
  }

  const participants = new Set(params.existingItems.map((i) => i.participantTokenHash));
  if (!participants.has(params.participantTokenHash) && participants.size >= GROUP_CART_MAX_PARTICIPANTS) {
    return {
      allowed: false,
      error: `Group cart participant cap reached (maximum ${GROUP_CART_MAX_PARTICIPANTS} friends).`,
    };
  }

  return { allowed: true };
}

export function computeParticipantSplits(
  items: GroupCartItemParticipantView[],
  callerTokenHash: string | null
): ParticipantSplitTotal[] {
  const map = new Map<string, ParticipantSplitTotal>();
  for (const item of items) {
    const key = item.participantTokenHash;
    const cur = map.get(key) ?? {
      participantName: item.participantName,
      itemCount: 0,
      subtotal: 0,
      isCurrentUser: callerTokenHash !== null && item.participantTokenHash === callerTokenHash,
    };
    cur.itemCount += item.quantity;
    cur.subtotal += item.unitPrice * item.quantity;
    map.set(key, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.subtotal - a.subtotal);
}
