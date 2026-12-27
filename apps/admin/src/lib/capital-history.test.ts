import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  capitalPresetRange,
  formatDeltaPercent,
  formatJalaliDay,
  formatSignedRial,
  isIsoDay,
} from './capital-history';
import { gregorianToJalaliParts } from './invoice-export';

describe('capitalPresetRange', () => {
  // 2026-12-24 is 3 Dey 1405 (same anchor as the invoice-export tests).
  const dey3 = new Date(2026, 11, 24);

  it('starts the current Jalali month/year on their first day', () => {
    expect(capitalPresetRange('thisMonth', dey3)).toEqual({ from: '2026-12-22', to: '2026-12-24' });
    expect(capitalPresetRange('thisYear', dey3)).toEqual({ from: '2026-03-21', to: '2026-12-24' });
  });

  it('covers the full previous Jalali month and year', () => {
    const lastMonth = capitalPresetRange('lastMonth', dey3);
    expect(lastMonth).toEqual({ from: '2026-11-22', to: '2026-12-21' });
    const lastYear = capitalPresetRange('lastYear', dey3);
    expect(lastYear.to).toBe('2026-03-20');
    const startParts = gregorianToJalaliParts(new Date(`${lastYear.from}T12:00:00Z`));
    expect(startParts.jm).toBe(1);
    expect(startParts.jd).toBe(1);
    expect(addDaysIso(lastYear.to, 1)).toBe('2026-03-21');
  });

  it('returns the last 30 calendar days including today', () => {
    expect(capitalPresetRange('last30', new Date(2026, 0, 31))).toEqual({
      from: '2026-01-02',
      to: '2026-01-31',
    });
  });
});

describe('capital-history formatters', () => {
  it('formats signed rial amounts in Persian digits', () => {
    expect(formatSignedRial('-1600')).toContain('۱٬۶۰۰');
    expect(formatSignedRial('-1600')).toContain('−');
    expect(formatSignedRial('2500')).toContain('+');
    expect(formatSignedRial('2500')).toContain('۲٬۵۰۰');
  });

  it('formats percent deltas and the zero-base case', () => {
    expect(formatDeltaPercent(-6)).toContain('۶');
    expect(formatDeltaPercent(-6)).toContain('٪');
    expect(formatDeltaPercent(null)).toBe('—');
  });

  it('renders Jalali day labels', () => {
    expect(formatJalaliDay('2026-03-21')).toContain('فروردین');
    expect(formatJalaliDay('2026-03-21')).toContain('۱۴۰۵');
  });

  it('validates ISO days strictly', () => {
    expect(isIsoDay('2026-01-15')).toBe(true);
    expect(isIsoDay('2026-02-31')).toBe(false);
    expect(isIsoDay('1405/01/01')).toBe(false);
    expect(isIsoDay('')).toBe(false);
  });
});
