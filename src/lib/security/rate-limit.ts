/**
 * Distributed Sliding-Window Rate Limiter (Upstash Redis REST + Dev-Only Memory Fallback)
 *
 * - Production / Configured Redis: Uses Upstash Redis REST atomic Lua ZSET sliding window.
 * - Non-Production Fallback: Uses local in-memory timestamp sliding window ONLY when Redis
 *   credentials are unset and NODE_ENV !== 'production'.
 * - Production Unconfigured Guard: Logs a loud startup error once if UPSTASH_REDIS_REST_URL or
 *   UPSTASH_REDIS_REST_TOKEN is missing in production and avoids silent per-instance memory state.
 */

export interface RateLimitOptions {
  /** Time window in milliseconds */
  windowMs: number;
  /** Maximum number of allowed requests per window */
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
  mode: 'redis' | 'memory' | 'unconfigured-prod';
}

export interface RateLimitTestHooks {
  fetchFn?: typeof fetch;
  now?: number;
}

interface MemoryWindowEntry {
  timestamps: number[];
  resetAt: number;
}

const rateLimitStore = new Map<string, MemoryWindowEntry>();
const CLEANUP_INTERVAL_MS = 60 * 1000;
let lastCleanup = Date.now();

const globalForRateLimit = globalThis as unknown as {
  __oxRateLimitRedisWarned?: boolean;
};

const SLIDING_WINDOW_ZSET_LUA = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, ARGV[1] - ARGV[2])
local count = redis.call('ZCARD', KEYS[1])
if count >= tonumber(ARGV[3]) then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  local ttl = tonumber(ARGV[2])
  if oldest[2] then
    ttl = math.max(1000, (tonumber(oldest[2]) + tonumber(ARGV[2])) - tonumber(ARGV[1]))
  end
  return {0, 0, ARGV[1] + ttl}
end
redis.call('ZADD', KEYS[1], ARGV[1], ARGV[4])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return {1, tonumber(ARGV[3]) - (count + 1), ARGV[1] + tonumber(ARGV[2])}
`.trim();

function cleanupStaleMemoryEntries(now: number): void {
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) {
    return;
  }
  lastCleanup = now;

  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.resetAt <= now || entry.timestamps.length === 0) {
      rateLimitStore.delete(key);
    }
  }
}

function getRedisCredentials(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

function warnIfProductionRedisUnset(): void {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build' &&
    !globalForRateLimit.__oxRateLimitRedisWarned
  ) {
    globalForRateLimit.__oxRateLimitRedisWarned = true;
    console.error(
      '[CRITICAL][RateLimit] UPSTASH_REDIS_REST_URL and/or UPSTASH_REDIS_REST_TOKEN are missing in production! Multi-instance rate limiting is disabled until Upstash Redis REST credentials are configured.'
    );
  }
}

function toRedisKey(key: string): string {
  return `ox:rl:${key}`;
}

function checkMemorySlidingWindow(
  key: string,
  options: RateLimitOptions,
  now: number
): RateLimitResult {
  cleanupStaleMemoryEntries(now);

  const windowStart = now - options.windowMs;
  const entry = rateLimitStore.get(key) ?? {
    timestamps: [],
    resetAt: now + options.windowMs,
  };

  entry.timestamps = entry.timestamps.filter((ts) => ts > windowStart);

  if (entry.timestamps.length >= options.maxRequests) {
    const oldest = entry.timestamps[0] ?? now;
    const resetAt = oldest + options.windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    entry.resetAt = resetAt;
    rateLimitStore.set(key, entry);

    return {
      allowed: false,
      remaining: 0,
      resetAt,
      retryAfterSeconds,
      mode: 'memory',
    };
  }

  entry.timestamps.push(now);
  const oldest = entry.timestamps[0] ?? now;
  const resetAt = oldest + options.windowMs;
  entry.resetAt = resetAt;
  rateLimitStore.set(key, entry);

  return {
    allowed: true,
    remaining: Math.max(0, options.maxRequests - entry.timestamps.length),
    resetAt,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
    mode: 'memory',
  };
}

/**
 * Checks and increments the sliding-window counter for a given key.
 */
export async function checkRateLimit(
  key: string,
  options: RateLimitOptions,
  testHooks?: RateLimitTestHooks
): Promise<RateLimitResult> {
  const now = testHooks?.now ?? Date.now();
  const creds = getRedisCredentials();

  if (creds) {
    const fetchImpl = testHooks?.fetchFn ?? fetch;
    const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;

    try {
      const response = await fetchImpl(creds.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          'EVAL',
          SLIDING_WINDOW_ZSET_LUA,
          1,
          toRedisKey(key),
          now,
          options.windowMs,
          options.maxRequests,
          member,
        ]),
        cache: 'no-store',
      });

      if (!response.ok) {
        throw new Error(`Upstash REST returned ${response.status} ${response.statusText}`);
      }

      const payload = (await response.json()) as {
        result?: [number, number, number];
        error?: string;
      };

      if (payload.error) {
        throw new Error(payload.error);
      }

      const [allowedFlag, remainingRaw, resetAtRaw] = payload.result ?? [1, options.maxRequests - 1, now + options.windowMs];
      const allowed = Number(allowedFlag) === 1;
      const resetAt = Number(resetAtRaw) || now + options.windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));

      return {
        allowed,
        remaining: Math.max(0, Number(remainingRaw) || 0),
        resetAt,
        retryAfterSeconds,
        mode: 'redis',
      };
    } catch (error) {
      console.error('[RateLimit] Upstash Redis REST request failed:', error);
      if (process.env.NODE_ENV !== 'production') {
        return checkMemorySlidingWindow(key, options, now);
      }
      return {
        allowed: true,
        remaining: options.maxRequests,
        resetAt: now + options.windowMs,
        retryAfterSeconds: 0,
        mode: 'unconfigured-prod',
      };
    }
  }

  // Fallback to in-memory ONLY outside production
  if (process.env.NODE_ENV !== 'production') {
    return checkMemorySlidingWindow(key, options, now);
  }

  warnIfProductionRedisUnset();
  return {
    allowed: true,
    remaining: options.maxRequests,
    resetAt: now + options.windowMs,
    retryAfterSeconds: 0,
    mode: 'unconfigured-prod',
  };
}

/**
 * Resets rate limit state for a specific key (e.g. after successful authentication).
 */
export async function resetRateLimit(
  key: string,
  testHooks?: Pick<RateLimitTestHooks, 'fetchFn'>
): Promise<void> {
  rateLimitStore.delete(key);

  const creds = getRedisCredentials();
  if (!creds) {
    return;
  }

  const fetchImpl = testHooks?.fetchFn ?? fetch;
  try {
    await fetchImpl(creds.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['DEL', toRedisKey(key)]),
      cache: 'no-store',
    });
  } catch (error) {
    console.error('[RateLimit] Failed to reset Redis rate limit key:', error);
  }
}

export function clearMemoryRateLimitStore(): void {
  rateLimitStore.clear();
  globalForRateLimit.__oxRateLimitRedisWarned = false;
}
