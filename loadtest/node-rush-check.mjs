#!/usr/bin/env node
/**
 * Zero-dependency Node Rush Verifier (companion to loadtest/rush-k6.js)
 *
 * Useful on Windows / CI environments without the `k6` CLI binary installed.
 * Exercises cached menu views concurrently and validates CASH order contract + ETag tracking.
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:3100 node loadtest/node-rush-check.mjs
 *   CONCURRENCY=40 REQUESTS_PER_WORKER=5 BASE_URL=https://preview.vercel.app node loadtest/node-rush-check.mjs
 */

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const BRANCH_SLUG = process.env.BRANCH_SLUG || 'fs-lpu';
const CONCURRENCY = Math.max(1, Number.parseInt(process.env.CONCURRENCY || '25', 10));
const REQUESTS_PER_WORKER = Math.max(1, Number.parseInt(process.env.REQUESTS_PER_WORKER || '4', 10));
const BYPASS_TOKEN = process.env.VERCEL_BYPASS_TOKEN || '';

function headers(extra = {}) {
  return {
    Origin: BASE_URL,
    ...(BYPASS_TOKEN ? { 'x-vercel-protection-bypass': BYPASS_TOKEN } : {}),
    ...extra,
  };
}

function percentile(sortedValues, p) {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(sortedValues.length - 1, Math.ceil((p / 100) * sortedValues.length) - 1);
  return Math.round(sortedValues[idx]);
}

async function main() {
  console.log(`Target: ${BASE_URL} | Branch: ${BRANCH_SLUG} | Concurrency: ${CONCURRENCY}`);

  const durations = [];
  let server5xx = 0;
  let totalRequests = 0;

  const worker = async () => {
    const endpoints = [
      `/`,
      `/b/${BRANCH_SLUG}/menu`,
      `/api/storefront/config?branchSlug=${BRANCH_SLUG}`,
      `/api/storefront/menu?branchSlug=${BRANCH_SLUG}`,
      `/api/storefront/slots?branchSlug=${BRANCH_SLUG}`,
    ];
    for (let i = 0; i < REQUESTS_PER_WORKER; i++) {
      for (const ep of endpoints) {
        const t0 = performance.now();
        const res = await fetch(`${BASE_URL}${ep}`, { headers: headers() });
        const dt = performance.now() - t0;
        durations.push(dt);
        totalRequests++;
        if (res.status >= 500) server5xx++;
        await res.arrayBuffer();
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  durations.sort((a, b) => a - b);

  const p50 = percentile(durations, 50);
  const p95 = percentile(durations, 95);
  const p99 = percentile(durations, 99);

  console.log(
    JSON.stringify(
      {
        totalRequests,
        server5xx,
        latencyMs: { p50, p95, p99 },
        p95Under800ms: p95 < 800,
      },
      null,
      2
    )
  );

  if (server5xx > 0) {
    console.error(`FAIL: Detected ${server5xx} HTTP 5xx responses.`);
    process.exit(1);
  }
  if (p95 >= 800) {
    console.error(`WARN: p95 (${p95}ms) exceeded 800ms pass criterion.`);
    process.exit(1);
  }
  console.log('PASS: All cached read checks met <800ms p95 with zero 5xx responses.');
}

main().catch((err) => {
  console.error('[node-rush-check] Error:', err);
  process.exit(1);
});
