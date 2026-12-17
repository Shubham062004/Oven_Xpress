/**
 * Oven Xpress — k6 Campus Lunch Rush Load Test (Block H4)
 *
 * Scenarios:
 *   1. menu_viewers: 300 concurrent virtual users browsing homepage, cached menu pages,
 *      config, branches, and live surge slots.
 *   2. cash_orders_and_tracking: 25 CASH orders spread across 5 minutes (~1 order/12s),
 *      simulating browse -> add-to-cart check -> place CASH order -> ETag tracking polls.
 *   3. kitchen_polling (optional, active when STAFF_COOKIE is supplied):
 *      staff/manager KDS polls `/api/staff/kitchen/orders` with `If-None-Match` every 5s.
 *
 * Run quick local/preview smoke first:
 *   LOADTEST_PROFILE=smoke BASE_URL=https://your-preview.vercel.app k6 run loadtest/rush-k6.js
 *
 * Run full rush target (300 concurrent viewers + 25 orders / 5 min):
 *   BASE_URL=https://your-preview.vercel.app k6 run loadtest/rush-k6.js
 */

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const BRANCH_SLUG = __ENV.BRANCH_SLUG || 'fs-lpu';
const STAFF_COOKIE = __ENV.STAFF_COOKIE || '';
const BYPASS_TOKEN = __ENV.VERCEL_BYPASS_TOKEN || '';
const PROFILE = __ENV.LOADTEST_PROFILE === 'smoke' ? 'smoke' : 'rush';

const serverErrors = new Counter('server_5xx_errors');
const duplicateOrderErrors = new Counter('order_duplicate_or_conflict');
const orderCreateLatency = new Trend('cash_order_duration', true);
const cachedMenuLatency = new Trend('cached_menu_duration', true);

function commonHeaders(extra = {}) {
  const headers = {
    Origin: BASE_URL,
    ...extra,
  };
  if (BYPASS_TOKEN) {
    headers['x-vercel-protection-bypass'] = BYPASS_TOKEN;
  }
  return headers;
}

export const options = {
  scenarios: {
    menu_viewers:
      PROFILE === 'smoke'
        ? {
            executor: 'ramping-vus',
            startVUs: 5,
            stages: [
              { duration: '10s', target: 20 },
              { duration: '10s', target: 20 },
              { duration: '5s', target: 0 },
            ],
            exec: 'browseMenuScenario',
          }
        : {
            executor: 'ramping-vus',
            startVUs: 25,
            stages: [
              { duration: '1m', target: 150 },
              { duration: '30s', target: 300 },
              { duration: '3m', target: 300 },
              { duration: '30s', target: 0 },
            ],
            exec: 'browseMenuScenario',
          },

    cash_orders_and_tracking:
      PROFILE === 'smoke'
        ? {
            executor: 'shared-iterations',
            vus: 1,
            iterations: 2,
            maxDuration: '30s',
            exec: 'orderFlowScenario',
          }
        : {
            executor: 'constant-arrival-rate',
            rate: 5,
            timeUnit: '1m',
            duration: '5m',
            preAllocatedVUs: 5,
            maxVUs: 15,
            exec: 'orderFlowScenario',
          },

    ...(STAFF_COOKIE
      ? {
          kitchen_polling: {
            executor: 'constant-vus',
            vus: 2,
            duration: PROFILE === 'smoke' ? '25s' : '5m',
            exec: 'kitchenPollScenario',
          },
        }
      : {}),
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    server_5xx_errors: ['count==0'],
    cached_menu_duration: ['p(95)<800'],
    'http_req_duration{kind:cached_page}': ['p(95)<800'],
    'http_req_duration{kind:cached_api}': ['p(95)<800'],
  },
};

export function setup() {
  const menuRes = http.get(`${BASE_URL}/api/storefront/menu?branchSlug=${BRANCH_SLUG}`, {
    headers: commonHeaders(),
    tags: { kind: 'cached_api' },
  });

  let branchId = '';
  let sampleItem = null;
  let isOpenNow = true;

  if (menuRes.status === 200) {
    try {
      const parsed = menuRes.json();
      branchId = parsed?.data?.branch?.id || '';
      isOpenNow = parsed?.data?.branch?.isOpenNow ?? true;
      const categories = parsed?.data?.categories || [];
      for (const cat of categories) {
        const candidate = (cat.items || []).find((i) => i && i.isAvailable !== false && i.price >= 50);
        if (candidate) {
          sampleItem = {
            id: candidate.id,
            name: candidate.name,
            variantName:
              Array.isArray(candidate.variants) && candidate.variants.length > 0
                ? (candidate.variants.find((v) => v.isDefault) || candidate.variants[0]).name
                : undefined,
          };
          break;
        }
      }
    } catch {
      // ignore parse fallback
    }
  }

  return { branchId, sampleItem, isOpenNow };
}

