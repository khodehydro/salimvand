import {
  invoiceNetAmount,
  invoiceRemainingDebt,
  invoiceReturnedTotal,
  normalizeIranMobileInput,
  PAYMENT_METHODS,
  STATUS_LABELS,
  type Invoice,
} from '../pages/invoices/InvoiceShared';
import { formatPersianNumber } from '@salimvand/shared';

export type ExportDatePreset =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last30'
  | 'thisMonth'
  | 'all'
  | 'custom';

export type ExportOutputFormat = 'story' | 'square' | 'landscape' | 'pdf';
export type ExportTheme = 'navy' | 'light' | 'emerald' | 'archive';
export type ExportDensity = 'comfortable' | 'normal' | 'compact';
export type ExportSortOrder = 'newest' | 'oldest' | 'highest' | 'lowest';
export type ExportPaymentFilter = 'all' | 'paid' | 'partial' | 'unpaid' | 'debtors';

export type InvoiceExportVisibility = {
  /* Header & Summary blocks */
  showStoreHeader: boolean;
  showDateRange: boolean;
  showSummaryKpis: boolean;
  showKpiCount: boolean;
  showKpiTotalSales: boolean;
  showKpiTotalPaid: boolean;
  showKpiTotalDebt: boolean;
  showKpiAvg: boolean;
  /* Per-invoice fields */
  showInvoiceNumber: boolean;
  showCustomerName: boolean;
  maskCustomerName: boolean;
  showCustomerMobile: boolean;
  showDate: boolean;
  showTime: boolean;
  showItemCount: boolean;
  showItems: boolean;
  showTotal: boolean;
  showDiscount: boolean;
  showPaid: boolean;
  showDebt: boolean;
  showPaymentStatus: boolean;
  showPaymentMethod: boolean;
  showIssuer: boolean;
  showRowIndex: boolean;
  /* Footer */
  showPageNumber: boolean;
  showFooter: boolean;
};

export type InvoiceExportOptions = {
  preset: ExportDatePreset;
  dateFrom: string; // YYYY-MM-DD (Gregorian, fed by JalaliDateInput)
  timeFrom: string; // HH:MM (24h)
  dateTo: string; // YYYY-MM-DD (Gregorian, fed by JalaliDateInput)
  timeTo: string; // HH:MM (24h)
  /** When true, applies [timeFrom..timeTo] to every day in the selected date range. */
  applyTimeDaily: boolean;
  paymentStatus: ExportPaymentFilter;
  includeVoided: boolean;
  issuer: string;
  /** null = all matching range; string[] = explicit subset picked by user. */
  selectedIds: string[] | null;
  sortOrder: ExportSortOrder;
  /* Visual & output config */
  format: ExportOutputFormat;
  theme: ExportTheme;
  density: ExportDensity;
  maxInvoicesPerPage: 'auto' | number;
  customTitle: string;
  customSubtitle: string;
  customFooter: string;
  visibility: InvoiceExportVisibility;
};

export type StoreExportBrand = {
  name: string;
  phone: string;
  address: string;
  logoUrl: string;
  instagram?: string;
};

export type ExportSummaryStats = {
  count: number;
  activeCount: number;
  voidedCount: number;
  totalSales: number;
  totalPaid: number;
  totalDebt: number;
  totalDiscount: number;
  avgSale: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  debtorCount: number;
};

export const DEFAULT_STORE_BRAND: StoreExportBrand = {
  name: 'فروشگاه لوازم یدکی سلیم‌وند',
  phone: '',
  address: 'میاندوآب',
  logoUrl: '',
  instagram: '',
};

export const EXPORT_FORMAT_META: Record<
  ExportOutputFormat,
  {
    label: string;
    shortLabel: string;
    dimensions: [number, number];
    description: string;
    icon: 'image' | 'file-text' | 'receipt';
    unitLabel: string;
  }
