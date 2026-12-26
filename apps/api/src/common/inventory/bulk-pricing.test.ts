import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  computeNextPrice,
  normalizeBulkPricePlan,
  roundPriceToStep,
} from './bulk-pricing';

describe('bulk-pricing', () => {
  it('increases and decreases prices by percentage (exact BigInt math)', () => {
    const inc10 = computeNextPrice(1_200_000n, {
      mode: 'percent',
      direction: 'increase',
      value: 10,
      roundTo: 0,
      skipZeroPrices: true,
    });
    expect(inc10).toEqual({
      nextPrice: 1_320_000n,
      changed: true,
      skippedZero: false,
      clampedToZero: false,
    });

    const dec15 = computeNextPrice(2_000_000n, {
      mode: 'percent',
      direction: 'decrease',
      value: 15,
      roundTo: 1000,
      skipZeroPrices: true,
    });
    expect(dec15).toEqual({
      nextPrice: 1_700_000n,
      changed: true,
      skippedZero: false,
      clampedToZero: false,
    });

    const decimalPercent = computeNextPrice(1_000_000n, {
      mode: 'percent',
      direction: 'increase',
      value: 7.5,
      roundTo: 0,
      skipZeroPrices: true,
    });
    expect(decimalPercent.nextPrice).toBe(1_075_000n);
  });

  it('increases and decreases prices by fixed rial amount and clamps at zero', () => {
    const fixedInc = computeNextPrice(1_200_000n, {
      mode: 'fixed',
      direction: 'increase',
      value: 250_000,
      roundTo: 0,
      skipZeroPrices: false,
    });
    expect(fixedInc.nextPrice).toBe(1_450_000n);
    expect(fixedInc.changed).toBe(true);

    const fixedDec = computeNextPrice(1_200_000n, {
      mode: 'fixed',
      direction: 'decrease',
      value: 200_000,
      roundTo: 0,
      skipZeroPrices: false,
    });
    expect(fixedDec.nextPrice).toBe(1_000_000n);

    const clamped = computeNextPrice(300_000n, {
      mode: 'fixed',
      direction: 'decrease',
      value: 500_000,
      roundTo: 0,
      skipZeroPrices: false,
    });
    expect(clamped).toEqual({
      nextPrice: 0n,
      changed: true,
      skippedZero: false,
      clampedToZero: true,
    });
  });

  it('respects skipZeroPrices for both percent and fixed modes', () => {
    expect(
      computeNextPrice(0n, {
        mode: 'percent',
        direction: 'increase',
        value: 20,
        roundTo: 0,
        skipZeroPrices: true,
      }),
    ).toEqual({ nextPrice: 0n, changed: false, skippedZero: true, clampedToZero: false });

    expect(
      computeNextPrice(0n, {
        mode: 'fixed',
        direction: 'increase',
        value: 500_000,
        roundTo: 0,
        skipZeroPrices: false,
      }),
    ).toEqual({ nextPrice: 500_000n, changed: true, skippedZero: false, clampedToZero: false });

    expect(
      computeNextPrice(0n, {
        mode: 'fixed',
        direction: 'increase',
        value: 500_000,
        roundTo: 0,
        skipZeroPrices: true,
      }),
    ).toEqual({ nextPrice: 0n, changed: false, skippedZero: true, clampedToZero: false });
  });

  it('rounds cleanly to rial steps', () => {
    expect(roundPriceToStep(1_234_567n, 1000)).toBe(1_235_000n);
    expect(roundPriceToStep(1_234_567n, 10000)).toBe(1_230_000n);
    expect(roundPriceToStep(1_260_000n, 100000)).toBe(1_300_000n);
    expect(roundPriceToStep(0n, 1000)).toBe(0n);
  });

  it('normalizes Persian digits, rules, and legacy percent inputs', () => {
    const plan = normalizeBulkPricePlan({
      brandId: '11111111-1111-4111-8111-111111111111',
      sale: { mode: 'percent', direction: 'increase', value: '۱۲٫۵', roundTo: '۱۰۰۰' },
      purchase: { mode: 'fixed', direction: 'decrease', value: '۲۰۰٬۰۰۰' },
    });
    expect(plan.sale).toEqual({
      mode: 'percent',
      direction: 'increase',
      value: 12.5,
      roundTo: 1000,
      skipZeroPrices: true,
    });
    expect(plan.purchase).toEqual({
      mode: 'fixed',
      direction: 'decrease',
      value: 200000,
      roundTo: 0,
      skipZeroPrices: false,
    });
    expect(plan.scope.brandId).toBe('11111111-1111-4111-8111-111111111111');

    const legacy = normalizeBulkPricePlan({ salePercent: -5, roundTo: 1000 });
    expect(legacy.sale).toMatchObject({
      mode: 'percent',
      direction: 'decrease',
      value: 5,
      roundTo: 1000,
    });
  });

  it('rejects invalid or empty rules with clear Persian messages', () => {
    expect(() => normalizeBulkPricePlan({})).toThrow(BadRequestException);
    expect(() =>
      normalizeBulkPricePlan({
        sale: { mode: 'percent', direction: 'decrease', value: 120 },
      }),
    ).toThrow(/نمی‌تواند بیشتر از ۱۰۰٪ باشد/);
    expect(() =>
      normalizeBulkPricePlan({
        sale: { mode: 'fixed', direction: 'increase', value: 0 },
      }),
    ).toThrow(/بزرگ‌تر از صفر/);
  });

  it('rejects a malformed scope id with the field name instead of letting Prisma fail', () => {
    expect(() =>
      normalizeBulkPricePlan({
        productIds: ['11111111-1111-4111-8111-111111111111', 'not-a-uuid'],
        sale: { mode: 'percent', direction: 'increase', value: 5 },
      }),
    ).toThrow('شناسهٔ نامعتبر در محصولات انتخابی: «not-a-uuid»');
  });
});
