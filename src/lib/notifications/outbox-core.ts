export type OrderAlertEventType = 'ORDER_CONFIRMED' | 'ORDER_READY' | 'OUT_FOR_DELIVERY';

export const WHATSAPP_OPT_OUT_FOOTER = 'Reply STOP to opt out of order alerts.';
export const MAX_OUTBOX_ATTEMPTS = 5;

const RETRY_BACKOFF_SECONDS = [60, 180, 600, 1800, 3600];

export function computeNextRetryTimestamp(params: {
  attemptsAfterFailure: number;
  now: Date;
}): { status: 'FAILED' | 'DEAD'; nextAttemptAt: Date } {
  if (params.attemptsAfterFailure >= MAX_OUTBOX_ATTEMPTS) {
    return {
      status: 'DEAD',
      nextAttemptAt: params.now,
    };
  }

  const idx = Math.min(
    Math.max(0, params.attemptsAfterFailure - 1),
    RETRY_BACKOFF_SECONDS.length - 1
  );
  const delayMs = RETRY_BACKOFF_SECONDS[idx] * 1000;

  return {
    status: 'FAILED',
    nextAttemptAt: new Date(params.now.getTime() + delayMs),
  };
}

export function evaluateCustomerAlertConsent(params: {
  featureEnabled: boolean;
  userWhatsAppOptIn: boolean | null | undefined;
  phoneE164: string | null;
}): { allowed: boolean; reason?: 'FEATURE_DISABLED' | 'NO_OPT_IN' | 'NO_VALID_PHONE' } {
  if (!params.featureEnabled) {
    return { allowed: false, reason: 'FEATURE_DISABLED' };
  }
  if (params.userWhatsAppOptIn !== true) {
    return { allowed: false, reason: 'NO_OPT_IN' };
  }
  if (!params.phoneE164) {
    return { allowed: false, reason: 'NO_VALID_PHONE' };
  }
  return { allowed: true };
}

export function resolveOrderAlertTemplate(
  eventType: OrderAlertEventType,
  envVars: NodeJS.ProcessEnv = process.env
): { templateName: string | null; smsFallbackTemplateId: string | null } {
  const readyTemplate = envVars.WHATSAPP_TEMPLATE_ORDER_READY?.trim() || 'order_ready_alert';
  const confirmedTemplate = envVars.WHATSAPP_TEMPLATE_ORDER_CONFIRMED?.trim() || '';
  const deliveryTemplate = envVars.WHATSAPP_TEMPLATE_OUT_FOR_DELIVERY?.trim() || '';
  const smsFallbackTemplateId = envVars.MSG91_ORDER_ALERT_TEMPLATE_ID?.trim() || null;

  switch (eventType) {
    case 'ORDER_READY':
      return { templateName: readyTemplate, smsFallbackTemplateId };
    case 'ORDER_CONFIRMED':
      return {
        templateName: confirmedTemplate || (envVars.NODE_ENV !== 'production' ? 'order_confirmed_alert' : null),
        smsFallbackTemplateId,
      };
    case 'OUT_FOR_DELIVERY':
      return {
        templateName: deliveryTemplate || (envVars.NODE_ENV !== 'production' ? 'out_for_delivery_alert' : null),
        smsFallbackTemplateId,
      };
  }
}

export function buildOrderAlertMessagePayload(params: {
  eventType: OrderAlertEventType;
  orderNumber: string;
  customerName?: string | null;
  branchName?: string | null;
  orderType: string;
  pickupCode?: string | null;
  templateName: string;
}) {
  const guest = (params.customerName || 'Guest').trim();
  const branch = (params.branchName || 'Oven Xpress Food Square').trim();
  const pickupHint = params.pickupCode
    ? `Counter code: ${params.pickupCode}`
    : params.orderType === 'DELIVERY'
    ? 'Campus hostel delivery'
    : 'Xpress Pickup Counter';

  let smsSummary = '';
  let bodyValues: string[] = [];

  if (params.eventType === 'ORDER_CONFIRMED') {
    bodyValues = [guest, params.orderNumber, branch];
    smsSummary = `Hi ${guest}, your Oven Xpress order #${params.orderNumber} is confirmed at ${branch}. ${WHATSAPP_OPT_OUT_FOOTER}`;
  } else if (params.eventType === 'OUT_FOR_DELIVERY') {
    bodyValues = [guest, params.orderNumber, branch];
    smsSummary = `Hi ${guest}, your Oven Xpress order #${params.orderNumber} from ${branch} is packed and out for hostel delivery. ${WHATSAPP_OPT_OUT_FOOTER}`;
  } else {
    bodyValues = [guest, params.orderNumber, pickupHint, branch];
    smsSummary = `Hi ${guest}, order #${params.orderNumber} is READY for pickup at ${branch}! ${pickupHint}. ${WHATSAPP_OPT_OUT_FOOTER}`;
  }

  return {
    templateName: params.templateName,
    customerName: guest,
    bodyValues,
    optOutNote: WHATSAPP_OPT_OUT_FOOTER,
    smsSummary,
  };
}
