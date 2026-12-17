'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Download, RefreshCw, Share, WifiOff, X } from 'lucide-react';
import { toast } from 'sonner';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const VISIT_COUNT_KEY = 'ox_pwa_visit_count_v1';
const INSTALL_DISMISSED_KEY = 'ox_pwa_install_dismissed_v1';

const TRANSACTIONAL_PATHS = ['/checkout', '/cart', '/login', '/register', '/track', '/account', '/g'];

export function CampusPwaShell() {
  const pathname = usePathname() || '/';
  const [pwaEnabled, setPwaEnabled] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);

  // 1. Offline detection across all storefront views
  useEffect(() => {
    const syncOnline = () => setIsOffline(typeof navigator !== 'undefined' && navigator.onLine === false);
    syncOnline();
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  // 2. Check CAMPUS_PWA_ENABLED feature flag, register SW, track repeat visits & updates
  useEffect(() => {
    let active = true;
    fetch('/api/storefront/config')
      .then((r) => r.json())
      .then(async (res) => {
        if (!active) return;
        const enabled = Boolean(res?.success && res?.data?.features?.campusPwaEnabled);
        setPwaEnabled(enabled);

        if (!('serviceWorker' in navigator)) return;

        if (!enabled) {
          const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
          for (const reg of regs) {
            void reg.unregister();
          }
          return;
        }

        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => null);
        if (!reg) return;

        if (reg.waiting) {
          setWaitingWorker(reg.waiting);
        }

        reg.addEventListener('updatefound', () => {
          const nextWorker = reg.installing;
          if (!nextWorker) return;
          nextWorker.addEventListener('statechange', () => {
            if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
              setWaitingWorker(nextWorker);
            }
          });
        });

        // Repeat visit check (>= 2nd visit & not standalone)
        const isStandalone =
          window.matchMedia('(display-mode: standalone)').matches ||
          Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);
        if (!isStandalone && !localStorage.getItem(INSTALL_DISMISSED_KEY)) {
          const nextVisits = Number.parseInt(localStorage.getItem(VISIT_COUNT_KEY) || '0', 10) + 1;
          localStorage.setItem(VISIT_COUNT_KEY, String(nextVisits));

          const ua = navigator.userAgent.toLowerCase();
          const ios = /iphone|ipad|ipod/.test(ua) && !('MSStream' in window);
          setIsIosSafari(ios);

          if (nextVisits >= 2 && ios) {
            setShowInstallBanner(true);
          }
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  // Capture Android/Desktop Chrome beforeinstallprompt cleanly on 2nd+ visit
  useEffect(() => {
    if (!pwaEnabled) return;
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      const visits = Number.parseInt(localStorage.getItem(VISIT_COUNT_KEY) || '1', 10);
      if (visits >= 2 && !localStorage.getItem(INSTALL_DISMISSED_KEY)) {
        setShowInstallBanner(true);
      }
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, [pwaEnabled]);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      toast.success('Oven Xpress installed on your device!');
      setShowInstallBanner(false);
    }
    setDeferredPrompt(null);
  };

  const handleDismissInstall = () => {
    localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    setShowInstallBanner(false);
  };

  const handleApplySwUpdate = () => {
    if (!waitingWorker) return;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    setWaitingWorker(null);
    window.location.reload();
  };

  const isTransactionalRoute = TRANSACTIONAL_PATHS.some((p) => pathname.startsWith(p));

  return (
    <>
      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-0 inset-x-0 z-50 bg-amber-600 text-white px-4 py-2 text-xs font-bold flex items-center justify-center gap-2 shadow-md"
        >
          <WifiOff className="size-3.5 shrink-0" />
          <span>
            {isTransactionalRoute
              ? 'You are offline — reconnect to campus Wi-Fi or mobile data to checkout, sign in, or track live orders.'
              : 'You are offline — viewing cached menu shell. Connect to internet before ordering.'}
          </span>
        </div>
      )}

      {waitingWorker && (
        <div className="fixed bottom-20 md:bottom-5 left-4 z-50 max-w-xs rounded-2xl border border-primary/40 bg-card text-foreground p-3.5 shadow-xl flex items-center justify-between gap-3 text-xs">
          <span>New Oven Xpress menu &amp; app update ready.</span>
          <button
            type="button"
            onClick={handleApplySwUpdate}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold shrink-0 cursor-pointer"
          >
            <RefreshCw className="size-3" />
            Reload
          </button>
        </div>
      )}

      {pwaEnabled && showInstallBanner && (deferredPrompt || isIosSafari) && (
        <div className="fixed bottom-20 md:bottom-5 right-4 z-50 max-w-sm rounded-2xl border border-primary/35 bg-card text-foreground p-4 shadow-2xl space-y-2.5 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="font-black text-sm text-foreground flex items-center gap-1.5">
              <Download className="size-4 text-primary shrink-0" />
              <span>Install Oven Xpress App</span>
            </div>
            <button
              type="button"
              onClick={handleDismissInstall}
              aria-label="Dismiss install prompt"
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>

          {isIosSafari && !deferredPrompt ? (
            <p className="text-muted-foreground leading-relaxed">
              Order faster between classes: tap{' '}
              <Share className="inline size-3.5 text-primary mx-0.5" />{' '}
              <strong className="text-foreground">Share</strong> then{' '}
              <strong className="text-foreground">Add to Home Screen</strong>.
            </p>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-muted-foreground">
                One-tap campus ordering &amp; offline menu browsing.
              </p>
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold shrink-0 cursor-pointer"
              >
                Install
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
