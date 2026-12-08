'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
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
} from 'lucide-react';
import { useCart } from '@/context/cart-context';
import { formatCurrency } from '@/lib/utils/currency';
import {
  formatTime12Hour,
  getNextOpeningIsoIST,
  isBranchCurrentlyOpen,
  roundUpToNext15MinSlotIST,
} from '@/lib/customer/branch-utils';
import type { BranchLiveEtaInfo, CheckoutSlotItem } from '@/lib/customer/capacity-utils';
import { createCustomerOrderAction } from '@/lib/customer/order-actions';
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
  } | null;
  savedAddresses: SavedAddress[];
  defaultCustomerAddress?: string | null;
}

export function CheckoutClient({
  user,
  savedAddresses,
  defaultCustomerAddress,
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
  const [customerPhone, setCustomerPhone] = useState(user?.phone || '');
  
  // Address selection
  const initialAddress =
    savedAddresses[0]
      ? `${savedAddresses[0].street}, ${savedAddresses[0].city}`
      : defaultCustomerAddress || '';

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
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI_QR' | 'UPI' | 'ONLINE' | 'CARD'>('UPI_QR');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingLabel, setSubmittingLabel] = useState<string>('Placing Your Order...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // UPI QR Modal state
  const [upiQrModalOpen, setUpiQrModalOpen] = useState(false);
  const [upiQrDetails, setUpiQrDetails] = useState<UpiQrModalDetails | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [lastInitResult, setLastInitResult] = useState<any>(null);

  // Mock modal state for testing/demo environments without live keys
  const [mockModalOpen, setMockModalOpen] = useState(false);
  const [mockOrderDetails, setMockOrderDetails] = useState<{
    orderId: string;
    orderNumber: string;
    amount: number;
    razorpayOrderId: string;
    trackingToken?: string;
  } | null>(null);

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

    let finalAddress = customAddress;
    if (selectedAddressIndex >= 0 && savedAddresses[selectedAddressIndex]) {
      const addr = savedAddresses[selectedAddressIndex];
      finalAddress = `${addr.street}, ${addr.city} ${addr.pincode || ''}`.trim();
    }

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

    const checkoutItemsPayload = items.map((i) => ({
      menuItemId: i.menuItemId || i.id,
      quantity: i.quantity,
      variantName: i.variantName,
      addOnIds: i.addOns?.map((a) => a.id),
    }));
    const scheduledForIso = scheduleEnabled || !isBranchOpenNow ? scheduledSlot : undefined;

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
        });

        if (result.success && result.orderNumber) {
          clearCart();
          toast.success('Order placed successfully!');
          const targetUrl =
            result.trackingUrl ||
            (result.trackingToken
              ? `/track/${result.orderNumber}?token=${result.trackingToken}`
              : `/track/${result.orderNumber}`);
          router.push(targetUrl);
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
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2.5 bg-muted/40 border border-border/80 rounded-xl focus:outline-none focus:border-primary"
                />
              </div>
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
                <div className="flex flex-wrap gap-1.5 pb-1">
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
                  <span>Discount ({appliedCoupon?.code})</span>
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
            </div>

            {/* Grand Total */}
            <div className="pt-3 border-t border-border/60 flex items-center justify-between">
              <div>
                <span className="font-black text-base text-foreground block">Total Amount</span>
                <span className="text-[10px] text-muted-foreground">All taxes &amp; packaging included</span>
              </div>
              <span className="text-2xl font-black text-foreground">
                {formatCurrency(total)}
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
