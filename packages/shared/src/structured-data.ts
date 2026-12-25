import { normalizeDigits } from './index';
import { STORE_GOOGLE_MAPS_CID_URL, toAbsoluteUrl } from './seo';

export const GOOGLE_PRODUCT_TAXONOMY_URL =
  'https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt';

export type StoreShippingPolicy = {
  enabled: boolean;
  /** ISO 3166-1 alpha-2 country code (default: IR). */
  country: string;
  /** Shipping rate in IRR (0 indicates free shipping). */
  rateRial: number;
  handlingMinDays: number;
  handlingMaxDays: number;
  transitMinDays: number;
  transitMaxDays: number;
};

export type StoreReturnPolicyType =
  | 'finite_window'
  | 'not_permitted'
  | 'unlimited'
  | 'link_only';

export type StoreReturnMethod = 'mail' | 'in_store' | 'both';
export type StoreReturnFees = 'customer_responsibility' | 'free';

export type StoreReturnPolicy = {
  enabled: boolean;
  /** ISO 3166-1 alpha-2 country code (default: IR). */
  country: string;
  policyType: StoreReturnPolicyType;
  /** Whole days from delivery date when policyType === 'finite_window'. */
  returnDays: number;
  returnMethod: StoreReturnMethod;
  returnFees: StoreReturnFees;
  /** Optional absolute HTTPS URL describing the store return policy. */
  policyUrl: string;
};

export type StoreMerchantPolicies = {
  shipping: StoreShippingPolicy;
  returns: StoreReturnPolicy;
};

export const DEFAULT_SHIPPING_POLICY: StoreShippingPolicy = {
  enabled: false,
  country: 'IR',
  rateRial: 0,
  handlingMinDays: 0,
  handlingMaxDays: 1,
  transitMinDays: 1,
  transitMaxDays: 4,
};

export const DEFAULT_RETURN_POLICY: StoreReturnPolicy = {
  enabled: false,
  country: 'IR',
  policyType: 'finite_window',
  returnDays: 7,
  returnMethod: 'both',
  returnFees: 'customer_responsibility',
  policyUrl: '',
};

export const DEFAULT_MERCHANT_POLICIES: StoreMerchantPolicies = {
  shipping: { ...DEFAULT_SHIPPING_POLICY },
  returns: { ...DEFAULT_RETURN_POLICY },
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1 || value === '1') return true;
  if (value === 'false' || value === 0 || value === '0') return false;
  return fallback;
}

function asNonNegativeInt(value: unknown, fallback: number, max: number): number {
  if (value === '' || value == null) return fallback;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(max, Math.max(0, Math.floor(value)));
  }
  const ascii = normalizeDigits(String(value)).replace(/[,\u066c\s]/g, '');
  if (!/^\d+$/.test(ascii)) return fallback;
  const parsed = Number(ascii);
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.min(max, Math.max(0, parsed));
}

function normalizeCountryCode(value: unknown, fallback = 'IR'): string {
  const code = String(value ?? '')
    .trim()
    .toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : fallback;
}

