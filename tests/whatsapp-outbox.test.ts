import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildOrderAlertMessagePayload,
  computeNextRetryTimestamp,
  evaluateCustomerAlertConsent,
  MAX_OUTBOX_ATTEMPTS,
  resolveOrderAlertTemplate,
  WHATSAPP_OPT_OUT_FOOTER,
} from '../src/lib/notifications/outbox-core';
import { createWhatsAppProvider } from '../src/lib/notifications/whatsapp-provider';
import { verifyCronOrQStashRequest } from '../src/lib/jobs/job-auth';

test('customer WhatsApp consent is OFF by default and strictly enforced everywhere', () => {
  assert.deepEqual(
    evaluateCustomerAlertConsent({
      featureEnabled: true,
      userWhatsAppOptIn: false,
      phoneE164: '+919876543210',
    }),
    { allowed: false, reason: 'NO_OPT_IN' }
  );

  assert.deepEqual(
    evaluateCustomerAlertConsent({
      featureEnabled: true,
      userWhatsAppOptIn: null,
      phoneE164: '+919876543210',
    }),
    { allowed: false, reason: 'NO_OPT_IN' }
  );

  assert.deepEqual(
    evaluateCustomerAlertConsent({
      featureEnabled: false,
      userWhatsAppOptIn: true,
      phoneE164: '+919876543210',
    }),
    { allowed: false, reason: 'FEATURE_DISABLED' }
  );

  assert.deepEqual(
    evaluateCustomerAlertConsent({
      featureEnabled: true,
      userWhatsAppOptIn: true,
      phoneE164: '+919876543210',
    }),
    { allowed: true }
  );
});

test('outbox exponential retry backoff schedules FAILED then transitions to DEAD at max attempts', () => {
  const base = new Date('2026-12-17T10:00:00Z');

  const r1 = computeNextRetryTimestamp({ attemptsAfterFailure: 1, now: base });
  assert.equal(r1.status, 'FAILED');
  assert.equal(r1.nextAttemptAt.getTime(), base.getTime() + 60_000);

  const r2 = computeNextRetryTimestamp({ attemptsAfterFailure: 2, now: base });
  assert.equal(r2.status, 'FAILED');
  assert.equal(r2.nextAttemptAt.getTime(), base.getTime() + 180_000);

  const r3 = computeNextRetryTimestamp({ attemptsAfterFailure: 3, now: base });
  assert.equal(r3.status, 'FAILED');
  assert.equal(r3.nextAttemptAt.getTime(), base.getTime() + 600_000);

  const r4 = computeNextRetryTimestamp({ attemptsAfterFailure: 4, now: base });
  assert.equal(r4.status, 'FAILED');
  assert.equal(r4.nextAttemptAt.getTime(), base.getTime() + 1_800_000);

  const dead = computeNextRetryTimestamp({ attemptsAfterFailure: MAX_OUTBOX_ATTEMPTS, now: base });
  assert.equal(dead.status, 'DEAD');
});

test('alert payload and template resolver include opt-out footer and respect prod optional templates', () => {
  const prodNoOptional = resolveOrderAlertTemplate('ORDER_CONFIRMED', { NODE_ENV: 'production' });
  assert.equal(prodNoOptional.templateName, null);

  const prodReady = resolveOrderAlertTemplate('ORDER_READY', {
    NODE_ENV: 'production',
    WHATSAPP_TEMPLATE_ORDER_READY: 'ox_ready_tmpl',
  });
  assert.equal(prodReady.templateName, 'ox_ready_tmpl');

  const payload = buildOrderAlertMessagePayload({
    eventType: 'ORDER_READY',
    orderNumber: 'OX-20261217-0042',
    customerName: 'Aarav',
    branchName: 'Food Square LPU',
    orderType: 'TAKEAWAY',
    pickupCode: 'A4F2B9',
    templateName: 'ox_ready_tmpl',
  });

  assert.equal(payload.optOutNote, WHATSAPP_OPT_OUT_FOOTER);
  assert.ok(payload.smsSummary.includes('Reply STOP to opt out'));
  assert.ok(payload.bodyValues.some((v) => v.includes('A4F2B9')));
});

test('WhatsApp Interakt & AiSensy providers send templates cleanly and fail safely on network errors', async () => {
  let capturedBody: Record<string, unknown> = {};
  const interakt = createWhatsAppProvider({
    env: {
      NODE_ENV: 'production',
      WHATSAPP_PROVIDER: 'interakt',
      WHATSAPP_API_KEY: 'interakt-secret-key',
    },
    fetchFn: async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({ result: true, id: 'msg-wa-1' }), { status: 200 });
    },
  });

  const ok = await interakt.sendTemplateMessage({
    phoneE164: '+919876543210',
    templateName: 'order_ready_alert',
    customerName: 'Aarav',
    bodyValues: ['Aarav', 'OX-20261217-0001'],
    optOutNote: WHATSAPP_OPT_OUT_FOOTER,
  });

  assert.equal(ok.sent, true);
  assert.equal(ok.provider, 'interakt');
  assert.equal(ok.messageId, 'msg-wa-1');
  assert.equal(capturedBody.phoneNumber, '9876543210');

  const failingAiSensy = createWhatsAppProvider({
    env: {
      NODE_ENV: 'production',
      WHATSAPP_PROVIDER: 'aisensy',
      WHATSAPP_API_KEY: 'aisensy-secret-key',
    },
    fetchFn: async () => {
      throw new Error('Upstream timeout');
    },
  });

  const errRes = await failingAiSensy.sendTemplateMessage({
    phoneE164: '+919876543210',
    templateName: 'order_ready_alert',
    bodyValues: ['Aarav'],
    optOutNote: WHATSAPP_OPT_OUT_FOOTER,
  });
  assert.equal(errRes.sent, false);
  assert.equal(errRes.provider, 'aisensy');
  assert.ok(errRes.error?.includes('Upstream timeout'));
});

test('cron job endpoint verifier accepts valid CRON_SECRET and valid Upstash-Signature only', () => {
  const secret = 'cron-top-secret-123';
  const validBearer = verifyCronOrQStashRequest({
    authHeader: `Bearer ${secret}`,
    upstashSignature: null,
    env: { NODE_ENV: 'production', CRON_SECRET: secret },
  });
  assert.equal(validBearer.authorized, true);
  assert.equal(validBearer.source, 'cron-secret');

  const invalidBearer = verifyCronOrQStashRequest({
    authHeader: 'Bearer wrong-secret',
    upstashSignature: null,
    env: { NODE_ENV: 'production', CRON_SECRET: secret },
  });
  assert.equal(invalidBearer.authorized, false);

  // Build valid Upstash JWT signature
  const signingKey = 'qstash-signing-secret';
  const rawBody = JSON.stringify({ trigger: 'outbox-enqueue' });
  const bodyHash = crypto
    .createHash('sha256')
    .update(rawBody)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payloadB64 = Buffer.from(
    JSON.stringify({
      iss: 'Upstash',
      exp: Math.floor(Date.now() / 1000) + 300,
      body: bodyHash,
    })
  ).toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', signingKey)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');

  const qstashOk = verifyCronOrQStashRequest({
    authHeader: null,
    upstashSignature: `${headerB64}.${payloadB64}.${sigB64}`,
    rawBody,
    env: { NODE_ENV: 'production', QSTASH_CURRENT_SIGNING_KEY: signingKey },
  });
  assert.equal(qstashOk.authorized, true);
  assert.equal(qstashOk.source, 'qstash');
});
