# Customer Storefront, Ordering & Compliance Module

## Purpose

The Customer Storefront delivers the public e-commerce and campus food-ordering workflow tailored for **Lovely Professional University (`Food Square`, branch code `FS-LPU`, slug `fs-lpu`)** and sibling branches.

---

## 1. Customer Routes

| Route | Purpose | Auth Requirement |
| :--- | :--- | :--- |
| `/` | Homepage: Hero, Offers banner, condensed How It Works, Category cards, `Popular Dishes` (`isBestseller=true`, limit 6), Testimonials, FAQ preview, Instagram/WhatsApp links, Kitchen cards (`IST` open/closed status), `Restaurant` JSON-LD | Public |
| `/b/[branchSlug]` & `/b/[branchSlug]/menu` | Live branch menu with Search, `Veg Only` toggle, Egg/Non-Veg filter, Sort (`Popular`, `Price`, `Fastest Ready`), `IntersectionObserver` sticky tabs, dietary square-dot badges, variant/add-on bottom sheet, Sold Out states & allergen legend | Public (invalid slug shows `"Branch Not Found"` with branch list) |
| `/cart` | Persistent cart items, variant/add-on edit, Pickup/Delivery selector, coupon validation, transparent INR breakdown | Public |
| `/checkout` | Supports both signed-in customers (saved addresses) and **Guest Checkout**; LPU Hostel/Block quick inputs, Counter Pickup instructions, scheduled slots when branch is closed, Razorpay Online / UPI QR / Pay at Counter | Public (Guest or Customer) |
| `/track/[orderNumber]` | Live SSE order progress (`CONFIRMED → PREPARING → READY → COMPLETED`), Print/Download GST Receipt, Reorder, **Cancel Before Preparing**, and pending Razorpay completion | Authenticated Owner/Branch/Customer or Valid Guest Tracking Token |
| `/account` | Customer portal hub (`orders`, `profile`, `wishlist`) | Customer / Staff Auth (`wishlist` also redirects guests to `/login` and auto-merges selection on return) |
| `/about`, `/contact`, `/faq` | Brand overview, Food Square campus contact & map info, campus FAQ | Public |
| `/privacy`, `/terms`, `/refund-policy`, `/food-safety` | India DPDP Act 2023 privacy disclosures, GST/payment terms, Razorpay 5–7 day refund policy & FSSAI beef-free/allergen disclosures | Public |

---

## 2. Business Rules & Pricing Consistency

- **Whole-Rupee INR Storage & Display**: All menu prices, variants, add-ons, packaging charges, GST, delivery fees, and discounts use integer whole rupees and `formatCurrency()` (`Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })`). Only Razorpay gateway amounts convert to paise (`amount * 100`).
- **Authoritative Server Pricing (`prepareValidatedCustomerOrder`)**:
  - Recomputes subtotal from DB `MenuItem`, `BranchMenuItem` price overrides, variant JSON options, and add-on IDs — client cart prices are never trusted.
  - Enforces branch `pickupEnabled` / `deliveryEnabled` flags, `minOrderValue`, `freeDeliveryAbove`, and `SystemSetting` overrides (`ORDER_TAX_PERCENT`, `ORDER_PACKAGING_CHARGE`, `ORDER_DELIVERY_FEE`, `ORDER_FREE_DELIVERY_THRESHOLD`, `ORDER_MIN_VALUE`, `ORDER_ALLOW_PAY_AT_COUNTER`).
- **IST Kitchen Hours & Scheduling**:
  - `isBranchCurrentlyOpen()` evaluates `openingTime`/`closingTime` in `Asia/Kolkata`.
  - When a branch is closed, UI displays `"CLOSED • Opens at <time> IST"`, and checkout passes a valid `scheduledFor` timestamp via `getNextOpeningIsoIST()`.
- **Pre-Prep Cancellation**:
  - `cancelCustomerOrderAction` checks `canCustomerCancelOrderStatus()` (`PENDING` or `CONFIRMED` only), authorizes caller via `authorizeOrderAccess()`, transitions status to `CANCELLED`, writes `OrderAuditLog`, and publishes SSE event.

---

## 3. SEO & Technical Metadata

- Dynamic `<title>` template `%s | Oven Xpress` in `src/app/layout.tsx` (zero duplicate suffixes).
- Dynamic [sitemap.xml](../../src/app/sitemap.ts), [robots.txt](../../src/app/robots.ts), [opengraph-image.tsx](../../src/app/opengraph-image.tsx), and [twitter-image.tsx](../../src/app/twitter-image.tsx).
- `Restaurant` JSON-LD structured data on `/` with campus address, hours, phone (`+91 80054 97014`), and `INR` price range.
