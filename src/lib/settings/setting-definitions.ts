import {
  validateOptionalEmail,
  validateOptionalFssai,
  validateOptionalGstin,
  validateOptionalInstagramHandle,
  validateOptionalPhone,
  validateOptionalSacCode,
  validateOptionalString,
} from './legal-validators';

export type SettingCategory =
  | 'BUSINESS'
  | 'BRANCH'
  | 'ORDERS'
  | 'INVENTORY'
  | 'NOTIFICATIONS'
  | 'PAYMENTS'
  | 'EXPENSES'
  | 'ATTENDANCE'
  | 'FEATURES';

export type SettingDataType = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'JSON' | 'TIME';
export type SettingScopeType = 'GLOBAL' | 'BRANCH';

export interface SettingOption {
  label: string;
  value: string;
}

export interface SettingDefinition<T = unknown> {
  key: string;
  name: string;
  description: string;
  category: SettingCategory;
  dataType: SettingDataType;
  allowedScopes: SettingScopeType[];
  defaultValue: T;
  options?: SettingOption[];
  min?: number;
  max?: number;
  validate: (val: unknown) => { success: boolean; data?: T; error?: string };
  formatDisplay?: (val: T) => string;
}

const orderPrefixRegex = /^[A-Z0-9_-]{2,8}$/;

function createStringValidator(opts: { min?: number; max?: number; regex?: RegExp; errorMsg?: string }) {
  return (val: unknown) => {
    if (typeof val !== 'string') {
      return { success: false, error: 'Value must be a string' };
    }
    const trimmed = val.trim();
    if (opts.min !== undefined && trimmed.length < opts.min) {
      return { success: false, error: opts.errorMsg || `Must be at least ${opts.min} character(s)` };
    }
    if (opts.max !== undefined && trimmed.length > opts.max) {
      return { success: false, error: opts.errorMsg || `Must be at most ${opts.max} characters` };
    }
    if (opts.regex && !opts.regex.test(trimmed)) {
      return { success: false, error: opts.errorMsg || 'Invalid format' };
    }
    return { success: true, data: trimmed };
  };
}

function createEnumValidator(allowed: string[]) {
  return (val: unknown) => {
    if (typeof val !== 'string' || !allowed.includes(val)) {
      return { success: false, error: `Must be one of: ${allowed.join(', ')}` };
    }
    return { success: true, data: val };
  };
}

function createNumberValidator(opts: { min?: number; max?: number }) {
  return (val: unknown) => {
    const num = typeof val === 'number' ? val : Number(val);
    if (isNaN(num) || !isFinite(num)) {
      return { success: false, error: 'Value must be a valid number' };
    }
    if (opts.min !== undefined && num < opts.min) {
      return { success: false, error: `Must be at least ${opts.min}` };
    }
    if (opts.max !== undefined && num > opts.max) {
      return { success: false, error: `Must be at most ${opts.max}` };
    }
    return { success: true, data: num };
  };
}

function createBooleanValidator() {
  return (val: unknown) => {
    if (typeof val === 'boolean') {
      return { success: true, data: val };
    }
    if (val === 'true' || val === '1' || val === 1) {
      return { success: true, data: true };
    }
    if (val === 'false' || val === '0' || val === 0) {
      return { success: true, data: false };
    }
    return { success: false, error: 'Value must be a boolean (true or false)' };
  };
}

