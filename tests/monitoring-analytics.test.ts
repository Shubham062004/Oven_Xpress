import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  scrubSentryBreadcrumb,
  scrubSentryEvent,
} from '../src/lib/monitoring/sentry-scrub';
import {
  ANALYTICS_CONSENT_KEY,
  hasAnalyticsConsent,
  sanitizeAnalyticsProperties,
  trackFunnelEvent,
} from '../src/lib/analytics/events';

describe('Sentry PII scrubbing and privacy-safe analytics', () => {
  it('scrubs emails, phone numbers, cookies, auth headers, and query tokens while keeping role/branch tags', () => {
    const cleaned = scrubSentryEvent({
      message: 'Failed login for student2026@lpu.in mobile 9876543210',
      user: {
        id: 'usr_123',
        role: 'STAFF',
        email: 'student2026@lpu.in',
        ip_address: '1.2.3.4',
      },
      tags: {
        role: 'STAFF',
        branchId: 'br_lpu',
      },
      request: {
        url: 'https://ovenxpress.in/track/OX-123?token=secret_tok_999&otp=123456',
        headers: {
          authorization: 'Bearer abc.def.ghi',
          cookie: 'ox_session=secret',
          'user-agent': 'Mozilla/5.0',
        },
        cookies: { ox_session: 'secret_val' },
        data: {
          customerPhone: '9876543210',
          password: 'Password123!',
          orderType: 'TAKEAWAY',
        },
      },
      exception: {
        values: [
          {
            type: 'Error',
            value: 'Mailer failed for rahul@lpu.co.in',
          },
        ],
      },
    });

    assert.equal(cleaned.tags?.role, 'STAFF');
    assert.equal(cleaned.tags?.branchId, 'br_lpu');
    assert.equal('email' in (cleaned.user || {}), false);
    assert.doesNotMatch(cleaned.message || '', /student2026@lpu\.in|9876543210/);
    assert.doesNotMatch(cleaned.request?.url || '', /secret_tok_999|123456/);
    assert.equal(cleaned.request?.headers?.authorization, '[REDACTED]');
    assert.equal(cleaned.request?.headers?.cookie, '[REDACTED]');
    assert.equal(
      (cleaned.request?.cookies as Record<string, unknown> | undefined)?.redacted,
      '[REDACTED]'
    );
    const scrubbedData = cleaned.request?.data as Record<string, unknown>;
    assert.equal(scrubbedData.customerPhone, '[REDACTED]');
    assert.equal(scrubbedData.password, '[REDACTED]');
    assert.equal(scrubbedData.orderType, 'TAKEAWAY');
    assert.doesNotMatch(cleaned.exception?.values?.[0]?.value || '', /rahul@lpu\.co\.in/);

    const crumb = scrubSentryBreadcrumb({
      message: 'OTP sent to 9876543210',
      data: { otp: '654321', branchSlug: 'fs-lpu' },
    });
    assert.doesNotMatch(crumb.message || '', /9876543210/);
    assert.equal(crumb.data?.otp, '[REDACTED]');
    assert.equal(crumb.data?.branchSlug, 'fs-lpu');
  });

  it('strips any PII keys or inline email/phone patterns from funnel analytics properties', () => {
    const clean = sanitizeAnalyticsProperties({
      branchSlug: 'fs-lpu',
      orderType: 'TAKEAWAY',
      itemCount: 3,
      email: 'leaked@lpu.in',
      phone: '+919876543210',
      customerName: 'Aarav',
      note: 'Call 9876543210 at gate',
    });

    assert.deepEqual(clean, {
      branchSlug: 'fs-lpu',
      orderType: 'TAKEAWAY',
      itemCount: 3,
    });
  });

  it('never fires analytics events unless explicit consent is granted', async () => {
    let fetchCalls = 0;
    const store = new Map<string, string>();
    const storageStub = {
      getItem: (k: string) => store.get(k) ?? null,
    };

    assert.equal(hasAnalyticsConsent(storageStub, ''), false);

    const skipped = await trackFunnelEvent(
      'menu_viewed',
      { branchSlug: 'fs-lpu' },
      {
        consentGranted: false,
        posthogKey: 'phc_test_key',
        fetchFn: (async () => {
          fetchCalls += 1;
          return new Response(null, { status: 200 });
        }) as typeof fetch,
      }
    );
    assert.equal(skipped.sent, false);
    assert.equal(skipped.provider, 'skipped');
    assert.equal(fetchCalls, 0);

    store.set(ANALYTICS_CONSENT_KEY, 'granted');
    assert.equal(hasAnalyticsConsent(storageStub, ''), true);

    const sent = await trackFunnelEvent(
      'order_placed',
      { branchSlug: 'fs-lpu', orderType: 'TAKEAWAY', totalRupees: 249, email: 'hidden@lpu.in' },
      {
        consentGranted: true,
        posthogKey: 'phc_test_key',
        fetchFn: (async (_url, init) => {
          fetchCalls += 1;
          const body = JSON.parse(String(init?.body || '{}'));
          assert.equal(body.event, 'order_placed');
          assert.equal(body.properties.branchSlug, 'fs-lpu');
          assert.equal('email' in body.properties, false);
          return new Response(null, { status: 200 });
        }) as typeof fetch,
      }
    );
    assert.equal(sent.sent, true);
    assert.equal(sent.provider, 'posthog');
    assert.equal(fetchCalls, 1);
  });
});
