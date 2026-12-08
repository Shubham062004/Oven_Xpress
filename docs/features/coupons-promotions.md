# Coupons & Promotions Management

## Purpose

The Coupons & Promotions module (`src/lib/coupons/`) enables Owners and Managers to create, target, limit, and track student-friendly promo codes applied across Cart and Checkout.

---

## 1. Access & Permissions

- Permissions: `COUPON_READ` (`coupon.read`) and `COUPON_MANAGE` (`coupon.manage`) granted to **`OWNER`** and **`MANAGER`**.
- Routes:
  - Management UI: `/coupons`, `/owner/coupons`, `/manager/coupons`
  - Public Validation Server Action: `validateCustomerCouponAction()`

---

## 2. Data Models (`prisma/schema.prisma`)

- **`Coupon`**:
  - `code` (`String @unique`), `title`, `description`
  - `discountType` (`PERCENTAGE`, `FIXED_AMOUNT`, `FREE_ITEM`)
  - `discountValue`, `minOrderAmount`, `maxDiscountAmount`
  - `freeItemName`, `requiresInstruction` (e.g., cake message for `BIRTHDAY`), `instructionPrompt`
  - Branch scope: `allBranches`, `branchIds` (`Json`)
  - User eligibility (`CouponUserFilter`): `ALL_USERS`, `FIRST_ORDER_ONLY`, `JOINED_LAST_10_DAYS`, `JOINED_LAST_30_DAYS`, `SPECIFIC_USERS`, plus `maxUsesPerUser`, `totalMaxUses`, `startDate`, `endDate`, `isActive`
- **`CouponUsage`**:
  - Links `couponId`, `couponCode`, optional `userId`, `customerId`, `customerPhone`, `orderId`, `discountApplied`, `instruction`.

---

## 3. Built-In Default Coupons (`ensureDefaultCoupons`)

1. **`FIRST50`**: ₹50 flat off for first-time customers (`FIRST_ORDER_ONLY`, min order ₹150, `maxUsesPerUser = 1`).
2. **`BIRTHDAY`**: Complimentary 500g Birthday Cake (`FREE_ITEM`, min order ₹1,500, prompts custom cake message, repeatable).

---

## 4. Safeguards

- Coupon validation runs twice: interactively in `/cart` and authoritatively inside `prepareValidatedCustomerOrder()` at checkout / Razorpay order creation.
- Redemption usage is recorded atomically inside the order transaction via `recordCouponUsage()`, preventing coupon abuse across concurrent requests.
