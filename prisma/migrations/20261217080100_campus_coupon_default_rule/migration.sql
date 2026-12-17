-- Insert an inactive default verified-campus student coupon rule (Owner must activate in /owner/coupons)
INSERT INTO "Coupon" (
  "id",
  "code",
  "title",
  "description",
  "discountType",
  "discountValue",
  "minOrderAmount",
  "maxDiscountAmount",
  "allBranches",
  "branchIds",
  "userFilter",
  "targetedUserIds",
  "maxUsesPerUser",
  "isActive",
  "createdAt",
  "updatedAt"
)
VALUES (
  'ox_coupon_campus10_default',
  'CAMPUS10',
  '10% Off for Verified Campus Students',
  'Exclusive 10% student discount (up to Rs 75) for accounts with a verified campus email.',
  'PERCENTAGE',
  10,
  199,
  75,
  true,
  '[]'::jsonb,
  'VERIFIED_CAMPUS_EMAIL',
  '[]'::jsonb,
  3,
  false,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO NOTHING;
