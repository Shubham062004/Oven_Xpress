import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ORDER_PREP_MINUTES,
  DELIVERY_READY_TIMEOUT_MINUTES,
  DINE_IN_READY_TIMEOUT_MINUTES,
  PICKUP_READY_TIMEOUT_MINUTES,
  calculateOrderMaxPrepMinutes,
  evaluateItemPrepCheckpoint,
  evaluateStageSla,
  getEffectiveNewOrderStartIso,
  getNewOrderTimeoutMinutes,
  getReadyStageTimeoutMinutes,
} from '../src/lib/kitchen/sla-utils';
import {
  buildRecoveryCouponUrl,
  isRecoveryCouponActionUrl,
  parseRecoverySearchParams,
  suggestRecoveryCouponCode,
} from '../src/lib/coupons/recovery-utils';

describe('KDS order prep max & stage SLA evaluation', () => {
  it('computes order max prep time across mixed dishes (Pizza 15m + Burger 10m + Coke 1m = 15m)', () => {
    const maxMins = calculateOrderMaxPrepMinutes([
      { preparationTimeMinutes: 15 },
      { preparationTimeMinutes: 10 },
      { preparationTimeMinutes: 1 },
    ]);
    assert.equal(maxMins, 15);
  });

  it('respects fast single-item prep times and defaults safely when missing', () => {
    assert.equal(calculateOrderMaxPrepMinutes([{ preparationTimeMinutes: 1 }]), 1);
    assert.equal(
      calculateOrderMaxPrepMinutes([{ preparationTimeMinutes: 0 }, { preparationTimeMinutes: null }]),
      DEFAULT_ORDER_PREP_MINUTES
    );
  });

  it('returns 10m pickup/delivery SLA, 5m dine-in SLA, and scaled new-order acceptance SLA', () => {
    assert.equal(getReadyStageTimeoutMinutes('TAKEAWAY'), PICKUP_READY_TIMEOUT_MINUTES);
    assert.equal(PICKUP_READY_TIMEOUT_MINUTES, 10);
    assert.equal(getReadyStageTimeoutMinutes('DELIVERY'), DELIVERY_READY_TIMEOUT_MINUTES);
    assert.equal(getReadyStageTimeoutMinutes('DINE_IN'), DINE_IN_READY_TIMEOUT_MINUTES);

    assert.equal(getNewOrderTimeoutMinutes(5), 2);
    assert.equal(getNewOrderTimeoutMinutes(15), 3);
    assert.equal(getNewOrderTimeoutMinutes(25), 5);
  });

  it('transitions stage SLA urgency cleanly from green -> yellow -> red', () => {
    const startMs = Date.parse('2026-12-15T12:00:00.000Z');
    const startIso = new Date(startMs).toISOString();

    // 5m elapsed on 10m pickup SLA => green ('ok')
    const okRes = evaluateStageSla({
      startIso,
      timeoutMinutes: 10,
      nowMs: startMs + 5 * 60 * 1000,
    });
    assert.equal(okRes.urgency, 'ok');
    assert.equal(okRes.formattedCountdown, '5m 0s left');

    // 8m elapsed on 10m SLA (2m remaining <= 25% of 10m) => yellow ('low')
    const lowRes = evaluateStageSla({
      startIso,
      timeoutMinutes: 10,
      nowMs: startMs + 8 * 60 * 1000,
    });
    assert.equal(lowRes.urgency, 'low');
    assert.equal(lowRes.formattedCountdown, '2m 0s left');

    // 11m 30s elapsed on 10m SLA => red ('overdue')
    const overdueRes = evaluateStageSla({
      startIso,
      timeoutMinutes: 10,
      nowMs: startMs + (11 * 60 + 30) * 1000,
    });
    assert.equal(overdueRes.urgency, 'overdue');
    assert.equal(overdueRes.formattedCountdown, '+1m 30s overdue');
  });

  it('delays NEW ORDER SLA start clock until promotion window opens for scheduled orders', () => {
    const confirmedIso = '2026-12-15T10:00:00.000Z';
    const scheduledIso = '2026-12-15T13:00:00.000Z';
    const effective = getEffectiveNewOrderStartIso({
      createdAt: confirmedIso,
      confirmedAt: confirmedIso,
      scheduledFor: scheduledIso,
      targetPrepMinutes: 15,
    });
    // Promotion opens 15 + 5 = 20m before scheduledFor => 12:40:00.000Z
    assert.equal(effective, '2026-12-15T12:40:00.000Z');
  });
});

