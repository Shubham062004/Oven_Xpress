import crypto from 'crypto';

function timingSafeStringCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function base64UrlToBuffer(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export function verifyQStashJwtSignature(params: {
  token: string;
  signingKey: string;
  rawBody?: string;
  nowSeconds?: number;
}): boolean {
  const parts = params.token.split('.');
  if (parts.length !== 3) {
    return false;
  }

  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) {
    return false;
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = crypto
    .createHmac('sha256', params.signingKey)
    .update(signingInput)
    .digest();
  const actualSig = base64UrlToBuffer(sigB64);

  if (expectedSig.length !== actualSig.length) {
    return false;
  }
  if (!crypto.timingSafeEqual(expectedSig, actualSig)) {
    return false;
  }

  try {
    const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
      iss?: string;
      exp?: number;
      nbf?: number;
      body?: string;
    };

    const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (payload.iss && payload.iss !== 'Upstash') {
      return false;
    }
    if (typeof payload.exp === 'number' && nowSec > payload.exp) {
      return false;
    }
    if (typeof payload.nbf === 'number' && nowSec < payload.nbf) {
      return false;
    }
    if (typeof payload.body === 'string' && typeof params.rawBody === 'string') {
      const digest = crypto
        .createHash('sha256')
        .update(params.rawBody)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      if (!timingSafeStringCompare(digest, payload.body)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function verifyCronOrQStashRequest(params: {
  authHeader: string | null;
  upstashSignature: string | null;
  rawBody?: string;
  env?: NodeJS.ProcessEnv;
}): { authorized: boolean; source?: 'cron-secret' | 'qstash' } {
  const envVars = params.env ?? process.env;
  const cronSecret = envVars.CRON_SECRET?.trim() || '';

  if (cronSecret && params.authHeader) {
    const expected = `Bearer ${cronSecret}`;
    if (timingSafeStringCompare(params.authHeader.trim(), expected)) {
      return { authorized: true, source: 'cron-secret' };
    }
  }

  if (params.upstashSignature) {
    const keys = [
      envVars.QSTASH_CURRENT_SIGNING_KEY?.trim(),
      envVars.QSTASH_NEXT_SIGNING_KEY?.trim(),
    ].filter((k): k is string => Boolean(k));

    for (const key of keys) {
      if (
        verifyQStashJwtSignature({
          token: params.upstashSignature,
          signingKey: key,
          rawBody: params.rawBody,
        })
      ) {
        return { authorized: true, source: 'qstash' };
      }
    }
  }

  return { authorized: false };
}
