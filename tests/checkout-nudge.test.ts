import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCheckoutNudgeEligibility,
  isIstQuietHours,
  type CheckoutNudgeCandidate,
} from '../src/lib/notifications/checkout-nudge-core';

function istDate(isoNoZone: string): Date {
  return new Date(`${isoNoZone}:00+05:30`);
}

function makeCandidate(overrides?: Partial<CheckoutNudgeCandidate>): CheckoutNudgeCandidate {
  return {
    id: 'intent-1',
    updatedAt: istDate('2026-12-17T13:00'),
    nudgedAt: null,
    convertedAt: null,
    whatsappOptIn: true,
    recipientPhone: '+919876543210',
    customerPhoneHash: 'hash-user-1',
    branchOpeningTime: '11:00',
    branchClosingTime: '23:00',
    itemCount: 2,
    subtotalInr: 348,
    ...overrides,
  };
}

test('isIstQuietHours enforces 22:00 to 08:00 Asia/Kolkata strictly', () => {
  assert.equal(isIstQuietHours(istDate('2026-12-17T22:00')), true);
  assert.equal(isIstQuietHours(istDate('2026-12-17T23:45')), true);
  assert.equal(isIstQuietHours(istDate('2026-12-18T03:30')), true);
  assert.equal(isIstQuietHours(istDate('2026-12-18T07:59')), true);
  assert.equal(isIstQuietHours(istDate('2026-12-18T08:00')), false);
  assert.equal(isIstQuietHours(istDate('2026-12-17T14:30')), false);
});

test('evaluateCheckoutNudgeEligibility enforces idle >=30m, open branch, consent, and 24h cap', () => {
  const now = istDate('2026-12-17T13:45'); // 45m after 13:00, daytime open 11:00-23:00

  const valid = evaluateCheckoutNudgeEligibility({
    featureEnabled: true,
    whatsappAlertsEnabled: true,
    candidate: makeCandidate(),
    recentlyNudgedHashes: new Set(),
    now,
  });
  assert.equal(valid.eligible, true);

  // Only 15 minutes idle -> rejected
  const tooFresh = evaluateCheckoutNudgeEligibility({
    featureEnabled: true,
    whatsappAlertsEnabled: true,
    candidate: makeCandidate({ updatedAt: istDate('2026-12-17T13:30') }),
    recentlyNudgedHashes: new Set(),
    now,
  });
  assert.equal(tooFresh.eligible, false);
  if (!tooFresh.eligible) assert.equal(tooFresh.reason, 'NOT_IDLE_ENOUGH');

  // Opt-out -> rejected
  const optedOut = evaluateCheckoutNudgeEligibility({
    featureEnabled: true,
    whatsappAlertsEnabled: true,
    candidate: makeCandidate({ whatsappOptIn: false }),
    recentlyNudgedHashes: new Set(),
    now,
  });
  assert.equal(optedOut.eligible, false);
  if (!optedOut.eligible) assert.equal(optedOut.reason, 'NO_OPT_IN');

  // Already nudged in past 24h -> frequency capped
  const capped = evaluateCheckoutNudgeEligibility({
    featureEnabled: true,
    whatsappAlertsEnabled: true,
    candidate: makeCandidate(),
    recentlyNudgedHashes: new Set(['hash-user-1']),
    now,
  });
  assert.equal(capped.eligible, false);
  if (!capped.eligible) assert.equal(capped.reason, 'FREQUENCY_CAPPED_24H');

  // Quiet hours at 22:15 IST -> blocked even when branch closes later
  const quiet = evaluateCheckoutNudgeEligibility({
    featureEnabled: true,
    whatsappAlertsEnabled: true,
    candidate: makeCandidate({
      updatedAt: istDate('2026-12-17T21:30'),
      branchClosingTime: '23:30',
    }),
    recentlyNudgedHashes: new Set(),
    now: istDate('2026-12-17T22:15'),
  });
  assert.equal(quiet.eligible, false);
  if (!quiet.eligible) assert.equal(quiet.reason, 'QUIET_HOURS_IST');

  // Branch closed at 10:00 IST (opens at 11:00) -> blocked
  const closed = evaluateCheckoutNudgeEligibility({
    featureEnabled: true,
    whatsappAlertsEnabled: true,
    candidate: makeCandidate({ updatedAt: istDate('2026-12-17T09:00') }),
    recentlyNudgedHashes: new Set(),
    now: istDate('2026-12-17T10:00'),
  });
  assert.equal(closed.eligible, false);
  if (!closed.eligible) assert.equal(closed.reason, 'BRANCH_CLOSED');
});