> = {
  story: {
    label: 'استوری شبکه‌های اجتماعی',
    shortLabel: 'استوری (۱۰۸۰×۱۹۲۰)',
    dimensions: [1080, 1920],
    description: 'مناسب استوری اینستاگرام، واتساپ و تلگرام با حاشیه امن',
    icon: 'image',
    unitLabel: 'اسلاید',
  },
  square: {
    label: 'پست مربعی',
    shortLabel: 'مربعی (۱۰۸۰×۱۰۸۰)',
    dimensions: [1080, 1080],
    description: 'مناسب پست اینستاگرام، کانال تلگرام و اشتراک سریع',
    icon: 'image',
    unitLabel: 'اسلاید',
  },
  landscape: {
    label: 'کارت عریض گزارش',
    shortLabel: 'عریض (۱۲۸۰×۷۲۰)',
    dimensions: [1280, 720],
    description: 'مناسب ارسال در چت، گروه‌ها و بنر گزارش فروش',
    icon: 'receipt',
    unitLabel: 'کارت',
  },
  pdf: {
    label: 'PDF بایگانی و چاپ (A4)',
    shortLabel: 'PDF بایگانی (A4)',
    dimensions: [1240, 1754],
    description: 'فایل PDF چندصفحه‌ای باکیفیت بالا مناسب بایگانی و چاپ',
    icon: 'file-text',
    unitLabel: 'صفحه',
  },
};

export const EXPORT_THEME_META: Record<
  ExportTheme,
  { label: string; swatch: [string, string]; description: string }
> = {
  navy: {
    label: 'سرمه‌ای لوکس (برند)',
    swatch: ['#04121f', '#1f6fbe'],
    description: 'پس‌زمینه سرمه‌ای سلیم‌وند با کنتراست بالا برای استوری',
  },
  emerald: {
    label: 'زمردی و طلایی',
    swatch: ['#05201b', '#d4a259'],
    description: 'تم گرم و چشم‌نواز مناسب استوری و شبکه‌های اجتماعی',
  },
  light: {
    label: 'روشن مینیمال',
    swatch: ['#f7fafd', '#0d2b4b'],
    description: 'تم روشن و تمیز با تایپوگرافی سرمه‌ای',
  },
  archive: {
    label: 'سفید بایگانی (چاپی)',
    swatch: ['#ffffff', '#1f3b5c'],
    description: 'تم رسمی و کم‌مصرف جوهر مخصوص PDF و چاپ A4',
  },
};

export function defaultExportVisibility(): InvoiceExportVisibility {
  return {
    showStoreHeader: true,
    showDateRange: true,
    showSummaryKpis: true,
    showKpiCount: true,
    showKpiTotalSales: true,
    showKpiTotalPaid: false,
    showKpiTotalDebt: false,
    showKpiAvg: false,
    showInvoiceNumber: true,
    showCustomerName: true,
    maskCustomerName: false,
    showCustomerMobile: false,
    showDate: true,
    showTime: true,
    showItemCount: true,
    showItems: false,
    showTotal: true,
    showDiscount: false,
    showPaid: false,
    showDebt: true,
    showPaymentStatus: true,
    showPaymentMethod: false,
    showIssuer: false,
    showRowIndex: true,
    showPageNumber: true,
    showFooter: true,
  };
}

