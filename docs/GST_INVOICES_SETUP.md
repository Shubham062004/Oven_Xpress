# GST Tax Invoices Setup & Monthly Reconciliation

Oven Xpress supports automated Indian GST-compliant sequential tax invoicing per branch and Indian Financial Year (`April 1 – March 31`, `Asia/Kolkata`).

## 1. Prerequisites (Owner Settings -> Business Information)
Fill in your legal business details under **Settings -> Business Information** (empty values are cleanly hidden):
- `BUSINESS_LEGAL_NAME`: Registered entity name
- `BUSINESS_GSTIN`: Valid 15-character GSTIN
- `BUSINESS_FSSAI`: 14-digit FSSAI license number
- `BUSINESS_SAC_CODE`: Service accounting code (default `996331`)
- `BUSINESS_ADDRESS`, `BUSINESS_CITY`, `BUSINESS_STATE` (default `Punjab` for intra-state CGST/SGST split)

## 2. Enabling GST Tax Invoices
1. Open **Owner Settings -> Feature Flags**.
2. Toggle **GST Tax Invoices (`GST_INVOICES_ENABLED`)** to `true`.
3. Sequences are formatted per branch & financial year (e.g. `FS/2026-27/000001`) inside PostgreSQL advisory-locked transactions.
4. All figures use the **Order's stored amounts** at purchase (`subtotal`, `discountAmount`, `packagingCharge`, `deliveryCharge`, `taxAmount`, `totalAmount`) and never recompute against future menu price edits.

## 3. Printable Invoices & Monthly CSV Export
- **Customer Printable Invoice:** `/account/orders/[id]/invoice` (linked from Order History when enabled)
- **Staff/Owner Printable Invoice:** `/orders/[id]/invoice` (linked from Order Detail page)
- **Owner/Manager CSV Export:** `/api/owner/invoices/export?year=YYYY&month=MM` and export card on `/reports`

## 4. Pending Payment Notes
- Invoices currently auto-issue when an order transitions to `COMPLETED` (and on-demand for non-cancelled orders when viewing invoice pages).
- Credit-note handling for post-payment refunds and Razorpay-settlement invoice triggers remain annotated with `// TODO(payments)` for the upcoming payment phase.
