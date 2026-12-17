export interface ExtractedSystemDetails {
  ipAddress: string;
  userAgent: string;
  browser: string;
  os: string;
  deviceType: 'Mobile' | 'Tablet' | 'Desktop';
  deviceLabel: string;
  geoLocation: string;
  country: string | null;
  region: string | null;
  city: string | null;
  latitude: string | null;
  longitude: string | null;
  edgeTimezone: string | null;
  acceptLanguage: string | null;
  secChUa: string | null;
  secChUaPlatform: string | null;
  secChUaMobile: string | null;
  host: string | null;
  origin: string | null;
  referer: string | null;
  portal: string;
  attemptedIdentifier: string | null;
  screenResolution: string | null;
  viewport: string | null;
  clientTimezone: string | null;
  clientLanguage: string | null;
  clientPlatform: string | null;
  hardwareConcurrency: number | null;
  deviceMemory: number | null;
  touchSupport: boolean | null;
  capturedAtUtc: string;
  capturedAtIst: string;
}

function safeDecode(val: string | null): string | null {
  if (!val) return null;
  try {
    return decodeURIComponent(val).trim() || null;
  } catch {
    return val.trim() || null;
  }
}

export function parseUserAgentSummary(userAgent?: string | null): {
  browser: string;
  os: string;
  deviceType: 'Mobile' | 'Tablet' | 'Desktop';
  deviceLabel: string;
} {
  if (!userAgent) {
    return {
      browser: 'Unknown Browser',
      os: 'Unknown OS',
      deviceType: 'Desktop',
      deviceLabel: 'Unknown Device',
    };
  }

  const ua = userAgent.toLowerCase();
  const isTablet = ua.includes('ipad') || ua.includes('tablet');
  const isMobile =
    !isTablet &&
    (ua.includes('mobile') || ua.includes('android') || ua.includes('iphone'));
  const deviceType: 'Mobile' | 'Tablet' | 'Desktop' = isTablet
    ? 'Tablet'
    : isMobile
      ? 'Mobile'
      : 'Desktop';

  let browser = 'Browser';
  if (ua.includes('brave')) browser = 'Brave';
  else if (ua.includes('edg/')) browser = 'Edge';
  else if (ua.includes('opr/') || ua.includes('opera')) browser = 'Opera';
  else if (ua.includes('chrome/') || ua.includes('crios/')) browser = 'Chrome';
  else if (ua.includes('firefox/') || ua.includes('fxios/')) browser = 'Firefox';
  else if (ua.includes('safari/') && !ua.includes('chrome')) browser = 'Safari';
  else if (ua.includes('curl/')) browser = 'cURL';
  else if (ua.includes('python')) browser = 'Python HTTP Client';

  let os = 'Unknown OS';
  if (ua.includes('windows nt 10')) os = 'Windows 10/11';
  else if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('mac os x') || ua.includes('macintosh')) os = 'macOS';
  else if (ua.includes('android')) os = 'Android';
  else if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ios')) os = 'iOS';
  else if (ua.includes('linux')) os = 'Linux';

  return {
    browser,
    os,
    deviceType,
    deviceLabel: `${browser} on ${os} (${deviceType})`,
  };
}

function parseClientMetaJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore malformed client metadata
  }
  return {};
}

function cleanShortText(val: unknown, maxLen = 120): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

export function extractRequestSystemDetails(params: {
  headerList: Headers;
  portal?: string;
  clientMetaRaw?: string | null;
  attemptedIdentifier?: string | null;
  now?: Date;
}): ExtractedSystemDetails {
  const now = params.now ?? new Date();
  const h = params.headerList;
  const forwardedFor = h.get('x-forwarded-for');
  const ipAddress =
    (forwardedFor ? forwardedFor.split(',')[0].trim() : null) ||
    h.get('x-real-ip')?.trim() ||
    h.get('cf-connecting-ip')?.trim() ||
    'Unknown';

  const userAgent = h.get('user-agent')?.trim() || 'Unknown';
  const parsedUa = parseUserAgentSummary(userAgent);

  const country = safeDecode(h.get('x-vercel-ip-country'));
  const region = safeDecode(h.get('x-vercel-ip-country-region'));
  const city = safeDecode(h.get('x-vercel-ip-city'));
  const latitude = safeDecode(h.get('x-vercel-ip-latitude'));
  const longitude = safeDecode(h.get('x-vercel-ip-longitude'));
  const edgeTimezone = safeDecode(h.get('x-vercel-ip-timezone'));

  const geoParts = [city, region, country].filter(Boolean);
  const geoLocation = geoParts.length > 0 ? geoParts.join(', ') : 'Unavailable (Local / Direct)';

  const clientMeta = parseClientMetaJson(params.clientMetaRaw);

  const capturedAtIst = `${now.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })} IST`;

  return {
    ipAddress,
    userAgent: userAgent.slice(0, 500),
    browser: parsedUa.browser,
    os: parsedUa.os,
    deviceType: parsedUa.deviceType,
    deviceLabel: parsedUa.deviceLabel,
    geoLocation,
    country,
    region,
    city,
    latitude,
    longitude,
    edgeTimezone,
    acceptLanguage: cleanShortText(h.get('accept-language'), 120),
    secChUa: cleanShortText(h.get('sec-ch-ua'), 200),
    secChUaPlatform: cleanShortText(h.get('sec-ch-ua-platform'), 80),
    secChUaMobile: cleanShortText(h.get('sec-ch-ua-mobile'), 20),
    host: cleanShortText(h.get('host'), 120),
    origin: cleanShortText(h.get('origin'), 160),
    referer: cleanShortText(h.get('referer'), 200),
    portal: params.portal || 'customer',
    attemptedIdentifier: cleanShortText(params.attemptedIdentifier, 120),
    screenResolution: cleanShortText(clientMeta.screenResolution, 40),
    viewport: cleanShortText(clientMeta.viewport, 40),
    clientTimezone: cleanShortText(clientMeta.clientTimezone, 80),
    clientLanguage: cleanShortText(clientMeta.language, 40),
    clientPlatform: cleanShortText(clientMeta.platform, 80),
    hardwareConcurrency:
      typeof clientMeta.hardwareConcurrency === 'number' &&
      Number.isFinite(clientMeta.hardwareConcurrency)
        ? clientMeta.hardwareConcurrency
        : null,
    deviceMemory:
      typeof clientMeta.deviceMemory === 'number' &&
      Number.isFinite(clientMeta.deviceMemory)
        ? clientMeta.deviceMemory
        : null,
    touchSupport:
      typeof clientMeta.touchSupport === 'boolean' ? clientMeta.touchSupport : null,
    capturedAtUtc: now.toISOString(),
    capturedAtIst,
  };
}