export const EXPORT_VISIBILITY_PRESETS: Array<{
  id: string;
  label: string;
  description: string;
  values: Partial<InvoiceExportVisibility>;
}> = [
  {
    id: 'archive-full',
    label: 'بایگانی کامل',
    description: 'تمام مشخصات، خریدار، مبالغ، تخفیف، بدهی و ساعت برای بایگانی و حسابداری',
    values: {
      showStoreHeader: true,
      showDateRange: true,
      showSummaryKpis: true,
      showKpiCount: true,
      showKpiTotalSales: true,
      showKpiTotalPaid: true,
      showKpiTotalDebt: true,
      showKpiAvg: true,
      showInvoiceNumber: true,
      showCustomerName: true,
      maskCustomerName: false,
      showCustomerMobile: true,
      showDate: true,
      showTime: true,
      showItemCount: true,
      showItems: true,
      showTotal: true,
      showDiscount: true,
      showPaid: true,
      showDebt: true,
      showPaymentStatus: true,
      showPaymentMethod: true,
      showIssuer: true,
      showRowIndex: true,
      showPageNumber: true,
      showFooter: true,
    },
  },
  {
    id: 'story-private',
    label: 'استوری (حریم خصوصی)',
    description: 'نام خریدار به‌صورت مخفی (علی ر…)، بدون شماره موبایل، همراه با قیمت و کالاها',
    values: {
      showStoreHeader: true,
      showDateRange: true,
      showSummaryKpis: true,
      showKpiCount: true,
      showKpiTotalSales: true,
      showKpiTotalPaid: false,
      showKpiTotalDebt: false,
      showKpiAvg: false,
      showInvoiceNumber: true,
      showCustomerName: true,
      maskCustomerName: true,
      showCustomerMobile: false,
      showDate: true,
      showTime: true,
      showItemCount: true,
      showItems: true,
      showTotal: true,
      showDiscount: false,
      showPaid: false,
      showDebt: false,
      showPaymentStatus: true,
      showPaymentMethod: false,
      showIssuer: false,
      showRowIndex: true,
      showPageNumber: true,
      showFooter: true,
    },
  },
  {
    id: 'sales-showcase',
    label: 'ویترین فروش (بدون نام)',
    description: 'مخفی‌کردن کامل نام و موبایل خریدار برای انتشار عمومی در استوری و کانال',
    values: {
      showStoreHeader: true,
      showDateRange: true,
      showSummaryKpis: true,
      showKpiCount: true,
      showKpiTotalSales: true,
      showKpiTotalPaid: false,
      showKpiTotalDebt: false,
      showKpiAvg: true,
      showInvoiceNumber: true,
      showCustomerName: false,
      maskCustomerName: false,
      showCustomerMobile: false,
      showDate: true,
      showTime: true,
      showItemCount: true,
      showItems: true,
      showTotal: true,
      showDiscount: false,
      showPaid: false,
      showDebt: false,
      showPaymentStatus: false,
      showPaymentMethod: false,
      showIssuer: false,
      showRowIndex: true,
      showPageNumber: true,
      showFooter: true,
    },
  },
  {
    id: 'financial-only',
    label: 'فقط مبالغ و شماره',
    description: 'خروجی خلاصهٔ مالی بدون نام خریدار و بدون اقلام کالا',
    values: {
      showStoreHeader: true,
      showDateRange: true,
      showSummaryKpis: true,
      showKpiCount: true,
      showKpiTotalSales: true,
      showKpiTotalPaid: true,
      showKpiTotalDebt: true,
      showKpiAvg: false,
      showInvoiceNumber: true,
      showCustomerName: false,
      maskCustomerName: false,
      showCustomerMobile: false,
      showDate: true,
      showTime: true,
      showItemCount: false,
      showItems: false,
      showTotal: true,
      showDiscount: false,
      showPaid: true,
      showDebt: true,
      showPaymentStatus: true,
      showPaymentMethod: true,
      showIssuer: false,
      showRowIndex: true,
      showPageNumber: true,
      showFooter: true,
    },
  },
];

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Convert a local JS Date to YYYY-MM-DD (Gregorian). */
export function toIsoLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Convert a Date or ISO date string to Persian calendar parts. */
export function gregorianToJalaliParts(input: Date | string): { jy: number; jm: number; jd: number } {
  const date = typeof input === 'string' ? parseIsoDateSafe(input) : input;
  const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);
  const jy = Number(parts.find((p) => p.type === 'year')?.value ?? 1404);
  const jm = Number(parts.find((p) => p.type === 'month')?.value ?? 1);
  const jd = Number(parts.find((p) => p.type === 'day')?.value ?? 1);
  return { jy, jm, jd };
}

function parseIsoDateSafe(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return new Date(isoDate);
  return new Date(y, m - 1, d);
}

/** Convert Persian calendar (jy/jm/jd) to Gregorian YYYY-MM-DD (2820-year cycle). */
export function jalaliPartsToGregorianIso(jyInput: number, jm: number, jd: number): string {
  let jy = jyInput - 979;
  const jDay =
    365 * jy +
    Math.floor(jy / 33) * 8 +
    Math.floor((jy % 33 + 3) / 4) +
    jd -
    1 +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gDay = jDay + 79;
  let gy = 1600 + 400 * Math.floor(gDay / 146097);
  gDay %= 146097;
  let leap = true;
  if (gDay >= 36525) {
    gDay--;
    gy += 100 * Math.floor(gDay / 36524);
    gDay %= 36524;
    if (gDay >= 365) gDay++;
    else leap = false;
  }
  gy += 4 * Math.floor(gDay / 1461);
  gDay %= 1461;
  if (gDay >= 366) {
    leap = false;
    gDay--;
    gy += Math.floor(gDay / 365);
    gDay %= 365;
  }
  const monthDays = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  while (gm <= 12 && gDay >= monthDays[gm]) {
    gDay -= monthDays[gm];
    gm++;
  }
  return `${gy}-${pad2(gm)}-${pad2(gDay + 1)}`;
}

