export type FunnelEventName =
  | 'menu_viewed'
  | 'item_added'
  | 'checkout_started'
  | 'order_placed'
  | 'order_completed'
  | 'otp_requested'
  | 'otp_verified';

export const ANALYTICS_CONSENT_KEY = 'ox_consent_analytics';
const ANON_SESSION_KEY = 'ox_analytics_session_id';

const BLOCKED_PROP_KEY_RE =
  /email|phone|mobile|name|address|street|pincode|gstin|otp|token|password|secret|userid|cookie|ip/i;
const RAW_PII_VALUE_RE =
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?:\+91[\s-]?)?\b[6-9]\d{9}\b/;

export type AnalyticsPropValue = string | number | boolean | null | undefined;
export type AnalyticsProperties = Record<string, AnalyticsPropValue>;

export function sanitizeAnalyticsProperties(
  props?: AnalyticsProperties
): Record<string, string | number | boolean> {
  if (!props) return {};
  const out: Record<string, string | number | boolean> = {};
  for (const [key, val] of Object.entries(props)) {
    if (val === undefined || val === null) continue;
    if (BLOCKED_PROP_KEY_RE.test(key)) continue;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed || RAW_PII_VALUE_RE.test(trimmed)) continue;
      out[key] = trimmed.slice(0, 100);
    } else if (typeof val === 'number' || typeof val === 'boolean') {
      out[key] = val;
    }
  }
  return out;
}

export function hasAnalyticsConsent(storageOverride?: {
  getItem: (k: string) => string | null;
}, cookieStr?: string): boolean {
  try {
    const storeVal = storageOverride
      ? storageOverride.getItem(ANALYTICS_CONSENT_KEY)
      : typeof window !== 'undefined'
        ? window.localStorage.getItem(ANALYTICS_CONSENT_KEY)
        : null;

    if (storeVal === 'granted') return true;
    if (storeVal === 'denied') return false;

    const rawCookies =
      cookieStr ?? (typeof document !== 'undefined' ? document.cookie : '');
    const cookieMatch = rawCookies
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${ANALYTICS_CONSENT_KEY}=`));
    if (!cookieMatch) return false;
    return cookieMatch.split('=')[1] === 'granted';
  } catch {
    return false;
  }
}

export function setAnalyticsConsent(granted: boolean): void {
  if (typeof window === 'undefined') return;
  const val = granted ? 'granted' : 'denied';
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, val);
  } catch {
    // Ignore storage quota / private-browsing exceptions
  }
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${ANALYTICS_CONSENT_KEY}=${val}; Path=/; Max-Age=${180 * 24 * 60 * 60}; SameSite=Lax${secure}`;
  } catch {
    // Ignore cookie write failure
  }
}

function getOrCreateAnonymousSessionId(): string {
  if (typeof window === 'undefined') return 'anon-server';
  try {
    const existing = window.localStorage.getItem(ANON_SESSION_KEY);
    if (existing && existing.length >= 8) return existing;
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `ox_${crypto.randomUUID()}`
        : `ox_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(ANON_SESSION_KEY, created);
    return created;
  } catch {
    return 'anon-browser';
  }
}

declare global {
  interface Window {
    va?: {
      track?: (name: string, props?: Record<string, string | number | boolean>) => void;
    };
  }
}

export async function trackFunnelEvent(
  event: FunnelEventName,
  properties?: AnalyticsProperties,
  deps?: {
    consentGranted?: boolean;
    posthogKey?: string;
    posthogHost?: string;
    fetchFn?: typeof fetch;
  }
): Promise<{ sent: boolean; provider: 'posthog' | 'vercel-analytics' | 'skipped' }> {
  const consented = deps?.consentGranted ?? hasAnalyticsConsent();
  if (!consented) {
    return { sent: false, provider: 'skipped' };
  }

  const safeProps = sanitizeAnalyticsProperties(properties);
  const posthogKey =
    (deps?.posthogKey ?? process.env.NEXT_PUBLIC_POSTHOG_KEY ?? '').trim();
  const posthogHost = (
    deps?.posthogHost ??
    process.env.NEXT_PUBLIC_POSTHOG_HOST ??
    'https://us.i.posthog.com'
  )
    .trim()
    .replace(/\/$/, '');

  if (posthogKey) {
    const fetchImpl = deps?.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
    if (!fetchImpl) return { sent: false, provider: 'skipped' };
    try {
      await fetchImpl(`${posthogHost}/capture/`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          api_key: posthogKey,
          event,
          distinct_id: getOrCreateAnonymousSessionId(),
          properties: {
            ...safeProps,
            $lib: 'oven-xpress-funnel',
          },
          timestamp: new Date().toISOString(),
        }),
      });
      return { sent: true, provider: 'posthog' };
    } catch {
      return { sent: false, provider: 'posthog' };
    }
  }

  if (typeof window !== 'undefined' && typeof window.va?.track === 'function') {
    try {
      window.va.track(event, safeProps);
      return { sent: true, provider: 'vercel-analytics' };
    } catch {
      return { sent: false, provider: 'vercel-analytics' };
    }
  }

  return { sent: false, provider: 'skipped' };
}
