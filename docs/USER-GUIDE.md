# User Guide & Operating Manual

Practical role-by-role workflows for **Oven Xpress** (`Food Square, LPU — fs-lpu`).

---

## 1. Customer Guide

1. **Choose Pickup or Delivery:** Toggle **Pickup** (fastest between classes at Food Square) or **Delivery** (campus hostel/block/room when enabled) in the storefront header. Live Open/Closed status follows **Asia/Kolkata (IST)** branch hours; outside open hours you can schedule a future 15-minute slot.
2. **Browse & Filter Menu (`/b/fs-lpu/menu`):** Search dishes, toggle **Veg Only**, filter allergens, or sort by Popularity, Price, or Prep Time. Items with sizes or add-ons open a customization modal before adding to cart.
3. **Cart, Group Cart & Checkout (`/cart`, `/g/[code]`, `/checkout`):**
   - Review transparent INR pricing (Subtotal, GST, Packaging Charge, Delivery Fee, Coupon discount, Total).
   - Optionally start a **Group Cart** link for hostel/classmates, redeem Coupons (e.g., `FIRST50`, `BIRTHDAY`), or apply Loyalty points.
   - Sign in (`/login` with email/phone + password, Google OAuth, or Phone OTP if enabled) or use **Guest Checkout**. Opt in to WhatsApp updates only if you want counter-ready alerts.
4. **Track Orders & Privacy (`/track/[orderNumber]`, `/account/privacy`):** Watch live preparation stages, cancel pre-prep orders before kitchen starts cooking, print GST invoices, or export/anonymize your DPDP account data under **Account -> Privacy**.

---

## 2. Kitchen & Counter Staff Guide

> **Rule:** Kitchen actions (`/kitchen`) require an **active checked-in shift**. Kitchen controls lock automatically before check-in, during Lunch Break, and after Check-Out.

### Daily Workflow
1. **4-Punch Attendance (`/staff`):** Record **Morning Check-In** -> **Lunch Out** -> **Lunch In** -> **Night Check-Out** directly on the dashboard. Track monthly attendance via the Monday-first calendar or submit leave requests (**Apply for Leave**) routed to Owner alerts.
2. **Kitchen Display (`/kitchen`):**
   - Watch incoming **New Orders** (alerted by chime + highlight banner) and upcoming scheduled orders promoted automatically 5 minutes before prep window.
   - Tap **Start Preparing** -> verifies and deducts BOM recipe ingredients atomically. *(If an ingredient is short, the order remains unstarted and displays exact missing stock.)*
   - Check off individual dish lines; once all lines are green, click **Mark Ready** to trigger counter alerts / pickup code readiness.
   - Toggle sold-out dishes immediately using the **86 Stock** panel.
   - To cancel an active order, submit a **Cancel Request** with reason (requires Branch Manager approval).
3. **Counter Pickup Verification (`/orders/pickup`):** Scan the customer's Pickup QR code (camera or manual 8-char code entry) and confirm **Hand Over** (`READY -> COMPLETED`).
4. **Confidential Issue Reporting (`/bug-reports`):** Submit `PERSONAL_ISSUE` or operational reports directly to the Owner as an email-style private thread. Staff cannot view salaries, P&L financial reports, inventory cost ledgers, or audit logs.

### Offline Outage & 80mm Paper KOT Fallback
If kitchen Wi-Fi drops during rush:
1. KDS displays a red **"Offline — retrying"** banner while keeping all previously loaded active orders visible and auto-retrying (`5s -> 10s -> 20s -> 30s`).
2. Click **Print All Open Orders** (or the printer icon on any card) to print **80mm thermal KOT tickets** (`Ctrl+P`) to the counter printer and continue plating offline.
3. Upon reconnect, KDS automatically re-syncs and chimes for any orders placed during the outage.

---

## 3. Branch Manager Guide

Branch Managers see data strictly scoped to their assigned branch (`employee.branchId`):
- **Daily Ops (`/manager`, `/kitchen`, `/orders`):** Monitor live KPIs, approve/decline staff order cancellation requests, view branch bulk kitchen progress, and handle counter/POS orders (`/orders/new`).
- **Menu & Promotions (`/menu`, `/coupons`):** Override branch item pricing/availability, set IST Day-Part windows & Happy Hour discounts, draft dish copy with **AI Copilot**, and manage branch-eligible coupons.
- **Inventory & Procurement (`/inventory`, `/suppliers`, `/purchases`):** Record wastage with mandatory reason codes, transfer stock, perform physical reconciliation counts, create supplier POs, and log partial/full batch receipts without over-receiving.
- **Expenses, Attendance & Reports (`/expenses`, `/attendance`, `/reports/margins`):** Submit/approve branch expenses within threshold, correct missed attendance entries, review dish-level **Gross Margins**, and monitor weekly/monthly customer retention cohorts.

---

## 4. Owner Guide

- **Executive Analytics (`/owner`, `/reports/*`):** Compare multi-branch sales velocity, P&L (`Net Sales - Approved Expenses - Approved Salaries`), wastage, margin/cohort CSVs, and configure **Nightly Closing Digests**.
- **Branches & Users (`/branches`, `/employees`, `/users`, `/permissions`):** Add/configure branches (Pickup/Delivery fees, LPU zones, rush capacity limits), run **Mass Hire / Mass Fire**, inspect full user activity timelines, block/delete accounts, reset locked Manager 2FA, and customize granular RBAC permissions (`/permissions`).
- **Approvals & Triage (`/notifications`, `/bug-reports`, `/coupons`):** Review staff Leave Requests, Salary/Bonus runs, high-value Expenses, confidential Staff Bug Reports, and issue targeted recovery coupons on cancelled orders.
- **Settings & Cold Backups (`/settings`, `/audit-logs`):** Manage global vs per-branch overrides across 79 typed settings (including `BUSINESS_*` FSSAI/GSTIN metadata and Feature Flags), download streaming **Offline CSV Backups** (`orders`, `invoices`, `employees`, `inventory_ledger`), and inspect immutable **Audit Logs**.

---

## 5. Quick FAQ

| Question | Answer |
| :--- | :--- |
| Why can't Staff open `/kitchen`? | Staff must have punched **Morning Check-In** and cannot be on Lunch Break or Checked Out. |
| What if a cancelled order already started cooking (`PREPARING`)? | Recipe ingredients were already deducted on `Start Preparing`. Record spoilage in **Inventory -> Record Wastage** so COGS stays accurate. |
| How do I fix a negative inventory mismatch? | Run a physical stock count in **Inventory -> Reconcile Stock** to post a compensating variance adjustment entry. |
| Why didn't a Manager see another branch's data? | Branch Managers are isolated server-side to their single assigned `employee.branchId`; only `OWNER` has multi-branch scope. |
