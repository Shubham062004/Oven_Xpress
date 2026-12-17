# Expense Management

## Purpose

The Expense Management module enables Oven Xpress branches to record operational expenditures (ingredients, gas, utilities, repairs, consumables), enforce multi-tier Owner/Manager approval workflows, maintain immutable per-expense audit trails (`ExpenseAuditLog`), attach digital receipt images, and generate recurring expenses from `ExpenseTemplate` schedules.

---

## Architecture & Data Models

Implemented in `prisma/schema.prisma`, `src/lib/expenses/actions.ts`, `src/lib/expenses/constants.ts`, `src/lib/expenses/types.ts`, and routes `/expenses`, `/expenses/[id]`, `/expenses/categories`, and `/expenses/templates`:

- **`ExpenseCategory`**: Active/inactive master expense categories (`name`, `description`, `status`).
- **`Expense`**: Sequentially numbered branch expense records (`EXP-YYYY-000001`) storing `branchId`, `categoryId`, `amount` (`Decimal(10,2)`), `expenseDate`, `description`, `vendorName`, `paymentMethod`, `referenceNumber`, `status` (`PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `CANCELLED`), `receiptUrl`, `rejectionReason`, `cancellationReason`, and approval timestamps.
- **`ExpenseTemplate`**: Recurring scheduled expenses (`DAILY`, `WEEKLY`, `MONTHLY`) with `nextDueDate` and branch/category links.
- **`ExpenseAuditLog`**: Append-only status transition audit records tied to each `Expense`.

---

## User Roles & Permissions

| Permission | Code | OWNER | MANAGER | STAFF |
| --- | --- | :---: | :---: | :---: |
| View branch expenses | `expense.read` | ✅ | ✅* | ❌ |
| Create expense / recurring run | `expense.create` | ✅ | ✅* | ❌ |
| Update pending expense | `expense.update` | ✅ | ✅* | ❌ |
| Approve pending expense | `expense.approve` | ✅ | ✅* | ❌ |
| Reject pending expense | `expense.reject` | ✅ | ✅* | ❌ |
| Cancel expense | `expense.cancel` | ✅ | ✅* | ❌ |
| Manage categories (`*.create/update/deactivate`) | `expense.category.*` | ✅ | Read-only | ❌ |
| Manage recurring templates | `expense.template.*` | ✅ | ✅* | ❌ |
| Expense reports & CSV export | `report.expense.*` | ✅ | ✅* | ❌ |

*\*Branch Scoping Rule*: `MANAGER` access is strictly isolated to their assigned branch (`employee.branchId`). `STAFF` accounts cannot access `/expenses` or expense reports.

---

## Lifecycle & Financial Integration

1. **Creation (`PENDING_APPROVAL`)**: Creates sequential `expenseNumber`, optional Azure Blob/uploaded receipt path (`/api/uploads/receipt`), and an `ExpenseAuditLog` entry inside an atomic transaction.
2. **Approval (`APPROVED`)**: Only `PENDING_APPROVAL` expenses may be approved or rejected; approved expenses count toward Operating Result (`Net Sales - Approved Expenses - Approved Salary`) in `/reports/profit-loss`.
3. **Notifications**: Pending approvals automatically surface on executive/branch notification panels (`evaluateAlerts`) and auto-clear upon approval or rejection.
