export const UTM_COOKIE_NAME = 'ox_utm';
export const UTM_COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days

export interface OrderAttributionData {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmZone: string | null;
}

export const PRESET_CAMPUS_ZONES = [
  'BH-1',
  'BH-2',
  'BH-3',
  'BH-4',
  'BH-5',
  'BH-6',
  'GH-1',
  'GH-2',
  'GH-3',
  'GH-4',
  'Food Square Block 14',
  'Block 34',
  'UniMall Gate',
  'Law Gate',
] as const;

export function sanitizeUtmTag(raw: string | null | undefined, maxLen = 80): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .replace(/[^\w.\s-]/g, '')
    .slice(0, maxLen)
    .trim();
  return cleaned || null;
}

export function extractAttributionFromSearchParams(
  searchParams:
    | URLSearchParams
    | { get(key: string): string | null }
    | Record<string, string | undefined>
): OrderAttributionData | null {
  const read = (key: string): string | null => {
    if (typeof (searchParams as URLSearchParams).get === 'function') {
      return (searchParams as URLSearchParams).get(key);
    }
    return (searchParams as Record<string, string | undefined>)[key] ?? null;
  };

  const utmSource = sanitizeUtmTag(read('utm_source'));
  const utmMedium = sanitizeUtmTag(read('utm_medium'));
  const utmCampaign = sanitizeUtmTag(read('utm_campaign'));
  const utmZone = sanitizeUtmTag(read('zone'));

  if (!utmSource && !utmMedium && !utmCampaign && !utmZone) {
    return null;
  }

  return {
    utmSource: utmSource || (utmZone ? 'campus_poster' : null),
    utmMedium: utmMedium || (utmZone ? 'qr' : null),
    utmCampaign,
    utmZone,
  };
}

export function serializeAttributionCookie(data: OrderAttributionData): string {
  return encodeURIComponent(
    JSON.stringify({
      utmSource: data.utmSource || undefined,
      utmMedium: data.utmMedium || undefined,
      utmCampaign: data.utmCampaign || undefined,
      utmZone: data.utmZone || undefined,
    })
  );
}

export function parseAttributionCookie(raw: string | null | undefined): OrderAttributionData | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const decoded = raw.includes('%7B') || raw.includes('%22') ? decodeURIComponent(raw) : raw;
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    const data: OrderAttributionData = {
      utmSource: sanitizeUtmTag(typeof parsed.utmSource === 'string' ? parsed.utmSource : null),
      utmMedium: sanitizeUtmTag(typeof parsed.utmMedium === 'string' ? parsed.utmMedium : null),
      utmCampaign: sanitizeUtmTag(
        typeof parsed.utmCampaign === 'string' ? parsed.utmCampaign : null
      ),
      utmZone: sanitizeUtmTag(typeof parsed.utmZone === 'string' ? parsed.utmZone : null),
    };

    if (!data.utmSource && !data.utmMedium && !data.utmCampaign && !data.utmZone) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function buildCampaignPosterUrl(params: {
  baseUrl: string;
  branchSlug: string;
  landing: 'menu' | 'home';
  utmSource: string;
  utmMedium?: string;
  utmCampaign: string;
  zone: string;
}): string {
  const cleanBase = params.baseUrl.replace(/\/+$/, '');
  const path =
    params.landing === 'home'
      ? '/'
      : `/b/${encodeURIComponent(params.branchSlug.trim() || 'fs-lpu')}/menu`;

  const url = new URL(`${cleanBase}${path}`);
  const src = sanitizeUtmTag(params.utmSource) || 'hostel_poster';
  const med = sanitizeUtmTag(params.utmMedium) || 'qr';
  const camp = sanitizeUtmTag(params.utmCampaign) || 'campus_qr';
  const zn = sanitizeUtmTag(params.zone);

  url.searchParams.set('utm_source', src);
  url.searchParams.set('utm_medium', med);
  url.searchParams.set('utm_campaign', camp);
  if (zn) {
    url.searchParams.set('zone', zn);
  }
  return url.toString();
}

export function derivePreselectedAddressFromZone(zone: string | null | undefined): string | null {
  const clean = sanitizeUtmTag(zone);
  if (!clean) return null;
  if (/^(BH|GH)-?\d+$/i.test(clean) || clean.toLowerCase().includes('block')) {
    return `${clean}, Room `;
  }
  return clean;
}
