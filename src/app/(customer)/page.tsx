import React from 'react';
import { connection } from 'next/server';
import Link from 'next/link';
import Image from 'next/image';
import {
  Flame,
  Clock,
  ChevronRight,
  MapPin,
  CheckCircle2,
  Phone,
  Sparkles,
  ShoppingBag,
  PackageCheck,
  Pizza,
  Croissant,
  Utensils,
  Coffee,
  CakeSlice,
  Tag,
  Star,
  HelpCircle,
  MessageCircle,
} from 'lucide-react';
import { getPublicBranchesWithBuildStatus } from '@/lib/customer/branch-service';
import {
  formatIndianPhone,
  formatTime12Hour,
  toTelHref,
} from '@/lib/customer/branch-utils';
import { getFeaturedMenuHighlightsWithBuildStatus } from '@/lib/customer/menu-service';
import { getHomepageOffersAndReviewsWithBuildStatus } from '@/lib/customer/home-service';
import { getPublicBusinessInfoWithBuildStatus } from '@/lib/settings/business-info';
import { formatCurrency } from '@/lib/utils/currency';
import { ItemCard } from '@/components/customer/item-card';
import {
  HomepageHeroActions,
  OrderAheadCtaButton,
} from '@/components/customer/homepage-hero-actions';

export const revalidate = 300;

export const metadata = {
  title: {
    absolute: 'Oven Xpress — Food Square, LPU Campus Kitchen',
  },
  description:
    'Freshly baked artisanal pizzas, stuffed garlic breads, crispy chicken & veg burgers, and student value combos at Food Square, LPU Phagwara. Fast between-class pickup & campus hostel delivery.',
};

const HERO_BLUR_DATA_URL =
  'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTYiIGhlaWdodD0iMTIiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjE2IiBoZWlnaHQ9IjEyIiBmaWxsPSIjMmExYjEyIi8+PC9zdmc+';

const HOME_FAQ_PREVIEW = [
  {
    q: 'How fast is counter pickup between classes?',
    a: 'Most pizzas, breads, and burgers are ready in ~15 minutes. Follow your live tracker from Received → Preparing → Ready.',
  },
  {
    q: 'Do you deliver inside LPU hostels?',
    a: 'Yes! Switch the header mode to Delivery when ordering from Food Square or Law Gate and enter your hostel/block & room number.',
  },
  {
    q: 'Is your kitchen 100% beef-free?',
    a: 'Yes. Every item is strictly beef-free and clearly labeled with Veg, Contains Egg, or Chicken Non-Veg indicators.',
  },
];

