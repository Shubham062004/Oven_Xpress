import React from 'react';
import { cookies } from 'next/headers';
import { getCurrentUser } from '@/lib/auth/guards';
import { prisma } from '@/lib/db/prisma';
import { ensureNotificationOutboxSchema } from '@/lib/notifications/outbox-schema-ensure';
import { CheckoutClient } from '@/components/customer/checkout-client';
import { parseAttributionCookie, UTM_COOKIE_NAME } from '@/lib/marketing/attribution-core';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Checkout',
  description: 'Complete your artisanal food order securely as a guest or signed-in member.',
};

export default async function CheckoutPage() {
  const [user, cookieStore] = await Promise.all([getCurrentUser(), cookies()]);
  const utmZone =
    parseAttributionCookie(cookieStore.get(UTM_COOKIE_NAME)?.value)?.utmZone ?? null;

  if (!user) {
    return (
      <CheckoutClient
        user={null}
        savedAddresses={[]}
        defaultCustomerAddress={null}
        initialQrZone={utmZone}
      />
    );
  }

  await ensureNotificationOutboxSchema();

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      addresses: true,
      phone: true,
      name: true,
      email: true,
      whatsappOptIn: true,
      customer: {
        select: {
          address: true,
          phone: true,
        },
      },
    },
  });

  const rawAddresses = (dbUser?.addresses as unknown) || [];
  const savedAddresses = Array.isArray(rawAddresses) ? rawAddresses : [];

  return (
    <CheckoutClient
      user={{
        id: user.id,
        name: dbUser?.name || user.name,
        email: dbUser?.email || user.email,
        phone: dbUser?.phone || dbUser?.customer?.phone || user.phone,
        whatsappOptIn: Boolean(dbUser?.whatsappOptIn),
      }}
      savedAddresses={savedAddresses}
      defaultCustomerAddress={dbUser?.customer?.address || null}
      initialQrZone={utmZone}
    />
  );
}