/** Computes exact Gregorian YYYY-MM-DD & HH:MM range for quick date/time presets. */
export function datePresetRange(
  preset: Exclude<ExportDatePreset, 'custom'>,
  now: Date = new Date(),
): { dateFrom: string; timeFrom: string; dateTo: string; timeTo: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayIso = toIsoLocalDate(today);
  const currentTime = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;

  if (preset === 'all') {
    return { dateFrom: '', timeFrom: '00:00', dateTo: '', timeTo: '23:59' };
  }
  if (preset === 'today') {
    return { dateFrom: todayIso, timeFrom: '00:00', dateTo: todayIso, timeTo: '23:59' };
  }
  if (preset === 'yesterday') {
    const y = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const yIso = toIsoLocalDate(y);
    return { dateFrom: yIso, timeFrom: '00:00', dateTo: yIso, timeTo: '23:59' };
  }
  if (preset === 'last7') {
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    return { dateFrom: toIsoLocalDate(start), timeFrom: '00:00', dateTo: todayIso, timeTo: '23:59' };
  }
  if (preset === 'last30') {
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29);
    return { dateFrom: toIsoLocalDate(start), timeFrom: '00:00', dateTo: todayIso, timeTo: '23:59' };
  }
  // 'thisMonth' — first day of current Shamsi month through today
  const { jy, jm } = gregorianToJalaliParts(today);
  const monthStartIso = jalaliPartsToGregorianIso(jy, jm, 1);
  return { dateFrom: monthStartIso, timeFrom: '00:00', dateTo: todayIso, timeTo: currentTime };
}

export function createDefaultExportOptions(
  partialOrNow?: Partial<InvoiceExportOptions> | Date,
  nowArg?: Date,
): InvoiceExportOptions {
  const now = partialOrNow instanceof Date ? partialOrNow : (nowArg ?? new Date());
  const partial = partialOrNow instanceof Date ? undefined : partialOrNow;
  const base = datePresetRange('all', now);
  const inferredPreset: ExportDatePreset =
    partial?.preset ??
    (partial?.dateFrom || partial?.dateTo ? 'custom' : 'all');
  return {
    preset: inferredPreset,
    dateFrom: base.dateFrom,
    timeFrom: base.timeFrom,
    dateTo: base.dateTo,
    timeTo: base.timeTo,
    applyTimeDaily: false,
    paymentStatus: 'all',
    includeVoided: false,
    issuer: '',
    selectedIds: null,
    sortOrder: 'newest',
    format: 'story',
    theme: 'navy',
    density: 'normal',
    maxInvoicesPerPage: 'auto',
    customTitle: '',
    customSubtitle: '',
    customFooter: '',
    visibility: defaultExportVisibility(),
    ...partial,
  };
}

/** Masks a Persian name for public social stories (e.g. «علی رضایی» → «علی ر…»). */
export function maskPersianName(name?: string | null): string {
  const clean = String(name ?? '').trim();
  if (!clean) return 'مشتری';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return `${parts[0][0]}…`;
  }
  const first = parts[0];
  const restInitial = parts[1][0];
  return `${first} ${restInitial}…`;
}

export function resolveCustomerDisplayName(
  invoice: Invoice,
  visibility: Pick<InvoiceExportVisibility, 'showCustomerName' | 'maskCustomerName'>,
): string {
  if (!visibility.showCustomerName) return '';
  const raw = invoice.customerName?.trim() || 'مشتری حضوری';
  if (visibility.maskCustomerName && invoice.customerName?.trim()) {
    return maskPersianName(raw);
  }
  return raw;
}

export function invoicePrimaryPaymentMethod(invoice: Invoice): string {
  const methods = Array.from(
    new Set((invoice.payments ?? []).map((p) => p.method).filter(Boolean)),
  );
  if (!methods.length) return '';
  return methods.map((m) => paymentMethodLabel(m)).filter(Boolean).join(' + ');
}

function parseLocalDateAndTime(
  iso: string,
): { dateStr: string; timeStr: string; minutes: number; ms: number } | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const dateStr = toIsoLocalDate(date);
  const hours = date.getHours();
  const mins = date.getMinutes();
  const timeStr = `${pad2(hours)}:${pad2(mins)}`;
  return { dateStr, timeStr, minutes: hours * 60 + mins, ms: date.getTime() };
}

function parseHmToMinutes(hm: string, fallback: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hm ?? '').trim());
  if (!match) return fallback;
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  return h * 60 + m;
}

