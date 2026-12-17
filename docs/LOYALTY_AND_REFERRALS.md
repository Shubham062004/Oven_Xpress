# Loyalty Points & Campus Referral Program

Oven Xpress supports customer loyalty rewards (`LoyaltyAccount`, `LoyaltyTransaction`) and anti-abuse peer referrals behind the `LOYALTY_ENABLED` feature flag (`default: false`).

## 1. Settings & Rates (Owner Settings -> Feature Flags)
- `LOYALTY_ENABLED`: Global master toggle (default `false`)
- `LOYALTY_POINTS_PER_100_INR`: Points earned per ₹100 spent on completed orders (default `5`)
- `LOYALTY_RUPEE_PER_POINT`: Discount value per redeemed point (default `₹1`)
- `LOYALTY_MIN_REDEEM_POINTS`: Minimum points required to redeem at checkout (default `25`)
- `LOYALTY_MAX_REDEEM_PCT`: Cap percentage of post-coupon order subtotal redeemable (default `25%`)
- `LOYALTY_POINT_EXPIRY_DAYS`: Validity window for earned & referral bonus points (default `90 days`)
- `REFERRAL_BONUS_POINTS`: Reward points granted to referrer on referee's first completed order (default `50`)

## 2. Safeguards & Expiry Cron
- **Idempotency:** Ledger writes use unique `idempotencyKey` (`EARN:<orderId>`, `REDEEM:<orderId>`, `REVERSE_REDEEM:<orderId>`, `REFERRAL_HOST:<userId>`, `EXPIRE:...`).
- **Cancellation Reversal:** Cancelled orders automatically refund redeemed points back to the customer's wallet and reverse any previously credited order earn.
- **Anti-Abuse Referrals:** Rejects self-referrals, duplicate mobile phones, duplicate emails, circular referrals, and referrals entered after a customer's first completed order.
- **90-Day Expiry Cron:** `/api/jobs/loyalty-expiry` (protected by `CRON_SECRET` / `Upstash-Signature`) expires overdue unused point batches cleanly.
- **Payment Note (`// TODO(payments)`):** Cash checkout enforces redemption atomically inside `createCustomerOrderAction`; online Razorpay flow loyalty deduction/earn on confirmed capture is annotated for payment-phase work.
