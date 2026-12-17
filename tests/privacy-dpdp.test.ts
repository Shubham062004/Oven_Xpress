import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUG_MEDIA_RETENTION_DAYS,
  OUTBOX_RETENTION_DAYS,
  buildAnonymizedUserFields,
  computeRetentionCutoffs,
  extractBugReportFilename,
} from '../src/lib/privacy/privacy-core';
import { hasAnalyticsConsent, trackFunnelEvent } from '../src/lib/analytics/events';

describe('DPDP Privacy, Consent, Anonymization & Retention', () => {
  it('generates irreversible anonymized placeholders for deleted customers without colliding emails', () => {
    const a = buildAnonymizedUserFields('user_abc_1');
    const b = buildAnonymizedUserFields('user_abc_2');

    assert.equal(a.name, 'Deleted Customer');
    assert.match(a.email, /^deleted_[a-f0-9]{12}@anonymized\.ovenxpress\.local$/);
    assert.match(a.customerPhone, /^ANON-[a-f0-9]{12}$/);
    assert.notEqual(a.email, b.email);
    assert.notEqual(a.customerPhone, b.customerPhone);
  });

  it('computes accurate retention cutoffs (90 days outbox, 180 days bug media)', () => {
    const fixedNow = new Date('2026-12-17T12:00:00.000Z');
    const cutoffs = computeRetentionCutoffs(fixedNow);

    assert.equal(cutoffs.otpExpiredBefore.toISOString(), fixedNow.toISOString());
    const outboxAgeDays =
      (fixedNow.getTime() - cutoffs.outboxCutoff.getTime()) / (24 * 60 * 60 * 1000);
    const bugMediaAgeDays =
      (fixedNow.getTime() - cutoffs.bugMediaCutoff.getTime()) / (24 * 60 * 60 * 1000);

    assert.equal(outboxAgeDays, OUTBOX_RETENTION_DAYS);
    assert.equal(bugMediaAgeDays, BUG_MEDIA_RETENTION_DAYS);
  });

  it('safely extracts bug report filenames from upload API URLs and rejects path traversal', () => {
    assert.equal(
      extractBugReportFilename('/api/uploads/bug-reports/bug-1234.png?v=1'),
      'bug-1234.png'
    );
    assert.equal(extractBugReportFilename('/api/uploads/bug-reports/../../etc/passwd'), null);
    assert.equal(extractBugReportFilename(null), null);
  });

  it('blocks analytics script dispatch before explicit DPDP consent is recorded', async () => {
    let calls = 0;
    const store = new Map<string, string>();
    const stub = { getItem: (k: string) => store.get(k) ?? null };

    assert.equal(hasAnalyticsConsent(stub, ''), false);
    const res = await trackFunnelEvent(
      'checkout_started',
      { branchSlug: 'fs-lpu' },
      {
        consentGranted: hasAnalyticsConsent(stub, ''),
        posthogKey: 'phc_demo_123',
        fetchFn: (async () => {
          calls += 1;
          return new Response(null, { status: 200 });
        }) as typeof fetch,
      }
    );

    assert.equal(res.sent, false);
    assert.equal(calls, 0);
  });
});
