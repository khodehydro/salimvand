import { BadRequestException } from '@nestjs/common';

export type BulkPriceMode = 'percent' | 'fixed';
export type BulkPriceDirection = 'increase' | 'decrease';

export interface BulkPriceRuleInput {
  mode: BulkPriceMode;
  direction: BulkPriceDirection;
  value: number | string;
  roundTo?: number | string;
  skipZeroPrices?: boolean;
}

export interface NormalizedBulkPriceRule {
  mode: BulkPriceMode;
  direction: BulkPriceDirection;
  value: number;
  roundTo: number;
  skipZeroPrices: boolean;
}

export interface BulkPriceInput {
  itemIds?: string[];
  productIds?: string[];
  brandId?: string;
  categoryId?: string;
  supplierId?: string;
  vehicleModelId?: string;
  search?: string;
  activeOnly?: boolean;
  inStockOnly?: boolean;
  sale?: BulkPriceRuleInput | null;
  purchase?: BulkPriceRuleInput | null;
  /** Legacy percentage-only inputs kept for backward compatibility. */
  salePercent?: number | string | null;
  purchasePercent?: number | string | null;
  roundTo?: number | string | null;
}

export interface NormalizedBulkPricePlan {
  sale: NormalizedBulkPriceRule | null;
  purchase: NormalizedBulkPriceRule | null;
  scope: {
    itemIds: string[];
    productIds: string[];
    brandId: string | null;
    categoryId: string | null;
    supplierId: string | null;
    vehicleModelId: string | null;
    search: string | null;
    activeOnly: boolean;
    inStockOnly: boolean;
  };
}

export interface PriceComputation {
  nextPrice: bigint;
  changed: boolean;
  skippedZero: boolean;
  clampedToZero: boolean;
}

const ALLOWED_ROUND_STEPS = new Set([0, 1000, 10000, 50000, 100000, 500000, 1000000]);

export function roundPriceToStep(value: bigint, step: number): bigint {
  if (value <= 0n) return 0n;
  if (!Number.isFinite(step) || step <= 0) return value;
  const s = BigInt(Math.round(step));
  if (s <= 1n) return value;
  return ((value + s / 2n) / s) * s;
}

function parseNonNegativeNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== 'string') return NaN;
  const normalized = raw
    .trim()
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٬,\s]/g, '')
    .replace(/٫/g, '.');
  if (!normalized) return NaN;
  return Number(normalized);
}

function normalizeRoundTo(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 0;
  const num = parseNonNegativeNumber(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  const rounded = Math.round(num);
  if (rounded === 0) return 0;
  if (ALLOWED_ROUND_STEPS.has(rounded)) return rounded;
  // Allow any positive integer up to 10,000,000 so custom callers still work.
  return Math.min(10_000_000, Math.max(0, rounded));
}

export function normalizeBulkPriceRule(
  raw: BulkPriceRuleInput,
  fallbackRoundTo?: unknown,
  label = 'قیمت',
): NormalizedBulkPriceRule {
  const mode = raw?.mode;
  if (mode !== 'percent' && mode !== 'fixed') {
    throw new BadRequestException(`نوع تغییر ${label} نامعتبر است (درصدی یا عددی).`);
  }
  const direction = raw?.direction;
  if (direction !== 'increase' && direction !== 'decrease') {
    throw new BadRequestException(`جهت تغییر ${label} نامعتبر است (افزایش یا کاهش).`);
  }
  const value = parseNonNegativeNumber(raw?.value);
  if (!Number.isFinite(value) || value <= 0) {
    throw new BadRequestException(`مقدار تغییر ${label} باید عددی بزرگ‌تر از صفر باشد.`);
  }
  if (mode === 'percent') {
    // Up to 2 decimal places is plenty for retail markups (e.g. 7.5%).
    if (value > 1000) {
      throw new BadRequestException(`درصد تغییر ${label} نمی‌تواند بیشتر از ۱۰۰۰٪ باشد.`);
    }
    if (direction === 'decrease' && value > 100) {
      throw new BadRequestException(`درصد کاهش ${label} نمی‌تواند بیشتر از ۱۰۰٪ باشد.`);
    }
  } else {
    if (!Number.isInteger(value) || value > 1_000_000_000_000) {
      throw new BadRequestException(`مبلغ ثابت تغییر ${label} باید عدد صحیح معتبر به ریال باشد.`);
    }
  }

  const roundTo = normalizeRoundTo(raw?.roundTo !== undefined ? raw.roundTo : fallbackRoundTo);
  // Smart default: percentage adjustments skip unpriced (0) lines; fixed-amount
  // adjustments apply to 0 unless the operator explicitly asks to skip 0s.
  const skipZeroPrices =
    typeof raw?.skipZeroPrices === 'boolean' ? raw.skipZeroPrices : mode === 'percent';

  return {
    mode,
    direction,
    value: mode === 'percent' ? Math.round(value * 10000) / 10000 : Math.round(value),
    roundTo,
    skipZeroPrices,
  };
}

function ruleFromLegacyPercent(
  raw: unknown,
  fallbackRoundTo: unknown,
  label: string,
): NormalizedBulkPriceRule | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const percent = parseNonNegativeNumber(raw);
  if (!Number.isFinite(percent)) {
    throw new BadRequestException(`درصد تغییر ${label} نامعتبر است.`);
  }
  if (percent === 0) return null;
  if (percent > 0) {
    return normalizeBulkPriceRule(
      { mode: 'percent', direction: 'increase', value: percent, roundTo: fallbackRoundTo as number },
      fallbackRoundTo,
      label,
    );
  }
  if (Math.abs(percent) > 100) {
    throw new BadRequestException(`درصد کاهش ${label} نمی‌تواند بیشتر از ۱۰۰٪ باشد.`);
  }
  return normalizeBulkPriceRule(
    {
      mode: 'percent',
      direction: 'decrease',
      value: Math.abs(percent),
      roundTo: fallbackRoundTo as number,
    },
    fallbackRoundTo,
    label,
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every scope id is a Postgres UUID column. A malformed value reaches Prisma
 * as a filter and fails the whole query (P2023), which surfaced as a generic
 * server error. Reject it here with the field and the offending value.
 */
function assertUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) {
    throw new BadRequestException(`شناسهٔ نامعتبر در ${field}: «${value.slice(0, 40)}»`);
  }
  return value;
}

