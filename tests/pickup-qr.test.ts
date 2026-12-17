import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPickupQrPayload,
  evaluatePickupOrderState,
  generateSignedPickupCode,
  parsePickupScanOrInput,
  verifySignedPickupCode,
} from '../src/lib/orders/pickup-code';
import { aggregateBulkItemsForManager } from '../src/lib/kitchen/unit-utils';

const SECRET = 'test-pickup-signing-secret';

test('signed pickup code is deterministic HMAC of orderId and unguessable', () => {
  const codeA1 = generateSignedPickupCode('ord_123456', SECRET);
  const codeA2 = generateSignedPickupCode('ord_123456', SECRET);
  const codeB = generateSignedPickupCode('ord_123457', SECRET);

  assert.equal(codeA1.length, 8);
  assert.equal(codeA1, codeA2);
  assert.notEqual(codeA1, codeB);

  const qr = buildPickupQrPayload({
    orderId: 'ord_123456',
    orderNumber: 'OX-20261217-0009',
    secretOverride: SECRET,
  });
  assert.equal(qr.qrPayload, `OX1:OX-20261217-0009:${codeA1}`);

  const parsedQr = parsePickupScanOrInput(qr.qrPayload);
  assert.deepEqual(parsedQr, {
    kind: 'QR_TOKEN',
    orderNumber: 'OX-20261217-0009',
    shortCode: codeA1,
  });

  const parsedManual = parsePickupScanOrInput(qr.formattedCode.toLowerCase());
  assert.deepEqual(parsedManual, {
    kind: 'SHORT_CODE',
    shortCode: codeA1,
  });
});

test('pickup verification rejects tampered codes, wrong branches, double handovers, and cancelled orders', () => {
  const orderId = 'ord_abc99';
  const code = generateSignedPickupCode(orderId, SECRET);

  // Tampered code
  assert.equal(
    verifySignedPickupCode({
      orderId,
      candidateCode: code.slice(0, 7) + (code.endsWith('A') ? 'B' : 'A'),
      secretOverride: SECRET,
    }),
    false
  );

  const tamperedEval = evaluatePickupOrderState({
    order: {
      id: orderId,
      orderNumber: 'OX-20261217-0010',
      branchId: 'branch_lpu',
      branchName: 'Food Square',
      status: 'READY',
      completedAt: null,
    },
    isAuthorizedBranch: true,
    candidateCode: 'ZZZZZZZZ',
    secretOverride: SECRET,
  });
  assert.equal(tamperedEval.ok, false);
  if (!tamperedEval.ok) assert.equal(tamperedEval.code, 'TAMPERED_OR_INVALID');

  // Wrong branch isolation
  const wrongBranchEval = evaluatePickupOrderState({
    order: {
      id: orderId,
      orderNumber: 'OX-20261217-0010',
      branchId: 'branch_other',
      branchName: 'Law Gate',
      status: 'READY',
      completedAt: null,
    },
    isAuthorizedBranch: false,
    candidateCode: code,
    secretOverride: SECRET,
  });
  assert.equal(wrongBranchEval.ok, false);
  if (!wrongBranchEval.ok) assert.equal(wrongBranchEval.code, 'WRONG_BRANCH');

  // Double handover rejection (already COMPLETED)
  const doubleHandover = evaluatePickupOrderState({
    order: {
      id: orderId,
      orderNumber: 'OX-20261217-0010',
      branchId: 'branch_lpu',
      branchName: 'Food Square',
      status: 'COMPLETED',
      completedAt: new Date(),
    },
    isAuthorizedBranch: true,
    candidateCode: code,
    secretOverride: SECRET,
  });
  assert.equal(doubleHandover.ok, false);
  if (!doubleHandover.ok) assert.equal(doubleHandover.code, 'ALREADY_COMPLETED');

  // Cancelled order rejection
  const cancelledEval = evaluatePickupOrderState({
    order: {
      id: orderId,
      orderNumber: 'OX-20261217-0010',
      branchId: 'branch_lpu',
      branchName: 'Food Square',
      status: 'CANCELLED',
      completedAt: null,
    },
    isAuthorizedBranch: true,
    candidateCode: code,
    secretOverride: SECRET,
  });
  assert.equal(cancelledEval.ok, false);
  if (!cancelledEval.ok) assert.equal(cancelledEval.code, 'CANCELLED');

  // Not ready yet
  const preparingEval = evaluatePickupOrderState({
    order: {
      id: orderId,
      orderNumber: 'OX-20261217-0010',
      branchId: 'branch_lpu',
      branchName: 'Food Square',
      status: 'PREPARING',
      completedAt: null,
    },
    isAuthorizedBranch: true,
    candidateCode: code,
    secretOverride: SECRET,
  });
  assert.equal(preparingEval.ok, false);
  if (!preparingEval.ok) assert.equal(preparingEval.code, 'NOT_READY');

  // Valid READY order passes
  const readyEval = evaluatePickupOrderState({
    order: {
      id: orderId,
      orderNumber: 'OX-20261217-0010',
      branchId: 'branch_lpu',
      branchName: 'Food Square',
      status: 'READY',
      completedAt: null,
    },
    isAuthorizedBranch: true,
    activeBranchId: 'branch_lpu',
    candidateCode: code,
    secretOverride: SECRET,
  });
  assert.deepEqual(readyEval, { ok: true });
});

test('KDS batching aggregates CONFIRMED and PREPARING items cleanly by item and variant', () => {
  const summary = aggregateBulkItemsForManager([
    {
      id: 'o1',
      items: [
        { menuItemId: 'm1', itemName: 'Margherita Pizza', variantName: 'Medium', quantity: 4, approvedUnitsCount: 2 },
        { menuItemId: 'm2', itemName: 'Classic Fries', variantName: null, quantity: 5, approvedUnitsCount: 5 },
      ],
    },
    {
      id: 'o2',
      items: [
        { menuItemId: 'm1', itemName: 'Margherita Pizza', variantName: 'Medium', quantity: 2, approvedUnitsCount: 0 },
        { menuItemId: 'm1', itemName: 'Margherita Pizza', variantName: 'Large', quantity: 1, approvedUnitsCount: 0 },
        { menuItemId: 'm2', itemName: 'Classic Fries', variantName: null, quantity: 4, approvedUnitsCount: 4 },
      ],
    },
  ]);

  const mediumMargherita = summary.find((s) => s.displayName === 'Margherita Pizza (Medium)');
  const largeMargherita = summary.find((s) => s.displayName === 'Margherita Pizza (Large)');
  const fries = summary.find((s) => s.displayName === 'Classic Fries');

  assert.equal(mediumMargherita?.totalQuantity, 6);
  assert.equal(mediumMargherita?.approvedUnits, 2);
  assert.equal(mediumMargherita?.pendingUnits, 4);
  assert.equal(mediumMargherita?.allApproved, false);

  assert.equal(largeMargherita?.totalQuantity, 1);
  assert.equal(largeMargherita?.orderCount, 1);

  assert.equal(fries?.totalQuantity, 9);
  assert.equal(fries?.allApproved, true);
  assert.equal(fries?.pendingUnits, 0);
});