/** Pure filter + sort engine supporting exact Jalali dates, exact HH:MM hours, daily hours, status, issuer, and explicit ID selection. */
export function filterInvoicesForExport(
  invoices: Invoice[],
  options: InvoiceExportOptions,
): Invoice[] {
  const fromDate = options.dateFrom.trim();
  const toDate = options.dateTo.trim();
  const fromMin = parseHmToMinutes(options.timeFrom, 0);
  const toMin = parseHmToMinutes(options.timeTo, 23 * 60 + 59);
  const hasTimeWindow =
    Boolean(options.timeFrom && options.timeFrom !== '00:00') ||
    Boolean(options.timeTo && options.timeTo !== '23:59');
  const selectedSet = options.selectedIds ? new Set(options.selectedIds) : null;

  const filtered = invoices.filter((invoice) => {
    if (!options.includeVoided && invoice.status === 'voided') return false;
    if (options.paymentStatus !== 'all') {
      if (invoice.status === 'voided') return false;
      const debt = invoiceRemainingDebt(invoice);
      if (options.paymentStatus === 'paid' && !(invoice.paymentStatus === 'paid' || debt === 0)) {
        return false;
      }
      if (options.paymentStatus === 'partial' && invoice.paymentStatus !== 'partial') {
        return false;
      }
      if (options.paymentStatus === 'unpaid' && !(invoice.paymentStatus === 'unpaid' && debt > 0)) {
        return false;
      }
      if (options.paymentStatus === 'debtors' && debt <= 0) {
        return false;
      }
    }
    if (options.issuer && (invoice.issuedBy?.name ?? '') !== options.issuer) return false;
    if (selectedSet && !selectedSet.has(invoice.id)) return false;

    const parsed = parseLocalDateAndTime(invoice.issuedAt);
    if (!parsed) return !fromDate && !toDate;

    // Date boundary checks
    if (fromDate && parsed.dateStr < fromDate) return false;
    if (toDate && parsed.dateStr > toDate) return false;

    // Time boundary checks (single day, daily recurring hours, or exact start/end timestamp)
    if (hasTimeWindow) {
      const sameDay = Boolean(fromDate && toDate && fromDate === toDate);
      if (sameDay || options.applyTimeDaily || (!fromDate && !toDate)) {
        if (fromMin <= toMin) {
          if (parsed.minutes < fromMin || parsed.minutes > toMin) return false;
        } else {
          // Overnight shift (e.g. 16:00 to 10:00)
          if (parsed.minutes < fromMin && parsed.minutes > toMin) return false;
        }
      } else {
        const fromH = Math.floor(fromMin / 60);
        const fromM = fromMin % 60;
        const toH = Math.floor(toMin / 60);
        const toM = toMin % 60;
        if (fromDate) {
          const startBoundary = new Date(`${fromDate}T${pad2(fromH)}:${pad2(fromM)}:00`).getTime();
          if (!Number.isNaN(startBoundary) && parsed.ms < startBoundary) return false;
        }
        if (toDate) {
          const endBoundary = new Date(`${toDate}T${pad2(toH)}:${pad2(toM)}:59.999`).getTime();
          if (!Number.isNaN(endBoundary) && parsed.ms > endBoundary) return false;
        }
      }
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    const aNet = a.status === 'voided' ? 0 : invoiceNetAmount(a);
    const bNet = b.status === 'voided' ? 0 : invoiceNetAmount(b);
    const aMs = new Date(a.issuedAt).getTime() || 0;
    const bMs = new Date(b.issuedAt).getTime() || 0;
    switch (options.sortOrder) {
      case 'oldest':
        return aMs - bMs;
      case 'highest':
        return bNet - aNet;
      case 'lowest':
        return aNet - bNet;
      case 'newest':
      default:
        return bMs - aMs;
    }
  });
  return sorted;
}

export function computeExportSummary(invoices: Invoice[]): ExportSummaryStats {
  let activeCount = 0;
  let voidedCount = 0;
  let totalSales = 0;
  let totalPaid = 0;
  let totalDebt = 0;
  let totalDiscount = 0;
  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;
  let debtorCount = 0;

  for (const inv of invoices) {
    const isVoided = inv.status === 'voided';
    if (isVoided) {
      voidedCount += 1;
      continue;
    }
    activeCount += 1;
    const net = invoiceNetAmount(inv);
    const returned = invoiceReturnedTotal(inv);
    const discount = Number(inv.discount || 0) + returned;
    const paid = Number(inv.paidAmount || 0);
    const debt = Math.max(0, invoiceRemainingDebt(inv));
    totalSales += net;
    totalPaid += paid;
    totalDebt += debt;
    totalDiscount += discount;
    if (debt > 0) debtorCount += 1;
    if (inv.paymentStatus === 'paid' || debt === 0) paidCount += 1;
    else if (inv.paymentStatus === 'partial' || paid > 0) partialCount += 1;
    else unpaidCount += 1;
  }

  const count = invoices.length;
  return {
    count,
    activeCount,
    voidedCount,
    totalSales,
    totalPaid,
    totalDebt,
    totalDiscount,
    avgSale: activeCount > 0 ? Math.round(totalSales / activeCount) : 0,
    paidCount,
    partialCount,
    unpaidCount,
    debtorCount,
  };
}

export function formatJalaliShortDate(isoOrDate: string): string {
  const date =
    /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate) ? parseIsoDateSafe(isoOrDate) : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    day: 'numeric',
    month: 'long',
  }).format(date);
}

