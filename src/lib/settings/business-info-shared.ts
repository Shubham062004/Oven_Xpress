import { SETTING_DEFINITIONS } from './setting-definitions';
import { sanitizePublicBusinessField } from './legal-validators';

export const BUSINESS_SETTING_KEYS = [
  'BUSINESS_NAME',
  'BUSINESS_LEGAL_NAME',
  'BUSINESS_FSSAI',
  'BUSINESS_GSTIN',
  'BUSINESS_SAC_CODE',
  'BUSINESS_PHONE',
  'BUSINESS_EMAIL',
  'BUSINESS_WEBSITE',
  'BUSINESS_WHATSAPP_NUMBER',
  'BUSINESS_INSTAGRAM_HANDLE',
  'BUSINESS_ADDRESS',
  'BUSINESS_CITY',
  'BUSINESS_STATE',
  'BUSINESS_POSTAL_CODE',
  'BUSINESS_JURISDICTION_CITY',
  'BUSINESS_EFFECTIVE_DATE',
] as const;

export interface PublicBusinessInfo {
  brandName: string;
  legalName: string | null;
  fssai: string | null;
  gstin: string | null;
  sacCode: string;
  supportPhone: string | null;
  supportEmail: string | null;
  website: string | null;
  whatsappNumber: string | null;
  instagramHandle: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  fullAddress: string | null;
  jurisdictionCity: string | null;
  effectiveDate: string | null;
}

function getDefaultRaw(key: string): string {
  const def = SETTING_DEFINITIONS[key];
  return typeof def?.defaultValue === 'string' ? def.defaultValue : '';
}

export function buildPublicBusinessInfoFromMap(rawMap: Record<string, string>): PublicBusinessInfo {
  const pick = (key: string) => sanitizePublicBusinessField(rawMap[key] ?? getDefaultRaw(key));

  const brandName = pick('BUSINESS_NAME') || 'Oven Xpress';
  const legalName = pick('BUSINESS_LEGAL_NAME');
  const fssai = pick('BUSINESS_FSSAI');
  const gstin = pick('BUSINESS_GSTIN');
  const sacCode = pick('BUSINESS_SAC_CODE') || '996331';
  const supportPhone = pick('BUSINESS_PHONE');
  const supportEmail = pick('BUSINESS_EMAIL');
  const website = pick('BUSINESS_WEBSITE');
  const whatsappNumber = pick('BUSINESS_WHATSAPP_NUMBER');
  const rawInstagram = pick('BUSINESS_INSTAGRAM_HANDLE');
  const instagramHandle = rawInstagram ? rawInstagram.replace(/^@+/, '') : null;
  const address = pick('BUSINESS_ADDRESS');
  const city = pick('BUSINESS_CITY');
  const state = pick('BUSINESS_STATE');
  const postalCode = pick('BUSINESS_POSTAL_CODE');
  const jurisdictionCity = pick('BUSINESS_JURISDICTION_CITY');
  const effectiveDate = pick('BUSINESS_EFFECTIVE_DATE');

  const locality = [city, state, postalCode].filter(Boolean).join(', ');
  const fullAddress = [address, locality].filter(Boolean).join(', ') || null;

  return {
    brandName,
    legalName,
    fssai,
    gstin,
    sacCode,
    supportPhone,
    supportEmail,
    website,
    whatsappNumber,
    instagramHandle,
    address,
    city,
    state,
    postalCode,
    fullAddress,
    jurisdictionCity,
    effectiveDate,
  };
}

export const DEFAULT_PUBLIC_BUSINESS_INFO: PublicBusinessInfo = buildPublicBusinessInfoFromMap({});
