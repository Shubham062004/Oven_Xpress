import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCampaignPosterUrl,
  derivePreselectedAddressFromZone,
  extractAttributionFromSearchParams,
  parseAttributionCookie,
  serializeAttributionCookie,
} from '../src/lib/marketing/attribution-core';

test('extractAttributionFromSearchParams sanitizes UTM tags and defaults medium=qr when zone present', () => {
  const sp = new URLSearchParams(
    'utm_source=bh4_notice&utm_medium=qr&utm_campaign=midterm-deals&zone=BH-4'
  );
  const extracted = extractAttributionFromSearchParams(sp);
  assert.deepEqual(extracted, {
    utmSource: 'bh4_notice',
    utmMedium: 'qr',
    utmCampaign: 'midterm-deals',
    utmZone: 'BH-4',
  });

  // Zone-only URL defaults to campus_poster / qr
  const zoneOnly = extractAttributionFromSearchParams(new URLSearchParams('zone=GH-2'));
  assert.deepEqual(zoneOnly, {
    utmSource: 'campus_poster',
    utmMedium: 'qr',
    utmCampaign: null,
    utmZone: 'GH-2',
  });

  // Empty params return null
  assert.equal(extractAttributionFromSearchParams(new URLSearchParams('foo=bar')), null);
});

test('ox_utm 7-day cookie serializes and parses cleanly while rejecting garbage', () => {
  const original = {
    utmSource: 'hostel_poster',
    utmMedium: 'qr',
    utmCampaign: 'hostel-night',
    utmZone: 'BH-6',
  };
  const cookieVal = serializeAttributionCookie(original);
  const decoded = parseAttributionCookie(cookieVal);
  assert.deepEqual(decoded, original);

  assert.equal(parseAttributionCookie('not-json%ZZ'), null);
  assert.equal(parseAttributionCookie('{}'), null);
});

test('buildCampaignPosterUrl encodes UTM parameters cleanly and preselects checkout campus zone', () => {
  const url = buildCampaignPosterUrl({
    baseUrl: 'https://ovenxpress.in/',
    branchSlug: 'fs-lpu',
    landing: 'menu',
    utmSource: 'hostel_poster',
    utmMedium: 'qr',
    utmCampaign: 'night-cravings',
    zone: 'BH-4',
  });
  const parsed = new URL(url);
  assert.equal(parsed.pathname, '/b/fs-lpu/menu');
  assert.equal(parsed.searchParams.get('utm_source'), 'hostel_poster');
  assert.equal(parsed.searchParams.get('utm_medium'), 'qr');
  assert.equal(parsed.searchParams.get('utm_campaign'), 'night-cravings');
  assert.equal(parsed.searchParams.get('zone'), 'BH-4');

  assert.equal(derivePreselectedAddressFromZone('BH-4'), 'BH-4, Room ');
  assert.equal(derivePreselectedAddressFromZone('UniMall Gate'), 'UniMall Gate');
  assert.equal(derivePreselectedAddressFromZone(''), null);
});
