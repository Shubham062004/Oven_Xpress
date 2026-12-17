'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Cookie, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { setAnalyticsConsent } from '@/lib/analytics/events';
import {
  CONSENT_POLICY_VERSION,
  DPDP_CHOICE_STORAGE_KEY,
  type StoredCookieConsentPrefs,
} from '@/lib/privacy/privacy-core';

const CONSENT_EVENT_NAME = 'ox-dpdp-consent-updated';

function readStoredConsentRaw(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(DPDP_CHOICE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function subscribeConsentStore(callback: () => void) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('storage', callback);
  window.addEventListener(CONSENT_EVENT_NAME, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(CONSENT_EVENT_NAME, callback);
  };
}

function getClientConsentSnapshot(): 'needs-banner' | 'chosen' {
  const raw = readStoredConsentRaw();
  return raw ? 'chosen' : 'needs-banner';
}

function getServerConsentSnapshot(): 'server' {
  return 'server';
}

function getOrCreateAnonId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `anon_${crypto.randomUUID()}`;
  }
  return `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function CookieConsentBanner() {
  const status = useSyncExternalStore(
    subscribeConsentStore,
    getClientConsentSnapshot,
    getServerConsentSnapshot
  );

  const [showCustomize, setShowCustomize] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [marketingEnabled, setMarketingEnabled] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  if (status !== 'needs-banner') {
    return null;
  }

  async function persistChoice(next: { analytics: boolean; marketing: boolean }) {
    setIsSaving(true);
    const anonId = getOrCreateAnonId();
    const record: StoredCookieConsentPrefs = {
      essential: true,
      analytics: next.analytics,
      marketing: next.marketing,
      version: CONSENT_POLICY_VERSION,
      anonymousId: anonId,
      updatedAt: new Date().toISOString(),
    };

    try {
      window.localStorage.setItem(DPDP_CHOICE_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage write errors
    }

    setAnalyticsConsent(next.analytics);
    window.dispatchEvent(new Event(CONSENT_EVENT_NAME));

    try {
      await fetch('/api/privacy/consent', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          anonymousId: anonId,
          analytics: next.analytics,
          marketing: next.marketing,
          version: CONSENT_POLICY_VERSION,
        }),
      });
    } catch {
      // Fail-safe: local preference already prevents unconsented scripts
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <aside
      role="region"
      aria-label="Cookie and Privacy Consent"
      className="fixed bottom-20 md:bottom-4 left-3 right-3 md:left-auto md:right-5 md:max-w-md z-50 rounded-2xl border border-border bg-card/95 backdrop-blur-md p-4 shadow-2xl space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
          <Cookie className="size-4 text-primary shrink-0" />
          <span>Your Privacy &amp; Cookie Choices (DPDP Act 2023)</span>
        </div>
        <button
          type="button"
          onClick={() => void persistChoice({ analytics: false, marketing: false })}
          aria-label="Dismiss with essential cookies only"
          className="text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <X className="size-4" />
        </button>
      </div>

      <p className="text-[11px] text-muted-foreground leading-relaxed">
        Essential session cookies keep your cart and sign-in working. Analytics stays off unless you opt in. Change anytime in{' '}
        <Link href="/account/privacy" className="text-primary font-semibold hover:underline">
          Privacy Settings
        </Link>{' '}
        or read our{' '}
        <Link href="/privacy" className="text-primary font-semibold hover:underline">
          Privacy Policy
        </Link>
        .
      </p>

      {showCustomize && (
        <div className="rounded-xl border border-border/70 bg-muted/40 p-2.5 space-y-2 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-foreground flex items-center gap-1">
              <ShieldCheck className="size-3.5 text-emerald-600" />
              Essential (Cart &amp; Auth)
            </span>
            <span className="text-muted-foreground font-semibold">Always On</span>
          </div>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-foreground">Menu &amp; Checkout Analytics (No PII)</span>
            <input
              type="checkbox"
              checked={analyticsEnabled}
              onChange={(e) => setAnalyticsEnabled(e.target.checked)}
              className="accent-primary"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-foreground">Campus Offers &amp; Promotions</span>
            <input
              type="checkbox"
              checked={marketingEnabled}
              onChange={(e) => setMarketingEnabled(e.target.checked)}
              className="accent-primary"
            />
          </label>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isSaving}
          onClick={() => setShowCustomize((s) => !s)}
          className="text-xs gap-1 cursor-pointer"
        >
          <SlidersHorizontal className="size-3.5" />
          <span>{showCustomize ? 'Hide' : 'Customize'}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isSaving}
          onClick={() => void persistChoice({ analytics: false, marketing: false })}
          className="text-xs cursor-pointer"
        >
          Essential Only
        </Button>

        {showCustomize ? (
          <Button
            type="button"
            size="sm"
            disabled={isSaving}
            onClick={() =>
              void persistChoice({ analytics: analyticsEnabled, marketing: marketingEnabled })
            }
            className="text-xs cursor-pointer"
          >
            Save Choices
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={isSaving}
            onClick={() => void persistChoice({ analytics: true, marketing: true })}
            className="text-xs cursor-pointer"
          >
            Accept All
          </Button>
        )}
      </div>
    </aside>
  );
}
