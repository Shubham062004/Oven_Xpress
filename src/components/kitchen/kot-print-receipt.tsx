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

function SingleKotTicket({
  order,
  breakAfter,
}: {
  order: KitchenOrderCardData;
  breakAfter: boolean;
}) {
  const totalUnits = order.items.reduce((acc, item) => acc + item.quantity, 0);

  return (
    <div
      style={{
        pageBreakAfter: breakAfter ? 'always' : 'auto',
        marginBottom: breakAfter ? '16px' : 0,
      }}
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

      <div style={{ borderTop: '1px dashed #000', borderBottom: '1px dashed #000', padding: '5px 0', marginBottom: '6px', fontSize: '11px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: '13px' }}>
          <span>{order.orderNumber}</span>
          <span>{getKotTypeLabel(order)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2px' }}>
          <span>Customer: {order.customerName || 'Walk-in Guest'}</span>
        </div>
        <div>Placed: {formatIstDateTime(order.createdAt)} IST</div>
        {order.scheduledFor && (
          <div style={{ fontWeight: 800 }}>
            Scheduled: {formatIstDateTime(order.scheduledFor)} IST
          </div>
        )}
      </div>

      <div style={{ marginBottom: '6px' }}>
        {order.items.map((item) => {
          const itemAddOns =
            'addOns' in item &&
            Array.isArray((item as { addOns?: Array<{ name: string }> }).addOns)
              ? (item as { addOns: Array<{ name: string }> }).addOns
              : [];
          return (
            <div key={item.id} style={{ marginBottom: '5px' }}>
              <div style={{ fontSize: '12px', fontWeight: 800 }}>
                {item.quantity}x {item.itemName}
              </div>
              {item.variantName && (
                <div style={{ fontSize: '10px', paddingLeft: '10px' }}>
                  Size: {item.variantName}
                </div>
              )}
              {itemAddOns.length > 0 && (
                <div style={{ fontSize: '10px', paddingLeft: '10px' }}>
                  + Add: {itemAddOns.map((a) => a.name).join(', ')}
                </div>
              )}
              {item.notes && (
                <div style={{ fontSize: '10px', paddingLeft: '10px' }}>
                  Note: {item.notes}
                </div>
              )}
            </div>
          );
        })}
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
    </div>
  );
}

export function KotPrintReceipt({
  order,
  orders,
}: {
  order?: KitchenOrderCardData | null;
  orders?: KitchenOrderCardData[];
}) {
  const mounted = useSyncExternalStore(emptySubscribe, getClientSnapshot, getServerSnapshot);

  const tickets = orders && orders.length > 0 ? orders : order ? [order] : [];

  if (!mounted || tickets.length === 0 || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className="kot-print-root hidden print:block text-black bg-white"
      aria-hidden="true"
    >
      {tickets.map((ticket, index) => (
        <SingleKotTicket
          key={ticket.id}
          order={ticket}
          breakAfter={index < tickets.length - 1}
        />
      ))}
    </div>,
    document.body
  );
}
