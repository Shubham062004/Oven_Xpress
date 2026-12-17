# WhatsApp Order Alerts & Outbox Setup

Oven Xpress supports asynchronous WhatsApp order notifications (`ORDER_READY`, and optionally `ORDER_CONFIRMED` and `OUT_FOR_DELIVERY`) via **Interakt** or **AiSensy**, queued in PostgreSQL (`NotificationOutbox`) with automatic exponential retry backoff and optional Upstash QStash / Vercel Cron workers.

## 1. Consent & Privacy Guarantees
- `User.whatsappOptIn` defaults to `false`.
- Customers can opt in or opt out at checkout and in **Account -> Profile**.
- Messages include an explicit `"Reply STOP to opt out of order alerts."` instruction.
- Phone numbers are hashed (`recipientHash`) and always masked in logs/audits.

## 2. Environment Variables
```env
WHATSAPP_PROVIDER="interakt" # or "aisensy"
WHATSAPP_API_KEY="your-provider-api-key"
WHATSAPP_TEMPLATE_ORDER_READY="order_ready_alert"
WHATSAPP_TEMPLATE_ORDER_CONFIRMED=""      # optional in production
WHATSAPP_TEMPLATE_OUT_FOR_DELIVERY=""     # optional in production
MSG91_ORDER_ALERT_TEMPLATE_ID=""          # optional SMS fallback template

# Cron / Worker security
CRON_SECRET="generate-a-long-random-hex-secret"
QSTASH_URL="https://qstash.upstash.io"
QSTASH_TOKEN=""
QSTASH_CURRENT_SIGNING_KEY=""
QSTASH_NEXT_SIGNING_KEY=""
```

## 3. Worker Endpoint (`/api/jobs/notifications`)
- Accepts `GET` or `POST` with either:
  - `Authorization: Bearer <CRON_SECRET>`
  - `Upstash-Signature` signed JWT (`QSTASH_CURRENT_SIGNING_KEY` / `QSTASH_NEXT_SIGNING_KEY`).
- Retry schedule on failed delivery: `1m -> 3m -> 10m -> 30m -> DEAD` (max 5 attempts).
- Failures never roll back or slow down kitchen readiness (`markOrderReady`) or checkout actions.

## 4. Rollout
1. Set `WHATSAPP_PROVIDER` & `WHATSAPP_API_KEY` + approved templates in Vercel env vars.
2. Enable **WhatsApp Order Alerts (`WHATSAPP_ALERTS_ENABLED`)** in **Owner Settings -> Feature Flags**.
