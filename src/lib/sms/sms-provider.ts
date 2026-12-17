import { maskPhone } from '@/lib/security/pii-mask';

export interface SmsSendResult {
  sent: boolean;
  provider: 'msg91' | 'dev-console' | 'unconfigured';
  requestId?: string;
  error?: string;
}

export interface SendOtpSmsParams {
  phoneE164: string;
  otp: string;
  purpose: 'LOGIN' | 'PHONE_VERIFY';
}

export interface SendTransactionalSmsParams {
  phoneE164: string;
  message: string;
  flowTemplateId?: string;
  variables?: Record<string, string>;
}

export interface SmsProvider {
  sendOtp(params: SendOtpSmsParams): Promise<SmsSendResult>;
  sendTransactional?(params: SendTransactionalSmsParams): Promise<SmsSendResult>;
}

function getMsg91Config(envVars: NodeJS.ProcessEnv = process.env) {
  const authKey = envVars.MSG91_AUTH_KEY?.trim() || '';
  const templateId = envVars.MSG91_TEMPLATE_ID?.trim() || '';
  const senderId = envVars.MSG91_SENDER_ID?.trim() || '';
  return {
    authKey,
    templateId,
    senderId,
    configured: Boolean(authKey && templateId && senderId),
  };
}

function toMsg91MobileDigits(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

export function createMsg91SmsProvider(opts?: {
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}): SmsProvider {
  const fetchImpl = opts?.fetchFn ?? fetch;
  const envVars = opts?.env ?? process.env;

  return {
    async sendOtp({ phoneE164, otp }) {
      const cfg = getMsg91Config(envVars);
      const isProd = envVars.NODE_ENV === 'production';

      if (!cfg.configured) {
        if (!isProd) {
          console.info(
            `[SMS Dev Console] OTP for ${maskPhone(phoneE164)}: ${otp} (expires in 5 minutes)`
          );
          return {
            sent: true,
            provider: 'dev-console',
            requestId: 'dev-console',
          };
        }
        console.warn(
          `[SMS] MSG91 credentials missing in production; cannot send OTP to ${maskPhone(phoneE164)}.`
        );
        return {
          sent: false,
          provider: 'unconfigured',
          error: 'SMS provider not configured.',
        };
      }

      const mobile = toMsg91MobileDigits(phoneE164);

      try {
        const response = await fetchImpl('https://control.msg91.com/api/v5/flow/', {
          method: 'POST',
          headers: {
            authkey: cfg.authKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            template_id: cfg.templateId,
            sender: cfg.senderId,
            short_url: '0',
            recipients: [
              {
                mobiles: mobile,
                var1: otp,
                otp,
              },
            ],
          }),
          cache: 'no-store',
        });

        if (!response.ok) {
          console.error(
            `[SMS MSG91] HTTP ${response.status} sending OTP to ${maskPhone(phoneE164)}.`
          );
          return {
            sent: false,
            provider: 'msg91',
            error: `SMS gateway returned HTTP ${response.status}`,
          };
        }

        const data = (await response.json().catch(() => ({}))) as {
          type?: string;
          request_id?: string;
          message?: string;
        };

        if (data.type === 'error') {
          return {
            sent: false,
            provider: 'msg91',
            error: data.message || 'MSG91 rejected request',
          };
        }

        return {
          sent: true,
          provider: 'msg91',
          requestId: data.request_id,
        };
      } catch (err) {
        console.error(
          `[SMS MSG91] Failed sending OTP to ${maskPhone(phoneE164)}:`,
          err instanceof Error ? err.message : 'Unknown error'
        );
        return {
          sent: false,
          provider: 'msg91',
          error: err instanceof Error ? err.message : 'Network failure',
        };
      }
    },

    async sendTransactional({ phoneE164, message, flowTemplateId, variables }) {
      const cfg = getMsg91Config(envVars);
      const isProd = envVars.NODE_ENV === 'production';

      if (!cfg.authKey || !cfg.senderId || (!flowTemplateId && !cfg.templateId)) {
        if (!isProd) {
          console.info(
            `[SMS Dev Console] Transactional SMS to ${maskPhone(phoneE164)}: ${message}`
          );
          return { sent: true, provider: 'dev-console', requestId: 'dev-console' };
        }
        return {
          sent: false,
          provider: 'unconfigured',
          error: 'SMS transactional template not configured.',
        };
      }

      try {
        const response = await fetchImpl('https://control.msg91.com/api/v5/flow/', {
          method: 'POST',
          headers: {
            authkey: cfg.authKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            template_id: flowTemplateId || cfg.templateId,
            sender: cfg.senderId,
            short_url: '0',
            recipients: [
              {
                mobiles: toMsg91MobileDigits(phoneE164),
                ...(variables ?? {}),
              },
            ],
          }),
          cache: 'no-store',
        });

        if (!response.ok) {
          return {
            sent: false,
            provider: 'msg91',
            error: `HTTP ${response.status}`,
          };
        }

        const data = (await response.json().catch(() => ({}))) as {
          type?: string;
          request_id?: string;
          message?: string;
        };

        return {
          sent: data.type !== 'error',
          provider: 'msg91',
          requestId: data.request_id,
          error: data.type === 'error' ? data.message : undefined,
        };
      } catch (err) {
        return {
          sent: false,
          provider: 'msg91',
          error: err instanceof Error ? err.message : 'Network failure',
        };
      }
    },
  };
}

let defaultSmsProvider: SmsProvider | null = null;

export function getSmsProvider(): SmsProvider {
  if (!defaultSmsProvider) {
    defaultSmsProvider = createMsg91SmsProvider();
  }
  return defaultSmsProvider;
}