export function formatJalaliFullDate(isoDate: string): string {
  if (!isoDate) return '';
  const date = parseIsoDateSafe(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function formatLocalTimeFa(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('fa-IR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatTimeHmFa(hm: string): string {
  if (!hm) return '';
  const [h, m] = hm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return formatPersianNumber(hm);
  return formatPersianNumber(`${pad2(h)}:${pad2(m)}`);
}

export function formatRangeSubtitleFa(options: InvoiceExportOptions): string {
  if (options.customSubtitle?.trim()) return options.customSubtitle.trim();
  const fromDateFa = options.dateFrom ? formatJalaliFullDate(options.dateFrom) : '';
  const toDateFa = options.dateTo ? formatJalaliFullDate(options.dateTo) : '';
  const hasTime =
    (options.timeFrom && options.timeFrom !== '00:00') ||
    (options.timeTo && options.timeTo !== '23:59');

  let datePart = 'همهٔ فاکتورها';
  if (fromDateFa && toDateFa) {
    if (options.dateFrom === options.dateTo) {
      datePart = fromDateFa;
    } else {
      const fromYear = gregorianToJalaliParts(options.dateFrom).jy;
      const toYear = gregorianToJalaliParts(options.dateTo).jy;
      if (fromYear === toYear) {
        const fromShort = formatJalaliShortDate(options.dateFrom);
        datePart = `از ${fromShort} تا ${toDateFa}`;
      } else {
        datePart = `از ${fromDateFa} تا ${toDateFa}`;
      }
    }
  } else if (fromDateFa) {
    datePart = `از ${fromDateFa}`;
  } else if (toDateFa) {
    datePart = `تا ${toDateFa}`;
  }

  if (hasTime) {
    const timePart = `ساعت ${formatTimeHmFa(options.timeFrom || '00:00')} تا ${formatTimeHmFa(options.timeTo || '23:59')}`;
    return `${datePart} · ${timePart}`;
  }
  return datePart;
}

export function resolveExportTitleFa(options: InvoiceExportOptions): string {
  if (options.customTitle?.trim()) return options.customTitle.trim();
  if (options.preset === 'today') return 'گزارش فروش روزانه';
  if (options.preset === 'yesterday') return 'گزارش فروش دیروز';
  if (options.preset === 'last7') return 'گزارش فروش ۷ روز اخیر';
  if (options.preset === 'last30') return 'گزارش فروش ۳۰ روز اخیر';
  if (options.preset === 'thisMonth') return 'گزارش فروش ماه جاری';
  if (options.format === 'pdf') return 'گزارش بایگانی فاکتورها';
  return 'گزارش فاکتورهای فروش';
}

/** Computes how many invoice rows comfortably fit on one page/slide for the chosen format & settings. */
export function resolveInvoicesPerPage(options: InvoiceExportOptions): number {
  if (typeof options.maxInvoicesPerPage === 'number' && options.maxInvoicesPerPage > 0) {
    return options.maxInvoicesPerPage;
  }
  const v = options.visibility;
  let capacity: number;
  if (options.format === 'story') {
    capacity = options.density === 'compact' ? 14 : options.density === 'comfortable' ? 8 : 11;
  } else if (options.format === 'square') {
    capacity = options.density === 'compact' ? 7 : options.density === 'comfortable' ? 4 : 5;
  } else if (options.format === 'landscape') {
    capacity = options.density === 'compact' ? 6 : options.density === 'comfortable' ? 3 : 4;
  } else {
    // A4 PDF
    capacity = options.density === 'compact' ? 22 : options.density === 'comfortable' ? 12 : 17;
  }
  if (v.showItems) capacity = Math.max(2, Math.floor(capacity * 0.65));
  if (!v.showStoreHeader && !v.showSummaryKpis) capacity += 2;
  return Math.max(2, capacity);
}

export function chunkInvoicesForExport(
  invoices: Invoice[],
  options: InvoiceExportOptions,
): Invoice[][] {
  const perPage = resolveInvoicesPerPage(options);
  if (!invoices.length) return [[]];
  const pages: Invoice[][] = [];
  for (let i = 0; i < invoices.length; i += perPage) {
    pages.push(invoices.slice(i, i + perPage));
  }
  return pages;
}

export function paymentMethodLabel(method?: string | null): string {
  if (!method) return '';
  return PAYMENT_METHODS.find((m) => m.value === method)?.label ?? method;
}

export function paymentStatusLabelFa(invoice: Invoice): string {
  if (invoice.status === 'voided') return STATUS_LABELS.voided;
  return STATUS_LABELS[invoice.paymentStatus] ?? invoice.paymentStatus;
}

/** Builds an archive UTF-8 BOM CSV honoring the exact same visibility toggles & time filter. */
export function buildArchiveCsv(
  invoices: Invoice[],
  optionsOrVisibility: InvoiceExportOptions | InvoiceExportVisibility,
  brand: StoreExportBrand = DEFAULT_STORE_BRAND,
): string {
  const isFullOptions = 'visibility' in optionsOrVisibility;
  const v: InvoiceExportVisibility = isFullOptions
    ? optionsOrVisibility.visibility
    : optionsOrVisibility;
  const options: InvoiceExportOptions = isFullOptions
    ? optionsOrVisibility
    : createDefaultExportOptions({ visibility: v });

  const csvCell = (value: unknown) => {
    const text = String(value ?? '').replace(/\r?\n/g, ' ');
    return /^[=+\-@]/.test(text) ? `'${text}` : `"${text.replaceAll('"', '""')}"`;
  };

  const headers: string[] = [];
  if (v.showRowIndex) headers.push('ردیف');
  if (v.showInvoiceNumber) headers.push('شماره فاکتور');
  if (v.showCustomerName) headers.push('نام خریدار');
  if (v.showCustomerMobile) headers.push('موبایل خریدار');
  if (v.showDate) headers.push('تاریخ');
  if (v.showTime) headers.push('ساعت');
  if (v.showItemCount) headers.push('تعداد اقلام');
  if (v.showItems) headers.push('اقلام فاکتور');
  if (v.showTotal) headers.push('مبلغ کل (ریال)');
  if (v.showDiscount) headers.push('تخفیف (ریال)');
  if (v.showPaid) headers.push('دریافتی (ریال)');
  if (v.showDebt) headers.push('مانده بدهی (ریال)');
  if (v.showPaymentStatus) headers.push('وضعیت پرداخت');
  if (v.showPaymentMethod) headers.push('روش پرداخت');
  if (v.showIssuer) headers.push('صادرکننده');

  const bodyLines: string[] = [];
  if (isFullOptions) {
    const brandParts = v.showStoreHeader
      ? [brand.name, brand.phone, brand.address].filter(Boolean)
      : [];
    const brandSuffix = brandParts.length ? ` | ${brandParts.join(' · ')}` : '';
    const metaTitle = `${resolveExportTitleFa(options)} | ${formatRangeSubtitleFa(options)}${brandSuffix}`;
    bodyLines.push(csvCell(metaTitle));
  }
  if (headers.length) bodyLines.push(headers.map(csvCell).join(','));

  invoices.forEach((invoice, index) => {
    const row: unknown[] = [];
    const net = invoice.status === 'voided' ? 0 : invoiceNetAmount(invoice);
    const returned = invoiceReturnedTotal(invoice);
    const debt = invoice.status === 'voided' ? 0 : invoiceRemainingDebt(invoice);
    const paid = invoice.status === 'voided' ? 0 : Number(invoice.paidAmount || 0);
    const itemsText = (invoice.items ?? [])
      .map((it) => `${it.productName} (${formatPersianNumber(it.quantity)})`)
      .join('، ');

    if (v.showRowIndex) row.push(index + 1);
    if (v.showInvoiceNumber) row.push(invoice.number);
    if (v.showCustomerName) row.push(resolveCustomerDisplayName(invoice, v));
    if (v.showCustomerMobile) row.push(normalizeIranMobileInput(invoice.customerMobile ?? ''));
    if (v.showDate) row.push(formatJalaliShortDate(invoice.issuedAt));
    if (v.showTime) row.push(formatLocalTimeFa(invoice.issuedAt));
    if (v.showItemCount) row.push(invoice.itemCount ?? invoice.items?.length ?? 0);
    if (v.showItems) row.push(itemsText);
    if (v.showTotal) row.push(net);
    if (v.showDiscount) row.push(Number(invoice.discount || 0) + returned);
    if (v.showPaid) row.push(paid);
    if (v.showDebt) row.push(debt);
    if (v.showPaymentStatus) row.push(paymentStatusLabelFa(invoice));
    if (v.showPaymentMethod) row.push(invoicePrimaryPaymentMethod(invoice));
    if (v.showIssuer) row.push(invoice.issuedBy?.name ?? '');

    if (row.length) bodyLines.push(row.map(csvCell).join(','));
  });

  const summary = computeExportSummary(invoices);
  if (v.showSummaryKpis) {
    bodyLines.push('');
    const summaryParts: string[] = [];
    if (v.showKpiCount) summaryParts.push(`تعداد: ${formatPersianNumber(summary.count)}`);
    if (v.showKpiTotalSales)
      summaryParts.push(`جمع فروش: ${formatPersianNumber(summary.totalSales)} ریال`);
    if (v.showKpiTotalPaid)
      summaryParts.push(`دریافتی: ${formatPersianNumber(summary.totalPaid)} ریال`);
    if (v.showKpiTotalDebt)
      summaryParts.push(`مانده بدهی: ${formatPersianNumber(summary.totalDebt)} ریال`);
    if (summaryParts.length) bodyLines.push(summaryParts.map(csvCell).join(','));
  }

  return `\uFEFF${bodyLines.join('\r\n')}`;
}

export type PdfJpegPageInput = {
  width: number;
  height: number;
  jpegBytes: Uint8Array;
};

/**
 * Pure PDF 1.4 binary builder embedding baseline JPEG pages (/DCTDecode).
 * Produces a 100% ISO 32000-1 compliant multi-page A4 PDF with zero external dependencies,
 * guaranteeing perfect connected RTL Persian rendering via canvas + Vazirmatn.
 */
export function buildPdfFromJpegs(pages: PdfJpegPageInput[]): Blob {
  const safePages = pages.length ? pages : [];
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLength = 0;

  const pushBytes = (data: Uint8Array) => {
    chunks.push(data);
    byteLength += data.byteLength;
  };
  const pushAscii = (text: string) => {
    pushBytes(encoder.encode(text));
  };
  const startObj = (id: number) => {
    offsets[id] = byteLength;
    pushAscii(`${id} 0 obj\n`);
  };
  const endObj = () => {
    pushAscii('\nendobj\n');
  };

  pushAscii('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const pageObjIds: number[] = [];
  for (let i = 0; i < safePages.length; i += 1) {
    pageObjIds.push(3 + i * 3);
  }

  startObj(1);
  pushAscii('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  const kidsStr = pageObjIds.map((id) => `${id} 0 R`).join(' ');
  startObj(2);
  pushAscii(
    `<< /Type /Pages /Kids [ ${kidsStr} ] /Count ${safePages.length} /MediaBox [ 0 0 595.28 841.89 ] >>`,
  );
  endObj();

  safePages.forEach((page, index) => {
    const pageId = 3 + index * 3;
    const imgId = 4 + index * 3;
    const contId = 5 + index * 3;
    const pw = 595.28;
    const ph = 841.89;
    const drawCmd = `q\n${pw} 0 0 ${ph} 0 0 cm\n/Im0 Do\nQ\n`;
    const drawBytes = encoder.encode(drawCmd);

    startObj(pageId);
    pushAscii(
      `<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 ${pw} ${ph} ] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contId} 0 R >>`,
    );
    endObj();

    startObj(imgId);
    pushAscii(
      `<< /Type /XObject /Subtype /Image /Width ${Math.max(1, Math.round(page.width))} /Height ${Math.max(1, Math.round(page.height))} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.byteLength} >>\nstream\n`,
    );
    pushBytes(page.jpegBytes);
    pushAscii('\nendstream');
    endObj();

    startObj(contId);
    pushAscii(`<< /Length ${drawBytes.byteLength} >>\nstream\n`);
    pushBytes(drawBytes);
    pushAscii('endstream');
    endObj();
  });

  const totalObjs = 2 + safePages.length * 3;
  const xrefOffset = byteLength;
  pushAscii(`xref\n0 ${totalObjs + 1}\n`);
  pushAscii('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjs; id += 1) {
    pushAscii(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`);
  }
  pushAscii(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const merged = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    merged.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return new Blob([merged.buffer], { type: 'application/pdf' });
}

export function exportFilename(
  format: ExportOutputFormat,
  ext: string,
  options: InvoiceExportOptions,
  now: Date = new Date(),
): string {
  const stamp = toIsoLocalDate(now);
  const from = options.dateFrom || stamp;
  const to = options.dateTo && options.dateTo !== options.dateFrom ? `_to_${options.dateTo}` : '';
  return `invoices-${format}-${from}${to}.${ext}`;
}