export function normalizeBulkPricePlan(input: BulkPriceInput): NormalizedBulkPricePlan {
  const fallbackRoundTo = input.roundTo;

  const sale = input.sale
    ? normalizeBulkPriceRule(input.sale, fallbackRoundTo, 'قیمت فروش')
    : ruleFromLegacyPercent(input.salePercent, fallbackRoundTo, 'قیمت فروش');

  const purchase = input.purchase
    ? normalizeBulkPriceRule(input.purchase, fallbackRoundTo, 'قیمت خرید')
    : ruleFromLegacyPercent(input.purchasePercent, fallbackRoundTo, 'قیمت خرید');

  if (!sale && !purchase) {
    throw new BadRequestException('حداقل یکی از قیمت فروش یا قیمت خرید را برای تغییر انتخاب کنید.');
  }

  const itemIds = Array.isArray(input.itemIds)
    ? [...new Set(input.itemIds.map((id) => String(id).trim()).filter(Boolean))].map((id) =>
        assertUuid(id, 'اقلام انتخابی'),
      )
    : [];
  const productIds = Array.isArray(input.productIds)
    ? [...new Set(input.productIds.map((id) => String(id).trim()).filter(Boolean))].map((id) =>
        assertUuid(id, 'محصولات انتخابی'),
      )
    : [];
  const optionalUuid = (value: string | undefined, field: string) => {
    const trimmed = value?.trim();
    return trimmed ? assertUuid(trimmed, field) : null;
  };

  return {
    sale,
    purchase,
    scope: {
      itemIds,
      productIds,
      brandId: optionalUuid(input.brandId, 'برند'),
      categoryId: optionalUuid(input.categoryId, 'دسته‌بندی'),
      supplierId: optionalUuid(input.supplierId, 'تأمین‌کننده'),
      vehicleModelId: optionalUuid(input.vehicleModelId, 'مدل خودرو'),
      search: input.search?.trim() || null,
      activeOnly: input.activeOnly !== false,
      inStockOnly: Boolean(input.inStockOnly),
    },
  };
}

/**
 * Computes the exact next BigInt rial price from `currentPrice` and `rule`
 * without IEEE-754 floating-point drift.
 */
export function computeNextPrice(currentPrice: bigint, rule: NormalizedBulkPriceRule): PriceComputation {
  const safeCurrent = currentPrice < 0n ? 0n : currentPrice;
  if (safeCurrent === 0n && rule.skipZeroPrices) {
    return {
      nextPrice: 0n,
      changed: false,
      skippedZero: true,
      clampedToZero: false,
    };
  }

  let rawNext: bigint;
  if (rule.mode === 'percent') {
    // Scale percent by 10,000 (100% -> 1_000_000n) so decimals stay exact in BigInt.
    const scaledPercent = BigInt(Math.round(rule.value * 10_000));
    const scale = 1_000_000n;
    const halfScale = 500_000n;
    if (rule.direction === 'increase') {
      rawNext = (safeCurrent * (scale + scaledPercent) + halfScale) / scale;
    } else {
      const delta = (safeCurrent * scaledPercent + halfScale) / scale;
      rawNext = safeCurrent > delta ? safeCurrent - delta : 0n;
    }
  } else {
    const amount = BigInt(Math.round(rule.value));
    if (rule.direction === 'increase') {
      rawNext = safeCurrent + amount;
    } else {
      rawNext = safeCurrent > amount ? safeCurrent - amount : 0n;
    }
  }

  const clampedToZero = rule.direction === 'decrease' && rawNext === 0n && safeCurrent > 0n;
  const rounded = roundPriceToStep(rawNext, rule.roundTo);
  const finalPrice = rounded < 0n ? 0n : rounded;

  return {
    nextPrice: finalPrice,
    changed: finalPrice !== safeCurrent,
    skippedZero: false,
    clampedToZero,
  };
}
