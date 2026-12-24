import { describe, expect, it } from 'vitest';
import {
  detectColumnMapping,
  extractExcelRows,
  parseDelimitedText,
  parsePersianInt,
  suggestReorderQuantity,
} from './excel-parse';

describe('excel-parse utilities', () => {
  it('parses Persian digits and strips separators and currency words', () => {
    expect(parsePersianInt('۲٬۴۵۰٬۰۰۰ ریال')).toBe(2_450_000);
    expect(parsePersianInt('1,250,000')).toBe(1_250_000);
    expect(parsePersianInt(42)).toBe(42);
    expect(parsePersianInt('')).toBeNull();
    expect(parsePersianInt('abc')).toBeNull();
  });

  it('detects Persian and accounting headers without confusing secondary price columns', () => {
    const mapping = detectColumnMapping([
      'نام کالا',
      'کد کالا',
      'بارکد کالا',
      'قیمت خرید',
      'قیمت خرید واحد فرعی',
      'قیمت فروش',
      'قیمت فروش دوم',
      'حداقل موجودی',
    ]);
    expect(mapping.productName).toBe(0);
    expect(mapping.code).toBe(1);
    expect(mapping.barcode).toBe(2);
    expect(mapping.purchasePrice).toBe(3);
    expect(mapping.salePrice).toBe(5);
    expect(mapping.minStock).toBe(7);
  });

  it('parses CSV with BOM and Persian headers into validated rows', () => {
    const csv = '﻿نام کالا,بارکد,قیمت فروش,نقطه سفارش\nلنت ترمز,626123,۲٬۵۰۰٬۰۰۰,۴\n';
    const matrix = parseDelimitedText(csv);
    const rows = extractExcelRows(matrix);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      productName: 'لنت ترمز',
      barcode: '626123',
      salePrice: 2_500_000,
      minStock: 4,
      errors: [],
    });
  });

  it('computes reorder quantities and urgency based on minStock and 90-day sales', () => {
    expect(suggestReorderQuantity({ currentQty: 0, minStock: 4, soldLast90Days: 3 })).toEqual({
      suggestedQty: 8,
      urgency: 'out_of_stock',
    });
    expect(suggestReorderQuantity({ currentQty: 2, minStock: 6, soldLast90Days: 12 })).toEqual({
      suggestedQty: 10,
      urgency: 'critical',
    });
    expect(suggestReorderQuantity({ currentQty: 5, minStock: 6, soldLast90Days: 0, coverage: 'min_only' })).toEqual({
      suggestedQty: 1,
      urgency: 'low',
    });
  });
});
