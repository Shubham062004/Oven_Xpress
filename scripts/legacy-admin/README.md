# Archived Legacy `ADMIN` Role Verification Scripts (Task A3.3)

The `ADMIN` role was consolidated into `OWNER` and `MANAGER` during Oven Xpress 4-role RBAC unification (`OWNER`, `MANAGER`, `STAFF`, `CUSTOMER`).

The following scripts were moved here from `scripts/` so active repository scripts no longer reference the removed `ADMIN` role:
- `verify-client-uat.ts`
- `verify-production-hardening.ts`
- `verify-role-based-architecture.ts`
- `verify-settings.ts`

Use `tests/*.test.ts` (`pnpm test`) and `e2e/*.spec.ts` (`pnpm run test:e2e`) for active automated verification.
