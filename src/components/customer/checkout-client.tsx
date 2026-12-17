'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { trackFunnelEvent } from '@/lib/analytics/events';
import {
  MapPin,
  User,
  CreditCard,
  Smartphone,
  Banknote,
  ShieldCheck,
  Loader2,
  ArrowRight,
  AlertCircle,
  Home,
  Briefcase,
  PackageCheck,
  QrCode,
  Clock,
  AlertTriangle,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import {
  calculateRedemptionQuote,
  DEFAULT_LOYALTY_CONFIG,
} from '@/lib/loyalty/loyalty-math';
import { useCart } from '@/context/cart-context';
import { formatCurrency } from '@/lib/utils/currency';
import {
  formatTime12Hour,
  getNextOpeningIsoIST,
  isBranchCurrentlyOpen,
  roundUpToNext15MinSlotIST,
} from '@/lib/customer/branch-utils';
import type { BranchLiveEtaInfo, CheckoutSlotItem } from '@/lib/customer/capacity-utils';
import {
  abandonPendingOrderAction,
  checkDuplicateCustomerOrderAction,
  createCustomerOrderAction,
} from '@/lib/customer/order-actions';
import { updateCustomerWhatsappOptInAction } from '@/lib/customer/customer-profile-actions';
import { recordCheckoutIntentAction } from '@/lib/notifications/checkout-nudge-actions';
import {
  formatMinutesAgoLabel,
  type DuplicateOrderInfo,
} from '@/lib/orders/duplicate-order-utils';
import { isValidIndianMobile, sanitizePhoneInput } from '@/lib/utils/phone';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  initiateRazorpayOrderAction,
  verifyAndCompleteRazorpayPaymentAction,
} from '@/lib/customer/razorpay-actions';
import {
  loadRazorpayScript,
  type RazorpayOptions,
  type RazorpayPaymentSuccessPayload,
} from '@/lib/payments/razorpay-client';
import { RazorpayMockModal } from '@/components/payments/razorpay-mock-modal';
import {
  UpiQrPaymentModal,
  type UpiQrModalDetails,
} from '@/components/payments/upi-qr-payment-modal';
import { toast } from 'sonner';
import { derivePreselectedAddressFromZone } from '@/lib/marketing/attribution-core';

interface SavedAddress {
  id?: string;
  label?: string;
  street: string;
  city: string;
  state?: string;
  pincode?: string;
  landmark?: string;
  isDefault?: boolean;
}

interface CheckoutClientProps {
  user: {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
    whatsappOptIn?: boolean;
  } | null;
  savedAddresses: SavedAddress[];
  defaultCustomerAddress?: string | null;
  initialQrZone?: string | null;
  loyaltyState?: {
    enabled: boolean;
    pointsBalance: number;
    rupeePerPoint: number;
    minRedeemPoints: number;
    maxRedeemPct: number;
  } | null;
}