export function browseMenuScenario() {
  const headers = commonHeaders();

  group('Browse homepage and cached menu', () => {
    const homeRes = http.get(`${BASE_URL}/`, {
      headers,
      tags: { kind: 'cached_page' },
    });
    if (homeRes.status >= 500) serverErrors.add(1);
    check(homeRes, { 'home status 200': (r) => r.status === 200 });

    const menuPageRes = http.get(`${BASE_URL}/b/${BRANCH_SLUG}/menu`, {
      headers,
      tags: { kind: 'cached_page' },
    });
    if (menuPageRes.status >= 500) serverErrors.add(1);
    cachedMenuLatency.add(menuPageRes.timings.duration);
    check(menuPageRes, { 'menu page status 200': (r) => r.status === 200 });

    const configRes = http.get(`${BASE_URL}/api/storefront/config?branchSlug=${BRANCH_SLUG}`, {
      headers,
      tags: { kind: 'cached_api' },
    });
    if (configRes.status >= 500) serverErrors.add(1);
    check(configRes, { 'config status 200': (r) => r.status === 200 });

    const slotsRes = http.get(`${BASE_URL}/api/storefront/slots?branchSlug=${BRANCH_SLUG}`, {
      headers,
      tags: { kind: 'cached_api' },
    });
    if (slotsRes.status >= 500) serverErrors.add(1);
    check(slotsRes, { 'slots status 200': (r) => r.status === 200 });
  });

  sleep(Math.random() * 2 + 1);
}

export function orderFlowScenario(data) {
  const headers = commonHeaders({ 'Content-Type': 'application/json' });

  // 1. Add-to-cart step: fetch live menu + slots before submitting
  const menuRes = http.get(`${BASE_URL}/api/storefront/menu?branchSlug=${BRANCH_SLUG}`, {
    headers: commonHeaders(),
    tags: { kind: 'cached_api' },
  });
  if (menuRes.status >= 500) serverErrors.add(1);

  if (!data?.branchId || !data?.sampleItem) {
    return;
  }

  // Unique student mobile per iteration (Indian 10-digit mobile starting 9)
  const uniqueSuffix = String((__VU * 100000 + __ITER) % 100000000).padStart(8, '0');
  const studentPhone = `98${uniqueSuffix}`;

  // 2. Place CASH order (bypass if branch is closed outside IST hours)
  const payload = JSON.stringify({
    branchId: data.branchId,
    orderType: 'TAKEAWAY',
    customerName: `LoadTest Student ${__VU}-${__ITER}`,
    customerPhone: studentPhone,
    items: [
      {
        menuItemId: data.sampleItem.id,
        quantity: 1,
        ...(data.sampleItem.variantName ? { variantName: data.sampleItem.variantName } : {}),
      },
    ],
    allowDuplicate: true,
  });

  const orderRes = http.post(`${BASE_URL}/api/storefront/cash-order`, payload, {
    headers,
    tags: { kind: 'mutation' },
  });
  orderCreateLatency.add(orderRes.timings.duration);

  if (orderRes.status >= 500) serverErrors.add(1);
  if (orderRes.status === 409) duplicateOrderErrors.add(1);

  const created = check(orderRes, {
    'cash order 201 or closed/capacity 400': (r) => r.status === 201 || r.status === 400,
  });

  if (created && orderRes.status === 201) {
    const body = orderRes.json();
    const orderNumber = body?.orderNumber;
    const trackingToken = body?.trackingToken;

    if (orderNumber && trackingToken) {
      // 3. Simulate customer tracking ETag polling (3 cycles)
      let etag = '';
      for (let p = 0; p < 3; p++) {
        const trackHeaders = commonHeaders(etag ? { 'If-None-Match': etag } : {});
        const trackRes = http.get(
          `${BASE_URL}/api/storefront/track/${encodeURIComponent(orderNumber)}?token=${encodeURIComponent(trackingToken)}`,
          { headers: trackHeaders, tags: { kind: 'poll' } }
        );
        if (trackRes.status >= 500) serverErrors.add(1);
        check(trackRes, {
          'track poll 200 or 304': (r) => r.status === 200 || r.status === 304,
        });
        if (trackRes.headers.ETag) etag = trackRes.headers.ETag;
        sleep(2);
      }
    }
  }
}

let kdsEtag = '';
export function kitchenPollScenario() {
  if (!STAFF_COOKIE) return;
  const headers = commonHeaders({
    Cookie: STAFF_COOKIE,
    ...(kdsEtag ? { 'If-None-Match': kdsEtag } : {}),
  });

  const kdsRes = http.get(`${BASE_URL}/api/staff/kitchen/orders`, {
    headers,
    tags: { kind: 'poll' },
  });
  if (kdsRes.status >= 500) serverErrors.add(1);
  check(kdsRes, {
    'kds poll 200 or 304': (r) => r.status === 200 || r.status === 304,
  });
  if (kdsRes.headers.ETag) {
    kdsEtag = kdsRes.headers.ETag;
  }
  sleep(5);
}
