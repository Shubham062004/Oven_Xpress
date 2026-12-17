import { maskPhone } from '@/lib/security/pii-mask';
import { getSmsProvider, type SmsProvider } from '@/lib/sms/sms-provider';

export type SupportedWhatsAppProvider = 'interakt' | 'aisensy';

export interface WhatsAppSendResult {
  sent: boolean;
  provider: SupportedWhatsAppProvider | 'dev-console' | 'unconfigured';
  messageId?: string;
  error?: string;
}

export interface SendWhatsAppTemplateParams {
  phoneE164: string;
  templateName: string;
  customerName?: string;
  bodyValues: string[];
  optOutNote: string;
}

export interface WhatsAppProvider {
  sendTemplateMessage(params: SendWhatsAppTemplateParams): Promise<WhatsAppSendResult>;
}

function getWhatsAppEnvConfig(envVars: NodeJS.ProcessEnv = process.env) {
  const providerRaw = (envVars.WHATSAPP_PROVIDER || 'interakt').trim().toLowerCase();
  const provider: SupportedWhatsAppProvider =
    providerRaw === 'aisensy' ? 'aisensy' : 'interakt';
  const apiKey = envVars.WHATSAPP_API_KEY?.trim() || '';
  return {
    provider,
    apiKey,
    configured: Boolean(apiKey),
  };
}

function stripCountryPrefixForInterakt(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) {
    return digits.slice(2);
  }
  return digits.slice(-10);
}

function toFullDigitsForAiSensy(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

export function createWhatsAppProvider(opts?: {
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  smsFallback?: SmsProvider;
}): WhatsAppProvider {
  const fetchImpl = opts?.fetchFn ?? fetch;
  const envVars = opts?.env ?? process.env;

  return {
    async sendTemplateMessage({
      phoneE164,
      templateName,
      customerName,
      bodyValues,
      optOutNote,
    }) {
      const cfg = getWhatsAppEnvConfig(envVars);
      const isProd = envVars.NODE_ENV === 'production';

      if (!cfg.configured) {
        if (!isProd) {
          console.info(
            `[WhatsApp Dev Console] To ${maskPhone(phoneE164)} | template=${templateName} | params=${JSON.stringify(
              bodyValues
            )} | ${optOutNote}`
          );
          return {
            sent: true,
            provider: 'dev-console',
            messageId: 'dev-whatsapp',
          };
        }
        return {
          sent: false,
          provider: 'unconfigured',
          error: 'WHATSAPP_API_KEY is not configured in production.',
        };
      }

      try {
        if (cfg.provider === 'aisensy') {
          const response = await fetchImpl('https://backend.aisensy.com/campaign/t1/api/v2', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
            },
            body: JSON.stringify({
              apiKey: cfg.apiKey,
              campaignName: templateName,
              destination: toFullDigitsForAiSensy(phoneE164),
              userName: customerName || 'Customer',
              templateParams: [...bodyValues, optOutNote],
            }),
            cache: 'no-store',
          });

          if (!response.ok) {
            return {
              sent: false,
              provider: 'aisensy',
              error: `AiSensy HTTP ${response.status}`,
            };
          }

          const data = (await response.json().catch(() => ({}))) as {
            success?: boolean | string;
            submitted_message_id?: string;
            errorMessage?: string;
          };

          if (data.success === false || data.errorMessage) {
            return {
              sent: false,
              provider: 'aisensy',
              error: data.errorMessage || 'AiSensy delivery rejected',
            };
          }

          return {
            sent: true,
            provider: 'aisensy',
            messageId: data.submitted_message_id,
          };
        }

        // Default: Interakt API
        const response = await fetchImpl('https://api.interakt.ai/v1/public/message/', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${cfg.apiKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            countryCode: '+91',
            phoneNumber: stripCountryPrefixForInterakt(phoneE164),
            callbackData: templateName,
            type: 'Template',
            template: {
              name: templateName,
              languageCode: 'en',
              bodyValues,
              footerValues: [optOutNote],
            },
          }),
          cache: 'no-store',
        });

        if (!response.ok) {
          return {
            sent: false,
            provider: 'interakt',
            error: `Interakt HTTP ${response.status}`,
          };
        }

        const data = (await response.json().catch(() => ({}))) as {
          result?: boolean;
          id?: string;
          message?: string;
        };

        if (data.result === false) {
          return {
            sent: false,
            provider: 'interakt',
            error: data.message || 'Interakt delivery failed',
          };
        }

        return {
          sent: true,
          provider: 'interakt',
          messageId: data.id,
        };
      } catch (err) {
        return {
          sent: false,
          provider: cfg.provider,
          error: err instanceof Error ? err.message : 'WhatsApp network failure',
        };
      }
    },
  };
}

let defaultWhatsAppProvider: WhatsAppProvider | null = null;

export function getWhatsAppProvider(): WhatsAppProvider {
  if (!defaultWhatsAppProvider) {
    defaultWhatsAppProvider = createWhatsAppProvider({
      smsFallback: getSmsProvider(),
    });
  }
  return defaultWhatsAppProvider;
}
