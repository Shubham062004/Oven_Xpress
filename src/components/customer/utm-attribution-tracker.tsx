'use client';

import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  extractAttributionFromSearchParams,
  serializeAttributionCookie,
  UTM_COOKIE_MAX_AGE_SECONDS,
  UTM_COOKIE_NAME,
} from '@/lib/marketing/attribution-core';

export function UtmAttributionTracker() {
  const searchParams = useSearchParams();

  useEffect(() => {
    const data = extractAttributionFromSearchParams(searchParams);
    if (!data) return;

    const encoded = serializeAttributionCookie(data);
    const secureFlag =
      typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${UTM_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${UTM_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureFlag}`;
  }, [searchParams]);

  return null;
}
