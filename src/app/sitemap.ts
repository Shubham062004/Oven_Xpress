import type { MetadataRoute } from 'next';
import { prisma } from '@/lib/db/prisma';

const BASE_URL =
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://ovenxpress.in');

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes = [
    '',
    '/about',
    '/contact',
    '/faq',
    '/privacy',
    '/terms',
    '/food-safety',
    '/refund-policy',
  ];

  const entries: MetadataRoute.Sitemap = staticRoutes.map((route) => ({
    url: `${BASE_URL}${route || '/'}`,
    lastModified: new Date(),
    changeFrequency: route === '' ? 'daily' : 'monthly',
    priority: route === '' ? 1 : 0.7,
  }));

  try {
    const branches = await prisma.branch.findMany({
      where: { status: 'ACTIVE' },
      select: { slug: true, updatedAt: true },
    });

    for (const branch of branches) {
      if (branch.slug) {
        entries.push({
          url: `${BASE_URL}/b/${branch.slug}/menu`,
          lastModified: branch.updatedAt,
          changeFrequency: 'daily',
          priority: 0.9,
        });
      }
    }
  } catch {
    // Fallback to flagship LPU branch route if DB is unavailable during static analysis
    entries.push({
      url: `${BASE_URL}/b/fs-lpu/menu`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    });
  }

  return entries;
}
