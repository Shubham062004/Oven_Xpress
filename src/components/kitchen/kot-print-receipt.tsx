'use client';

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { KitchenOrderCardData } from '@/lib/kitchen/types';

const emptySubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

function formatIstDateTime(iso: string | Date): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function getKotTypeLabel(order: KitchenOrderCardData): string {
  if (order.orderType === 'DINE_IN') {
    return order.tableNumber ? `DINE-IN (TABLE ${order.tableNumber})` : 'DINE-IN';
  }
  if (order.orderType === 'DELIVERY') {
    return 'HOSTEL DELIVERY';
  }
  return 'COUNTER PICKUP';
}

export function KotPrintReceipt({ order }: { order: KitchenOrderCardData | null }) {
  const mounted = useSyncExternalStore(emptySubscribe, getClientSnapshot, getServerSnapshot);

  if (!mounted || !order || typeof document === 'undefined') {
    return null;
  }

  const totalUnits = order.items.reduce((acc, item) => acc + item.quantity, 0);

  return createPortal(
    <div
      className="kot-print-root hidden print:block text-black bg-white"
      aria-hidden="true"
    >
      <div style={{ textAlign: 'center', marginBottom: '6px' }}>
        <div style={{ fontSize: '15px', fontWeight: 900, letterSpacing: '0.08em' }}>
          OVEN XPRESS
        </div>
        <div style={{ fontSize: '11px', fontWeight: 700 }}>{order.branchName}</div>
        <div style={{ fontSize: '12px', fontWeight: 900, marginTop: '2px' }}>
          *** KITCHEN ORDER TICKET ***
        </div>
      </div>

      <div style={{ borderTop: '1px dashed #000', borderBottom: '1px dashed #000', padding: '5px 0', marginBottom: '6px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: '13px' }}>
          <span>#{order.orderNumber}</span>
          <span>{order.branchCode}</span>
        </div>
        <div style={{ fontWeight: 800, fontSize: '12px', marginTop: '2px' }}>
          {getKotTypeLabel(order)}
        </div>
        <div style={{ fontSize: '10px', marginTop: '2px' }}>
          Placed: {formatIstDateTime(order.createdAt)} IST
        </div>
        {order.scheduledFor && (
          <div style={{ fontSize: '11px', fontWeight: 800, marginTop: '2px' }}>
            SCHEDULED: {formatIstDateTime(order.scheduledFor)} IST
          </div>
        )}
        {order.customerName && (
          <div style={{ fontSize: '11px', marginTop: '2px' }}>
            Guest: {order.customerName}
          </div>
        )}
      </div>

      <div style={{ marginBottom: '6px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, borderBottom: '1px solid #000', paddingBottom: '2px', marginBottom: '4px' }}>
          <span>QTY  ITEM</span>
        </div>
        {order.items.map((item) => (
          <div key={item.id} style={{ marginBottom: '5px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', fontWeight: 800, fontSize: '12px' }}>
              <span style={{ minWidth: '24px' }}>{item.quantity}x</span>
              <span style={{ flex: 1, wordBreak: 'break-word' }}>{item.itemName}</span>
            </div>
            {item.notes && (
              <div style={{ paddingLeft: '30px', fontSize: '10px', fontWeight: 700 }}>
                &gt; {item.notes}
              </div>
            )}
          </div>
        ))}
      </div>

      {(order.notes || order.deliveryNotes) && (
        <div style={{ borderTop: '1px dashed #000', paddingTop: '4px', marginBottom: '6px', fontSize: '10px', fontWeight: 700 }}>
          {order.notes && <div>[KITCHEN NOTE] {order.notes}</div>}
          {order.deliveryNotes && <div>[DELIVERY NOTE] {order.deliveryNotes}</div>}
        </div>
      )}

      <div style={{ borderTop: '1px dashed #000', paddingTop: '5px', textAlign: 'center', fontSize: '10px' }}>
        <div style={{ fontWeight: 900, fontSize: '12px' }}>
          TOTAL ITEMS: {totalUnits} ({order.items.length} lines)
        </div>
        <div style={{ marginTop: '3px' }}>
          Printed: {formatIstDateTime(new Date())} IST
        </div>
      </div>
    </div>,
    document.body
  );
}
