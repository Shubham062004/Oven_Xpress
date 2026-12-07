import 'server-only';
import { prisma } from '@/lib/db/prisma';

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

export async function getHomepageOffersAndReviews(): Promise<{
  offers: HomepageOffer[];
  reviews: HomepageReview[];
}> {
  const now = new Date();

  const [coupons, approvedReviews] = await Promise.all([
    prisma.coupon.findMany({
      where: {
        isActive: true,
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
}
