import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeParticipantSplits,
  generateGroupCartShareCode,
  GROUP_CART_IDLE_TTL_MS,
  GROUP_CART_MAX_ITEMS,
  GROUP_CART_MAX_PARTICIPANTS,
  isGroupCartExpired,
  nextGroupCartExpiry,
  safeHashMatches,
  hashGroupCartToken,
  sanitizeGroupDisplayText,
  validateGroupCartCapacityBeforeAdd,
} from '../src/lib/group-cart/group-cart-core';

test('generateGroupCartShareCode creates unguessable unique 16-hex-char tokens', () => {
  const c1 = generateGroupCartShareCode();
  const c2 = generateGroupCartShareCode();
  assert.equal(c1.length, 16);
  assert.notEqual(c1, c2);
  assert.match(c1, /^[a-f0-9]{16}$/);
});

test('group cart expiration enforces 2h idle TTL and constant-time token verification', () => {
  const t0 = new Date('2026-12-17T06:00:00Z');
  const expiresAt = nextGroupCartExpiry(t0);
  assert.equal(expiresAt.getTime() - t0.getTime(), GROUP_CART_IDLE_TTL_MS);

  assert.equal(isGroupCartExpired(expiresAt, new Date('2026-12-17T07:59:59Z')), false);
  assert.equal(isGroupCartExpired(expiresAt, new Date('2026-12-17T08:00:00Z')), true);

  const hash = hashGroupCartToken('secret-host-123');
  assert.equal(safeHashMatches(hash, 'secret-host-123'), true);
  assert.equal(safeHashMatches(hash, 'wrong-host-123'), false);
});

test('sanitizeGroupDisplayText neutralizes angle brackets and caps length', () => {
  const cleaned = sanitizeGroupDisplayText('  <script>alert(1)</script> Rohan  ', 20);
  assert.equal(cleaned.includes('<'), false);
  assert.equal(cleaned.includes('>'), false);
  assert.ok(cleaned.length <= 20);
});

test('validateGroupCartCapacityBeforeAdd enforces 15 participants and 40 total items', () => {
  const fullParticipants = Array.from({ length: GROUP_CART_MAX_PARTICIPANTS }, (_, idx) => ({
    id: `it-${idx}`,
    participantTokenHash: `p-${idx}`,
    participantName: `Friend ${idx}`,
    unitPrice: 100,
    quantity: 1,
  }));

  const rejected16th = validateGroupCartCapacityBeforeAdd({
    existingItems: fullParticipants,
    participantTokenHash: 'p-new',
    addQuantity: 1,
  });
  assert.equal(rejected16th.allowed, false);

  const allowedExisting = validateGroupCartCapacityBeforeAdd({
    existingItems: fullParticipants,
    participantTokenHash: 'p-0',
    addQuantity: 2,
  });
  assert.equal(allowedExisting.allowed, true);

  const maxItemsCheck = validateGroupCartCapacityBeforeAdd({
    existingItems: [
      {
        id: 'it-1',
        participantTokenHash: 'p-0',
        participantName: 'Aarav',
        unitPrice: 199,
        quantity: GROUP_CART_MAX_ITEMS - 1,
      },
    ],
    participantTokenHash: 'p-0',
    addQuantity: 2,
  });
  assert.equal(maxItemsCheck.allowed, false);
});

test('computeParticipantSplits calculates per-friend share and caller ownership', () => {
  const callerHash = 'hash-rahul';
  const splits = computeParticipantSplits(
    [
      { id: '1', participantTokenHash: callerHash, participantName: 'Rahul', unitPrice: 199, quantity: 1 },
      { id: '2', participantTokenHash: 'hash-priya', participantName: 'Priya', unitPrice: 149, quantity: 2 },
      { id: '3', participantTokenHash: callerHash, participantName: 'Rahul', unitPrice: 89, quantity: 1 },
    ],
    callerHash
  );

  assert.equal(splits.length, 2);
  assert.equal(splits[0].participantName, 'Priya');
  assert.equal(splits[0].subtotal, 298);
  assert.equal(splits[0].isCurrentUser, false);
  assert.equal(splits[1].participantName, 'Rahul');
  assert.equal(splits[1].subtotal, 288);
  assert.equal(splits[1].itemCount, 2);
  assert.equal(splits[1].isCurrentUser, true);
});
