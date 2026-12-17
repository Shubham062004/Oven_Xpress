import { maskEmail, maskPhone } from '@/lib/security/pii-mask';

const SENSITIVE_KEY_RE =
  /password|passwd|secret|token|cookie|authorization|otp|pin|apikey|api_key|signature|gstin|email|phone|mobile|address/i;

const EMAIL_IN_TEXT_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const INDIAN_PHONE_IN_TEXT_RE = /(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g;
const QUERY_SECRET_RE = /([?&](?:token|otp|code|secret|auth|key)=)([^&\s]+)/gi;

export function scrubPiiText(input: string): string {
  return input
    .replace(QUERY_SECRET_RE, '$1[REDACTED]')
    .replace(EMAIL_IN_TEXT_RE, (m) => maskEmail(m))
    .replace(INDIAN_PHONE_IN_TEXT_RE, (m) => maskPhone(m));
}

export function scrubUnknownRecord(
  value: unknown,
  depth = 0
): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubPiiText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => scrubUnknownRecord(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = scrubUnknownRecord(v, depth + 1);
      }
    }
    return out;
  }
  return '[UNSERIALIZABLE]';
}

export interface SentryLikeEvent {
  type?: unknown;
  message?: string;
  user?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  request?: {
    url?: string;
    headers?: Record<string, unknown>;
    cookies?: Record<string, unknown>;
    data?: unknown;
  };
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  exception?: {
    values?: Array<{
      value?: string;
      type?: string;
    }>;
  };
}

export interface SentryLikeBreadcrumb {
  message?: string;
  data?: Record<string, unknown>;
  category?: string;
}

export function scrubSentryEvent<T extends SentryLikeEvent>(event: T): T {
  const cloned = { ...event } as SentryLikeEvent;

  if (typeof cloned.message === 'string') {
    cloned.message = scrubPiiText(cloned.message);
  }

  // Strip raw email/username/ip_address from Sentry user block; preserve non-PII role tag only
  if (cloned.user) {
    cloned.user = {
      id: typeof cloned.user.id === 'string' ? cloned.user.id : undefined,
      role: typeof cloned.user.role === 'string' ? cloned.user.role : undefined,
    };
  }

  cloned.tags = {
    app: 'oven-xpress',
    campus: 'lpu-fs',
    ...(cloned.tags ?? {}),
  };

  if (cloned.request) {
    const req = { ...cloned.request };
    if (typeof req.url === 'string') {
      req.url = scrubPiiText(req.url);
    }
    if (req.headers) {
      const safeHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (SENSITIVE_KEY_RE.test(k)) {
          safeHeaders[k] = '[REDACTED]';
        } else {
          safeHeaders[k] = scrubPiiText(String(v));
        }
      }
      req.headers = safeHeaders;
    }
    if (req.cookies) {
      req.cookies = { redacted: '[REDACTED]' };
    }
    if (req.data !== undefined) {
      req.data = scrubUnknownRecord(req.data);
    }
    cloned.request = req;
  }

  if (cloned.extra) {
    cloned.extra = scrubUnknownRecord(cloned.extra) as Record<string, unknown>;
  }

  if (cloned.exception?.values) {
    cloned.exception = {
      ...cloned.exception,
      values: cloned.exception.values.map((v) => ({
        ...v,
        value: typeof v.value === 'string' ? scrubPiiText(v.value) : v.value,
      })),
    };
  }

  return cloned as T;
}

export function scrubSentryBreadcrumb<T extends SentryLikeBreadcrumb>(
  breadcrumb: T
): T {
  const cloned = { ...breadcrumb };
  if (typeof cloned.message === 'string') {
    cloned.message = scrubPiiText(cloned.message);
  }
  if (cloned.data) {
    cloned.data = scrubUnknownRecord(cloned.data) as Record<string, unknown>;
  }
  return cloned;
}