export default async function CustomerHomePage() {
  const [branchResult, highlightsResult, homeResult, businessResult] = await Promise.all([
    getPublicBranchesWithBuildStatus(),
    getFeaturedMenuHighlightsWithBuildStatus(),
    getHomepageOffersAndReviewsWithBuildStatus(),
    getPublicBusinessInfoWithBuildStatus(),
  ]);

  if (
    process.env.NEXT_PHASE === 'phase-production-build' &&
    (branchResult.buildFallback ||
      highlightsResult.buildFallback ||
      homeResult.buildFallback ||
      businessResult.buildFallback)
  ) {
    // Avoid baking empty DB fallback HTML into the Full Route Cache for 5 minutes if Neon was unreachable during build.
    await connection();
  }

  const branches = branchResult.branches;
  const featuredItems = highlightsResult.items;
  const { offers, reviews } = homeResult;
  const { businessInfo } = businessResult;

  const defaultBranch = branches[0];
  const primaryMenuUrl = defaultBranch ? `/b/${defaultBranch.slug}/menu` : '#branches';
  const contactPhone = businessInfo.supportPhone || defaultBranch?.phone || '+91 80054 97014';
  const whatsappDigits = businessInfo.whatsappNumber
    ? businessInfo.whatsappNumber.replace(/\D/g, '')
    : null;

  const categories = [
    { name: 'Pizzas', Icon: Pizza, desc: 'From ₹149 • Veg & Chicken', slug: 'pizzas' },
    { name: 'Breads', Icon: Croissant, desc: 'Garlic Bread & Focaccia', slug: 'breads' },
    { name: 'Burgers', Icon: Utensils, desc: 'Veg, Paneer & Zinger', slug: 'burgers' },
    { name: 'Sides', Icon: Flame, desc: 'Fries, Poppers & Wings', slug: 'sides' },
    { name: 'Beverages', Icon: Coffee, desc: 'Cold Coffee & Shakes', slug: 'beverages' },
    { name: 'Desserts', Icon: CakeSlice, desc: 'Brownies & Lava Cakes', slug: 'desserts' },
  ];

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://ovenxpress.in');

  const restaurantJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    name: 'Oven Xpress — Food Square, LPU',
    url: baseUrl,
    image: `${baseUrl}/images/hero-pizza.jpg`,
    telephone: formatIndianPhone(defaultBranch?.phone || '+91 80054 97014'),
    servesCuisine: ['Pizza', 'Burgers', 'Garlic Bread', 'Beverages'],
    priceRange: '₹',
    address: {
      '@type': 'PostalAddress',
      streetAddress: defaultBranch?.address || 'Food Square, Lovely Professional University',
      addressLocality: defaultBranch?.city || 'Phagwara',
      addressRegion: 'Punjab',
      postalCode: '144411',
      addressCountry: 'IN',
    },
    openingHours: `Mo-Su ${defaultBranch?.openingTime || '11:00'}-${defaultBranch?.closingTime || '23:00'}`,
  };

  return (
    <div className="space-y-10 sm:space-y-14">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(restaurantJsonLd) }}
      />

      {/* 1. Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-b from-amber-500/10 via-background to-background pt-4 pb-8 sm:py-14 px-4 sm:px-6 lg:px-8 border-b border-border/40">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-4 sm:space-y-6 text-center lg:text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-bold tracking-wide">
              <Flame className="size-3.5 fill-primary text-primary" />
              <span>FOOD SQUARE, LPU PHAGWARA • CAMPUS KITCHEN</span>
            </div>

            <h1 className="text-3xl xs:text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight text-foreground leading-[1.1]">
              Fresh between classes.{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-orange-600 via-amber-600 to-yellow-500">
                Zero counter line.
              </span>
            </h1>

            <p className="text-sm sm:text-base text-muted-foreground max-w-xl mx-auto lg:mx-0 leading-relaxed">
              Student-friendly pizzas from ₹149, crispy veg &amp; chicken burgers, garlic breads,
              and value combos made fresh at Food Square, LPU. Order ahead for ~15-min counter
              pickup between lectures or hostel/block delivery.
            </p>

            <div className="flex justify-center lg:justify-start">
              <HomepageHeroActions defaultBranchSlug={defaultBranch?.slug} />
            </div>

            <div className="grid grid-cols-3 gap-3 pt-4 border-t border-border/50 max-w-md mx-auto lg:mx-0 text-center sm:text-left">
              <div>
                <span className="block text-lg sm:text-xl font-black text-foreground">~15 min</span>
                <span className="text-[11px] text-muted-foreground">Counter Pickup</span>
              </div>
              <div>
                <span className="block text-lg sm:text-xl font-black text-foreground">₹89+</span>
                <span className="text-[11px] text-muted-foreground">Student Meals</span>
              </div>
              <div>
                <span className="block text-lg sm:text-xl font-black text-foreground">Hostels</span>
                <span className="text-[11px] text-muted-foreground">
                  {defaultBranch?.deliveryEnabled ? 'Campus Delivery' : 'Pickup Only'}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 relative">
            <div className="relative mx-auto aspect-[4/3] rounded-3xl overflow-hidden shadow-2xl border-2 sm:border-4 border-background ring-1 ring-border/50 group">
              <Image
                src="/images/hero-pizza.jpg"
                alt="Freshly baked Classic Margherita Pizza with basil and melted cheese at Oven Xpress Food Square LPU"
                fill
                sizes="(max-width: 768px) 100vw, 500px"
                placeholder="blur"
                blurDataURL={HERO_BLUR_DATA_URL}
                className="object-cover group-hover:scale-105 transition-transform duration-700"
                priority
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
              <div className="absolute bottom-4 left-4 right-4 text-white">
                <span className="inline-block bg-primary text-white text-[10px] font-bold px-2.5 py-0.5 rounded-full mb-1 shadow-xs">
                  CAMPUS BESTSELLER • ₹199
                </span>
                <h2 className="font-extrabold text-base sm:text-lg">Classic Margherita</h2>
                <p className="text-xs text-white/85 line-clamp-1">
                  Hand-stretched crust, tangy tomato sauce, bubbling mozzarella &amp; fresh basil
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Student Offers & Coupons Banner */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl bg-gradient-to-r from-[#E15227] via-[#EA632B] to-[#F17E34] text-white p-5 sm:p-7 shadow-lg">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold uppercase tracking-wider">
                <Tag className="size-3.5" />
                <span>Campus Offers &amp; Student Deals</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight">
                Save more on Student Combos &amp; Group Orders
              </h2>
              <p className="text-xs sm:text-sm text-white/90 max-w-2xl">
                Apply active promo codes directly inside your Cart or grab value combos starting from ₹229.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {offers.length > 0 ? (
                offers.map((offer) => (
                  <div
                    key={offer.id}
                    className="rounded-2xl bg-black/20 border border-white/25 px-3.5 py-2 text-xs space-y-0.5 backdrop-blur-xs"
                  >
                    <div className="font-mono font-black tracking-wider text-amber-200">
                      {offer.code}
                    </div>
                    <div className="font-semibold text-white">
                      {offer.discountType === 'PERCENTAGE'
                        ? `${offer.discountValue}% OFF`
                        : offer.discountType === 'FREE_ITEM'
                        ? offer.title
                        : offer.discountType === 'BILL_FIXED'
                        ? `${formatCurrency(offer.discountValue)} OFF BILL`
                        : `${formatCurrency(offer.discountValue)} OFF`}
                      {offer.minOrderAmount > 0
                        ? ` (Min ${formatCurrency(offer.minOrderAmount)})`
                        : ''}
                    </div>
                  </div>
                ))
              ) : (
                <Link
                  href={defaultBranch ? `/b/${defaultBranch.slug}/menu?category=combos-deals` : '#branches'}
                  className="rounded-2xl bg-white text-neutral-900 px-4 py-2.5 text-xs font-extrabold hover:bg-amber-50 transition-colors"
                >
                  Explore Student Combos →
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Condensed 3-Step How It Works */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl bg-card border border-border/80 p-5 sm:p-8 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
              How Xpress Ordering Works
            </h2>
            <OrderAheadCtaButton defaultBranchSlug={defaultBranch?.slug} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-muted/40 border border-border/60 flex items-start gap-3">
              <div className="size-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center font-black text-sm shrink-0">
                1
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                  <ShoppingBag className="size-3.5 text-primary" />
                  <span>Pick &amp; Customize</span>
                </h3>
                <p className="text-xs text-muted-foreground">
                  Choose Pickup or Hostel Delivery, pick sizes &amp; dips, and pay via UPI or counter cash.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-muted/40 border border-border/60 flex items-start gap-3">
              <div className="size-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center font-black text-sm shrink-0">
                2
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                  <Flame className="size-3.5 text-primary" />
                  <span>Fresh in the Kitchen</span>
                </h3>
                <p className="text-xs text-muted-foreground">
                  Food Square starts prepping immediately while you track live kitchen stages on your phone.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-primary/5 border border-primary/25 flex items-start gap-3">
              <div className="size-8 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-black text-sm shrink-0">
                3
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                  <PackageCheck className="size-3.5 text-primary" />
                  <span>Pickup or Hostel Drop</span>
                </h3>
                <p className="text-xs text-muted-foreground">
                  Collect from the Xpress Pickup counter (~15 min) between classes or receive at your hostel block (~30 min).
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Curated Categories */}
      <section
        id="categories"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4 scroll-mt-24"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
              Menu Categories
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              33+ dishes &amp; student combos — pick a category to start ordering
            </p>
          </div>
          {defaultBranch && (
            <Link
              href={primaryMenuUrl}
              className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
            >
              <span>See Full Menu</span>
              <ChevronRight className="size-3.5" />
            </Link>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {categories.map(({ name, Icon, desc, slug }) => (
            <Link
              key={name}
              href={
                defaultBranch
                  ? `/b/${defaultBranch.slug}/menu?category=${slug}`
                  : '#branches'
              }
              className="group p-3.5 sm:p-4 rounded-2xl bg-card border border-border/70 hover:border-primary/50 hover:shadow-md transition-all text-center flex flex-col items-center justify-center space-y-2.5 active:scale-95"
            >
              <div className="size-11 sm:size-12 rounded-2xl bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground group-hover:scale-105 flex items-center justify-center transition-all duration-200">
                <Icon className="size-5 sm:size-6" />
              </div>
              <div>
                <h3 className="font-bold text-xs sm:text-sm text-foreground group-hover:text-primary transition-colors">
                  {name}
                </h3>
                <p className="text-[11px] text-muted-foreground line-clamp-1">{desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 5. Popular Dishes (isBestseller = true, limit 6) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
              <Sparkles className="size-3.5" />
              <span>Chef&apos;s Highlights</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
              Popular Dishes
            </h2>
          </div>
          {defaultBranch && (
            <Link
              href={primaryMenuUrl}
              className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
            >
              <span>View All</span>
              <ChevronRight className="size-3.5" />
            </Link>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {featuredItems.map((item) => (
            <ItemCard key={item.id} item={item} />
          ))}
        </div>
      </section>

      {/* 6. Brand Quality Section (Verified campus kitchen highlights) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 [content-visibility:auto] [contain-intrinsic-size:0_360px]">
        <div className="rounded-3xl bg-neutral-900 text-white p-6 sm:p-10 border border-white/10 shadow-xl overflow-hidden relative">
          <div className="relative z-10 max-w-2xl space-y-4">
            <span className="text-amber-400 font-extrabold text-xs uppercase tracking-widest">
              Built for LPU Food Square
            </span>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
              Honest Campus Food. Fast &amp; Pocket-Friendly.
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs sm:text-sm text-neutral-300">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="size-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">Baked Fresh on Order</strong> — Prepared only after your ticket enters the Food Square kitchen queue.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="size-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">100% Beef-Free Kitchen</strong> — Delicious veg, paneer, and chicken pizzas &amp; burgers clearly tagged.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="size-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">Student Value Combos</strong> — Pizza, fries, and cold drink bundles priced for daily campus cravings.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="size-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">Pickup &amp; Hostel Delivery</strong> — Skip the Food Square rush between classes or order to your hostel block.
                </span>
              </div>
            </div>
          </div>

          <div className="hidden lg:flex absolute right-10 top-1/2 -translate-y-1/2 size-40 items-center justify-center pointer-events-none">
            <Image
              src="/logo.png"
              alt="Oven Xpress Official Brand Seal"
              width={160}
              height={160}
              sizes="160px"
              className="object-contain filter drop-shadow-[0_10px_25px_rgba(249,115,22,0.35)] opacity-95"
            />
          </div>
        </div>
      </section>

      {/* 7. Student Reviews / Testimonials */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5 [content-visibility:auto] [contain-intrinsic-size:0_320px]">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
              <Star className="size-3.5 fill-primary text-primary" />
              <span>Campus Reviews</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
              Loved Across LPU Campus
            </h2>
          </div>
        </div>

        {reviews.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className="rounded-2xl bg-card border border-border/70 p-5 space-y-3 shadow-xs flex flex-col justify-between"
              >
                <div className="space-y-2.5">
                  <div
                    role="img"
                    className="flex items-center gap-0.5 text-amber-500"
                    aria-label={`${rev.rating} out of 5 stars`}
                  >
                    {Array.from({ length: rev.rating }).map((_, idx) => (
                      <Star key={idx} className="size-3.5 fill-amber-500" />
                    ))}
                  </div>
                  <p className="text-xs sm:text-sm text-foreground leading-relaxed">
                    &ldquo;{rev.comment}&rdquo;
                  </p>
                </div>
                <div className="pt-2 border-t border-border/50 text-xs">
                  <div className="font-bold text-foreground">{rev.author}</div>
                  <div className="text-[11px] text-muted-foreground">{rev.branchName}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl bg-card border border-border/70 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm sm:text-base font-bold text-foreground">
                Verified student ratings appear here after orders are reviewed
              </h3>
              <p className="text-xs text-muted-foreground">
                Placed an order at Food Square recently? Leave an honest review from your order history page.
              </p>
            </div>
            <Link
              href={primaryMenuUrl}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary/10 text-primary font-bold text-xs hover:bg-primary/20 transition-colors shrink-0 w-fit"
            >
              <span>Order Now</span>
              <ChevronRight className="size-3.5" />
            </Link>
          </div>
        )}
      </section>

      {/* 8. Quick FAQ Preview + Campus Connect (Instagram & WhatsApp) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-6 [content-visibility:auto] [contain-intrinsic-size:0_380px]">
        <div className="lg:col-span-7 rounded-3xl bg-card border border-border/70 p-5 sm:p-7 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg sm:text-xl font-black text-foreground flex items-center gap-2">
              <HelpCircle className="size-5 text-primary" />
              <span>Quick Questions</span>
            </h2>
            <Link href="/faq" className="text-xs font-bold text-primary hover:underline">
              All FAQs →
            </Link>
          </div>
          <div className="space-y-3">
            {HOME_FAQ_PREVIEW.map((item) => (
              <div key={item.q} className="rounded-xl bg-muted/40 border border-border/50 p-3.5 space-y-1">
                <h3 className="text-xs sm:text-sm font-bold text-foreground">{item.q}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-3xl bg-card border border-border/70 p-5 sm:p-7 flex flex-col justify-between space-y-5">
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-primary">
              Connect With Food Square Kitchen
            </span>
            <h2 className="text-lg sm:text-xl font-black text-foreground">
              Bulk Club Orders, Society Events &amp; Updates
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Planning a hostel party, hackathon, or club meet at LPU? Reach us directly on WhatsApp or follow daily fresh drops on Instagram.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
            {whatsappDigits ? (
              <a
                href={`https://wa.me/${whatsappDigits}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between px-4 py-3 rounded-xl bg-emerald-700 text-white font-bold text-xs sm:text-sm hover:bg-emerald-800 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <MessageCircle className="size-4 shrink-0" />
                  <span>WhatsApp Food Square ({formatIndianPhone(businessInfo.whatsappNumber)})</span>
                </span>
                <ChevronRight className="size-4 shrink-0" />
              </a>
            ) : null}

            <a
              href={toTelHref(contactPhone)}
              className="flex items-center justify-between px-4 py-3 rounded-xl bg-emerald-700 text-white font-bold text-xs sm:text-sm hover:bg-emerald-800 transition-colors"
            >
              <span className="flex items-center gap-2">
                <Phone className="size-4 shrink-0" />
                <span>Call Kitchen Desk ({formatIndianPhone(contactPhone)})</span>
              </span>
              <ChevronRight className="size-4 shrink-0" />
            </a>

            {businessInfo.instagramHandle ? (
              <a
                href={`https://instagram.com/${businessInfo.instagramHandle}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted hover:bg-muted/80 text-foreground border border-border/80 font-bold text-xs sm:text-sm transition-colors"
              >
                <span className="flex items-center gap-2">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-4 text-primary shrink-0"
                  >
                    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                  </svg>
                  <span>@{businessInfo.instagramHandle} on Instagram</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </a>
            ) : (
              <Link
                href="/contact"
                className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted hover:bg-muted/80 text-foreground border border-border/80 font-bold text-xs sm:text-sm transition-colors"
              >
                <span className="flex items-center gap-2">
                  <MapPin className="size-4 text-primary shrink-0" />
                  <span>Location &amp; Counter Hours</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* 9. Kitchen Locations & IST Hours */}
      <section id="branches" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5 scroll-mt-24 [content-visibility:auto] [contain-intrinsic-size:0_340px]">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
            <MapPin className="size-3.5" />
            <span>Kitchen Locations</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
            Our Kitchens &amp; Operating Hours
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Select a branch to view live item availability, IST kitchen hours, and place an order
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {branches.map((b) => (
            <div
              key={b.id}
              className="bg-card rounded-2xl border border-border/70 p-5 shadow-xs hover:shadow-md hover:border-primary/40 transition-all flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-base text-foreground">{b.name}</h3>
                    {!b.isOpenNow && (
                      <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                        Opens at {formatTime12Hour(b.openingTime)} IST
                      </p>
                    )}
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                      b.isOpenNow
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {b.isOpenNow ? 'OPEN NOW' : 'CLOSED'}
                  </span>
                </div>

                <p className="text-xs text-muted-foreground flex items-start gap-1.5">
                  <MapPin className="size-3.5 shrink-0 text-muted-foreground/70 mt-0.5" />
                  <span>
                    {b.address}, {b.city}
                  </span>
                </p>

                <div className="space-y-1.5 text-xs text-muted-foreground pt-1 border-t border-border/40">
                  {b.openingTime && b.closingTime && (
                    <div className="flex items-center gap-1.5">
                      <Clock className="size-3.5 shrink-0 text-primary" />
                      <span>
                        {formatTime12Hour(b.openingTime)} – {formatTime12Hour(b.closingTime)} IST
                      </span>
                    </div>
                  )}
                  {b.phone && (
                    <div className="flex items-center gap-1.5">
                      <Phone className="size-3.5 shrink-0 text-primary" />
                      <a
                        href={toTelHref(b.phone)}
                        className="font-semibold text-foreground hover:text-primary hover:underline"
                      >
                        {formatIndianPhone(b.phone)}
                      </a>
                    </div>
                  )}
                </div>
              </div>

              <Link
                href={`/b/${b.slug}/menu`}
                className="w-full py-2.5 rounded-xl bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground font-bold text-xs flex items-center justify-center gap-1.5 transition-all"
              >
                <span>{b.isOpenNow ? 'Browse Menu & Order' : 'Browse Menu & Schedule'}</span>
                <ChevronRight className="size-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