export const SETTING_DEFINITIONS: Record<string, SettingDefinition> = {
  // ==========================================
  // 1. BUSINESS (GLOBAL ONLY)
  // ==========================================
  BUSINESS_NAME: {
    key: 'BUSINESS_NAME',
    name: 'Business Name',
    description: 'The public facing trading name of the restaurant brand.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: 'Oven Xpress',
    validate: createStringValidator({ min: 1, max: 100 }),
  },
  BUSINESS_LEGAL_NAME: {
    key: 'BUSINESS_LEGAL_NAME',
    name: 'Legal Entity Name',
    description: 'Registered legal entity name displayed on GST tax invoices, footer, and legal notices. Leave blank to hide.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalString({ max: 150 }),
  },
  BUSINESS_FSSAI: {
    key: 'BUSINESS_FSSAI',
    name: 'FSSAI License Number',
    description: '14-digit FSSAI food business registration number shown in the footer, food safety page, and invoices.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalFssai,
  },
  BUSINESS_GSTIN: {
    key: 'BUSINESS_GSTIN',
    name: 'GSTIN (Tax Identification Number)',
    description: '15-character Goods & Services Tax Identification Number for seller tax invoices. Leave blank if unregistered.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalGstin,
  },
  BUSINESS_SAC_CODE: {
    key: 'BUSINESS_SAC_CODE',
    name: 'Default Restaurant SAC Code',
    description: 'Default 4-8 digit SAC/HSN service accounting code printed on restaurant GST invoices.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '996331',
    validate: validateOptionalSacCode,
  },
  BUSINESS_PHONE: {
    key: 'BUSINESS_PHONE',
    name: 'Support & Order Phone',
    description: 'Primary customer support telephone number (e.g. +91 80054 97014).',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '+91 80054 97014',
    validate: validateOptionalPhone,
  },
  BUSINESS_EMAIL: {
    key: 'BUSINESS_EMAIL',
    name: 'Support Email',
    description: 'Customer grievance, privacy, and support email address. Leave blank to hide.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalEmail,
  },
  BUSINESS_WEBSITE: {
    key: 'BUSINESS_WEBSITE',
    name: 'Website URL',
    description: 'Public website URL used on invoices and legal documents.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalString({ max: 200 }),
  },
  BUSINESS_WHATSAPP_NUMBER: {
    key: 'BUSINESS_WHATSAPP_NUMBER',
    name: 'WhatsApp Support Number',
    description: 'Customer WhatsApp ordering & support phone number (with country code). Leave blank to hide.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalPhone,
  },
  BUSINESS_INSTAGRAM_HANDLE: {
    key: 'BUSINESS_INSTAGRAM_HANDLE',
    name: 'Instagram Handle',
    description: 'Official Instagram username (without URL, e.g. ovenxpress.lpu). Leave blank to hide.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalInstagramHandle,
  },
  BUSINESS_ADDRESS: {
    key: 'BUSINESS_ADDRESS',
    name: 'Registered / Kitchen Address',
    description: 'Street and campus address used on legal pages, contact page, and invoices.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: 'Food Square, Block 14 Food Court, LPU',
    validate: validateOptionalString({ max: 250 }),
  },
  BUSINESS_CITY: {
    key: 'BUSINESS_CITY',
    name: 'City',
    description: 'City of primary kitchen / registered office.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: 'Phagwara',
    validate: createStringValidator({ min: 1, max: 50 }),
  },
  BUSINESS_STATE: {
    key: 'BUSINESS_STATE',
    name: 'State / Province',
    description: 'State of primary kitchen / registered office (used for GST intra-state CGST/SGST rules).',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: 'Punjab',
    validate: createStringValidator({ min: 1, max: 50 }),
  },
  BUSINESS_POSTAL_CODE: {
    key: 'BUSINESS_POSTAL_CODE',
    name: 'Postal Code / PIN',
    description: 'PIN code of primary kitchen / registered office.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '144411',
    validate: createStringValidator({ min: 1, max: 20 }),
  },
  BUSINESS_JURISDICTION_CITY: {
    key: 'BUSINESS_JURISDICTION_CITY',
    name: 'Legal Jurisdiction',
    description: 'Jurisdiction displayed in Terms of Service governing law clauses.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: 'Phagwara, Punjab, India',
    validate: validateOptionalString({ max: 120 }),
  },
  BUSINESS_EFFECTIVE_DATE: {
    key: 'BUSINESS_EFFECTIVE_DATE',
    name: 'Legal Policy Effective Date',
    description: 'Effective/last-updated date displayed on Privacy Policy, Terms, and Refund Policy pages.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalString({ max: 60 }),
  },
  BUSINESS_CURRENCY: {
    key: 'BUSINESS_CURRENCY',
    name: 'System Currency',
    description: 'Primary operating currency code used across pricing and accounting.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: 'INR',
    options: [
      { label: 'Indian Rupee (INR ₹)', value: 'INR' },
      { label: 'US Dollar (USD $)', value: 'USD' },
      { label: 'Euro (EUR €)', value: 'EUR' },
      { label: 'British Pound (GBP £)', value: 'GBP' },
      { label: 'UAE Dirham (AED)', value: 'AED' },
    ],
    validate: createEnumValidator(['INR', 'USD', 'EUR', 'GBP', 'AED']),
  },
  BUSINESS_LOCALE: {
    key: 'BUSINESS_LOCALE',
    name: 'Default Locale',
    description: 'Locale used for formatting dates, times, and numbers.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: 'en-IN',
    options: [
      { label: 'English (India) - en-IN', value: 'en-IN' },
      { label: 'English (United States) - en-US', value: 'en-US' },
      { label: 'English (United Kingdom) - en-GB', value: 'en-GB' },
    ],
    validate: createEnumValidator(['en-IN', 'en-US', 'en-GB']),
  },
  BUSINESS_TIMEZONE: {
    key: 'BUSINESS_TIMEZONE',
    name: 'Default Timezone',
    description: 'Operating timezone for reporting dates and operational shifts.',
    category: 'BUSINESS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: 'Asia/Kolkata',
    options: [
      { label: 'Asia/Kolkata (IST +05:30)', value: 'Asia/Kolkata' },
      { label: 'Asia/Dubai (GST +04:00)', value: 'Asia/Dubai' },
      { label: 'Europe/London (GMT/BST)', value: 'Europe/London' },
      { label: 'America/New_York (EST/EDT)', value: 'America/New_York' },
      { label: 'UTC', value: 'UTC' },
    ],
    validate: createEnumValidator(['Asia/Kolkata', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'UTC']),
  },

  // ==========================================
  // 2. BRANCH
  // ==========================================
  BRANCH_DEFAULT_PREPARATION_TIME: {
    key: 'BRANCH_DEFAULT_PREPARATION_TIME',
    name: 'Default Prep Time (Minutes)',
    description: 'Default kitchen order turnaround time estimate shown to staff.',
    category: 'BRANCH',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 20,
    min: 5,
    max: 180,
    validate: createNumberValidator({ min: 5, max: 180 }),
  },
  BRANCH_AUTO_ACCEPT_ORDERS: {
    key: 'BRANCH_AUTO_ACCEPT_ORDERS',
    name: 'Auto-Accept Orders',
    description: 'Automatically confirm incoming orders into kitchen queue upon placement.',
    category: 'BRANCH',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  BRANCH_TABLE_RESERVATION_ALLOWED: {
    key: 'BRANCH_TABLE_RESERVATION_ALLOWED',
    name: 'Allow Dine-in Table Reservations',
    description: 'Permits advance table reservations at this branch.',
    category: 'BRANCH',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },

  // ==========================================
  // 3. ORDERS
  // ==========================================
  ORDER_NUMBER_PREFIX: {
    key: 'ORDER_NUMBER_PREFIX',
    name: 'Order Number Prefix',
    description: 'Prefix used when generating unique sequential order codes (2-8 uppercase letters/numbers).',
    category: 'ORDERS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 'ORD',
    validate: createStringValidator({
      min: 2,
      max: 8,
      regex: orderPrefixRegex,
      errorMsg: 'Prefix must be 2 to 8 uppercase letters, numbers, hyphens or underscores',
    }),
  },
  ORDER_DEFAULT_TYPE: {
    key: 'ORDER_DEFAULT_TYPE',
    name: 'Default Order Type',
    description: 'Selected order type by default when starting a new order in POS.',
    category: 'ORDERS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 'DINE_IN',
    options: [
      { label: 'Dine-In', value: 'DINE_IN' },
      { label: 'Takeaway', value: 'TAKEAWAY' },
      { label: 'Delivery', value: 'DELIVERY' },
    ],
    validate: createEnumValidator(['DINE_IN', 'TAKEAWAY', 'DELIVERY']),
  },
  ORDER_ENABLE_DINE_IN: {
    key: 'ORDER_ENABLE_DINE_IN',
    name: 'Enable Dine-In Service',
    description: 'Allow dine-in orders to be created at this branch.',
    category: 'ORDERS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ORDER_ENABLE_TAKEAWAY: {
    key: 'ORDER_ENABLE_TAKEAWAY',
    name: 'Enable Takeaway Service',
    description: 'Allow takeaway counter pickup orders to be placed.',
    category: 'ORDERS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ORDER_ENABLE_DELIVERY: {
    key: 'ORDER_ENABLE_DELIVERY',
    name: 'Enable Delivery Service',
    description: 'Allow delivery orders with customer address details to be placed.',
    category: 'ORDERS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ORDER_CANCELLATION_WINDOW_MINUTES: {
    key: 'ORDER_CANCELLATION_WINDOW_MINUTES',
    name: 'Order Cancellation Grace Window (Minutes)',
    description: 'Number of minutes after placement where an unpaid order can be freely cancelled.',
    category: 'ORDERS',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 5,
    min: 0,
    max: 60,
    validate: createNumberValidator({ min: 0, max: 60 }),
  },
  ORDER_TAX_PERCENT: {
    key: 'ORDER_TAX_PERCENT',
    name: 'GST / Food Tax Rate (%)',
    description: 'Percentage GST applied to customer order subtotals after discounts (default 5%).',
    category: 'ORDERS',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 5,
    min: 0,
    max: 28,
    validate: createNumberValidator({ min: 0, max: 28 }),
  },
  ORDER_PACKAGING_CHARGE: {
    key: 'ORDER_PACKAGING_CHARGE',
    name: 'Packaging Charge (INR)',
    description: 'Flat eco-safe packaging fee added per customer order in whole rupees.',
    category: 'ORDERS',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 15,
    min: 0,
    max: 200,
    validate: createNumberValidator({ min: 0, max: 200 }),
  },
  ORDER_DELIVERY_FEE: {
    key: 'ORDER_DELIVERY_FEE',
    name: 'Default Delivery Fee (INR)',
    description: 'Fallback delivery fee in whole rupees when branch override is not set.',
    category: 'ORDERS',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 30,
    min: 0,
    max: 500,
    validate: createNumberValidator({ min: 0, max: 500 }),
  },
  ORDER_FREE_DELIVERY_THRESHOLD: {
    key: 'ORDER_FREE_DELIVERY_THRESHOLD',
    name: 'Free Delivery Order Threshold (INR)',
    description: 'Order subtotal threshold above which delivery is free (0 disables free delivery threshold).',
    category: 'ORDERS',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 499,
    min: 0,
    max: 5000,
    validate: createNumberValidator({ min: 0, max: 5000 }),
  },
  ORDER_MIN_VALUE: {
    key: 'ORDER_MIN_VALUE',
    name: 'Minimum Delivery Order Value (INR)',
    description: 'Minimum order subtotal required for delivery orders.',
    category: 'ORDERS',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 99,
    min: 0,
    max: 5000,
    validate: createNumberValidator({ min: 0, max: 5000 }),
  },
  ORDER_ALLOW_PAY_AT_COUNTER: {
    key: 'ORDER_ALLOW_PAY_AT_COUNTER',
    name: 'Allow Pay at Counter / Cash',
    description: 'Permits customers to pay via Cash / Pay at Counter at checkout.',
    category: 'ORDERS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },

  // ==========================================
  // 4. INVENTORY
  // ==========================================
  INVENTORY_ALLOW_NEGATIVE_STOCK: {
    key: 'INVENTORY_ALLOW_NEGATIVE_STOCK',
    name: 'Allow Negative Inventory',
    description: 'Whether inventory consumption can drive stock count below zero (strictly discouraged).',
    category: 'INVENTORY',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  INVENTORY_AUTO_DISABLE_MENU_ON_STOCKOUT: {
    key: 'INVENTORY_AUTO_DISABLE_MENU_ON_STOCKOUT',
    name: 'Auto-86 Menu Items on Stockout',
    description:
      'Automatically disable branch menu items (set Sold Out) when tracked ingredient stock falls below 1 portion BOM requirement.',
    category: 'INVENTORY',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  INVENTORY_AUTO_RECONCILE_ON_COUNT: {
    key: 'INVENTORY_AUTO_RECONCILE_ON_COUNT',
    name: 'Auto-Reconcile Stock on Count',
    description: 'Automatically create stock adjustment transactions when physical count differs from system count.',
    category: 'INVENTORY',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  INVENTORY_DEFAULT_UNIT: {
    key: 'INVENTORY_DEFAULT_UNIT',
    name: 'Default Stock Measurement Unit',
    description: 'Pre-selected measurement unit when creating new raw ingredients or supplies.',
    category: 'INVENTORY',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 'KG',
    options: [
      { label: 'Kilograms (KG)', value: 'KG' },
      { label: 'Grams (G)', value: 'G' },
      { label: 'Liters (L)', value: 'L' },
      { label: 'Milliliters (ML)', value: 'ML' },
      { label: 'Piece (PIECE)', value: 'PIECE' },
      { label: 'Pack (PACK)', value: 'PACK' },
    ],
    validate: createEnumValidator(['KG', 'G', 'L', 'ML', 'PIECE', 'PACK']),
  },
  INVENTORY_WASTAGE_REASON_MANDATORY: {
    key: 'INVENTORY_WASTAGE_REASON_MANDATORY',
    name: 'Mandatory Wastage Reason',
    description: 'Require kitchen staff to provide a detailed reason whenever discarding damaged or expired stock.',
    category: 'INVENTORY',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },

  // ==========================================
  // 5. NOTIFICATIONS
  // ==========================================
  ALERT_LOW_STOCK_ENABLED: {
    key: 'ALERT_LOW_STOCK_ENABLED',
    name: 'Low Stock Alerts',
    description: 'Trigger notification when inventory quantity falls below the minimum reorder level.',
    category: 'NOTIFICATIONS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ALERT_OUT_OF_STOCK_ENABLED: {
    key: 'ALERT_OUT_OF_STOCK_ENABLED',
    name: 'Out of Stock Alerts',
    description: 'Trigger critical notification when inventory quantity reaches zero.',
    category: 'NOTIFICATIONS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ALERT_STOCK_VARIANCE_ENABLED: {
    key: 'ALERT_STOCK_VARIANCE_ENABLED',
    name: 'Stock Variance Alerts',
    description: 'Trigger notification when physical stock count deviates from system records.',
    category: 'NOTIFICATIONS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ALERT_HIGH_WASTAGE_ENABLED: {
    key: 'ALERT_HIGH_WASTAGE_ENABLED',
    name: 'High Wastage Alerts',
    description: 'Trigger alert when recorded wastage value exceeds the configured threshold.',
    category: 'NOTIFICATIONS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ALERT_HIGH_WASTAGE_THRESHOLD_AMOUNT: {
    key: 'ALERT_HIGH_WASTAGE_THRESHOLD_AMOUNT',
    name: 'High Wastage Alert Threshold',
    description: 'Monetary value above which recorded wastage triggers a high-priority management alert.',
    category: 'NOTIFICATIONS',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 5000,
    min: 0,
    max: 1000000,
    validate: createNumberValidator({ min: 0, max: 1000000 }),
  },
  ALERT_PENDING_EXPENSE_ENABLED: {
    key: 'ALERT_PENDING_EXPENSE_ENABLED',
    name: 'Pending Expense Approval Alerts',
    description: 'Notify managers when an operational expense is submitted and awaits review.',
    category: 'NOTIFICATIONS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ALERT_PENDING_BONUS_ENABLED: {
    key: 'ALERT_PENDING_BONUS_ENABLED',
    name: 'Pending Bonus Approval Alerts',
    description: 'Notify owners when employee bonuses are recommended for authorization.',
    category: 'NOTIFICATIONS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ALERT_FAILED_PAYMENT_ENABLED: {
    key: 'ALERT_FAILED_PAYMENT_ENABLED',
    name: 'Failed Payment Alerts',
    description: 'Notify cashiers and managers when a digital transaction fails.',
    category: 'NOTIFICATIONS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ALERT_UNPAID_ORDER_ENABLED: {
    key: 'ALERT_UNPAID_ORDER_ENABLED',
    name: 'Unpaid Order Aging Alerts',
    description: 'Alert staff when completed dine-in orders remain unpaid beyond acceptable table turnover time.',
    category: 'NOTIFICATIONS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  ALERT_OPERATIONAL_EXCEPTION_ENABLED: {
    key: 'ALERT_OPERATIONAL_EXCEPTION_ENABLED',
    name: 'Operational Exception Alerts',
    description: 'Trigger alerts for operational anomalies such as extreme order delays or missing shifts.',
    category: 'NOTIFICATIONS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },

  // ==========================================
  // 6. PAYMENTS
  // ==========================================
  PAYMENT_DEFAULT_METHOD: {
    key: 'PAYMENT_DEFAULT_METHOD',
    name: 'Default Payment Method',
    description: 'Default payment tender selected when opening settlement checkout modal.',
    category: 'PAYMENTS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 'CASH',
    options: [
      { label: 'Cash', value: 'CASH' },
      { label: 'Credit / Debit Card', value: 'CARD' },
      { label: 'UPI', value: 'UPI' },
      { label: 'Net Banking', value: 'NET_BANKING' },
      { label: 'Digital Wallet', value: 'WALLET' },
      { label: 'Other', value: 'OTHER' },
    ],
    validate: createEnumValidator(['CASH', 'CARD', 'UPI', 'NET_BANKING', 'WALLET', 'OTHER']),
  },
  PAYMENT_ALLOW_PARTIAL: {
    key: 'PAYMENT_ALLOW_PARTIAL',
    name: 'Allow Partial / Split Payments',
    description: 'Allow settling an order via multiple partial transactions (e.g. cash + UPI split).',
    category: 'PAYMENTS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  PAYMENT_RECEIPT_REQUIRED: {
    key: 'PAYMENT_RECEIPT_REQUIRED',
    name: 'Receipt Reference Required',
    description: 'Require transaction reference or bill number when logging non-cash payments.',
    category: 'PAYMENTS',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },

  // ==========================================
  // 7. EXPENSES
  // ==========================================
  EXPENSE_APPROVAL_REQUIRED: {
    key: 'EXPENSE_APPROVAL_REQUIRED',
    name: 'Expense Approval Required',
    description: 'Whether branch expenses require explicit manager or owner approval before payout.',
    category: 'EXPENSES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: true,
    validate: createBooleanValidator(),
  },
  EXPENSE_APPROVAL_THRESHOLD: {
    key: 'EXPENSE_APPROVAL_THRESHOLD',
    name: 'Expense Auto-Approval Ceiling',
    description: 'Expense amounts at or below this threshold may bypass secondary approval if configured.',
    category: 'EXPENSES',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 10000,
    min: 0,
    max: 10000000,
    validate: createNumberValidator({ min: 0, max: 10000000 }),
  },

  // ==========================================
  // 8. ATTENDANCE
  // ==========================================
  ATTENDANCE_GRACE_PERIOD_MINUTES: {
    key: 'ATTENDANCE_GRACE_PERIOD_MINUTES',
    name: 'Clock-in Grace Period (Minutes)',
    description: 'Allowed minutes past shift start time before clock-in is flagged as late.',
    category: 'ATTENDANCE',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 15,
    min: 0,
    max: 120,
    validate: createNumberValidator({ min: 0, max: 120 }),
  },
  ATTENDANCE_HALF_DAY_MINUTES: {
    key: 'ATTENDANCE_HALF_DAY_MINUTES',
    name: 'Half-Day Working Threshold (Minutes)',
    description: 'Minimum duration worked (in minutes) required to qualify for half-day attendance credit.',
    category: 'ATTENDANCE',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 240,
    min: 60,
    max: 480,
    validate: createNumberValidator({ min: 60, max: 480 }),
  },

  // ==========================================
  // 9. FEATURE FLAGS (PHASE 2 ROLLOUT GATES)
  // ==========================================
  OTP_LOGIN_ENABLED: {
    key: 'OTP_LOGIN_ENABLED',
    name: 'Phone OTP Customer Login',
    description: 'Allow customers to sign in or register using 6-digit SMS OTP codes (requires MSG91 credentials in production).',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  WHATSAPP_ALERTS_ENABLED: {
    key: 'WHATSAPP_ALERTS_ENABLED',
    name: 'WhatsApp Order Alerts',
    description: 'Send WhatsApp order ready, confirmation, and dispatch updates to customers who opted in (requires Interakt/AiSensy credentials in production).',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  GST_INVOICES_ENABLED: {
    key: 'GST_INVOICES_ENABLED',
    name: 'GST Tax Invoices',
    description: 'Issue sequential FY-numbered GST tax invoices with CGST/SGST breakdown and monthly CSV exports.',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  LOYALTY_ENABLED: {
    key: 'LOYALTY_ENABLED',
    name: 'Loyalty Points & Referrals',
    description: 'Allow customers to earn loyalty points on completed orders, redeem discounts at checkout, and claim referral codes.',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  LOYALTY_POINTS_PER_100_INR: {
    key: 'LOYALTY_POINTS_PER_100_INR',
    name: 'Loyalty Points Earned per ₹100',
    description: 'Number of loyalty points awarded per ₹100 spent on completed orders.',
    category: 'FEATURES',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL'],
    defaultValue: 5,
    min: 1,
    max: 50,
    validate: createNumberValidator({ min: 1, max: 50 }),
  },
  LOYALTY_RUPEE_PER_POINT: {
    key: 'LOYALTY_RUPEE_PER_POINT',
    name: 'Rupee Value per Loyalty Point (₹)',
    description: 'Discount value in INR when redeeming 1 loyalty point at checkout.',
    category: 'FEATURES',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL'],
    defaultValue: 1,
    min: 1,
    max: 10,
    validate: createNumberValidator({ min: 1, max: 10 }),
  },
  LOYALTY_MIN_REDEEM_POINTS: {
    key: 'LOYALTY_MIN_REDEEM_POINTS',
    name: 'Minimum Points Required to Redeem',
    description: 'Minimum balance & redemption threshold required to apply points at checkout.',
    category: 'FEATURES',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL'],
    defaultValue: 25,
    min: 1,
    max: 1000,
    validate: createNumberValidator({ min: 1, max: 1000 }),
  },
  LOYALTY_MAX_REDEEM_PCT: {
    key: 'LOYALTY_MAX_REDEEM_PCT',
    name: 'Max Checkout Loyalty Discount (%)',
    description: 'Maximum percentage of post-coupon order subtotal payable using loyalty points.',
    category: 'FEATURES',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL'],
    defaultValue: 25,
    min: 5,
    max: 100,
    validate: createNumberValidator({ min: 5, max: 100 }),
  },
  LOYALTY_POINT_EXPIRY_DAYS: {
    key: 'LOYALTY_POINT_EXPIRY_DAYS',
    name: 'Loyalty Points Expiry (Days)',
    description: 'Number of days earned loyalty points remain valid before expiration.',
    category: 'FEATURES',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL'],
    defaultValue: 90,
    min: 7,
    max: 730,
    validate: createNumberValidator({ min: 7, max: 730 }),
  },
  REFERRAL_BONUS_POINTS: {
    key: 'REFERRAL_BONUS_POINTS',
    name: 'Referral Reward Points',
    description: 'Bonus loyalty points credited when a referred friend completes their first order.',
    category: 'FEATURES',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL'],
    defaultValue: 50,
    min: 0,
    max: 500,
    validate: createNumberValidator({ min: 0, max: 500 }),
  },
  CAMPUS_EMAIL_ALLOWLIST: {
    key: 'CAMPUS_EMAIL_ALLOWLIST',
    name: 'Campus Email Domain Allowlist',
    description: 'Comma-separated email domains eligible for Verified Campus Email coupons (e.g. lpu.in,lpu.co.in).',
    category: 'FEATURES',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: 'lpu.in,lpu.co.in',
    validate: (val: unknown) => {
      if (typeof val !== 'string') {
        return { success: false, error: 'Allowlist must be a comma-separated domain string' };
      }
      const cleaned = val
        .split(/[\s,;]+/)
        .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
        .filter(Boolean);
      if (cleaned.length === 0) {
        return { success: false, error: 'Enter at least one campus domain (e.g. lpu.in,lpu.co.in)' };
      }
      const domainRe = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
      for (const domain of cleaned) {
        if (!domainRe.test(domain)) {
          return { success: false, error: `Invalid email domain format: "${domain}"` };
        }
      }
      return { success: true, data: Array.from(new Set(cleaned)).join(',') };
    },
  },
  NIGHTLY_REPORT_ENABLED: {
    key: 'NIGHTLY_REPORT_ENABLED',
    name: 'Enable Nightly Owner Summary',
    description: 'Send an automated end-of-day closing digest via Email and WhatsApp to executives.',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  NIGHTLY_REPORT_TIME: {
    key: 'NIGHTLY_REPORT_TIME',
    name: 'Nightly Summary Time (IST)',
    description: '24-hour Asia/Kolkata time when the daily closing summary becomes due (default 23:30 IST).',
    category: 'FEATURES',
    dataType: 'TIME',
    allowedScopes: ['GLOBAL'],
    defaultValue: '23:30',
    validate: createStringValidator({
      regex: /^([01]\d|2[0-3]):[0-5]\d$/,
      errorMsg: 'Use 24-hour HH:mm format between 00:00 and 23:59',
    }),
  },
  EXECUTIVE_NOTIFICATION_EMAIL: {
    key: 'EXECUTIVE_NOTIFICATION_EMAIL',
    name: 'Executive Digest Email',
    description: 'Primary Owner email address receiving automated nightly branch closing reports.',
    category: 'NOTIFICATIONS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalEmail,
  },
  EXECUTIVE_NOTIFICATION_PHONE: {
    key: 'EXECUTIVE_NOTIFICATION_PHONE',
    name: 'Executive Digest WhatsApp Number',
    description: '10-digit Indian mobile / +91 WhatsApp number receiving concise nightly closing summaries.',
    category: 'NOTIFICATIONS',
    dataType: 'STRING',
    allowedScopes: ['GLOBAL'],
    defaultValue: '',
    validate: validateOptionalPhone,
  },
  MFA_REQUIRED_FOR_STAFF: {
    key: 'MFA_REQUIRED_FOR_STAFF',
    name: 'Require 2FA for Owner & Managers',
    description: 'When enabled, OWNER and MANAGER accounts must enroll TOTP Two-Factor Authentication upon next login (optional for STAFF).',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  DAYPART_MENUS_ENABLED: {
    key: 'DAYPART_MENUS_ENABLED',
    name: 'Enable Day-Part Menu Schedules',
    description: 'Restrict tagged dishes or categories to specific IST time windows (e.g. Breakfast 07:30-11:00 or Late Night 22:00-02:00).',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  HAPPY_HOUR_ENABLED: {
    key: 'HAPPY_HOUR_ENABLED',
    name: 'Enable Happy Hour Pricing Rules',
    description: 'Automatically apply scheduled Happy Hour % or flat INR discounts on eligible categories or dishes.',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  GROUP_CART_ENABLED: {
    key: 'GROUP_CART_ENABLED',
    name: 'Enable Group Cart Share Links',
    description: 'Allow students to create a shared /g/[code] hostel or club cart link for friends to add items before single-payer checkout.',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  CAMPUS_PWA_ENABLED: {
    key: 'CAMPUS_PWA_ENABLED',
    name: 'Enable Installable Campus PWA & Offline Menu',
    description: 'Show install app prompt on repeat mobile visits and cache public menu views for spotty hostel/campus corridors.',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  CART_NUDGE_ENABLED: {
    key: 'CART_NUDGE_ENABLED',
    name: 'Enable Abandoned Checkout WhatsApp Nudges',
    description: 'Send a single compliant WhatsApp reminder for opted-in users leaving checkout idle >= 30 minutes (respects 22:00-08:00 IST quiet hours).',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  AI_COPILOT_ENABLED: {
    key: 'AI_COPILOT_ENABLED',
    name: 'Enable Manager & Owner AI Copilot (Gemini)',
    description: 'Enable server-side Gemini Flash AI drafts for menu descriptions, promo copy, review summaries, and combo suggestions.',
    category: 'FEATURES',
    dataType: 'BOOLEAN',
    allowedScopes: ['GLOBAL'],
    defaultValue: false,
    validate: createBooleanValidator(),
  },
  AI_DAILY_BRANCH_BUDGET: {
    key: 'AI_DAILY_BRANCH_BUDGET',
    name: 'Daily AI Copilot Calls per Branch',
    description: 'Maximum AI Copilot generations allowed per branch per IST day to prevent runaway API spend.',
    category: 'FEATURES',
    dataType: 'NUMBER',
    allowedScopes: ['GLOBAL', 'BRANCH'],
    defaultValue: 30,
    min: 1,
    max: 500,
    validate: createNumberValidator({ min: 1, max: 500 }),
  },
};

export const SETTING_CATEGORIES: { id: SettingCategory; label: string; description: string }[] = [
  { id: 'BUSINESS', label: 'Business Information', description: 'Central company profile, headquarters address, currency and locale.' },
  { id: 'BRANCH', label: 'Branch Defaults', description: 'Default preparation time, reservation flags, and branch operational behaviors.' },
  { id: 'ORDERS', label: 'Orders & POS', description: 'Order numbering prefix, enabled dining types, and cancellation windows.' },
  { id: 'INVENTORY', label: 'Inventory & Stock', description: 'Stock integrity policies, default units, and reconciliation controls.' },
  { id: 'NOTIFICATIONS', label: 'Alerts & Notifications', description: 'Automated alert triggers, thresholds, and notification rules.' },
  { id: 'PAYMENTS', label: 'Payments & Settlement', description: 'Payment tender defaults, split payments, and receipt rules.' },
  { id: 'EXPENSES', label: 'Expenses & Approvals', description: 'Expense authorization limits and approval workflows.' },
  { id: 'ATTENDANCE', label: 'Workforce & Shifts', description: 'Shift grace periods and attendance duration thresholds.' },
  { id: 'FEATURES', label: 'Feature Flags', description: 'Enable or pause Phase 2 growth capabilities safely (OFF by default until external credentials are ready).' },
];