export function CheckoutClient({
  user,
  savedAddresses,
  defaultCustomerAddress,
  initialQrZone = null,
  loyaltyState = null,
}: CheckoutClientProps) {
  const router = useRouter();
  const {
    items,
    branch,
    orderType,
    tableNumber,
    appliedCoupon,
    pricingConfig,
    itemCount,
    subtotal,
    tax,
    gstPercent,
    packagingCharge,
    deliveryFee,
    meetsMinOrder,
    minOrderShortfall,
    discount,
    total,
    clearCart,
  } = useCart();

  const [customerName, setCustomerName] = useState(user?.name || '');
  const [customerPhone, setCustomerPhone] = useState(
    user?.phone ? sanitizePhoneInput(user.phone) : ''
  );
  const [buyerGstin, setBuyerGstin] = useState('');
  const [whatsappOptIn, setWhatsappOptIn] = useState(Boolean(user?.whatsappOptIn));
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);

  // Address selection
  const initialAddress =
    savedAddresses[0]
      ? `${savedAddresses[0].street}, ${savedAddresses[0].city}`
      : defaultCustomerAddress ||
        (initialQrZone ? derivePreselectedAddressFromZone(initialQrZone) || '' : '');

  const [selectedAddressIndex, setSelectedAddressIndex] = useState<number>(
    savedAddresses.length > 0 ? 0 : -1
  );
  const [customAddress, setCustomAddress] = useState(initialAddress);
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const isBranchOpenNow = branch
    ? branch.isOpenNow ?? isBranchCurrentlyOpen(branch.openingTime ?? '11:00', branch.closingTime ?? '23:00')
    : true;
  const [scheduleEnabled, setScheduleEnabled] = useState(!isBranchOpenNow);
  const [scheduleSlotOptions] = useState(() => [
    {
      key: 'next_open',
      label: `Next Opening (${formatTime12Hour(branch?.openingTime)} IST)`,
      value: getNextOpeningIsoIST(branch?.openingTime),
    },
    {
      key: 'in_45',
      label: 'In ~45 mins (Next 15m slot)',
      value: roundUpToNext15MinSlotIST(new Date(), 45),
    },
    {
      key: 'in_90',
      label: 'In ~90 mins (Next 15m slot)',
      value: roundUpToNext15MinSlotIST(new Date(), 90),
    },
  ]);
  const [scheduledSlot, setScheduledSlot] = useState<string>(
    () => scheduleSlotOptions[0].value
  );
  const [liveSlotsState, setLiveSlotsState] = useState<{
    eta: BranchLiveEtaInfo;
    slots: CheckoutSlotItem[];
  } | null>(null);
  const [selectedSlotDay, setSelectedSlotDay] = useState<'Today' | 'Tomorrow'>(
    isBranchOpenNow ? 'Today' : 'Tomorrow'
  );

  useEffect(() => {
    const slug = branch?.slug;
    if (!slug) return;
    let cancelled = false;

    fetch(`/api/storefront/slots?branchSlug=${encodeURIComponent(slug)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled || !payload?.success || !payload?.data) return;
        const { eta, slots } = payload.data as {
          eta: BranchLiveEtaInfo;
          slots: CheckoutSlotItem[];
        };
        setLiveSlotsState({ eta, slots });
        if (eta.asapIsFull) {
          setScheduleEnabled(true);
        }
        const firstAvailable = slots.find((s) => !s.isFull);
        if (firstAvailable) {
          setScheduledSlot(firstAvailable.iso);
          setSelectedSlotDay(firstAvailable.dayLabel);
        }
      })
      .catch(() => {
        // Keep static fallback slot options on transient network failure
      });

    return () => {
      cancelled = true;
    };
  }, [branch?.slug]);
  const preselectedZone = initialQrZone;
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI_QR' | 'UPI' | 'ONLINE' | 'CARD'>('UPI_QR');

  const maxLoyaltyQuote = loyaltyState?.enabled
    ? calculateRedemptionQuote({
        requestedPoints: loyaltyState.pointsBalance,
        pointsBalance: loyaltyState.pointsBalance,
        orderSubtotalAfterCoupon: Math.max(0, subtotal - discount),
        config: {
          ...DEFAULT_LOYALTY_CONFIG,
          enabled: true,
          rupeePerPoint: loyaltyState.rupeePerPoint,
          minRedeemPoints: loyaltyState.minRedeemPoints,
          maxRedeemPct: loyaltyState.maxRedeemPct,
        },
      })
    : null;
  // // TODO(payments): allow loyalty point redemption for Razorpay online payment methods once payment pricing includes loyalty deduction
  const canApplyLoyaltyToOrder =
    paymentMethod === 'CASH' &&
    Boolean(loyaltyState?.enabled) &&
    Boolean(
      maxLoyaltyQuote &&
        maxLoyaltyQuote.maxAllowedPoints >= (loyaltyState?.minRedeemPoints ?? 1) &&
        maxLoyaltyQuote.redeemablePoints > 0
    );
  const appliedLoyaltyPoints =
    useLoyaltyPoints && canApplyLoyaltyToOrder && maxLoyaltyQuote
      ? maxLoyaltyQuote.redeemablePoints
      : 0;
  const appliedLoyaltyDiscount =
    useLoyaltyPoints && canApplyLoyaltyToOrder && maxLoyaltyQuote
      ? maxLoyaltyQuote.discountRupees
      : 0;
  const payableTotal = Math.max(0, total - appliedLoyaltyDiscount);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingLabel, setSubmittingLabel] = useState<string>('Placing Your Order...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // UPI QR Modal state
  const [upiQrModalOpen, setUpiQrModalOpen] = useState(false);
  const [upiQrDetails, setUpiQrDetails] = useState<UpiQrModalDetails | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [lastInitResult, setLastInitResult] = useState<any>(null);

  // Duplicate & unpaid pending order prevention state
  const [duplicateAlertOrder, setDuplicateAlertOrder] = useState<DuplicateOrderInfo | null>(null);
  const [duplicateAlertOpen, setDuplicateAlertOpen] = useState(false);
  const [pendingUnpaidAttempt, setPendingUnpaidAttempt] = useState<{
    orderId: string;
    orderNumber: string;
    trackingToken?: string;
  } | null>(null);
  const [isCancellingPending, setIsCancellingPending] = useState(false);

  // Mock modal state for testing/demo environments without live keys
  const [mockModalOpen, setMockModalOpen] = useState(false);
  const [mockOrderDetails, setMockOrderDetails] = useState<{
    orderId: string;
    orderNumber: string;
    amount: number;
    razorpayOrderId: string;
    trackingToken?: string;
  } | null>(null);
  const checkoutStartedTrackedRef = useRef(false);

  useEffect(() => {
    if (items.length === 0 || checkoutStartedTrackedRef.current) return;
    checkoutStartedTrackedRef.current = true;
    void trackFunnelEvent('checkout_started', {
      branchSlug: branch?.slug || 'fs-lpu',
      orderType,
      itemCount,
      subtotalRupees: subtotal,
    });
  }, [items.length, branch?.slug, orderType, itemCount, subtotal]);

  // Persist opt-in checkout intent for abandoned-cart WhatsApp recovery nudge (non-payment flow)
  // TODO(payments): mark intent converted when Razorpay online payment capture confirms
  useEffect(() => {
    if (items.length === 0 || !branch?.id) return;
    if (!whatsappOptIn && !isValidIndianMobile(customerPhone)) return;

    const timer = setTimeout(() => {
      let sessionKey = localStorage.getItem('ox_checkout_intent_key_v1');
      if (!sessionKey) {
        sessionKey = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem('ox_checkout_intent_key_v1', sessionKey);
      }
      void recordCheckoutIntentAction({
        branchId: branch.id,
        branchSlug: branch.slug || 'fs-lpu',
        sessionKey,
        customerPhone: isValidIndianMobile(customerPhone) ? customerPhone : null,
        whatsappOptIn,
        itemCount,
        subtotalInr: Math.round(subtotal),
      });
    }, 800);

    return () => clearTimeout(timer);
  }, [items.length, branch?.id, branch?.slug, customerPhone, whatsappOptIn, itemCount, subtotal]);

  if (items.length === 0) {
    return (
      <div className="max-w-md mx-auto py-16 text-center space-y-4">
        <p className="text-base font-bold">Your cart is empty.</p>
        <Link
          href="/"
          className="inline-block px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold text-xs"
        >
          Return to Menu
        </Link>
      </div>
    );
  }

  // Opens the official Razorpay Checkout modal
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const openRazorpayCheckout = async (initResult: any, isQrFocus = false) => {
    setSubmittingLabel(isQrFocus ? 'Opening UPI QR Code...' : 'Launching Razorpay...');
    setIsSubmitting(true);

    try {
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded || !window.Razorpay) {
        setErrorMessage('Failed to load Razorpay Checkout SDK. Please check your internet connection.');
        setIsSubmitting(false);
        return;
      }

      const options: RazorpayOptions = {
        key: initResult.keyId || '',
        amount: initResult.amount || 0,
        currency: initResult.currency || 'INR',
        name: 'Oven Xpress',
        description: `Order #${initResult.orderNumber}`,
        image: '/images/hero-pizza.jpg',
        order_id: initResult.razorpayOrderId,
        handler: async (response: RazorpayPaymentSuccessPayload) => {
          setSubmittingLabel('Verifying Payment...');
          setIsSubmitting(true);
          try {
            const verifyResult = await verifyAndCompleteRazorpayPaymentAction({
              orderId: initResult.orderId!,
              orderNumber: initResult.orderNumber!,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
              trackingToken: initResult.trackingToken,
            });

            if (verifyResult.success && verifyResult.trackingUrl) {
              setPendingUnpaidAttempt(null);
              clearCart();
              toast.success('Payment verified & order confirmed!');
              router.push(verifyResult.trackingUrl);
            } else {
              setErrorMessage(
                verifyResult.error || 'Payment verification failed. Please contact support.'
              );
              setIsSubmitting(false);
            }
          } catch (verifyErr) {
            console.error('Verification error:', verifyErr);
            setErrorMessage('Error verifying payment. Please do not re-pay and check order status.');
            setIsSubmitting(false);
          }
        },
        prefill: {
          name: customerName,
          contact: customerPhone,
          email: initResult.customerEmail || user?.email || '',
        },
        notes: {
          orderNumber: initResult.orderNumber || '',
          branchId: branch?.id || '',
        },
        theme: {
          color: '#E15227', // Oven Xpress Brand Terracotta Ember
        },
        config: isQrFocus
          ? {
              display: {
                blocks: {
                  upi_qr: {
                    name: 'Scan & Pay via UPI QR',
                    instruments: [
                      {
                        method: 'upi',
                        flows: ['qr', 'intent'],
                      },
                    ],
                  },
                },
                sequence: ['block.upi_qr'],
                preferences: {
                  show_default_blocks: true,
                },
              },
            }
          : undefined,
        modal: {
          ondismiss: () => {
            setIsSubmitting(false);
            if (!isQrFocus) {
              toast.info('Payment was cancelled or dismissed. Your cart is preserved.');
            }
          },
        },
      };

      const rzpInstance = new window.Razorpay(options);
      rzpInstance.open();
    } catch (err) {
      console.error('Razorpay initialization error:', err);
      setErrorMessage('An unexpected error occurred while launching Razorpay.');
      setIsSubmitting(false);
    }
  };

  const getCheckoutFormPayload = () => {
    let finalAddress = customAddress;
    if (selectedAddressIndex >= 0 && savedAddresses[selectedAddressIndex]) {
      const addr = savedAddresses[selectedAddressIndex];
      finalAddress = `${addr.street}, ${addr.city} ${addr.pincode || ''}`.trim();
    }

    const checkoutItemsPayload = items.map((i) => ({
      menuItemId: i.menuItemId || i.id,
      quantity: i.quantity,
      variantName: i.variantName,
      addOnIds: i.addOns?.map((a) => a.id),
    }));
    const scheduledForIso = scheduleEnabled || !isBranchOpenNow ? scheduledSlot : undefined;

    return {
      finalAddress,
      checkoutItemsPayload,
      scheduledForIso,
    };
  };

  const executeCheckoutSubmission = async (options?: {
    allowDuplicate?: boolean;
    replacePendingOrderId?: string;
  }) => {
    if (!branch?.id) return;

    const { finalAddress, checkoutItemsPayload, scheduledForIso } = getCheckoutFormPayload();
    const allowDuplicate = Boolean(options?.allowDuplicate);
    const effectiveReplacePendingId =
      options?.replacePendingOrderId ?? pendingUnpaidAttempt?.orderId;

    setIsSubmitting(true);

    // ==========================================
    // 1. CASH ON DELIVERY FLOW
    // ==========================================
    if (paymentMethod === 'CASH') {
      setSubmittingLabel('Placing Your Order...');
      try {
        const result = await createCustomerOrderAction({
          branchId: branch.id,
          orderType,
          tableNumber: orderType === 'DINE_IN' ? tableNumber : undefined,
          customerName,
          customerPhone,
          deliveryAddress: orderType === 'DELIVERY' ? finalAddress : undefined,
          deliveryNotes: deliveryNotes || undefined,
          items: checkoutItemsPayload,
          couponCode: appliedCoupon?.code,
          couponInstruction: appliedCoupon?.instruction,
          paymentMethod: 'CASH',
          scheduledFor: scheduledForIso,
          allowDuplicate,
          replacePendingOrderId: effectiveReplacePendingId,
          whatsappOptIn,
          buyerGstin: buyerGstin.trim() ? buyerGstin.trim().toUpperCase() : undefined,
          redeemLoyaltyPoints: appliedLoyaltyPoints > 0 ? appliedLoyaltyPoints : undefined,
        });

        if (result.success && result.orderNumber) {
          setPendingUnpaidAttempt(null);
          void trackFunnelEvent('order_placed', {
            branchSlug: branch.slug || 'fs-lpu',
            orderType,
            paymentMethod: 'CASH',
            itemCount,
            totalRupees: payableTotal,
          });
          // // TODO(payments): also track order_placed upon Razorpay online payment verification
          clearCart();
          toast.success('Order placed successfully!');
          const targetUrl =
            result.trackingUrl ||
            (result.trackingToken
              ? `/track/${result.orderNumber}?token=${result.trackingToken}`
              : `/track/${result.orderNumber}`);
          router.push(targetUrl);
        } else if (result.code === 'DUPLICATE_ORDER' && result.duplicateOrder) {
          setDuplicateAlertOrder(result.duplicateOrder);
          setDuplicateAlertOpen(true);
          setIsSubmitting(false);
        } else {
          setErrorMessage(result.error || 'Failed to place order. Please try again.');
          setIsSubmitting(false);
        }
      } catch (err) {
        console.error(err);
        setErrorMessage('An unexpected error occurred. Please try again.');
        setIsSubmitting(false);
      }
      return;
    }

    // Before initiating a new Razorpay attempt, cancel any previous unpaid session attempt
    if (effectiveReplacePendingId) {
      const tokenForCleanup =
        pendingUnpaidAttempt?.orderId === effectiveReplacePendingId
          ? pendingUnpaidAttempt.trackingToken
          : undefined;
      await abandonPendingOrderAction(
        effectiveReplacePendingId,
        tokenForCleanup,
        'Replaced by a new online payment checkout attempt'
      );
      if (pendingUnpaidAttempt?.orderId === effectiveReplacePendingId) {
        setPendingUnpaidAttempt(null);
      }
    }

    // // TODO(payments): pass WhatsApp order confirmation trigger cleanly after Razorpay verification settles
    if (user?.id && whatsappOptIn !== Boolean(user.whatsappOptIn)) {
      void updateCustomerWhatsappOptInAction(whatsappOptIn);
    }

    // ==========================================
    // 2. UPI QR CODE FLOW
    // ==========================================
    if (paymentMethod === 'UPI_QR') {
      setSubmittingLabel('Generating Secure UPI QR...');
      try {
        const initResult = await initiateRazorpayOrderAction({
          branchId: branch.id,
          orderType,
          tableNumber: orderType === 'DINE_IN' ? tableNumber : undefined,
          customerName,
          customerPhone,
          deliveryAddress: orderType === 'DELIVERY' ? finalAddress : undefined,
          deliveryNotes: deliveryNotes || undefined,
          items: checkoutItemsPayload,
          couponCode: appliedCoupon?.code,
          couponInstruction: appliedCoupon?.instruction,
          paymentMethod: 'UPI',
          scheduledFor: scheduledForIso,
        });

        if (!initResult.success || !initResult.razorpayOrderId || !initResult.orderId) {
          setErrorMessage(initResult.error || 'Unable to connect to payment gateway.');
          setIsSubmitting(false);
          return;
        }

        setIsSubmitting(false);
        setLastInitResult(initResult);
        setPendingUnpaidAttempt({
          orderId: initResult.orderId,
          orderNumber: initResult.orderNumber || '',
          trackingToken: initResult.trackingToken,
        });

        if (initResult.isMock) {
          setMockOrderDetails({
            orderId: initResult.orderId,
            orderNumber: initResult.orderNumber || '',
            amount: (initResult.amount || 0) / 100,
            razorpayOrderId: initResult.razorpayOrderId,
            trackingToken: initResult.trackingToken,
          });
          setMockModalOpen(true);
        } else {
          setUpiQrDetails({
            orderId: initResult.orderId,
            orderNumber: initResult.orderNumber || '',
            amount: (initResult.amount || 0) / 100,
            razorpayOrderId: initResult.razorpayOrderId,
            trackingToken: initResult.trackingToken,
            customerName,
            customerPhone,
          });
          setUpiQrModalOpen(true);
          openRazorpayCheckout(initResult, true);
        }
        return;
      } catch (err) {
        console.error('UPI QR Error:', err);
        setErrorMessage('Failed to generate UPI QR code. Please try again.');
        setIsSubmitting(false);
        return;
      }
    }

    // ==========================================
    // 3. RAZORPAY UPI / ONLINE CARD FLOW
    // ==========================================
    setSubmittingLabel('Initializing Payment Gateway...');
    try {
      const initResult = await initiateRazorpayOrderAction({
        branchId: branch.id,
        orderType,
        tableNumber: orderType === 'DINE_IN' ? tableNumber : undefined,
        customerName,
        customerPhone,
        deliveryAddress: orderType === 'DELIVERY' ? finalAddress : undefined,
        deliveryNotes: deliveryNotes || undefined,
        items: checkoutItemsPayload,
        couponCode: appliedCoupon?.code,
        couponInstruction: appliedCoupon?.instruction,
        paymentMethod: paymentMethod === 'ONLINE' ? 'ONLINE' : 'UPI',
        scheduledFor: scheduledForIso,
      });

      if (!initResult.success || !initResult.razorpayOrderId || !initResult.orderId) {
        setErrorMessage(initResult.error || 'Unable to connect to payment gateway.');
        setIsSubmitting(false);
        return;
      }

      setPendingUnpaidAttempt({
        orderId: initResult.orderId,
        orderNumber: initResult.orderNumber || '',
        trackingToken: initResult.trackingToken,
      });

      // Check if running in mock sandbox environment
      if (initResult.isMock) {
        setIsSubmitting(false);
        setMockOrderDetails({
          orderId: initResult.orderId,
          orderNumber: initResult.orderNumber || '',
          amount: (initResult.amount || 0) / 100,
          razorpayOrderId: initResult.razorpayOrderId,
          trackingToken: initResult.trackingToken,
        });
        setMockModalOpen(true);
        return;
      }

      // Launch official Razorpay checkout popup
      await openRazorpayCheckout(initResult);
    } catch (err) {
      console.error('Payment initialization error:', err);
      setErrorMessage('An unexpected error occurred while launching payment.');
      setIsSubmitting(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!branch?.id) {
      setErrorMessage('Please select a branch before checking out.');
      return;
    }

    if (!customerName.trim() || !customerPhone.trim()) {
      setErrorMessage('Please provide your name and contact phone number.');
      return;
    }

    if (!isValidIndianMobile(customerPhone)) {
      setErrorMessage('Please enter a valid 10-digit mobile number starting with 6-9.');
      return;
    }

    const { finalAddress, checkoutItemsPayload } = getCheckoutFormPayload();

    if (orderType === 'DELIVERY' && !finalAddress.trim()) {
      setErrorMessage('Please enter a delivery address.');
      return;
    }

    if (orderType === 'DELIVERY' && !meetsMinOrder) {
      setErrorMessage(
        `Add ${formatCurrency(minOrderShortfall)} more to meet the minimum order of ${formatCurrency(pricingConfig.minOrderValue)} for Delivery, or switch to Pickup.`
      );
      return;
    }

    if (paymentMethod === 'CASH' && !pricingConfig.allowPayAtCounter) {
      setErrorMessage('Pay at counter / Cash is currently disabled. Please choose UPI or Card.');
      return;
    }

    setIsSubmitting(true);
    setSubmittingLabel('Checking for recent duplicate orders...');

    try {
      const dupCheck = await checkDuplicateCustomerOrderAction({
        branchId: branch.id,
        orderType,
        customerPhone,
        items: checkoutItemsPayload,
      });

      if (dupCheck.hasDuplicate && dupCheck.duplicateOrder) {
        setIsSubmitting(false);
        setDuplicateAlertOrder(dupCheck.duplicateOrder);
        setDuplicateAlertOpen(true);
        return;
      }
    } catch {
      // Fall through to server-side transactional check inside createCustomerOrderAction
    }

    await executeCheckoutSubmission();
  };

  const handleCancelUnfinishedSessionPending = async () => {
    if (!pendingUnpaidAttempt) return;
    setIsCancellingPending(true);
    try {
      const res = await abandonPendingOrderAction(
        pendingUnpaidAttempt.orderId,
        pendingUnpaidAttempt.trackingToken,
        'Cancelled unfinished online payment from checkout'
      );
      if (res.success) {
        toast.success(`Pending order #${pendingUnpaidAttempt.orderNumber} was cancelled.`);
        setPendingUnpaidAttempt(null);
      } else {
        toast.error(res.error || 'Could not cancel pending order.');
      }
    } catch {
      toast.error('Failed to cancel pending order.');
    } finally {
      setIsCancellingPending(false);
    }
  };

  // Mock modal simulation actions
  const handleSimulateMockSuccess = async () => {
    if (!mockOrderDetails) return;
    setMockModalOpen(false);
    setIsSubmitting(true);
    setSubmittingLabel('Verifying Test Payment...');

    try {
      const mockPaymentId = `pay_mock_${Date.now()}`;
      const verifyResult = await verifyAndCompleteRazorpayPaymentAction({
        orderId: mockOrderDetails.orderId,
        orderNumber: mockOrderDetails.orderNumber,
        razorpayOrderId: mockOrderDetails.razorpayOrderId,
        razorpayPaymentId: mockPaymentId,
        razorpaySignature: 'mock_signature_success',
        trackingToken: mockOrderDetails.trackingToken,
      });

      if (verifyResult.success && verifyResult.trackingUrl) {
        setPendingUnpaidAttempt(null);
        clearCart();
        toast.success('Test payment simulated & order confirmed!');
        router.push(verifyResult.trackingUrl);
      } else {
        setErrorMessage(verifyResult.error || 'Mock verification failed.');
        setIsSubmitting(false);
      }
    } catch (err) {
      console.error(err);
      setErrorMessage('Failed to simulate test payment.');
      setIsSubmitting(false);
    }
  };

  const handleSimulateMockFailure = () => {
    setMockModalOpen(false);
    setIsSubmitting(false);
    toast.error('Test payment failed. You can re-attempt payment.');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex items-center justify-between border-b border-border/50 pb-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground">
            Checkout & Confirmation
          </h1>
          <p className="text-xs text-muted-foreground">
            Review delivery details and select your preferred payment mode
          </p>
        </div>

        <Link
          href="/cart"
          className="text-xs font-semibold text-primary hover:underline"
        >
          &larr; Back to Cart
        </Link>
      </div>

      {!user && (
        <div className="p-3.5 rounded-2xl bg-primary/5 border border-primary/25 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="font-bold text-foreground">Guest Checkout Enabled</span>
            <span className="text-muted-foreground ml-1.5">
              — No account required, or sign in to auto-fill saved hostel addresses &amp; order history.
            </span>
          </div>
          <Link
            href="/login?callbackUrl=/checkout"
            className="text-primary font-bold hover:underline shrink-0"
          >
            Sign in instead →
          </Link>
        </div>
      )}

      {pendingUnpaidAttempt && !upiQrModalOpen && !mockModalOpen && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-bold">
                Unfinished Payment Attempt (#{pendingUnpaidAttempt.orderNumber})
              </p>
              <p className="text-muted-foreground mt-0.5">
                Your previous online payment was closed before completion so it hasn&apos;t gone to the kitchen yet.
                Cancel it or place a new order below to avoid duplicate pending orders.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isCancellingPending}
              onClick={handleCancelUnfinishedSessionPending}
              className="h-8 text-xs font-semibold cursor-pointer"
            >
              {isCancellingPending ? 'Cancelling...' : `Cancel #${pendingUnpaidAttempt.orderNumber}`}
            </Button>
            <Link
              href={
                pendingUnpaidAttempt.trackingToken
                  ? `/track/${pendingUnpaidAttempt.orderNumber}?token=${pendingUnpaidAttempt.trackingToken}`
                  : `/track/${pendingUnpaidAttempt.orderNumber}`
              }
              className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold inline-flex items-center gap-1"
            >
              <span>Complete Payment</span>
              <ExternalLink className="size-3" />
            </Link>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-center gap-2">
          <AlertCircle className="size-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Delivery & Payment Details */}
        <div className="lg:col-span-7 space-y-6">
          {/* Contact Details */}
          <div className="bg-card rounded-2xl border border-border/70 p-4 sm:p-5 space-y-4">
            <h2 className="font-bold text-sm text-foreground flex items-center gap-2">
              <User className="size-4 text-primary" />
              <span>Contact Information</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-muted-foreground">Full Name</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2.5 bg-muted/40 border border-border/80 rounded-xl focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-muted-foreground">Phone Number</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(sanitizePhoneInput(e.target.value))}
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2.5 bg-muted/40 border border-border/80 rounded-xl focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label htmlFor="checkout-buyer-gstin" className="font-semibold text-muted-foreground">
                Company GSTIN for Tax Invoice (Optional)
              </label>
              <input
                id="checkout-buyer-gstin"
                type="text"
                maxLength={15}
                value={buyerGstin}
                onChange={(e) => setBuyerGstin(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="e.g. 03ABCDE1234F1Z5 (leave blank for personal receipt)"
                className="w-full px-3 py-2 bg-muted/40 border border-border/80 rounded-xl font-mono focus:outline-none focus:border-primary"
              />
            </div>

            <div className="pt-1 border-t border-border/40">
              <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={whatsappOptIn}
                  disabled={!user}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setWhatsappOptIn(checked);
                    if (user?.id) {
                      void updateCustomerWhatsappOptInAction(checked);
                    }
                  }}
                  className="mt-0.5 size-4 rounded border-border accent-primary cursor-pointer disabled:cursor-not-allowed"
                />
                <span className="text-muted-foreground leading-relaxed">
                  <strong className="text-foreground">Send me order updates on WhatsApp</strong>
                  {' — '}get pickup-ready alerts for your order. Reply STOP to opt out anytime.
                  {!user && (
                    <span className="block text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                      Sign in to save WhatsApp alert preferences on your account.
                    </span>
                  )}
                </span>
              </label>
            </div>
          </div>

          {/* Delivery Address (only for DELIVERY mode) */}
          {orderType === 'DELIVERY' && (
            <div className="bg-card rounded-2xl border border-border/70 p-4 sm:p-5 space-y-4">
              <h2 className="font-bold text-sm text-foreground flex items-center gap-2">
                <MapPin className="size-4 text-primary" />
                <span>Delivery Address</span>
              </h2>

              {/* Saved Address Cards */}
              {savedAddresses.length > 0 && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Saved Addresses
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {savedAddresses.map((addr, idx) => (
                      <div
                        key={addr.id || idx}
                        onClick={() => setSelectedAddressIndex(idx)}
                        className={`p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                          selectedAddressIndex === idx
                            ? 'bg-primary/5 border-primary shadow-xs'
                            : 'hover:bg-muted/40 border-border/70'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold text-foreground">
                          {addr.label === 'Work' ? (
                            <Briefcase className="size-3.5 text-primary" />
                          ) : (
                            <Home className="size-3.5 text-primary" />
                          )}
                          <span>{addr.label || `Address ${idx + 1}`}</span>
                        </div>
                        <p className="text-muted-foreground mt-1 line-clamp-2">
                          {addr.street}, {addr.city} {addr.pincode}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Or custom address input */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <label className="text-muted-foreground">
                    {savedAddresses.length > 0
                      ? 'Or Campus Hostel / Block / Room Address'
                      : 'Hostel / Block / Room Number'}
                  </label>
                  {savedAddresses.length > 0 && selectedAddressIndex !== -1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAddressIndex(-1);
                        setCustomAddress('');
                      }}
                      className="text-primary hover:underline text-[11px]"
                    >
                      Enter new address
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                  <div className="flex flex-wrap gap-1.5">
                  {['BH-1', 'BH-4', 'BH-6', 'GH-2', 'GH-4', 'Block 34', 'UniMall Gate'].map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        setSelectedAddressIndex(-1);
                        setCustomAddress((prev) =>
                          prev.includes(tag) ? prev : `${tag}, Room `
                        );
                      }}
                      className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-primary/10 hover:text-primary border border-border/60 text-[10px] font-semibold transition-colors cursor-pointer"
                    >
                      + {tag}
                    </button>
                  ))}
                  </div>
                  {preselectedZone && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25">
                      QR Zone: {preselectedZone}
                    </span>
                  )}
                </div>
                {branch?.serviceArea && (
                  <p className="text-[11px] text-muted-foreground">
                    Service area: <strong className="text-foreground">{branch.serviceArea}</strong> • Delivery fee {formatCurrency(pricingConfig.deliveryFee)} (Min {formatCurrency(pricingConfig.minOrderValue)}) • ETA ~{branch.estimatedDeliveryMinutes ?? 30} mins
                  </p>
                )}
                <textarea
                  rows={3}
                  required={orderType === 'DELIVERY' && selectedAddressIndex === -1}
                  placeholder="Hostel / Block (e.g. BH-4), Room Number, Floor / Landmark..."
                  value={customAddress}
                  onChange={(e) => {
                    setSelectedAddressIndex(-1);
                    setCustomAddress(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-xs bg-muted/40 border border-border/80 rounded-xl focus:outline-none focus:border-primary leading-relaxed"
                />
              </div>

              {/* Delivery / cooking notes */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">
                  Cooking / Delivery Instructions (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Ring the bell twice, leave at door, less spicy"
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-muted/40 border border-border/80 rounded-xl focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          )}

          {/* Xpress Pickup Details (for TAKEAWAY mode) */}
          {orderType === 'TAKEAWAY' && (
            <div className="bg-card rounded-2xl border border-primary/30 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm text-foreground flex items-center gap-2">
                  <PackageCheck className="size-4 text-primary" />
                  <span>Xpress Counter Pickup</span>
                </h2>
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary">
                  ZERO QUEUE
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold text-foreground">
                    <MapPin className="size-3.5 text-primary shrink-0" />
                    <span>Pickup Location: {branch?.name || 'Food Square (LPU)'}</span>
                  </div>
                  <span className="font-bold text-primary">
                    Ready in ~{branch?.estimatedPickupMinutes ?? 15} mins
                  </span>
                </div>
                {branch?.address && (
                  <p className="text-muted-foreground pl-5 text-[11px]">
                    {branch.address}, {branch.city}
                  </p>
                )}
                <p className="text-muted-foreground pl-5 text-[11px] pt-1">
                  Collect from the <strong className="text-foreground">Oven Xpress Pickup Counter</strong> once your live tracker updates to <strong className="text-foreground">READY</strong> — skip the queue between classes!
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">
                  Estimated Arrival / Kitchen Note (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Arriving in 15 mins, packing napkins separately"
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-muted/40 border border-border/80 rounded-xl focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          )}

          {/* Kitchen Hours / Scheduled Order Slot & Live Rush ETA */}
          <div className="bg-card rounded-2xl border border-border/70 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm text-foreground">
                <Clock className="size-4 text-primary" />
                <span>Preparation Timing</span>
                {liveSlotsState?.eta?.surgeAddedMinutes ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">
                    High Rush • +{liveSlotsState.eta.surgeAddedMinutes}m
                  </span>
                ) : null}
              </div>
              {!isBranchOpenNow ? (
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">
                  CLOSED • SCHEDULED ONLY
                </span>
              ) : liveSlotsState?.eta?.asapIsFull ? (
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-400">
                  ASAP FULL • PICK A SLOT
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setScheduleEnabled((v) => !v)}
                  className="text-xs font-bold text-primary hover:underline cursor-pointer"
                >
                  {scheduleEnabled ? 'Switch to ASAP' : 'Schedule for later?'}
                </button>
              )}
            </div>

            {!isBranchOpenNow || scheduleEnabled || liveSlotsState?.eta?.asapIsFull ? (
              <div className="space-y-2.5 text-xs">
                <p className="text-muted-foreground">
                  {!isBranchOpenNow
                    ? `${branch?.name || 'This kitchen'} is currently closed (opens at ${formatTime12Hour(branch?.openingTime)} IST). Choose your scheduled preparation slot:`
                    : liveSlotsState?.eta?.asapIsFull
                    ? `${branch?.name || 'This kitchen'} ASAP queue is currently at full capacity (${liveSlotsState.eta.activeOrderCount}/${liveSlotsState.eta.maxConcurrentOrders} active orders). Choose an upcoming ${liveSlotsState.eta.slotLengthMinutes}-min slot:`
                    : 'Choose when you would like our kitchen to start preparing your order:'}
                </p>

                {liveSlotsState && liveSlotsState.slots.length > 0 ? (
                  (() => {
                    const hasToday = liveSlotsState.slots.some((s) => s.dayLabel === 'Today');
                    const hasTomorrow = liveSlotsState.slots.some((s) => s.dayLabel === 'Tomorrow');
                    const activeDay =
                      selectedSlotDay === 'Today' && hasToday
                        ? 'Today'
                        : hasTomorrow
                        ? 'Tomorrow'
                        : 'Today';
                    const daySlots = liveSlotsState.slots.filter((s) => s.dayLabel === activeDay);

                    return (
                      <div className="space-y-2">
                        {hasToday && hasTomorrow && (
                          <div className="inline-flex rounded-lg bg-muted p-0.5 border border-border/60">
                            {(['Today', 'Tomorrow'] as const).map((day) => (
                              <button
                                key={day}
                                type="button"
                                onClick={() => setSelectedSlotDay(day)}
                                className={`px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                                  activeDay === day
                                    ? 'bg-background text-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground'
                                }`}
                              >
                                {day}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
                          {daySlots.map((slot) => (
                            <button
                              key={slot.iso}
                              type="button"
                              disabled={slot.isFull}
                              onClick={() => setScheduledSlot(slot.iso)}
                              className={`px-2.5 py-2 rounded-xl border text-left transition-all ${
                                slot.isFull
                                  ? 'bg-muted/30 border-border/40 text-muted-foreground/60 cursor-not-allowed line-through'
                                  : scheduledSlot === slot.iso
                                  ? 'bg-primary text-primary-foreground border-primary shadow-xs cursor-pointer'
                                  : 'bg-muted/40 border-border text-foreground hover:bg-muted cursor-pointer'
                              }`}
                            >
                              <div className="font-bold text-xs">{slot.timeLabel}</div>
                              <div
                                className={`text-[10px] ${
                                  scheduledSlot === slot.iso
                                    ? 'text-primary-foreground/80'
                                    : 'text-muted-foreground'
                                }`}
                              >
                                {slot.isFull
                                  ? 'Slot full'
                                  : slot.remaining <= 4
                                  ? `${slot.remaining} left`
                                  : `${slot.dayLabel}`}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {(isBranchOpenNow
                      ? scheduleSlotOptions
                      : scheduleSlotOptions.slice(0, 1)
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setScheduledSlot(opt.value)}
                        className={`px-3 py-1.5 rounded-xl border font-semibold transition-all cursor-pointer ${
                          scheduledSlot === opt.value
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted/40 border-border text-foreground hover:bg-muted'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
                <span>
                  Prepared immediately upon confirmation (~
                  {liveSlotsState?.eta
                    ? orderType === 'DELIVERY'
                      ? liveSlotsState.eta.liveDeliveryEtaMinutes
                      : liveSlotsState.eta.livePickupEtaMinutes
                    : orderType === 'DELIVERY'
                    ? branch?.estimatedDeliveryMinutes ?? 30
                    : branch?.estimatedPickupMinutes ?? 15}{' '}
                  mins live ETA).
                </span>
                {liveSlotsState?.eta && (
                  <span className="text-[11px] font-mono text-muted-foreground/90">
                    Queue: {liveSlotsState.eta.activeOrderCount}/{liveSlotsState.eta.maxConcurrentOrders}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Payment Method Selector */}
          <div className="bg-card rounded-2xl border border-border/70 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-foreground flex items-center gap-2">
                <CreditCard className="size-4 text-primary" />
                <span>Choose Payment Method</span>
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 border border-blue-500/20">
                Secured by Razorpay
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* UPI QR Code */}
              <div
                onClick={() => setPaymentMethod('UPI_QR')}
                className={`p-3.5 rounded-xl border text-xs cursor-pointer flex flex-col justify-between space-y-2 transition-all ${
                  paymentMethod === 'UPI_QR'
                    ? 'bg-primary/10 border-primary shadow-xs ring-2 ring-primary/25'
                    : 'hover:bg-muted/40 border-border/70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="size-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center">
                    <QrCode className="size-4" />
                  </div>
                  <span className="text-[9px] font-black uppercase px-2 py-0.5 bg-linear-to-r from-[#E15227] to-[#EE7832] text-white rounded-full shadow-xs">
                    Popular • Scan &amp; Pay
                  </span>
                </div>
                <div>
                  <span className="font-bold text-foreground block">UPI QR Code</span>
                  <span className="text-[11px] text-muted-foreground">
                    Scan via GPay, PhonePe, Paytm, CRED
                  </span>
                </div>
              </div>

              {/* UPI Direct App */}
              <div
                onClick={() => setPaymentMethod('UPI')}
                className={`p-3.5 rounded-xl border text-xs cursor-pointer flex flex-col justify-between space-y-2 transition-all ${
                  paymentMethod === 'UPI'
                    ? 'bg-primary/5 border-primary shadow-xs ring-1 ring-primary/20'
                    : 'hover:bg-muted/40 border-border/70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="size-8 rounded-lg bg-indigo-500/10 text-indigo-600 flex items-center justify-center">
                    <Smartphone className="size-4" />
                  </div>
                  <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 bg-blue-600 text-white rounded">
                    RZP
                  </span>
                </div>
                <div>
                  <span className="font-bold text-foreground block">UPI Direct</span>
                  <span className="text-[11px] text-muted-foreground">Pay directly via UPI apps</span>
                </div>
              </div>

              {/* Online Card */}
              <div
                onClick={() => setPaymentMethod('ONLINE')}
                className={`p-3.5 rounded-xl border text-xs cursor-pointer flex flex-col justify-between space-y-2 transition-all ${
                  paymentMethod === 'ONLINE'
                    ? 'bg-primary/5 border-primary shadow-xs ring-1 ring-primary/20'
                    : 'hover:bg-muted/40 border-border/70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="size-8 rounded-lg bg-blue-500/10 text-blue-600 flex items-center justify-center">
                    <CreditCard className="size-4" />
                  </div>
                  <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 bg-blue-600 text-white rounded">
                    RZP
                  </span>
                </div>
                <div>
                  <span className="font-bold text-foreground block">Cards &amp; NetBanking</span>
                  <span className="text-[11px] text-muted-foreground">Visa, MasterCard, 50+ Banks</span>
                </div>
              </div>

              {/* Cash on Delivery / Pay at Counter */}
              {pricingConfig.allowPayAtCounter && (
                <div
                  onClick={() => setPaymentMethod('CASH')}
                  className={`p-3.5 rounded-xl border text-xs cursor-pointer flex flex-col justify-between space-y-2 transition-all ${
                    paymentMethod === 'CASH'
                      ? 'bg-primary/5 border-primary shadow-xs ring-1 ring-primary/20'
                      : 'hover:bg-muted/40 border-border/70'
                  }`}
                >
                  <div className="size-8 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                    <Banknote className="size-4" />
                  </div>
                  <div>
                    <span className="font-bold text-foreground block">
                      {orderType === 'TAKEAWAY' ? 'Pay at Counter' : 'Cash on Delivery'}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {orderType === 'TAKEAWAY'
                        ? 'Pay by Cash or UPI at the pickup counter'
                        : 'Pay in cash when delivered'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Order Summary & Place Order CTA */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-card rounded-2xl border border-border/70 p-5 space-y-4 shadow-sm">
            <h3 className="font-black text-sm uppercase tracking-wider text-muted-foreground">
              Order Review ({itemCount} {itemCount === 1 ? 'item' : 'items'})
            </h3>

            {/* Quick list of items */}
            <div className="divide-y divide-border/40 max-h-56 overflow-y-auto pr-1">
              {items.map((i) => (
                <div key={i.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-2 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-primary">{i.quantity}x</span>
                      <span className="font-semibold text-foreground">{i.name}</span>
                    </div>
                    {(i.variantName || (i.addOns && i.addOns.length > 0)) && (
                      <div className="text-[10px] text-muted-foreground pl-5 mt-0.5">
                        {[i.variantName, ...(i.addOns?.map((a) => `+ ${a.name}`) ?? [])]
                          .filter(Boolean)
                          .join(' • ')}
                      </div>
                    )}
                  </div>
                  <span className="font-bold">{formatCurrency(i.price * i.quantity)}</span>
                </div>
              ))}
            </div>

            {/* Financials */}
            <div className="pt-3 border-t border-border/60 space-y-2 text-xs">
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span className="font-semibold text-foreground">{formatCurrency(subtotal)}</span>
              </div>

              {discount > 0 && (
                <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>
                    Discount ({appliedCoupon?.code}
                    {appliedCoupon?.discountType === 'bill_fixed' ? ' · Full Bill' : ''})
                  </span>
                  <span>-{formatCurrency(discount)}</span>
                </div>
              )}

              <div className="flex items-center justify-between text-muted-foreground">
                <span>Packaging Charge</span>
                <span className="font-semibold text-foreground">
                  {packagingCharge === 0 ? 'FREE' : formatCurrency(packagingCharge)}
                </span>
              </div>

              {orderType === 'DELIVERY' && (
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Delivery Charge</span>
                  <span className="font-semibold text-foreground">
                    {deliveryFee === 0 ? (
                      <span className="text-emerald-600 font-bold">FREE</span>
                    ) : (
                      formatCurrency(deliveryFee)
                    )}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between text-muted-foreground">
                <span>GST ({gstPercent}%)</span>
                <span className="font-semibold text-foreground">{formatCurrency(tax)}</span>
              </div>

              {loyaltyState?.enabled && loyaltyState.pointsBalance > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useLoyaltyPoints && canApplyLoyaltyToOrder}
                        disabled={!canApplyLoyaltyToOrder}
                        onChange={(e) => setUseLoyaltyPoints(e.target.checked)}
                        className="size-3.5 rounded border-border accent-primary disabled:opacity-50"
                      />
                      <Sparkles className="size-3.5 text-amber-500" />
                      <span>
                        Redeem Loyalty Points ({loyaltyState.pointsBalance} pts)
                      </span>
                    </label>
                    {appliedLoyaltyDiscount > 0 && (
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        -{formatCurrency(appliedLoyaltyDiscount)}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground leading-relaxed">
                    {paymentMethod !== 'CASH'
                      ? 'Select Pay at Counter / Cash to redeem loyalty points on this order.'
                      : maxLoyaltyQuote?.error
                        ? maxLoyaltyQuote.error
                        : maxLoyaltyQuote
                          ? `Use ${maxLoyaltyQuote.redeemablePoints} pts to save ${formatCurrency(maxLoyaltyQuote.discountRupees)} (up to ${loyaltyState.maxRedeemPct}% of order).`
                          : null}
                  </p>
                </div>
              )}
            </div>

            {/* Grand Total */}
            <div className="pt-3 border-t border-border/60 flex items-center justify-between">
              <div>
                <span className="font-black text-base text-foreground block">Total Amount</span>
                <span className="text-[10px] text-muted-foreground">All taxes &amp; packaging included</span>
              </div>
              <span className="text-2xl font-black text-foreground">
                {formatCurrency(payableTotal)}
              </span>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting || (orderType === 'DELIVERY' && !meetsMinOrder)}
              className="w-full py-3.5 rounded-xl bg-linear-to-r from-[#E15227] via-[#EA632B] to-[#F17E34] hover:from-[#EB5C30] hover:to-[#F58642] text-white font-black text-sm shadow-xl shadow-[#E15227]/30 hover:shadow-2xl hover:shadow-[#E15227]/40 flex items-center justify-center gap-2 transition-all active:scale-98 disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>{submittingLabel}</span>
                </>
              ) : (
                <>
                  <span>
                    {paymentMethod === 'CASH'
                      ? `${orderType === 'TAKEAWAY' ? 'Place Pickup Order' : 'Place Cash Order'} • ${formatCurrency(total)}`
                      : paymentMethod === 'UPI_QR'
                      ? `Pay via UPI QR Code • ${formatCurrency(total)}`
                      : paymentMethod === 'UPI'
                      ? `Pay with UPI • ${formatCurrency(total)}`
                      : `Pay with Card / NetBanking • ${formatCurrency(total)}`}
                  </span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </button>

            <p className="text-center text-[10px] text-muted-foreground flex items-center justify-center gap-1">
              <ShieldCheck className="size-3 text-emerald-500" />
              <span>Safe & Secure 256-bit Razorpay encrypted checkout</span>
            </p>
          </div>
        </div>
      </form>


      {/* UPI QR Payment Modal */}
      {upiQrDetails && (
        <UpiQrPaymentModal
          isOpen={upiQrModalOpen}
          onOpenChange={setUpiQrModalOpen}
          details={upiQrDetails}
          onPaymentSuccess={(trackingUrl) => {
            setPendingUnpaidAttempt(null);
            clearCart();
            setUpiQrModalOpen(false);
            router.push(trackingUrl);
          }}
          onLaunchRazorpay={() => {
            if (lastInitResult) {
              openRazorpayCheckout(lastInitResult, true);
            }
          }}
        />
      )}

      {/* Duplicate / Unpaid Pending Order Confirmation Dialog */}
      {duplicateAlertOrder && (
        <Dialog open={duplicateAlertOpen} onOpenChange={setDuplicateAlertOpen}>
          <DialogContent className="sm:max-w-md bg-card border-border/80 shadow-2xl">
            <DialogHeader className="space-y-2">
              <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="size-5 shrink-0" />
                <DialogTitle className="text-base font-black text-foreground">
                  {duplicateAlertOrder.isUnpaidPending
                    ? 'Unpaid Pending Order Already Exists'
                    : 'You Ordered This Exact Order Again'}
                </DialogTitle>
              </div>
              <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
                {duplicateAlertOrder.isUnpaidPending ? (
                  <>
                    You started order{' '}
                    <span className="font-bold text-foreground">
                      #{duplicateAlertOrder.orderNumber}
                    </span>{' '}
                    ({duplicateAlertOrder.itemCount} item{duplicateAlertOrder.itemCount === 1 ? '' : 's'},{' '}
                    <span className="font-bold text-foreground">
                      {formatCurrency(duplicateAlertOrder.totalAmount)}
                    </span>
                    ){' '}
                    <span className="font-semibold text-foreground">
                      {formatMinutesAgoLabel(duplicateAlertOrder.minutesAgo)}
                    </span>
                    , and online payment is still{' '}
                    <span className="font-bold text-amber-600 dark:text-amber-400">PENDING</span>. To
                    prevent a duplicate order, you can replace that pending attempt or complete payment on
                    the existing order.
                  </>
                ) : (
                  <>
                    You already placed an identical order{' '}
                    <span className="font-bold text-foreground">
                      #{duplicateAlertOrder.orderNumber}
                    </span>{' '}
                    for{' '}
                    <span className="font-bold text-foreground">
                      {formatCurrency(duplicateAlertOrder.totalAmount)}
                    </span>{' '}
                    <span className="font-semibold text-foreground">
                      {formatMinutesAgoLabel(duplicateAlertOrder.minutesAgo)}
                    </span>{' '}
                    (Status:{' '}
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {duplicateAlertOrder.status}
                    </span>
                    ). Please confirm whether this was accidental or intentional.
                  </>
                )}
              </DialogDescription>
            </DialogHeader>

            <DialogFooter className="flex-col gap-2 sm:flex-col pt-2">
              {duplicateAlertOrder.isUnpaidPending ? (
                <>
                  <Button
                    type="button"
                    onClick={() => {
                      const replaceId = duplicateAlertOrder.orderId;
                      setDuplicateAlertOpen(false);
                      void executeCheckoutSubmission({ replacePendingOrderId: replaceId });
                    }}
                    className="w-full font-bold text-xs cursor-pointer"
                  >
                    Cancel Pending #{duplicateAlertOrder.orderNumber} &amp; Place New Order
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      const targetUrl =
                        pendingUnpaidAttempt?.orderId === duplicateAlertOrder.orderId &&
                        pendingUnpaidAttempt.trackingToken
                          ? `/track/${duplicateAlertOrder.orderNumber}?token=${pendingUnpaidAttempt.trackingToken}`
                          : duplicateAlertOrder.trackingUrl;
                      setDuplicateAlertOpen(false);
                      router.push(targetUrl);
                    }}
                    className="w-full font-semibold text-xs gap-1.5 cursor-pointer"
                  >
                    <span>Complete Payment on #{duplicateAlertOrder.orderNumber}</span>
                    <ExternalLink className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setDuplicateAlertOpen(false)}
                    className="w-full text-xs text-muted-foreground cursor-pointer"
                  >
                    Go Back
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    onClick={() => {
                      const targetUrl = duplicateAlertOrder.trackingUrl;
                      setDuplicateAlertOpen(false);
                      router.push(targetUrl);
                    }}
                    className="w-full font-bold text-xs gap-1.5 cursor-pointer"
                  >
                    <span>View Existing Order #{duplicateAlertOrder.orderNumber}</span>
                    <ExternalLink className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setDuplicateAlertOpen(false);
                      void executeCheckoutSubmission({ allowDuplicate: true });
                    }}
                    className="w-full font-semibold text-xs cursor-pointer"
                  >
                    Yes, Place a Second Identical Order
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setDuplicateAlertOpen(false)}
                    className="w-full text-xs text-muted-foreground cursor-pointer"
                  >
                    Cancel (Don&apos;t Order Again)
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Razorpay Mock Sandbox Modal (active when real keys are not in .env) */}
      {mockOrderDetails && (
        <RazorpayMockModal
          open={mockModalOpen}
          onOpenChange={setMockModalOpen}
          orderNumber={mockOrderDetails.orderNumber}
          amount={mockOrderDetails.amount}
          onSimulateSuccess={handleSimulateMockSuccess}
          onSimulateFailure={handleSimulateMockFailure}
        />
      )}
    </div>
  );
}
