'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import QRCode from 'qrcode';
import {
  Copy,
  Download,
  ExternalLink,
  MapPin,
  Printer,
  QrCode,
  TrendingUp,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  buildCampaignPosterUrl,
  PRESET_CAMPUS_ZONES,
} from '@/lib/marketing/attribution-core';
import { toast } from 'sonner';

interface QrPosterBuilderProps {
  branches: { id: string; name: string; slug: string }[];
  appBaseUrl: string;
  rolePrefix: string;
}

export function QrPosterBuilder({
  branches,
  appBaseUrl,
  rolePrefix,
}: QrPosterBuilderProps) {
  const [branchSlug, setBranchSlug] = useState(branches[0]?.slug || 'fs-lpu');
  const [landing, setLanding] = useState<'menu' | 'home'>('menu');
  const [zone, setZone] = useState<string>('BH-4');
  const [customZone, setCustomZone] = useState('');
  const [utmSource, setUtmSource] = useState('hostel_poster');
  const [utmCampaign, setUtmCampaign] = useState('campus-hostel-qr');
  const [headline, setHeadline] = useState('Hot Pizzas & Burgers Delivered to Your Hostel!');
  const [subcopy, setSubcopy] = useState('Scan to pre-order for Xpress Pickup or direct hostel delivery.');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const effectiveZone = (zone === '__CUSTOM__' ? customZone : zone).trim() || 'Campus';
  const activeBranchName =
    branches.find((b) => b.slug === branchSlug)?.name || 'Food Square (LPU)';

  const campaignUrl = buildCampaignPosterUrl({
    baseUrl: appBaseUrl,
    branchSlug,
    landing,
    utmSource,
    utmMedium: 'qr',
    utmCampaign,
    zone: effectiveZone,
  });

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(campaignUrl, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#111827', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [campaignUrl]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black tracking-tight text-foreground flex items-center gap-2">
            <QrCode className="size-5 text-primary" />
            <span>Hostel &amp; Food-Court QR Poster Builder</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            Generate print-ready A4 QR posters tagged with `utm_campaign` and hostel `zone` attribution.
          </p>
        </div>

        <Link
          href={`${rolePrefix}/reports/attribution`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-muted"
        >
          <TrendingUp className="size-3.5 text-primary" />
          <span>View Attribution Report</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Configuration Panel */}
        <div className="lg:col-span-5 rounded-2xl border border-border bg-card p-5 space-y-4 print:hidden">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Branch</Label>
            <select
              value={branchSlug}
              onChange={(e) => setBranchSlug(e.target.value)}
              className="w-full h-9 rounded-lg border border-input bg-background px-3 text-xs font-medium"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.slug}>
                  {b.name} (/b/{b.slug})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Campus Hostel / Zone</Label>
            <select
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              className="w-full h-9 rounded-lg border border-input bg-background px-3 text-xs font-medium"
            >
              {PRESET_CAMPUS_ZONES.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
              <option value="__CUSTOM__">Custom zone...</option>
            </select>
            {zone === '__CUSTOM__' && (
              <Input
                value={customZone}
                onChange={(e) => setCustomZone(e.target.value)}
                placeholder="e.g. Block 55 Auditorium"
                className="h-9 text-xs mt-1.5"
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Campaign Slug</Label>
              <Input
                value={utmCampaign}
                onChange={(e) => setUtmCampaign(e.target.value)}
                placeholder="e.g. bh4-night-rush"
                className="h-9 text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Source (`utm_source`)</Label>
              <Input
                value={utmSource}
                onChange={(e) => setUtmSource(e.target.value)}
                placeholder="hostel_poster"
                className="h-9 text-xs font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Target Destination</Label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setLanding('menu')}
                className={`h-9 rounded-lg border font-semibold ${
                  landing === 'menu'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background border-border text-muted-foreground'
                }`}
              >
                Branch Menu
              </button>
              <button
                type="button"
                onClick={() => setLanding('home')}
                className={`h-9 rounded-lg border font-semibold ${
                  landing === 'home'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background border-border text-muted-foreground'
                }`}
              >
                Homepage
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Poster Headline</Label>
            <Input
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Sub-caption</Label>
            <Input
              value={subcopy}
              onChange={(e) => setSubcopy(e.target.value)}
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Generated Tracking URL (`utm_medium=qr`)</Label>
            <div className="flex items-center gap-1.5">
              <Input
                readOnly
                value={campaignUrl}
                className="h-8 text-[11px] font-mono bg-muted/50"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  navigator.clipboard.writeText(campaignUrl);
                  toast.success('Campaign URL copied');
                }}
                className="h-8 px-2.5"
                title="Copy URL"
              >
                <Copy className="size-3.5" />
              </Button>
              <a
                href={campaignUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-border hover:bg-muted"
                title="Test URL"
              >
                <ExternalLink className="size-3.5" />
              </a>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              type="button"
              onClick={() => window.print()}
              className="flex-1 h-9 text-xs gap-1.5 font-bold"
            >
              <Printer className="size-3.5" />
              <span>Print A4 Poster</span>
            </Button>
            {qrDataUrl && (
              <a href={qrDataUrl} download={`ox-qr-${effectiveZone.toLowerCase()}.png`}>
                <Button type="button" variant="outline" className="h-9 text-xs gap-1.5">
                  <Download className="size-3.5" />
                  <span>PNG</span>
                </Button>
              </a>
            )}
          </div>
        </div>

        {/* Printable A4 Poster Preview */}
        <div className="lg:col-span-7 flex justify-center">
          <div className="w-full max-w-[540px] aspect-[210/297] rounded-2xl border border-zinc-300 bg-white text-zinc-900 shadow-lg p-8 flex flex-col justify-between items-center text-center print:w-full print:max-w-none print:h-screen print:border-0 print:shadow-none print:rounded-none">
            <div className="space-y-3 w-full">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-orange-600 text-white text-xs font-extrabold uppercase tracking-wider">
                <MapPin className="size-3.5" />
                <span>{effectiveZone} Exclusive QR</span>
              </div>
              <h2 className="text-3xl font-black tracking-tight text-zinc-900 pt-2">
                Oven Xpress
              </h2>
              <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">
                {activeBranchName}
              </p>
            </div>

            <div className="space-y-4 my-auto py-4">
              <h3 className="text-2xl font-extrabold text-zinc-900 leading-tight max-w-md mx-auto">
                {headline}
              </h3>
              <p className="text-sm text-zinc-600 max-w-sm mx-auto">{subcopy}</p>

              <div className="inline-block p-4 rounded-3xl bg-white border-4 border-orange-500 shadow-md">
                {qrDataUrl ? (
                  <Image
                    src={qrDataUrl}
                    alt={`QR code for ${effectiveZone}`}
                    width={240}
                    height={240}
                    unoptimized
                    className="size-56 sm:size-60 block"
                  />
                ) : (
                  <div className="size-56 flex items-center justify-center text-xs text-zinc-400">
                    Generating QR...
                  </div>
                )}
              </div>

              <div className="text-xs font-semibold text-zinc-700">
                Point your phone camera at this QR to open the menu instantly
              </div>
            </div>

            <div className="w-full border-t border-zinc-200 pt-4 flex items-center justify-between text-[11px] text-zinc-500 font-medium">
              <span>Campaign: {utmCampaign || 'campus_qr'}</span>
              <span>Zone: {effectiveZone}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