function normalizeHttpsUrl(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export type MerchantPoliciesValidationResult =
  | { ok: true; value: StoreMerchantPolicies }
  | { ok: false; error: string };

/** Strict validator for admin-saved store.merchant_policies settings. */
export function validateStoreMerchantPolicies(
  raw: unknown,
): MerchantPoliciesValidationResult {
  const root = asRecord(raw);
  if (!root) {
    return { ok: false, error: 'ساختار تنظیمات سیاست ارسال و مرجوعی گوگل نامعتبر است' };
  }

  const shippingRaw = asRecord(root.shipping) ?? {};
  const returnsRaw = asRecord(root.returns) ?? {};

  const shippingEnabled = asBoolean(shippingRaw.enabled, false);
  const shippingCountry = normalizeCountryCode(shippingRaw.country, 'IR');
  const rateRial = asNonNegativeInt(shippingRaw.rateRial, 0, 500_000_000);
  const handlingMinDays = asNonNegativeInt(shippingRaw.handlingMinDays, 0, 60);
  const handlingMaxDaysRaw = asNonNegativeInt(shippingRaw.handlingMaxDays, 1, 60);
  const transitMinDays = asNonNegativeInt(shippingRaw.transitMinDays, 1, 60);
  const transitMaxDaysRaw = asNonNegativeInt(shippingRaw.transitMaxDays, 4, 60);

  if (
    shippingRaw.country != null &&
    String(shippingRaw.country).trim() !== '' &&
    !/^[A-Za-z]{2}$/.test(String(shippingRaw.country).trim())
  ) {
    return { ok: false, error: 'کد کشور سیاست ارسال باید دو حرف استاندارد باشد (مثلاً IR)' };
  }
  if (handlingMaxDaysRaw < handlingMinDays) {
    return {
      ok: false,
      error: 'حداکثر زمان آماده‌سازی نمی‌تواند کمتر از حداقل زمان آماده‌سازی باشد',
    };
  }
  if (transitMaxDaysRaw < transitMinDays) {
    return {
      ok: false,
      error: 'حداکثر زمان تحویل نمی‌تواند کمتر از حداقل زمان تحویل باشد',
    };
  }
  if (shippingEnabled && !Number.isFinite(rateRial)) {
    return { ok: false, error: 'هزینه ارسال باید عددی معتبر و غیرمنفی به ریال باشد' };
  }

  const returnsEnabled = asBoolean(returnsRaw.enabled, false);
  const returnsCountry = normalizeCountryCode(returnsRaw.country, 'IR');
  if (
    returnsRaw.country != null &&
    String(returnsRaw.country).trim() !== '' &&
    !/^[A-Za-z]{2}$/.test(String(returnsRaw.country).trim())
  ) {
    return { ok: false, error: 'کد کشور سیاست مرجوعی باید دو حرف استاندارد باشد (مثلاً IR)' };
  }

  const policyTypeRaw = String(returnsRaw.policyType ?? 'finite_window').trim();
  const policyTypes: StoreReturnPolicyType[] = [
    'finite_window',
    'not_permitted',
    'unlimited',
    'link_only',
  ];
  if (!policyTypes.includes(policyTypeRaw as StoreReturnPolicyType)) {
    return { ok: false, error: 'نوع سیاست مرجوعی انتخاب‌شده معتبر نیست' };
  }
  const policyType = policyTypeRaw as StoreReturnPolicyType;

  const returnDays = asNonNegativeInt(returnsRaw.returnDays, 7, 365);
  if (returnsEnabled && policyType === 'finite_window' && returnDays < 1) {
    return { ok: false, error: 'مهلت مرجوعی باید حداقل ۱ روز باشد' };
  }

  const returnMethodRaw = String(returnsRaw.returnMethod ?? 'both').trim();
  const returnMethods: StoreReturnMethod[] = ['mail', 'in_store', 'both'];
  if (!returnMethods.includes(returnMethodRaw as StoreReturnMethod)) {
    return { ok: false, error: 'روش مرجوعی انتخاب‌شده معتبر نیست' };
  }
  const returnMethod = returnMethodRaw as StoreReturnMethod;

  const returnFeesRaw = String(returnsRaw.returnFees ?? 'customer_responsibility').trim();
  const returnFeesOptions: StoreReturnFees[] = ['customer_responsibility', 'free'];
  if (!returnFeesOptions.includes(returnFeesRaw as StoreReturnFees)) {
    return { ok: false, error: 'وضعیت هزینه مرجوعی انتخاب‌شده معتبر نیست' };
  }
  const returnFees = returnFeesRaw as StoreReturnFees;

  const rawPolicyUrl = String(returnsRaw.policyUrl ?? '').trim();
  const policyUrl = normalizeHttpsUrl(rawPolicyUrl);
  if (rawPolicyUrl && !policyUrl) {
    return { ok: false, error: 'لینک صفحه قوانین مرجوعی باید یک آدرس معتبر اینترنتی باشد' };
  }
  if (returnsEnabled && policyType === 'link_only' && !policyUrl) {
    return { ok: false, error: 'در حالت لینک صفحه قوانین، وارد کردن آدرس صفحه الزامی است' };
  }

  return {
    ok: true,
    value: {
      shipping: {
        enabled: shippingEnabled,
        country: shippingCountry,
        rateRial,
        handlingMinDays,
        handlingMaxDays: handlingMaxDaysRaw,
        transitMinDays,
        transitMaxDays: transitMaxDaysRaw,
      },
      returns: {
        enabled: returnsEnabled,
        country: returnsCountry,
        policyType,
        returnDays,
        returnMethod,
        returnFees,
        policyUrl,
      },
    },
  };
}

/** Lenient reader for /public/meta responses; falls back safely to disabled defaults. */
export function parseStoreMerchantPolicies(raw: unknown): StoreMerchantPolicies | null {
  const result = validateStoreMerchantPolicies(raw);
  return result.ok ? result.value : null;
}

/** Parse a product offer price; returns a finite number strictly > 0, or null.
 * Google Merchant Listings strictly require a numeric price greater than zero
 * matching the visible page content. Zero, negative, blank or non-numeric values
 * must return null so we never emit invalid or fabricated prices. */
export function parseValidOfferPrice(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const ascii = normalizeDigits(raw).replace(/[,\u066c\s]/g, '').trim();
  if (!ascii || !/^\d+(?:\.\d+)?$/.test(ascii)) return null;
  const parsed = Number(ascii);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Map internal catalog availability states to official schema.org ItemAvailability URLs. */
export function mapAvailabilityToSchemaOrg(availability: string | null | undefined): string {
  switch (String(availability ?? '').trim()) {
    case 'in_stock':
    case 'low_stock':
      return 'https://schema.org/InStock';
    case 'coming_soon':
      return 'https://schema.org/PreOrder';
    case 'discontinued':
      return 'https://schema.org/Discontinued';
    default:
      return 'https://schema.org/OutOfStock';
  }
}

export type GoogleProductCategoryMatch = {
  codeValue: string;
  path: string;
};

/** Map Persian auto-parts store categories & product names to official
 * Google Product Category (GPC) IDs from Google Product Taxonomy (2021-09-21).
 * Emitting a plain Persian string in Product.category triggers Google Search
 * Console's `Invalid value in field "category"` warning in Merchant listings. */
export function resolveGoogleProductCategoryCode(
  categoryName?: string | null,
  productName?: string | null,
): GoogleProductCategoryMatch {
  const text = `${String(categoryName ?? '').trim()} ${String(productName ?? '').trim()}`.trim();

  if (/لنت|ترمز|دیسک|کالیپر|بوستر|سیلندر\s*ترمز|abs/i.test(text)) {
    return {
      codeValue: '2977',
      path: 'Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts > Motor Vehicle Braking',
    };
  }
  if (/چراغ|لامپ|روشنایی|مه[\s\u200c]*شکن|پروژکتور|راهنما|فلاشر|نور\s*سقف/.test(text)) {
    return {
      codeValue: '3318',
      path: 'Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts > Motor Vehicle Lighting',
    };
  }
  if (/آینه|ایننه/.test(text)) {
    return {
      codeValue: '2642',
      path: 'Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts > Motor Vehicle Mirrors',
    };
  }
  if (/بلندگو|توییتر|اسپیکر|باند|ساب[\s\u200c]*ووفر|توری\s*بلندگو|سیستم\s*صوتی/.test(text)) {
    return {
      codeValue: '895',
      path: 'Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Electronics > Motor Vehicle Speakers',
    };
  }
  if (/ضبط|پخش\s*ماشین|دوربین|دزدگیر|سنسور|دسته[\s\u200c]*سیم|ایسیو|فیوز|آمپلی\s*فایر/.test(text)) {
    return {
      codeValue: '8526',
      path: 'Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Electronics',
    };
  }
  if (/روغن|فیلتر|ضدیخ|ضد\s*یخ|مایع|شوینده|واکس|اسپری|تمیزکننده/.test(text)) {
    return {
      codeValue: '913',
      path: 'Vehicles & Parts > Vehicle Parts & Accessories > Vehicle Maintenance, Care & Decor',
    };
  }
  if (/لاستیک|تایر|رینگ|والو/.test(text)) {
    return {
      codeValue: '6093',
      path: 'Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts > Motor Vehicle Wheel Systems > Motor Vehicle Tires > Automotive Tires',
    };
  }
  return {
    codeValue: '899',
    path: 'Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts',
  };
}

export type ValidGtinResult = {
  key: 'gtin8' | 'gtin12' | 'gtin13' | 'gtin14';
  value: string;
};

function hasValidGs1CheckDigit(digits: string): boolean {
  let sum = 0;
  let weight = 3;
  for (let i = digits.length - 2; i >= 0; i -= 1) {
    sum += Number(digits[i]) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === Number(digits[digits.length - 1]);
}

/** Extract a genuinely valid GS1 global trade item number (GTIN-8/12/13/14)
 * using the official Mod-10 check digit algorithm. Returns null for internal
 * store codes or malformed barcodes so we never emit fabricated GTINs. */
export function extractValidGtin(raw?: string | null): ValidGtinResult | null {
  if (!raw) return null;
  const cleaned = normalizeDigits(String(raw)).replace(/[\s-]+/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  if (!/^(\d)\1+$/.test(cleaned)) {
    if (cleaned.length === 8 && hasValidGs1CheckDigit(cleaned)) {
      return { key: 'gtin8', value: cleaned };
    }
    if (cleaned.length === 12 && hasValidGs1CheckDigit(cleaned)) {
      return { key: 'gtin12', value: cleaned };
    }
    if (cleaned.length === 13 && hasValidGs1CheckDigit(cleaned)) {
      return { key: 'gtin13', value: cleaned };
    }
    if (cleaned.length === 14 && hasValidGs1CheckDigit(cleaned)) {
      return { key: 'gtin14', value: cleaned };
    }
  }
  return null;
}

/** Google requires Product.sku to contain no Unicode whitespace characters. */
export function sanitizeSchemaSku(sku?: string | null): string | undefined {
  const cleaned = String(sku ?? '')
    .trim()
    .replace(/\s+/g, '-');
  return cleaned || undefined;
}

export function sanitizeSchemaMpn(mpn?: string | null): string | undefined {
  const cleaned = String(mpn ?? '').trim();
  return cleaned || undefined;
}

/** Pick the most accurate single brand name for Product.brand (prefer in-stock brand). */
export function resolvePrimaryBrandName(
  brands?: Array<{ name?: string | null; inStock?: boolean | null }> | null,
): string | undefined {
  if (!Array.isArray(brands) || brands.length === 0) return undefined;
  const normalized = brands
    .map((brand) => ({
      name: String(brand?.name ?? '').trim(),
      inStock: Boolean(brand?.inStock),
    }))
    .filter((brand) => Boolean(brand.name));
  if (!normalized.length) return undefined;
  const preferred = normalized.find((brand) => brand.inStock) ?? normalized[0];
  return preferred.name;
}

/** Compact helper that drops undefined properties before JSON-LD serialization. */
function compactJsonLd<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      result[key] = value.map((entry) =>
        entry && typeof entry === 'object' && !Array.isArray(entry)
          ? compactJsonLd(entry as Record<string, unknown>)
          : entry,
      );
    } else if (value && typeof value === 'object') {
      result[key] = compactJsonLd(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result;
}

/** Safely serialize JSON-LD for inline <script type="application/ld+json">. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** Build schema.org OfferShippingDetails for Offer-level merchant listing markup. */
export function buildOfferShippingDetailsJsonLd(
  shipping?: StoreShippingPolicy | null,
): Record<string, unknown> | undefined {
  if (!shipping?.enabled) return undefined;
  const country = normalizeCountryCode(shipping.country, 'IR');
  const handlingMin = Math.max(0, Math.floor(shipping.handlingMinDays));
  const handlingMax = Math.max(handlingMin, Math.floor(shipping.handlingMaxDays));
  const transitMin = Math.max(0, Math.floor(shipping.transitMinDays));
  const transitMax = Math.max(transitMin, Math.floor(shipping.transitMaxDays));
  const rate = Math.max(0, Math.floor(shipping.rateRial));
  return compactJsonLd({
    '@type': 'OfferShippingDetails',
    shippingDestination: {
      '@type': 'DefinedRegion',
      addressCountry: country,
    },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: {
        '@type': 'QuantitativeValue',
        minValue: handlingMin,
        maxValue: handlingMax,
        unitCode: 'DAY',
      },
      transitTime: {
        '@type': 'QuantitativeValue',
        minValue: transitMin,
        maxValue: transitMax,
        unitCode: 'DAY',
      },
    },
    shippingRate: {
      '@type': 'MonetaryAmount',
      value: rate,
      currency: 'IRR',
    },
  });
}

/** Build schema.org ShippingService array for Organization / AutoPartsStore markup. */
export function buildOrganizationShippingServiceJsonLd(
  shipping?: StoreShippingPolicy | null,
  methods?: string[],
): Array<Record<string, unknown>> | undefined {
  if (!shipping?.enabled) return undefined;
  const country = normalizeCountryCode(shipping.country, 'IR');
  const handlingMin = Math.max(0, Math.floor(shipping.handlingMinDays));
  const handlingMax = Math.max(handlingMin, Math.floor(shipping.handlingMaxDays));
  const transitMin = Math.max(0, Math.floor(shipping.transitMinDays));
  const transitMax = Math.max(transitMin, Math.floor(shipping.transitMaxDays));
  const rate = Math.max(0, Math.floor(shipping.rateRial));
  const cleanMethods = (methods ?? []).map((m) => m.trim()).filter(Boolean);
  const description = cleanMethods.length
    ? `ارسال به سراسر ایران از طریق ${cleanMethods.join('، ')}`
    : 'ارسال به سراسر ایران';
  return [
    compactJsonLd({
      '@type': 'ShippingService',
      name: cleanMethods.length ? cleanMethods.join(' و ') : 'ارسال به سراسر ایران',
      description,
      fulfillmentType: 'FulfillmentTypeDelivery',
      shippingConditions: [
        {
          '@type': 'ShippingConditions',
          shippingOrigin: {
            '@type': 'DefinedRegion',
            addressCountry: 'IR',
          },
          shippingDestination: {
            '@type': 'DefinedRegion',
            addressCountry: country,
          },
          deliveryTime: {
            '@type': 'ShippingDeliveryTime',
            handlingTime: {
              '@type': 'QuantitativeValue',
              minValue: handlingMin,
              maxValue: handlingMax,
              unitCode: 'DAY',
            },
            transitTime: {
              '@type': 'QuantitativeValue',
              minValue: transitMin,
              maxValue: transitMax,
              unitCode: 'DAY',
            },
          },
          shippingRate: {
            '@type': 'MonetaryAmount',
            value: rate,
            currency: 'IRR',
          },
        },
      ],
    }),
  ];
}

/** Build schema.org MerchantReturnPolicy following Google's official return policy docs. */
export function buildMerchantReturnPolicyJsonLd(
  returns?: StoreReturnPolicy | null,
  fallbackPolicyUrl?: string,
): Record<string, unknown> | undefined {
  if (!returns?.enabled) return undefined;
  const country = normalizeCountryCode(returns.country, 'IR');
  const policyUrl = normalizeHttpsUrl(returns.policyUrl) || normalizeHttpsUrl(fallbackPolicyUrl);
  const returnLink = policyUrl || undefined;

  if (returns.policyType === 'link_only') {
    if (!returnLink) return undefined;
    return compactJsonLd({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: country,
      merchantReturnLink: returnLink,
    });
  }

  const returnMethod =
    returns.returnMethod === 'mail'
      ? 'https://schema.org/ReturnByMail'
      : returns.returnMethod === 'in_store'
        ? 'https://schema.org/ReturnInStore'
        : ['https://schema.org/ReturnByMail', 'https://schema.org/ReturnInStore'];

  if (returns.policyType === 'not_permitted') {
    return compactJsonLd({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: country,
      returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
      merchantReturnLink: returnLink,
    });
  }

  const returnFees =
    returns.returnFees === 'free'
      ? 'https://schema.org/FreeReturn'
      : 'https://schema.org/ReturnFeesCustomerResponsibility';

  if (returns.policyType === 'unlimited') {
    return compactJsonLd({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: country,
      returnPolicyCategory: 'https://schema.org/MerchantReturnUnlimitedWindow',
      returnMethod,
      returnFees,
      merchantReturnLink: returnLink,
    });
  }

  const days = Math.max(1, Math.floor(returns.returnDays));
  return compactJsonLd({
    '@type': 'MerchantReturnPolicy',
    applicableCountry: country,
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: days,
    returnMethod,
    returnFees,
    merchantReturnLink: returnLink,
  });
}

export type ProductBreadcrumbItem = {
  '@type': 'ListItem';
  position: number;
  name: string;
  item: string;
};

export type BuildProductPageJsonLdInput = {
  siteUrl: string;
  canonicalUrl: string;
  product: {
    name: string;
    code: string;
    description?: string | null;
    partNumber?: string | null;
    price?: string | number | null;
    availability: string;
    category?: { name?: string | null; slug?: string | null } | null;
    brands?: Array<{ name?: string | null; inStock?: boolean | null }> | null;
    images?: Array<{ path?: string | null; alt?: string | null }> | null;
    specs?: Array<{ label: string; value: string }> | null;
    compatibilities?: Array<{ label: string }> | null;
    gtin?: string | null;
  };
  seoDescription: string;
  storeName: string;
  availabilityLabel: string;
  breadcrumbItems: ProductBreadcrumbItem[];
  merchantPolicies?: StoreMerchantPolicies | null;
};

/** Build Google-Search-Console-clean JSON-LD for a product detail page.
 *
 * Why two strict modes?
 * - When the product has a real visible price (> 0), Google Merchant Listings
 *   and Product Snippets are both eligible: we emit a complete `Product` with
 *   a valid `Offer` (`price > 0`, `priceCurrency: 'IRR'`, valid GPC `CategoryCode`,
 *   `sku`/`mpn`/`brand`/valid `gtin`, plus configured `shippingDetails` and
 *   `hasMerchantReturnPolicy`).
 * - When the product is inquiry-only (no visible price on the page), emitting
 *   `Product` + `Offer` without `price`/`priceCurrency` triggers critical errors
 *   in both Google Search Console reports (Merchant listings & Product snippets)
 *   and plain Persian `category` strings trigger `Invalid value in field "category"`.
 *   In that case we emit a valid, rich `ItemPage` + `Thing` + `BreadcrumbList`
 *   graph — preserving full semantic product data for Google Search and AI
 *   answer engines with ZERO critical errors and ZERO fabricated prices. */
export function buildProductPageJsonLd(input: BuildProductPageJsonLdInput): Record<string, unknown> {
  const siteUrl = input.siteUrl.replace(/\/+$/, '');
  const canonicalUrl = input.canonicalUrl;
  const storeName = String(input.storeName ?? '').trim() || 'فروشگاه آذین خودرو سلیم وند';
  const product = input.product;

  const absoluteImages = (product.images ?? [])
    .map((image) => toAbsoluteUrl(siteUrl, image?.path))
    .filter((url): url is string => Boolean(url));

  const sku = sanitizeSchemaSku(product.code);
  const mpn = sanitizeSchemaMpn(product.partNumber);
  const brandName = resolvePrimaryBrandName(product.brands);
  const gtin = extractValidGtin(product.gtin);
  const cleanCategoryName = String(product.category?.name ?? '').trim() || undefined;
  const validPrice = parseValidOfferPrice(product.price);

  const specs = (product.specs ?? [])
    .map((spec) => ({
      label: String(spec?.label ?? '').trim(),
      value: String(spec?.value ?? '').trim(),
    }))
    .filter((spec) => spec.label && spec.value);

  const compatLabels = (product.compatibilities ?? [])
    .map((entry) => String(entry?.label ?? '').trim())
    .filter(Boolean);
  const uniqueCompatLabels = Array.from(new Set(compatLabels));

  const breadcrumbNode = {
    '@type': 'BreadcrumbList',
    '@id': `${canonicalUrl}#breadcrumb`,
    itemListElement: input.breadcrumbItems,
  };

  if (validPrice !== null) {
    const gpc = resolveGoogleProductCategoryCode(cleanCategoryName, product.name);
    const shippingDetails = buildOfferShippingDetailsJsonLd(input.merchantPolicies?.shipping);
    const hasMerchantReturnPolicy = buildMerchantReturnPolicyJsonLd(
      input.merchantPolicies?.returns,
      `${siteUrl}/policies`,
    );

    const additionalProperties: Array<Record<string, unknown>> = [];
    if (cleanCategoryName) {
      additionalProperties.push({
        '@type': 'PropertyValue',
        name: 'دسته‌بندی فروشگاه',
        value: cleanCategoryName,
      });
    }
    for (const label of uniqueCompatLabels) {
      additionalProperties.push({
        '@type': 'PropertyValue',
        name: 'خودرو سازگار',
        value: label,
      });
    }
    for (const spec of specs) {
      additionalProperties.push({
        '@type': 'PropertyValue',
        name: spec.label,
        value: spec.value,
      });
    }

    const productNode = compactJsonLd({
      '@type': 'Product',
      '@id': `${canonicalUrl}#product`,
      name: product.name,
      sku,
      description: input.seoDescription,
      image: absoluteImages.length ? absoluteImages : undefined,
      brand: brandName ? { '@type': 'Brand', name: brandName } : undefined,
      ...(gtin ? { [gtin.key]: gtin.value } : {}),
      mpn,
      category: {
        '@type': 'CategoryCode',
        inCodeSet: GOOGLE_PRODUCT_TAXONOMY_URL,
        codeValue: gpc.codeValue,
      },
      additionalProperty: additionalProperties.length ? additionalProperties : undefined,
      offers: {
        '@type': 'Offer',
        url: canonicalUrl,
        price: validPrice,
        priceCurrency: 'IRR',
        itemCondition: 'https://schema.org/NewCondition',
        availability: mapAvailabilityToSchemaOrg(product.availability),
        seller: {
          '@type': 'AutoPartsStore',
          '@id': `${siteUrl}/#store`,
          name: storeName,
          url: siteUrl,
        },
        shippingDetails,
        hasMerchantReturnPolicy,
      },
    });

    return compactJsonLd({
      '@context': 'https://schema.org',
      '@graph': [productNode, breadcrumbNode],
    });
  }

  // Inquiry-only product (no price visible on the page): emit a clean, valid
  // ItemPage + Thing + BreadcrumbList graph with zero invalid Offer/Product warnings
  // and strictly Schema.org-valid Thing properties (no unrecognized Product fields).
  const itemProperties: Array<Record<string, unknown>> = [];
  if (product.code?.trim()) {
    itemProperties.push({
      '@type': 'PropertyValue',
      name: 'کد محصول',
      value: product.code.trim(),
    });
  }
  if (input.availabilityLabel.trim()) {
    itemProperties.push({
      '@type': 'PropertyValue',
      name: 'وضعیت موجودی',
      value: input.availabilityLabel.trim(),
    });
  }
  if (brandName) {
    itemProperties.push({
      '@type': 'PropertyValue',
      name: 'برند',
      value: brandName,
    });
  }
  if (mpn) {
    itemProperties.push({
      '@type': 'PropertyValue',
      name: 'شماره فنی',
      value: mpn,
    });
  }
  if (gtin) {
    itemProperties.push({
      '@type': 'PropertyValue',
      name: 'بارکد استاندارد',
      value: gtin.value,
    });
  }
  if (cleanCategoryName) {
    itemProperties.push({
      '@type': 'PropertyValue',
      name: 'دسته‌بندی',
      value: cleanCategoryName,
    });
  }
  for (const label of uniqueCompatLabels) {
    itemProperties.push({
      '@type': 'PropertyValue',
      name: 'خودرو سازگار',
      value: label,
    });
  }
  for (const spec of specs) {
    itemProperties.push({
      '@type': 'PropertyValue',
      name: spec.label,
      value: spec.value,
    });
  }

  const itemNode = compactJsonLd({
    '@type': 'Thing',
    '@id': `${canonicalUrl}#item`,
    name: product.name,
    description: input.seoDescription,
    image: absoluteImages.length ? absoluteImages : undefined,
    category: cleanCategoryName,
    additionalProperty: itemProperties.length ? itemProperties : undefined,
  });

  const webpageNode = compactJsonLd({
    '@type': 'ItemPage',
    '@id': `${canonicalUrl}#webpage`,
    url: canonicalUrl,
    name: product.name,
    description: input.seoDescription,
    inLanguage: 'fa-IR',
    isPartOf: { '@id': `${siteUrl}/#website` },
    breadcrumb: { '@id': `${canonicalUrl}#breadcrumb` },
    mainEntity: itemNode,
  });

  return compactJsonLd({
    '@context': 'https://schema.org',
    '@graph': [webpageNode, breadcrumbNode],
  });
}

export type BuildStoreGraphJsonLdInput = {
  siteUrl: string;
  storeName: string;
  localSeoDescription: string;
  seoDescription: string;
  phones: string[];
  address: string;
  logoUrl?: string;
  lat?: number | null;
  lng?: number | null;
  open?: string;
  close?: string;
  sameAs: string[];
  googleMapsCidUrl?: string;
  shippingMethods?: string[];
  merchantPolicies?: StoreMerchantPolicies | null;
};

/** Build the root layout @graph (AutoPartsStore + Organization + WebSite) with
 * optional Google Merchant shipping & return policies when enabled by operator. */
export function buildStoreGraphJsonLd(input: BuildStoreGraphJsonLdInput): Record<string, unknown> {
  const base = input.siteUrl.replace(/\/+$/, '');
  const phones = (input.phones ?? []).map((phone) => phone.replace(/[^0-9+]/g, '')).filter(Boolean);
  const logoUrl = toAbsoluteUrl(base, input.logoUrl);
  const alternateNames = Array.from(
    new Set([
      'فروشگاه آذین خودرو سلیم وند',
      'فروشگاه سلیم وند',
      'آذین خودرو سلیم وند',
      'لوازم یدکی سلیم وند میاندوآب (قوشاچای)',
    ]),
  );
  const hasCoords = input.lat != null && input.lng != null && Number.isFinite(input.lat) && Number.isFinite(input.lng);
  const hasHours = Boolean(input.open && input.close);

  const hasShippingService = buildOrganizationShippingServiceJsonLd(
    input.merchantPolicies?.shipping,
    input.shippingMethods,
  );
  const hasMerchantReturnPolicy = buildMerchantReturnPolicyJsonLd(
    input.merchantPolicies?.returns,
    `${base}/policies`,
  );

  const address = {
    '@type': 'PostalAddress',
    streetAddress: input.address || undefined,
    addressLocality: 'میاندوآب',
    addressRegion: 'آذربایجان غربی',
    addressCountry: 'IR',
  };

  return compactJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AutoPartsStore',
        '@id': `${base}/#store`,
        name: input.storeName,
        alternateName: alternateNames,
        description: input.localSeoDescription,
        url: base,
        image: logoUrl || undefined,
        logo: logoUrl ? { '@type': 'ImageObject', url: logoUrl } : undefined,
        telephone: phones[0] || undefined,
        currenciesAccepted: 'IRR',
        knowsAbout: [
          'لوازم یدکی خودروهای ایرانی',
          'لوازم داخلی خودرو',
          'قطعات ایران خودرو',
          'قطعات سایپا',
          'لوازم یدکی خودرو میاندوآب',
          'لوازم یدکی خودرو قوشاچای',
          'پژو 206',
          'پژو 405',
          'پژو پارس',
          'پژو 207',
          'سمند',
          'دنا',
          'تارا',
          'رانا',
          'پراید',
          'تیبا',
          'ساینا',
        ],
        contactPoint: phones.map((phone) => ({
          '@type': 'ContactPoint',
          contactType: 'customer service',
          telephone: phone,
          areaServed: 'IR',
          availableLanguage: 'fa-IR',
        })),
        address,
        geo: hasCoords
          ? { '@type': 'GeoCoordinates', latitude: input.lat, longitude: input.lng }
          : undefined,
        hasMap: input.googleMapsCidUrl || STORE_GOOGLE_MAPS_CID_URL,
        openingHoursSpecification: hasHours
          ? {
              '@type': 'OpeningHoursSpecification',
              dayOfWeek: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
              opens: input.open,
              closes: input.close,
            }
          : undefined,
        sameAs: input.sameAs,
        areaServed: [
          { '@type': 'City', name: 'میاندوآب', alternateName: 'قوشاچای' },
          { '@type': 'AdministrativeArea', name: 'آذربایجان غربی' },
          { '@type': 'City', name: 'ارومیه' },
          { '@type': 'City', name: 'مهاباد' },
          { '@type': 'City', name: 'بوکان' },
          { '@type': 'City', name: 'شاهین‌دژ' },
          { '@type': 'Country', name: 'ایران' },
        ],
        priceRange: '$$',
        hasShippingService,
        hasMerchantReturnPolicy,
      },
      {
        '@type': 'Organization',
        '@id': `${base}/#organization`,
        name: input.storeName,
        alternateName: alternateNames,
        url: base,
        logo: logoUrl || undefined,
        address,
        sameAs: input.sameAs,
        hasShippingService,
        hasMerchantReturnPolicy,
      },
      {
        '@type': 'WebSite',
        '@id': `${base}/#website`,
        url: base,
        name: input.storeName,
        description: input.seoDescription,
        inLanguage: 'fa-IR',
        publisher: { '@id': `${base}/#organization` },
        potentialAction: {
          '@type': 'SearchAction',
          target: `${base}/?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  });
}
