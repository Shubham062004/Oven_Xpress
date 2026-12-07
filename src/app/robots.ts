import type { MetadataRoute } from 'next';

const BASE_URL =
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://ovenxpress.in');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/b/', '/about', '/contact', '/faq', '/privacy', '/terms', '/food-safety', '/refund-policy'],
        disallow: [
          '/staff',
          '/manager',
          '/owner',
          '/kitchen',
          '/api/',
          '/checkout',
          '/account/',
        ],
      },
    ],
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
