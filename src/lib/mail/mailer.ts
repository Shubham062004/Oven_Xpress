import { Resend } from 'resend';
import { maskEmail } from '@/lib/security/pii-mask';
import {
  buildEmailVerificationEmail,
  buildPasswordResetEmail,
  buildSecurityAlertEmail,
} from './templates';

export interface MailAttachment {
  filename: string;
  content: Buffer | string;
}

export interface MailPayload {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  attachments?: MailAttachment[];
}

export interface MailSendResult {
  ok: boolean;
  mode: 'resend' | 'dev-console' | 'skipped' | 'error';
  id?: string;
  error?: string;
}

export interface MailClientLike {
  emails: {
    send: (params: {
      from: string;
      to: string[];
      subject: string;
      html: string;
      text: string;
      replyTo?: string;
      attachments?: MailAttachment[];
    }) => Promise<{
      data?: { id?: string } | null;
      error?: { message?: string; name?: string } | null;
    }>;
  };
}

export interface SendMailOptions {
  client?: MailClientLike;
  apiKey?: string;
  fromAddress?: string;
  nodeEnv?: string;
  logger?: {
    info?: (...args: unknown[]) => void;
    warn?: (...args: unknown[]) => void;
    error?: (...args: unknown[]) => void;
  };
}

const DEFAULT_MAIL_FROM = 'Oven Xpress <noreply@ovenxpress.in>';

function normalizeRecipients(to: string | string[]): string[] {
  const arr = Array.isArray(to) ? to : [to];
  return arr
    .map((item) => item.trim())
    .filter((item) => item.includes('@'));
}

/**
 * Fail-safe transactional mailer powered by Resend.
 * Never throws or logs API keys; falls back to console preview strictly when NODE_ENV !== 'production'.
 */
export async function sendTransactionalMail(
  payload: MailPayload,
  options?: SendMailOptions
): Promise<MailSendResult> {
  const recipients = normalizeRecipients(payload.to);
  if (recipients.length === 0) {
    return { ok: false, mode: 'error', error: 'No valid recipient email provided' };
  }

  const envMode = options?.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isProd = envMode === 'production';
  const apiKey = (options?.apiKey ?? process.env.RESEND_API_KEY ?? '').trim();
  const fromAddress = (
    options?.fromAddress ??
    process.env.MAIL_FROM ??
    DEFAULT_MAIL_FROM
  ).trim();
  const logInfo = options?.logger?.info ?? console.info;
  const logWarn = options?.logger?.warn ?? console.warn;
  const logError = options?.logger?.error ?? console.error;

  const maskedRecipients = recipients.map((r) => maskEmail(r));

  if (!apiKey && !options?.client) {
    if (!isProd) {
      logInfo('[MAIL-DEV] Email dispatch simulated in development:', {
        from: fromAddress,
        to: maskedRecipients,
        subject: payload.subject,
        bodyPreview: payload.text,
      });
      return { ok: true, mode: 'dev-console' };
    }

    logWarn('[MAIL-SKIPPED] RESEND_API_KEY is not configured in production.', {
      to: maskedRecipients,
      subject: payload.subject,
    });
    return {
      ok: false,
      mode: 'skipped',
      error: 'Email service is not configured',
    };
  }

  try {
    const client: MailClientLike =
      options?.client ?? (new Resend(apiKey) as unknown as MailClientLike);

    const response = await client.emails.send({
      from: fromAddress,
      to: recipients,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      ...(payload.replyTo ? { replyTo: payload.replyTo } : {}),
      ...(payload.attachments && payload.attachments.length > 0
        ? { attachments: payload.attachments }
        : {}),
    });

    if (response?.error) {
      const errMsg = response.error.message || 'Resend rejected email payload';
      logError('[MAIL-ERROR] Failed to send email via Resend:', {
        to: maskedRecipients,
        subject: payload.subject,
        error: errMsg,
      });
      return { ok: false, mode: 'error', error: errMsg };
    }

    return {
      ok: true,
      mode: 'resend',
      id: response?.data?.id,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected mail transport error';
    logError('[MAIL-ERROR] Exception during Resend email dispatch:', {
      to: maskedRecipients,
      subject: payload.subject,
      error: message,
    });
    return { ok: false, mode: 'error', error: message };
  }
}

export async function sendPasswordResetEmail(
  params: {
    to: string;
    recipientName?: string | null;
    resetUrl: string;
    expiresMinutes?: number;
  },
  options?: SendMailOptions
): Promise<MailSendResult> {
  const rendered = buildPasswordResetEmail(params);
  return sendTransactionalMail(
    {
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    },
    options
  );
}

export async function sendEmailVerificationEmail(
  params: {
    to: string;
    recipientName?: string | null;
    verifyUrl: string;
    expiresHours?: number;
  },
  options?: SendMailOptions
): Promise<MailSendResult> {
  const rendered = buildEmailVerificationEmail(params);
  return sendTransactionalMail(
    {
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    },
    options
  );
}

export async function sendSecurityAlertEmail(
  params: {
    to: string | string[];
    recipientName?: string | null;
    subject: string;
    headline: string;
    summary: string;
    targetName: string;
    targetEmail: string;
    targetRole: string;
    attemptCount: number;
    actionTaken: string;
    systemDetails: {
      ipAddress: string;
      geoLocation: string;
      deviceLabel: string;
      portal: string;
      capturedAtIst: string;
      userAgent: string;
      screenResolution?: string | null;
      clientTimezone?: string | null;
      clientLanguage?: string | null;
    };
    actionUrl?: string;
  },
  options?: SendMailOptions
): Promise<MailSendResult> {
  const rendered = buildSecurityAlertEmail(params);
  return sendTransactionalMail(
    {
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    },
    options
  );
}
