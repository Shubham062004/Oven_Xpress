'use server';

import {
  requestCustomerOtpService,
  verifyCustomerOtpService,
  type RequestOtpResult,
  type VerifyOtpResult,
} from '@/lib/auth/otp-service';

export async function requestCustomerOtpAction(input: {
  phone: string;
  honeypot?: string;
}): Promise<RequestOtpResult> {
  if (typeof input.honeypot === 'string' && input.honeypot.trim().length > 0) {
    return {
      success: false,
      error: 'Invalid verification request.',
    };
  }

  return requestCustomerOtpService({
    phone: input.phone,
    purpose: 'LOGIN',
  });
}

export async function verifyCustomerOtpAction(input: {
  phone: string;
  otp: string;
  name?: string;
  callbackUrl?: string;
}): Promise<VerifyOtpResult> {
  return verifyCustomerOtpService({
    phone: input.phone,
    otp: input.otp,
    name: input.name,
    callbackUrl: input.callbackUrl,
    purpose: 'LOGIN',
  });
}
