import { formatGroupedPersian } from '@salimvand/shared';
import { gregorianToJalaliParts, jalaliPartsToGregorianIso } from './invoice-export';

/** Shapes returned by GET /capital-history/series and /compare (money is a
 * decimal rial string so no precision is lost on large totals). */
export type CapitalDay = {
  date: string;
  saleValue: string;
  totalQuantity: number;
  productCount: number;
  itemCount: number;
  lowStockCount: number;
  outOfStockCount: number;
};

export type CapitalSeries = { from: string; to: string; days: CapitalDay[] };

export type CapitalMover = {
  itemId: string;
  productId: string;
  productName: string;
  productCode: string;
  brandName: string | null;
  barcode: string;
  quantityFrom: number;
  quantityTo: number;
  salePriceFrom: string;
  salePriceTo: string;
  valueFrom: string;
  valueTo: string;
  deltaValue: string;
  quantityEffect: string;
  priceEffect: string;
  interactionEffect: string;
};

export type CapitalCompare = {
  from: string;
  to: string;
  start: CapitalDay;
  end: CapitalDay;
  deltaValue: string;
  deltaPercent: number | null;
  quantityEffect: string;
  priceEffect: string;
  interactionEffect: string;
  movers: CapitalMover[];
};

export type CapitalPreset = 'thisMonth' | 'lastMonth' | 'thisYear' | 'lastYear' | 'last30';

const pad = (value: number) => String(value).padStart(2, '0');

function isoLocal(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Calendar-day arithmetic on ISO dates, independent of the viewer's timezone. */
export function addDaysIso(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Gregorian ISO ranges for the Shamsi presets the shop actually compares:
 * start/end of the current or previous Jalali month and year, or last 30 days. */
export function capitalPresetRange(
  preset: CapitalPreset,
  now: Date = new Date(),
): { from: string; to: string } {
  const today = isoLocal(now);
  if (preset === 'last30') return { from: addDaysIso(today, -29), to: today };
  const { jy, jm } = gregorianToJalaliParts(now);
  if (preset === 'thisMonth') {
    return { from: jalaliPartsToGregorianIso(jy, jm, 1), to: today };
  }
  if (preset === 'lastMonth') {
    const [py, pm] = jm === 1 ? [jy - 1, 12] : [jy, jm - 1];
    return {
      from: jalaliPartsToGregorianIso(py, pm, 1),
      to: addDaysIso(jalaliPartsToGregorianIso(jy, jm, 1), -1),
    };
  }
  if (preset === 'thisYear') {
    return { from: jalaliPartsToGregorianIso(jy, 1, 1), to: today };
  }
  return {
    from: jalaliPartsToGregorianIso(jy - 1, 1, 1),
    to: addDaysIso(jalaliPartsToGregorianIso(jy, 1, 1), -1),
  };
}

export function formatRial(value: string | number) {
  return `${formatGroupedPersian(value)} ریال`;
}

/** Signed rial amount: ‎+۱٬۰۰۰ ریال / ‎−۲٬۰۰۰ ریال (minus kept ASCII-safe). */
export function formatSignedRial(value: string) {
  const trimmed = value.trim();
  const negative = trimmed.startsWith('-');
  const absolute = negative ? trimmed.slice(1) : trimmed.replace(/^\+/, '');
  return `${negative ? '−' : '+'} ${formatGroupedPersian(absolute)} ریال`;
}

export function formatSignedNumber(value: number) {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatGroupedPersian(Math.abs(value))}`;
}

export function formatDeltaPercent(value: number | null) {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${new Intl.NumberFormat('fa-IR', {
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  }).format(value)}٪`;
}

export function formatJalaliDay(iso: string, style: 'full' | 'short' = 'full') {
  const parsed = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    day: 'numeric',
    month: style === 'full' ? 'long' : 'short',
    year: 'numeric',
  }).format(parsed);
}

export function isIsoDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}
