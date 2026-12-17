'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  PackageCheck,
  QrCode,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatCurrency } from '@/lib/utils/currency';
import {
  handOverPickupOrderAction,
  verifyPickupCodeAction,
  type PickupVerifiedOrderPreview,
} from '@/lib/orders/pickup-actions';
import { toast } from 'sonner';

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

interface PickupVerificationPanelProps {
  activeBranchId?: string | null;
  onHandOverSuccess?: (orderNumber: string) => void;
}

export function PickupVerificationPanel({
  activeBranchId,
  onHandOverSuccess,
}: PickupVerificationPanelProps) {
  const [codeInput, setCodeInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isHandingOver, setIsHandingOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState<string | null>(null);
  const [verifiedOrder, setVerifiedOrder] = useState<PickupVerifiedOrderPreview | null>(null);
  const [canHandOver, setCanHandOver] = useState(false);
  const [lastCompletedOrderNo, setLastCompletedOrderNo] = useState<string | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scannerModeLabel, setScannerModeLabel] = useState<string>('Camera');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScannedRef = useRef<string>('');

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const handleVerify = useCallback(
    async (rawCodeToCheck: string) => {
      const trimmed = rawCodeToCheck.trim();
      if (!trimmed) {
        setErrorMsg('Enter the 8-character pickup code or scan the customer QR.');
        return;
      }
      setIsVerifying(true);
      setErrorMsg(null);
      setStatusReason(null);
      setLastCompletedOrderNo(null);

      try {
        const res = await verifyPickupCodeAction({
          rawCode: trimmed,
          activeBranchId,
        });

        if (res.order) {
          setVerifiedOrder(res.order);
        } else {
          setVerifiedOrder(null);
        }
        setCanHandOver(Boolean(res.canHandOver));

        if (!res.success && res.error) {
          setErrorMsg(res.error);
        } else if (!res.canHandOver && res.error) {
          setStatusReason(res.error);
        }
      } catch {
        setErrorMsg('Unable to verify pickup code right now.');
      } finally {
        setIsVerifying(false);
      }
    },
    [activeBranchId]
  );

  const startCamera = useCallback(async () => {
    setCameraError(null);
    lastScannedRef.current = '';

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is unavailable in this browser. Enter the short code below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }

      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
        }
      ).BarcodeDetector;

      const detector = BarcodeDetectorCtor
        ? new BarcodeDetectorCtor({ formats: ['qr_code'] })
        : null;
      setScannerModeLabel(detector ? 'BarcodeDetector' : 'JS QR Fallback');

      let lastFrameTime = 0;

      const scanFrame = async (ts: number) => {
        if (!streamRef.current || !videoRef.current) {
          return;
        }
        if (ts - lastFrameTime >= 200 && videoRef.current.readyState >= 2) {
          lastFrameTime = ts;
          try {
            let detected: string | null = null;
            if (detector) {
              const results = await detector.detect(videoRef.current);
              detected = results[0]?.rawValue?.trim() || null;
            } else {
              const vw = videoRef.current.videoWidth;
              const vh = videoRef.current.videoHeight;
              if (vw > 0 && vh > 0) {
                if (!canvasRef.current) {
                  canvasRef.current = document.createElement('canvas');
                }
                const canvas = canvasRef.current;
                canvas.width = vw;
                canvas.height = vh;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                  ctx.drawImage(videoRef.current, 0, 0, vw, vh);
                  const imageData = ctx.getImageData(0, 0, vw, vh);
                  const qrResult = jsQR(imageData.data, vw, vh, {
                    inversionAttempts: 'dontInvert',
                  });
                  if (qrResult?.data) {
                    detected = qrResult.data.trim();
                  }
                }
              }
            }

            if (detected && detected !== lastScannedRef.current) {
              lastScannedRef.current = detected;
              setCodeInput(detected);
              stopCamera();
              void handleVerify(detected);
              return;
            }
          } catch {
            // Continue scanning silently on frame error
          }
        }
        rafRef.current = requestAnimationFrame(scanFrame);
      };

      rafRef.current = requestAnimationFrame(scanFrame);
    } catch {
      setCameraError(
        'Camera permission denied or no camera found. Use manual short-code entry below.'
      );
      stopCamera();
    }
  }, [handleVerify, stopCamera]);

  async function handleConfirmHandOver() {
    if (!verifiedOrder) return;
    setIsHandingOver(true);
    setErrorMsg(null);
    try {
      const res = await handOverPickupOrderAction({
        orderId: verifiedOrder.id,
        rawCode: codeInput || verifiedOrder.formattedCode,
        activeBranchId,
      });

      if (!res.success) {
        setErrorMsg(res.error || 'Unable to complete handover.');
        return;
      }

      const doneNumber = res.orderNumber || verifiedOrder.orderNumber;
      setLastCompletedOrderNo(doneNumber);
      setVerifiedOrder(null);
      setCanHandOver(false);
      setCodeInput('');
      toast.success(`Order ${doneNumber} verified & handed over!`);
      onHandOverSuccess?.(doneNumber);
    } catch {
      setErrorMsg('Failed to mark order as handed over.');
    } finally {
      setIsHandingOver(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Camera Toggle + Viewport */}
      <div className="rounded-xl border border-border bg-muted/25 p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-foreground">
            <QrCode className="size-4 text-primary" />
            <span>Counter QR Verification</span>
            {cameraActive && (
              <Badge variant="secondary" className="text-[10px]">
                {scannerModeLabel}
              </Badge>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant={cameraActive ? 'destructive' : 'outline'}
            onClick={() => (cameraActive ? stopCamera() : void startCamera())}
            className="h-8 text-xs gap-1.5"
          >
            {cameraActive ? (
              <>
                <CameraOff className="size-3.5" />
                Stop Camera
              </>
            ) : (
              <>
                <Camera className="size-3.5" />
                Scan Customer QR
              </>
            )}
          </Button>
        </div>

        <div className={cameraActive ? 'block' : 'hidden'}>
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full max-h-56 rounded-lg bg-black object-cover"
          />
          <p className="text-[11px] text-muted-foreground mt-1.5 text-center">
            Point the camera at the customer&apos;s Order Tracking QR code.
          </p>
        </div>

        {cameraError && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
            <AlertCircle className="size-3.5 shrink-0" />
            <span>{cameraError}</span>
          </p>
        )}

        {/* Manual Code Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleVerify(codeInput);
          }}
          className="flex items-center gap-2"
        >
          <Input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="Type counter code (e.g. K7M9-P2X4) or QR token"
            className="h-9 text-xs font-mono uppercase"
            aria-label="Pickup verification code"
          />
          <Button type="submit" size="sm" disabled={isVerifying} className="h-9 px-3 text-xs gap-1.5">
            {isVerifying ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Search className="size-3.5" />
            )}
            Verify
          </Button>
        </form>
      </div>

      {/* Feedback & Verified Order Details */}
      {lastCompletedOrderNo && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-semibold">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>Order #{lastCompletedOrderNo} verified and moved to COMPLETED.</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs flex items-start gap-2 text-destructive font-semibold">
          <ShieldAlert className="size-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusReason && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs flex items-start gap-2 text-amber-800 dark:text-amber-300 font-semibold">
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{statusReason}</span>
        </div>
      )}

      {verifiedOrder && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
            <div>
              <div className="font-black text-sm text-foreground">
                Order #{verifiedOrder.orderNumber}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {verifiedOrder.customerName} • {verifiedOrder.branchName} • {verifiedOrder.orderType}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant={verifiedOrder.paymentStatus === 'SUCCESS' ? 'default' : 'secondary'}>
                {verifiedOrder.paymentStatus === 'SUCCESS'
                  ? `PAID (${verifiedOrder.paymentMethod})`
                  : `${verifiedOrder.paymentMethod} (${verifiedOrder.paymentStatus})`}
              </Badge>
              <Badge variant="outline">{verifiedOrder.status}</Badge>
            </div>
          </div>

          <ul className="space-y-1.5">
            {verifiedOrder.items.map((item) => (
              <li key={item.id} className="flex items-center justify-between">
                <span>
                  <strong className="text-primary">{item.quantity}×</strong> {item.itemName}
                  {item.variantName ? (
                    <span className="text-muted-foreground"> ({item.variantName})</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between pt-2 border-t border-border/60 font-bold text-sm">
            <span>Total</span>
            <span>{formatCurrency(verifiedOrder.totalAmount)}</span>
          </div>

          {canHandOver && (
            <Button
              type="button"
              disabled={isHandingOver}
              onClick={() => void handleConfirmHandOver()}
              className="w-full h-10 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
            >
              {isHandingOver ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Completing Handover...
                </>
              ) : (
                <>
                  <PackageCheck className="size-4" />
                  Confirm Hand Over (READY &rarr; COMPLETED)
                </>
              )}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
