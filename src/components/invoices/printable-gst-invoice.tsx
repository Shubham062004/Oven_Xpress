'use client';

import Link from 'next/link';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils/currency';
import type { PrintableGstInvoiceData } from '@/lib/invoices/invoice-service';

interface PrintableGstInvoiceProps {
  data: PrintableGstInvoiceData;
  backHref: string;
  backLabel?: string;
}

export function PrintableGstInvoice({
  data,
  backHref,
  backLabel = 'Back',
}: PrintableGstInvoiceProps) {
  const { invoice, seller, order, branch } = data;
  const issuedDate = new Date(invoice.issuedAt).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          <span>{backLabel}</span>
        </Link>

        <Button
          type="button"
          size="sm"
          onClick={() => window.print()}
          className="text-xs gap-1.5"
        >
          <Printer className="size-3.5" />
          <span>Print / Save PDF</span>
        </Button>
      </div>

      <article className="bg-white text-zinc-900 rounded-2xl border border-zinc-200 shadow-sm p-6 sm:p-8 space-y-6 print:border-0 print:shadow-none print:p-0">
        {/* Top Seller Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-zinc-200 pb-5">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-widest text-orange-600">
              Tax Invoice
            </p>
            <h1 className="text-xl font-black tracking-tight text-zinc-900">
              {seller.legalName || seller.brandName}
            </h1>
            {seller.legalName && seller.legalName !== seller.brandName && (
              <p className="text-xs font-semibold text-zinc-700">
                Trading as {seller.brandName} — {branch.name}
              </p>
            )}
            <p className="text-xs text-zinc-600 max-w-md">{seller.address}</p>
            <div className="text-xs text-zinc-700 space-y-0.5 pt-1">
              {seller.gstin ? (
                <p>
                  <strong>Seller GSTIN:</strong> {seller.gstin}
                </p>
              ) : null}
              {seller.fssai ? (
                <p>
                  <strong>FSSAI Lic. No.:</strong> {seller.fssai}
                </p>
              ) : null}
              <p>
                <strong>SAC Code:</strong> {invoice.sacCode}
              </p>
              {seller.phone ? (
                <p>
                  <strong>Phone:</strong> {seller.phone}
                </p>
              ) : null}
              {seller.email ? (
                <p>
                  <strong>Email:</strong> {seller.email}
                </p>
              ) : null}
            </div>
          </div>

          <div className="text-xs space-y-1 sm:text-right bg-zinc-50 border border-zinc-200 rounded-xl p-3.5">
            <p>
              <span className="text-zinc-500">Invoice No.:</span>{' '}
              <strong className="font-mono text-zinc-900">{invoice.invoiceNumber}</strong>
            </p>
            <p>
              <span className="text-zinc-500">Financial Year:</span>{' '}
              <strong className="text-zinc-900">{invoice.financialYear}</strong>
            </p>
            <p>
              <span className="text-zinc-500">Order No.:</span>{' '}
              <strong className="font-mono text-zinc-900">{order.orderNumber}</strong>
            </p>
            <p>
              <span className="text-zinc-500">Issued (IST):</span>{' '}
              <strong className="text-zinc-900">{issuedDate}</strong>
            </p>
            <p>
              <span className="text-zinc-500">Place of Supply:</span>{' '}
              <strong className="text-zinc-900">{seller.state}</strong>
            </p>
          </div>
        </div>

        {/* Buyer Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-zinc-50 rounded-xl border border-zinc-200 p-4">
          <div className="space-y-1">
            <p className="font-bold uppercase tracking-wider text-zinc-500 text-[10px]">
              Billed To
            </p>
            <p className="font-bold text-sm text-zinc-900">{invoice.buyerName}</p>
            {invoice.buyerGstin ? (
              <p className="font-mono text-zinc-700">Buyer GSTIN: {invoice.buyerGstin}</p>
            ) : null}
          </div>
          <div className="space-y-1 sm:text-right">
            <p className="font-bold uppercase tracking-wider text-zinc-500 text-[10px]">
              Fulfillment &amp; Payment
            </p>
            <p className="font-semibold text-zinc-900">
              {order.orderType} • {branch.name}
            </p>
            <p className="text-zinc-600">
              Tender: {order.paymentMethod} ({order.paymentStatus})
            </p>
          </div>
        </div>

        {/* Stored Line Items */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-y border-zinc-300 text-left text-zinc-600 uppercase text-[10px]">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 px-2">Description of Goods / Service</th>
                <th className="py-2 px-2 text-center">SAC</th>
                <th className="py-2 px-2 text-right">Qty</th>
                <th className="py-2 px-2 text-right">Rate</th>
                <th className="py-2 pl-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {order.items.map((item, idx) => (
                <tr key={item.id}>
                  <td className="py-2.5 pr-2 text-zinc-500">{idx + 1}</td>
                  <td className="py-2.5 px-2 font-medium text-zinc-900">
                    {item.itemName}
                    {item.variantName ? (
                      <span className="text-zinc-500"> ({item.variantName})</span>
                    ) : null}
                  </td>
                  <td className="py-2.5 px-2 text-center font-mono text-zinc-600">
                    {invoice.sacCode}
                  </td>
                  <td className="py-2.5 px-2 text-right">{item.quantity}</td>
                  <td className="py-2.5 px-2 text-right font-mono">
                    {formatCurrency(item.unitPrice)}
                  </td>
                  <td className="py-2.5 pl-2 text-right font-mono font-semibold">
                    {formatCurrency(item.totalPrice)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Tax Breakdown */}
        <div className="flex justify-end">
          <div className="w-full sm:w-80 border border-zinc-200 rounded-xl p-4 space-y-2 text-xs bg-zinc-50">
            <div className="flex justify-between text-zinc-600">
              <span>Items Subtotal</span>
              <span className="font-mono">{formatCurrency(order.subtotal)}</span>
            </div>
            {order.discountAmount > 0 ? (
              <div className="flex justify-between text-emerald-700 font-medium">
                <span>
                  Discount{order.couponCode ? ` (${order.couponCode})` : ''}
                </span>
                <span className="font-mono">-{formatCurrency(order.discountAmount)}</span>
              </div>
            ) : null}
            {order.packagingCharge > 0 ? (
              <div className="flex justify-between text-zinc-600">
                <span>Packaging Charges</span>
                <span className="font-mono">{formatCurrency(order.packagingCharge)}</span>
              </div>
            ) : null}
            {order.deliveryCharge > 0 ? (
              <div className="flex justify-between text-zinc-600">
                <span>Delivery Charges</span>
                <span className="font-mono">{formatCurrency(order.deliveryCharge)}</span>
              </div>
            ) : null}

            <div className="border-t border-zinc-200 pt-2 flex justify-between font-semibold text-zinc-800">
              <span>Taxable Value</span>
              <span className="font-mono">₹{invoice.taxableValue.toFixed(2)}</span>
            </div>

            {invoice.igst > 0 ? (
              <div className="flex justify-between text-zinc-700">
                <span>IGST</span>
                <span className="font-mono">₹{invoice.igst.toFixed(2)}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between text-zinc-700">
                  <span>CGST</span>
                  <span className="font-mono">₹{invoice.cgst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-zinc-700">
                  <span>SGST</span>
                  <span className="font-mono">₹{invoice.sgst.toFixed(2)}</span>
                </div>
              </>
            )}

            {Math.abs(invoice.roundOff) >= 0.01 ? (
              <div className="flex justify-between text-zinc-500">
                <span>Round Off</span>
                <span className="font-mono">₹{invoice.roundOff.toFixed(2)}</span>
              </div>
            ) : null}

            <div className="border-t border-zinc-300 pt-2.5 flex justify-between text-sm font-black text-zinc-900">
              <span>Invoice Total</span>
              <span className="font-mono">{formatCurrency(invoice.total)}</span>
            </div>
          </div>
        </div>

        <footer className="border-t border-zinc-200 pt-4 text-[11px] text-zinc-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            Computer-generated GST tax invoice. Figures reflect stored order pricing at purchase.
          </span>
          <span>Authorized Signatory — {seller.legalName || seller.brandName}</span>
        </footer>
      </article>
    </div>
  );
}
