import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGstInvoiceBreakdownFromStoredOrder,
  deriveBranchInvoicePrefix,
  extractGstInvoiceSequence,
  formatGstInvoiceNumber,
  formatMonthlyInvoicesCsv,
  getIndianFinancialYearLabel,
} from '../src/lib/invoices/invoice-core';
import { validateOptionalGstin } from '../src/lib/settings/legal-validators';

test('Indian Financial Year calculation follows April 1 - March 31 IST boundaries', () => {
  // Dec 17, 2026 -> FY 2026-27
  assert.equal(getIndianFinancialYearLabel(new Date('2026-12-17T10:00:00Z')), '2026-27');

  // Jan 15, 2027 -> still FY 2026-27
  assert.equal(getIndianFinancialYearLabel(new Date('2027-01-15T10:00:00Z')), '2026-27');

  // Mar 31, 2027 23:00 IST (17:30 UTC) -> still FY 2026-27
  assert.equal(getIndianFinancialYearLabel(new Date('2027-03-31T17:30:00Z')), '2026-27');

  // Mar 31, 2027 19:00 UTC (Apr 1, 2027 00:30 IST!) -> flips to FY 2027-28!
  assert.equal(getIndianFinancialYearLabel(new Date('2027-03-31T19:00:00Z')), '2027-28');
});

test('branch invoice numbering produces gapless sequential FY-scoped IDs', () => {
  const prefix = deriveBranchInvoicePrefix('fs', 'Food Square LPU');
  assert.equal(prefix, 'FS');

  const inv1 = formatGstInvoiceNumber(prefix, '2026-27', 123);
  assert.equal(inv1, 'FS/2026-27/000123');
  assert.equal(extractGstInvoiceSequence(inv1, '2026-27'), 123);

  // Different FY resets cleanly
  assert.equal(extractGstInvoiceSequence(inv1, '2027-28'), 0);
});

test('stored-order GST calculation splits CGST+SGST cleanly without recomputing from current menu', () => {
  // Typical intra-state Punjab order: ₹200 subtotal + ₹10 packaging + ₹0 delivery + ₹11 GST = ₹221
  const evenCase = computeGstInvoiceBreakdownFromStoredOrder({
    subtotal: 200,
    discountAmount: 0,
    packagingCharge: 10,
    deliveryCharge: 0,
    taxAmount: 11,
    totalAmount: 221,
    isIntraState: true,
  });
  assert.equal(evenCase.taxableValue, 210);
  assert.equal(evenCase.cgst, 5.5);
  assert.equal(evenCase.sgst, 5.5);
  assert.equal(evenCase.igst, 0);
  assert.equal(evenCase.roundOff, 0);
  assert.equal(evenCase.total, 221);

  // Odd-paise taxAmount splits accurately so cgst + sgst === taxAmount
  const oddPaiseCase = computeGstInvoiceBreakdownFromStoredOrder({
    subtotal: 247,
    discountAmount: 0,
    packagingCharge: 0,
    deliveryCharge: 0,
    taxAmount: 12.35,
    totalAmount: 259,
    isIntraState: true,
  });
  assert.equal(Number((oddPaiseCase.cgst + oddPaiseCase.sgst).toFixed(2)), 12.35);
  assert.equal(
    Number(
      (
        oddPaiseCase.taxableValue +
        oddPaiseCase.cgst +
        oddPaiseCase.sgst +
        oddPaiseCase.igst +
        oddPaiseCase.roundOff
      ).toFixed(2)
    ),
    oddPaiseCase.total
  );

  // Inter-state case routes tax cleanly to IGST
  const interState = computeGstInvoiceBreakdownFromStoredOrder({
    subtotal: 500,
    discountAmount: 50,
    packagingCharge: 10,
    deliveryCharge: 30,
    taxAmount: 25,
    totalAmount: 515,
    isIntraState: false,
  });
  assert.equal(interState.cgst, 0);
  assert.equal(interState.sgst, 0);
  assert.equal(interState.igst, 25);
  assert.equal(interState.taxableValue, 490);
});

test('monthly GST CSV export neutralizes formula injection and formats amounts to 2 decimals', () => {
  const csv = formatMonthlyInvoicesCsv([
    {
      invoiceNumber: 'FS/2026-27/000001',
      financialYear: '2026-27',
      issuedAtIso: '2026-12-17T08:30:00Z',
      orderNumber: 'OX-20261217-0001',
      branchName: 'Food Square, LPU',
      buyerName: '=CMD|calc',
      buyerGstin: '03ABCDE1234F1Z5',
      sacCode: '996331',
      taxableValue: 200,
      cgst: 5,
      sgst: 5,
      igst: 0,
      roundOff: 0,
      total: 210,
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Invoice Number,Financial Year'));
  assert.ok(lines[1].includes("'=CMD|calc"));
  assert.ok(lines[1].includes('"Food Square, LPU"'));
  assert.ok(lines[1].includes('200.00,5.00,5.00,0.00,0.00,210.00'));
});

test('buyer GSTIN at checkout obeys 15-char GSTIN validator when entered', () => {
  assert.deepEqual(validateOptionalGstin(''), { success: true, data: '' });
  assert.equal(validateOptionalGstin('03ABCDE1234F1Z5').success, true);
  assert.equal(validateOptionalGstin('INVALID_GST').success, false);
});
