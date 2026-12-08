import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRateLimit,
  resetRateLimit,
  clearMemoryRateLimitStore,
} from '../src/lib/security/rate-limit';

describe('Rate limiter sliding window & fallback behavior', () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevEnv = process.env.NODE_ENV;

  beforeEach(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'test';
    clearMemoryRateLimitStore();
  });

  afterEach(() => {
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    if (prevEnv === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
    else (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    clearMemoryRateLimitStore();
  });

  it('enforces sliding-window limit in non-production memory fallback and expires oldest hits cleanly', async () => {
    const key = 'test:sliding';
    const opts = { windowMs: 10000, maxRequests: 2 };

    const r1 = await checkRateLimit(key, opts, { now: 1000 });
    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);
    assert.equal(r1.mode, 'memory');

    const r2 = await checkRateLimit(key, opts, { now: 5000 });
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);

    // At t=9000 both 1000 and 5000 are within 10s window -> blocked
    const r3 = await checkRateLimit(key, opts, { now: 9000 });
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);
    assert.ok(r3.retryAfterSeconds >= 2);

    // At t=11500 the first hit (1000) fell outside the sliding window -> allowed again!
    const r4 = await checkRateLimit(key, opts, { now: 11500 });
    assert.equal(r4.allowed, true);
    assert.equal(r4.remaining, 0);
  });

  it('uses Upstash Redis REST Lua ZSET EVAL when UPSTASH credentials are configured', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'secret-token';

    const calls: Array<{ url: string; body: unknown[]; auth: string | null }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body)) as unknown[],
        auth: headers.get('authorization'),
      });
      return new Response(JSON.stringify({ result: [1, 4, 25000] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const res = await checkRateLimit('ip-api:1.2.3.4', { windowMs: 10000, maxRequests: 5 }, {
      fetchFn: mockFetch,
      now: 15000,
    });

    assert.equal(res.allowed, true);
    assert.equal(res.remaining, 4);
    assert.equal(res.mode, 'redis');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://redis.upstash.io');
    assert.equal(calls[0].auth, 'Bearer secret-token');
    assert.equal(calls[0].body[0], 'EVAL');
    assert.equal(calls[0].body[3], 'ox:rl:ip-api:1.2.3.4');

    await resetRateLimit('ip-api:1.2.3.4', { fetchFn: mockFetch });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].body, ['DEL', 'ox:rl:ip-api:1.2.3.4']);
  });

  it('does NOT use silent memory fallback in production when Upstash env vars are missing and logs critical warning', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const errors: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    };

    try {
      const r1 = await checkRateLimit('prod:key', { windowMs: 60000, maxRequests: 1 }, { now: 1000 });
      const r2 = await checkRateLimit('prod:key', { windowMs: 60000, maxRequests: 1 }, { now: 2000 });
      assert.equal(r1.mode, 'unconfigured-prod');
      assert.equal(r2.mode, 'unconfigured-prod');
      assert.equal(r2.allowed, true);
      assert.ok(errors.some((m) => m.includes('UPSTASH_REDIS_REST_URL')));
    } finally {
      console.error = origError;
    }
  });
});
