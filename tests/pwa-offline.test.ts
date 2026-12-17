import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { classifySwRequest } from '../src/lib/pwa/sw-policy';

test('classifySwRequest strictly bypasses all authenticated, checkout, order, and API routes', () => {
  const blockedRoutes = [
    ['GET', '/owner'],
    ['GET', '/manager/orders'],
    ['GET', '/staff/kitchen'],
    ['GET', '/kitchen'],
    ['GET', '/account/orders'],
    ['GET', '/cart'],
    ['GET', '/checkout'],
    ['GET', '/login'],
    ['GET', '/track/OX-261217-0001'],
    ['GET', '/g/abc123'],
    ['GET', '/api/auth/me'],
    ['GET', '/api/staff/kitchen/orders'],
    ['GET', '/api/storefront/track/OX-1'],
    ['POST', '/api/storefront/cash-order'],
    ['POST', '/b/fs-lpu/menu'],
  ] as const;

  for (const [method, url] of blockedRoutes) {
    assert.equal(
      classifySwRequest(method, url),
      'BYPASS_NETWORK_ONLY',
      `Expected ${method} ${url} to never be cached`
    );
  }
});

test('classifySwRequest allows caching only public menu shell, storefront JSON, and static icons', () => {
  assert.equal(classifySwRequest('GET', '/'), 'NETWORK_FIRST_PUBLIC_SHELL');
  assert.equal(classifySwRequest('GET', '/b/fs-lpu/menu'), 'NETWORK_FIRST_PUBLIC_SHELL');
  assert.equal(
    classifySwRequest('GET', '/api/storefront/menu?branchSlug=fs-lpu'),
    'STALE_WHILE_REVALIDATE_MENU_API'
  );
  assert.equal(classifySwRequest('GET', '/api/storefront/config'), 'STALE_WHILE_REVALIDATE_MENU_API');
  assert.equal(classifySwRequest('GET', '/icons/icon-192x192.png'), 'STALE_WHILE_REVALIDATE_ASSET');
});

test('PWA icon assets and Service Worker file exist in public/', () => {
  const repoRoot = path.resolve(__dirname, '..');
  assert.equal(fs.existsSync(path.join(repoRoot, 'public/sw.js')), true);
  assert.equal(fs.existsSync(path.join(repoRoot, 'public/icons/icon-192x192.png')), true);
  assert.equal(fs.existsSync(path.join(repoRoot, 'public/icons/icon-512x512.png')), true);
  assert.equal(fs.existsSync(path.join(repoRoot, 'public/icons/icon-maskable-512x512.png')), true);
});
