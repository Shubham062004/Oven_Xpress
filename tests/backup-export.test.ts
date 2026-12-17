import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCsvRow,
  getCsvHeaderRow,
  isCriticalBackupDataset,
  serializeEmployeeRow,
  serializeInvoiceRow,
  serializeOrderRow,
  serializeStockTransactionRow,
  streamCsvChunksWithCursor,
} from '../src/lib/backup/critical-export-core';

test('isCriticalBackupDataset allows only supported critical datasets', () => {
  assert.equal(isCriticalBackupDataset('orders'), true);
  assert.equal(isCriticalBackupDataset('invoices'), true);
  assert.equal(isCriticalBackupDataset('employees'), true);
  assert.equal(isCriticalBackupDataset('inventory_ledger'), true);
  assert.equal(isCriticalBackupDataset('users'), false);
  assert.equal(isCriticalBackupDataset('../etc/passwd'), false);
});

test('formatCsvRow prevents CWE-1236 spreadsheet formula injection and escapes commas/quotes', () => {
  const row = formatCsvRow([
    '=CMD|"/C calc"!A0',
    '+123456',
    '@SUM(A1:A5)',
    '-100',
    'Regular "Cheese" Pizza, Large',
  ]);
  assert.equal(
    row,
    `"'=CMD|""/C calc""!A0",'+123456,'@SUM(A1:A5),'-100,"Regular ""Cheese"" Pizza, Large"\r\n`
  );
});

test('streamCsvChunksWithCursor streams bounded cursor batches without holding entire dataset', async () => {
  const pagesRequested: Array<string | undefined> = [];
  const dataset = [
    { id: 'id-1', label: 'First' },
    { id: 'id-2', label: 'Second' },
    { id: 'id-3', label: 'Third' },
    { id: 'id-4', label: 'Fourth' },
    { id: 'id-5', label: 'Fifth' },
  ];

  const generator = streamCsvChunksWithCursor<{ id: string; label: string }>({
    headerRow: 'id,label\r\n',
    batchSize: 2,
    includeUtf8Bom: true,
    fetchPage: async (cursor, take) => {
      pagesRequested.push(cursor);
      const startIndex = cursor ? dataset.findIndex((r) => r.id === cursor) + 1 : 0;
      return dataset.slice(startIndex, startIndex + take);
    },
    serializeRow: (item) => `${item.id},${item.label}\r\n`,
  });

  // 1st pull yields header immediately before touching page 1
  const headerStep = await generator.next();
  assert.equal(headerStep.done, false);
  assert.equal(headerStep.value, '\uFEFFid,label\r\n');
  assert.equal(pagesRequested.length, 0);

  // 2nd pull fetches only first 2 rows (cursor undefined)
  const batch1 = await generator.next();
  assert.equal(batch1.value, 'id-1,First\r\nid-2,Second\r\n');
  assert.deepEqual(pagesRequested, [undefined]);

  // 3rd pull resumes from cursor 'id-2'
  const batch2 = await generator.next();
  assert.equal(batch2.value, 'id-3,Third\r\nid-4,Fourth\r\n');
  assert.deepEqual(pagesRequested, [undefined, 'id-2']);

  // 4th pull resumes from cursor 'id-4' and terminates cleanly (< batchSize)
  const batch3 = await generator.next();
  assert.equal(batch3.value, 'id-5,Fifth\r\n');
  const endStep = await generator.next();
  assert.equal(endStep.done, true);
});

test('critical dataset serializers emit expected headers and column counts', () => {
  const orderCsv =
    getCsvHeaderRow('orders') +
    serializeOrderRow({
      id: 'ord_1',
      orderNumber: 'OX-LPU-001',
      orderType: 'PICKUP',
      status: 'COMPLETED',
      customerName: '=MaliciousCustomer',
      customerPhone: '+919876543210',
      subtotal: '299',
      discountAmount: '50',
      taxAmount: '12.45',
      packagingCharge: '10',
      deliveryCharge: '0',
      totalAmount: '271.45',
      couponCode: 'FIRST50',
      loyaltyPointsRedeemed: 20,
      loyaltyDiscountAmount: '20',
      createdAt: new Date('2026-12-17T06:00:00.000Z'),
      completedAt: new Date('2026-12-17T06:15:00.000Z'),
      cancelledAt: null,
      cancellationReason: null,
      branch: { code: 'FS-LPU', name: 'Food Square' },
    });
  const orderLines = orderCsv.trim().split('\r\n');
  assert.equal(orderLines.length, 2);
  assert.ok(orderLines[1].includes("'=MaliciousCustomer"));
  assert.ok(orderLines[1].includes('271.45'));

  const invoiceRow = serializeInvoiceRow({
    id: 'inv_1',
    invoiceNumber: 'INV/26-27/0001',
    financialYear: '2026-27',
    orderId: 'ord_1',
    buyerName: 'Student Buyer',
    buyerGstin: null,
    sacCode: '996331',
    taxableValue: '249',
    cgst: '6.22',
    sgst: '6.23',
    igst: '0',
    roundOff: '0',
    total: '261.45',
    issuedAt: new Date('2026-12-17T06:15:00.000Z'),
    branch: { code: 'FS-LPU', name: 'Food Square' },
    order: { orderNumber: 'OX-LPU-001' },
  });
  assert.ok(invoiceRow.includes('INV/26-27/0001'));
  assert.ok(invoiceRow.includes('996331'));

  const empRow = serializeEmployeeRow({
    id: 'emp_1',
    employeeCode: 'OX-001',
    firstName: 'Ravi',
    lastName: 'Kumar',
    designation: 'Head Chef',
    employmentStatus: 'ACTIVE',
    phone: '9876543210',
    email: 'ravi@ovenxpress.com',
    salary: '22000',
    salaryType: 'MONTHLY',
    joiningDate: new Date('2026-01-10T00:00:00.000Z'),
    userId: 'usr_1',
    createdAt: new Date('2026-01-10T00:00:00.000Z'),
    branch: { code: 'FS-LPU', name: 'Food Square' },
    user: { role: 'STAFF', isActive: true },
  });
  assert.ok(empRow.includes('OX-001'));
  assert.ok(empRow.includes('22000.00'));

  const stockRow = serializeStockTransactionRow({
    id: 'stk_1',
    createdAt: new Date('2026-12-17T06:10:00.000Z'),
    ingredientId: 'ing_1',
    type: 'CONSUMPTION',
    quantity: '-0.25',
    unit: 'KG',
    referenceId: 'ord_1',
    reason: null,
    note: 'Auto deducted on order prep',
    performedBy: 'usr_1',
    branch: { code: 'FS-LPU', name: 'Food Square' },
    ingredient: { name: 'Mozzarella Cheese' },
  });
  assert.ok(stockRow.includes('Mozzarella Cheese'));
  assert.ok(stockRow.includes("'-0.250"));
});
