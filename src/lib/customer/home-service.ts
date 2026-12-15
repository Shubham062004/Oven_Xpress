import 'server-only';
import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { CACHE_TAGS, isDummyBuildDatabase } from './cache-tags';
import { runBuildSafePublicQuery } from './build-query';

export interface HomepageOffer {
  id: string;
  code: string;
  title: string;
  description: string | null;
  discountType: string;
  discountValue: number;
  minOrderAmount: number;
}

export interface HomepageReview {
  id: string;
  author: string;
  branchName: string;
  rating: number;
  comment: string;
}

const getCachedHomepageOffersAndReviews = unstable_cache(
  async (): Promise<{
    offers: HomepageOffer[];
    reviews: HomepageReview[];
  }> => {
    if (isDummyBuildDatabase()) {
      return { offers: [], reviews: [] };
    }

    const now = new Date();

    const [coupons, approvedReviews] = await Promise.all([
      prisma.coupon.findMany({
        where: {
          isActive: true,
          userFilter: { not: 'SPECIFIC_USERS' },
          OR: [{ endDate: null }, { endDate: { gte: now } }],
        },
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: {
          id: true,
          code: true,
          title: true,
          description: true,
          discountType: true,
          discountValue: true,
          minOrderAmount: true,
        },
      }),
      prisma.review.findMany({
        where: {
          status: 'PUBLISHED',
          rating: { gte: 4 },
          comment: { not: null },
        },
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: {
          id: true,
          rating: true,
          comment: true,
          customer: { select: { name: true } },
          branch: { select: { name: true } },
        },
      }),
    ]);

    return {
      offers: coupons.map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        description: c.description,
        discountType: c.discountType,
        discountValue: Math.round(Number(c.discountValue)),
        minOrderAmount: Math.round(Number(c.minOrderAmount)),
      })),
      reviews: approvedReviews
        .filter((r) => Boolean(r.comment?.trim()))
        .map((r) => ({
          id: r.id,
          author: r.customer?.name || 'LPU Student',
          branchName: r.branch.name,
          rating: r.rating,
          comment: r.comment!.trim(),
        })),
    };
  },
  ['homepage-offers-and-reviews-v1'],
  {
    tags: [CACHE_TAGS.homeOffers],
    revalidate: 300,
  }
);

export async function getHomepageOffersAndReviewsWithBuildStatus(): Promise<{
  offers: HomepageOffer[];
  reviews: HomepageReview[];
  buildFallback: boolean;
}> {
  const result = await runBuildSafePublicQuery(
    () => getCachedHomepageOffersAndReviews(),
    { offers: [], reviews: [] },
    'getHomepageOffersAndReviews'
  );
  return {
    offers: result.data.offers,
    reviews: result.data.reviews,
    buildFallback: result.buildFallback,
  };
}

export async function getHomepageOffersAndReviews(): Promise<{
  offers: HomepageOffer[];
  reviews: HomepageReview[];
}> {
  const { offers, reviews } = await getHomepageOffersAndReviewsWithBuildStatus();
  return { offers, reviews };
}