describe('Per-dish KDS checkpoint alerts (bounded strictly to order max prep time)', () => {
  const prepStartMs = Date.parse('2026-12-15T12:00:00.000Z');
  const prepStartIso = new Date(prepStartMs).toISOString();

  it('does not show Ready/Not-Ready prompt before the dish prep time elapses', () => {
    const evalEarly = evaluateItemPrepCheckpoint({
      itemPrepMinutes: 10,
      orderMaxPrepMinutes: 15,
      orderStartIso: prepStartIso,
      prepState: 'PENDING',
      nowMs: prepStartMs + (9 * 60 + 45) * 1000,
    });
    assert.equal(evalEarly.isDueOrPast, false);
    assert.equal(evalEarly.showPrompt, false);
    assert.equal(evalEarly.urgency, 'low');
  });

  it('shows Green Ready & enabled Red Not-Ready buttons once dish time (10m) elapses within 15m order max', () => {
    const evalDue = evaluateItemPrepCheckpoint({
      itemPrepMinutes: 10,
      orderMaxPrepMinutes: 15,
      orderStartIso: prepStartIso,
      prepState: 'PENDING',
      nowMs: prepStartMs + (10 * 60 + 5) * 1000,
    });
    assert.equal(evalDue.isDueOrPast, true);
    assert.equal(evalDue.showPrompt, true);
    assert.equal(evalDue.canPressRedDelay, true);
    assert.equal(evalDue.isRedDelayExpired, false);
  });

  it('snoozes chime while keeping Green Ready prompt visible when Red is clicked before 15m max, then locks Red at 15m', () => {
    const checkedMs = prepStartMs + 10 * 60 * 1000;
    const snoozed = evaluateItemPrepCheckpoint({
      itemPrepMinutes: 10,
      orderMaxPrepMinutes: 15,
      orderStartIso: prepStartIso,
      prepState: 'NOT_READY',
      prepCheckedAt: new Date(checkedMs).toISOString(),
      nowMs: checkedMs + 20 * 1000,
    });
    assert.equal(snoozed.isSnoozedNotReady, true);
    assert.equal(snoozed.showPrompt, true);
    assert.equal(snoozed.shouldTriggerAlertChime, false);
    assert.equal(snoozed.canPressRedDelay, true);

    // At 15m 00s (order max reached), Red delay MUST be disabled and chime re-enabled
    const atMax = evaluateItemPrepCheckpoint({
      itemPrepMinutes: 10,
      orderMaxPrepMinutes: 15,
      orderStartIso: prepStartIso,
      prepState: 'NOT_READY',
      prepCheckedAt: new Date(checkedMs).toISOString(),
      nowMs: prepStartMs + 15 * 60 * 1000,
    });
    assert.equal(atMax.showPrompt, true);
    assert.equal(atMax.canPressRedDelay, false);
    assert.equal(atMax.isRedDelayExpired, true);
    assert.equal(atMax.shouldTriggerAlertChime, true);
    assert.equal(atMax.urgency, 'overdue');
  });

  it('clears prompt permanently once dish is confirmed READY', () => {
    const readyEval = evaluateItemPrepCheckpoint({
      itemPrepMinutes: 10,
      orderMaxPrepMinutes: 15,
      orderStartIso: prepStartIso,
      prepState: 'READY',
      nowMs: prepStartMs + 20 * 60 * 1000,
    });
    assert.equal(readyEval.showPrompt, false);
    assert.equal(readyEval.urgency, 'ok');
  });
});

describe('Customer-specific stock cancellation recovery coupon utilities', () => {
  it('generates clean SORRY-XXXX codes and round-trips deep-link Owner notification params', () => {
    assert.equal(suggestRecoveryCouponCode('OX-20261215-9275'), 'SORRY-9275');

    const url = buildRecoveryCouponUrl({
      orderNumber: 'OX-20261215-9275',
      branchId: 'branch_123',
      branchName: 'Food Square LPU',
      customerUserId: 'user_abc',
      customerName: 'Aarav Sharma',
      customerPhone: '9876543210',
      reason: 'Pizza Dough (need 1 KG, have 0 KG)',
    });

    assert.equal(isRecoveryCouponActionUrl(url), true);
    assert.equal(isRecoveryCouponActionUrl('/orders/123'), false);

    const qs = url.split('?')[1];
    const parsed = parseRecoverySearchParams(new URLSearchParams(qs));
    assert.ok(parsed);
    assert.equal(parsed.orderNumber, 'OX-20261215-9275');
    assert.equal(parsed.customerUserId, 'user_abc');
    assert.equal(parsed.branchId, 'branch_123');
    assert.equal(parsed.customerName, 'Aarav Sharma');
    assert.equal(parsed.customerPhone, '9876543210');
    assert.equal(parsed.suggestedCode, 'SORRY-9275');
  });
});
