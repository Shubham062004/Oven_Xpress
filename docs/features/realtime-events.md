# Real-Time Events & Server-Sent Events (SSE)

## Purpose

Provides sub-second updates to the Kitchen Display System (`/kitchen`), live customer order tracker (`/track/[orderNumber]`), operational dashboards, and in-app notifications without polling overhead or external message brokers.

---

## 1. Architecture (`src/lib/realtime/`)

- **`RealtimeEventBus` (`event-bus.ts`)**: Global singleton event pub/sub dispatcher supporting channel-scoped subscriptions (`branch:<branchId>`, `order:<orderNumber>`, `user:<userId>`).
- **SSE Endpoint (`/api/realtime/stream/route.ts`)**:
  - Authenticates either operational/customer users via `validateSession()` (`ox_session` HTTP-only cookie) OR guest order viewers via cryptographic `orderNumber` + `token` (`trackingToken`).
  - Streams JSON SSE events with periodic `system:ping` keepalive heartbeats.
- **Client Hook (`useRealtime` in `use-realtime.ts`)**:
  - Connects via `EventSource(url, { withCredentials: true })` (without relying on `document.cookie`, since `ox_session` is `httpOnly: true`).
  - Automatically reconnects on transient network drops and checks session validity via `checkSessionStatusAction()`.

---

## 2. Supported Event Types (`src/lib/realtime/types.ts`)

| Event Type | Triggered By | Consumers |
| :--- | :--- | :--- |
| `order:created` | POS / Customer order creation | KDS chime & flash banner, Staff & Manager dashboards, Owner rollup |
| `order:status_changed` | KDS / Order status update / Pre-prep cancellation | Customer tracker `/track/[orderNumber]`, Staff orders |
| `kitchen:status_changed` | KDS `PREPARING` / `READY` / `COMPLETED` | Customer live tracking timeline |
| `payment:updated` | Cash tender / Razorpay signature verification / Webhook | Order tracker & Payment console |
| `inventory:updated` | Stock transaction / PO receipt | Inventory ledger & Owner dashboard |
| `attendance:updated` | Employee check-in / check-out | Manager & Attendance view |
| `notification:new` | Operational alert / `ORDER_READY` customer alert | Notification bell unread badge |
| `bug_report:created` | Public bug report submission | Owner notification feed |
