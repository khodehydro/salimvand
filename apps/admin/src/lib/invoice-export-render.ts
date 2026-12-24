import { formatPersianNumber } from '@salimvand/shared';
import {
  invoiceNetAmount,
  invoiceRemainingDebt,
  invoiceReturnedTotal,
  type Invoice,
} from '../pages/invoices/InvoiceShared';
import {
  buildPdfFromJpegs,
  computeExportSummary,
  EXPORT_FORMAT_META,
  formatJalaliShortDate,
  formatLocalTimeFa,
  formatRangeSubtitleFa,
  invoicePrimaryPaymentMethod,
  paymentStatusLabelFa,
  resolveCustomerDisplayName,
  resolveExportTitleFa,
  type ExportOutputFormat,
  type InvoiceExportOptions,
  type InvoiceExportVisibility,
  type StoreExportBrand,
} from './invoice-export';

type ThemePalette = {
  bgTop: string;
  bgBottom: string;
  headerBand: string;
  cardBg: string;
  cardBorder: string;
  rowAltBg: string;
  rowBorder: string;
  titleText: string;
  primaryText: string;
  secondaryText: string;
  mutedText: string;
  accent: string;
  accentSoft: string;
  okText: string;
  okBg: string;
  warnText: string;
  warnBg: string;
  dangerText: string;
  dangerBg: string;
  chipBg: string;
  chipText: string;
  isDark: boolean;
};

const PALETTES: Record<InvoiceExportOptions['theme'], ThemePalette> = {
  navy: {
    bgTop: '#04121f',
    bgBottom: '#0d2b4b',
    headerBand: 'rgba(255,255,255,0.09)',
    cardBg: 'rgba(255,255,255,0.065)',
    cardBorder: 'rgba(127,181,234,0.22)',
    rowAltBg: 'rgba(255,255,255,0.035)',
    rowBorder: 'rgba(255,255,255,0.12)',
    titleText: '#ffffff',
    primaryText: '#f3f8ff',
    secondaryText: '#c2d5e8',
    mutedText: '#8ca6c0',
    accent: '#5ea9f5',
    accentSoft: 'rgba(94,169,245,0.18)',
    okText: '#4ade9a',
    okBg: 'rgba(62,207,142,0.18)',
    warnText: '#f5be63',
    warnBg: 'rgba(240,180,84,0.18)',
    dangerText: '#ff8589',
    dangerBg: 'rgba(255,122,127,0.20)',
    chipBg: 'rgba(255,255,255,0.12)',
    chipText: '#e5f0fb',
    isDark: true,
  },
  emerald: {
    bgTop: '#051c17',
    bgBottom: '#0b3b32',
    headerBand: 'rgba(255,255,255,0.09)',
    cardBg: 'rgba(255,255,255,0.065)',
    cardBorder: 'rgba(224,180,106,0.26)',
    rowAltBg: 'rgba(255,255,255,0.035)',
    rowBorder: 'rgba(224,180,106,0.18)',
    titleText: '#fffaf0',
    primaryText: '#f0f9f6',
    secondaryText: '#c4ded6',
    mutedText: '#90b4aa',
    accent: '#e3b86c',
    accentSoft: 'rgba(227,184,108,0.18)',
    okText: '#5ee3a8',
    okBg: 'rgba(94,227,168,0.18)',
    warnText: '#f6ca76',
    warnBg: 'rgba(246,202,118,0.18)',
    dangerText: '#ff9094',
    dangerBg: 'rgba(255,144,148,0.20)',
    chipBg: 'rgba(255,255,255,0.12)',
    chipText: '#f5efe2',
    isDark: true,
  },
  light: {
    bgTop: '#f7fafd',
    bgBottom: '#e8f0f9',
    headerBand: '#0d2b4b',
    cardBg: '#ffffff',
    cardBorder: '#d5e1ee',
    rowAltBg: '#f5f9fd',
    rowBorder: '#dce7f3',
    titleText: '#0b1c2f',
    primaryText: '#0b1c2f',
    secondaryText: '#425c78',
    mutedText: '#6b829c',
    accent: '#0d2b4b',
    accentSoft: '#e6f0fb',
    okText: '#0d854c',
    okBg: '#e3f5ea',
    warnText: '#a86908',
    warnBg: '#fdf0d9',
    dangerText: '#c8383c',
    dangerBg: '#fbe7e8',
    chipBg: '#eef3f9',
    chipText: '#0d2b4b',
    isDark: false,
  },
  archive: {
    bgTop: '#ffffff',
    bgBottom: '#ffffff',
    headerBand: '#0d2b4b',
    cardBg: '#f7fafd',
    cardBorder: '#d5e0ec',
    rowAltBg: '#f2f7fc',
    rowBorder: '#d5e0ec',
    titleText: '#0b1c2f',
    primaryText: '#0b1c2f',
    secondaryText: '#425872',
    mutedText: '#6b8098',
    accent: '#0d2b4b',
    accentSoft: '#eaf1f9',
    okText: '#0b7f49',
    okBg: '#e3f5ea',
    warnText: '#9a6208',
    warnBg: '#fdf0d9',
    dangerText: '#bd3135',
    dangerBg: '#fbe7e8',
    chipBg: '#eef3f9',
    chipText: '#0d2b4b',
    isDark: false,
  },
};

let cachedFontsPromise: Promise<unknown> | null = null;

export async function ensureVazirmatnFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  if (!cachedFontsPromise) {
    cachedFontsPromise = Promise.all([
      document.fonts.load('400 24px Vazirmatn').catch(() => []),
      document.fonts.load('600 24px Vazirmatn').catch(() => []),
      document.fonts.load('700 24px Vazirmatn').catch(() => []),
    ]);
  }
  await cachedFontsPromise;
}

export async function loadBrandLogo(logoUrl?: string): Promise<HTMLImageElement | null> {
  if (!logoUrl || typeof window === 'undefined' || typeof Image === 'undefined') return null;
  const trimmed = logoUrl.trim();
  if (!trimmed) return null;
  if (!/^(\/|https?:\/\/)/i.test(trimmed)) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    }, 4000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img.naturalWidth ? img : null);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = trimmed;
  });
}

function rial(value: number): string {
  return `${new Intl.NumberFormat('fa-IR').format(Math.round(value || 0))} ریال`;
}

/**
 * Deterministic text width estimator (slightly conservative for Vazirmatn/Tahoma)
 * used for exact layout planning & pagination even before a canvas context exists.
 */
export function estimateTextWidth(text: string, fontSize: number, weight = 400): number {
  if (!text) return 0;
  const boldFactor = weight >= 700 ? 1.06 : 1;
  let units = 0;
  for (const ch of text) {
    if (ch === ' ') units += 0.34;
    else if (/[\u0600-\u06FF]/.test(ch)) units += 0.57;
    else if (/[0-9۰-۹]/.test(ch)) units += 0.56;
    else units += 0.54;
  }
  return units * fontSize * boldFactor;
}

/**
 * Wraps text into balanced lines fitting maxWidth WITHOUT truncating away content.
 * Preserves the complete store address across multiple lines.
 */
export function wrapTextLines(
  measureWidth: (text: string) => number,
  text: string,
  maxWidth: number,
  maxLines = 4,
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  // Split on whitespace and also after Persian/Latin punctuation separators when words are long
  const words = clean
    .replace(/([،؛·|])/g, '$1 ')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return [];

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || measureWidth(candidate) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);

  if (lines.length <= maxLines) return lines;
  return lines.slice(0, maxLines);
}

export type FixedColumnKey =
  | 'index'
  | 'invoiceNo'
  | 'customer'
  | 'datetime'
  | 'status'
  | 'amount';

export type FixedColumnTrack = {
  key: FixedColumnKey;
  label: string;
  x: number;
  width: number;
  align: 'right' | 'center' | 'left';
};

export type FixedColumnLayoutResult = {
  tracks: FixedColumnTrack[];
  colGap: number;
  innerW: number;
  rowPadX: number;
};

/**
 * Computes STRICT FIXED X-COORDINATES AND WIDTHS for every visible column.
 * Calculated ONCE for the entire document so long customer names, invoice numbers,
 * or prices NEVER shift neighboring columns (especially the payment status column).
 */
export function resolveFixedColumnTracks(args: {
  format: ExportOutputFormat;
  contentW: number;
  s: number;
  visibility: InvoiceExportVisibility;
}): FixedColumnLayoutResult {
  const { format, contentW, s, visibility: v } = args;
  const isLandscape = format === 'landscape';
  const isPdf = format === 'pdf';
  const isStory = format === 'story';

  const rowPadX = Math.round((isLandscape ? 12 : isStory ? 15 : 14) * s);
  const innerW = Math.max(Math.round(260 * s), contentW - rowPadX * 2);
  const colGap = Math.round((isLandscape ? 8 : 11) * s);

  type ColSpec = {
    key: FixedColumnKey;
    label: string;
    align: 'right' | 'center' | 'left';
  };

  const specs: ColSpec[] = [];
  if (v.showRowIndex) {
    specs.push({ key: 'index', label: 'ردیف', align: 'center' });
  }
  if (v.showInvoiceNumber) {
    specs.push({ key: 'invoiceNo', label: 'شماره فاکتور', align: 'right' });
  }
  if (v.showCustomerName || v.showCustomerMobile) {
    specs.push({ key: 'customer', label: 'خریدار', align: 'right' });
  }
  if (v.showDate || v.showTime || v.showItemCount || v.showIssuer) {
    const dtLabel =
      !v.showDate && !v.showTime && !v.showItemCount && v.showIssuer
        ? 'صادرکننده'
        : 'تاریخ و ساعت';
    specs.push({ key: 'datetime', label: dtLabel, align: 'right' });
  }
  if (v.showPaymentStatus) {
    specs.push({ key: 'status', label: 'وضعیت پرداخت', align: 'center' });
  }
  if (v.showTotal || v.showDebt || v.showPaid || v.showDiscount || v.showPaymentMethod) {
    const amtLabel = v.showTotal ? 'مبلغ کل' : 'مالی';
    // In RTL, right-aligning inside a fixed column aligns the unit «ریال» and sub-lines vertically on every row!
    specs.push({ key: 'amount', label: amtLabel, align: 'right' });
  }

  // Fallback if user unchecked EVERY per-invoice field so canvas still renders cleanly
  if (!specs.length) {
    specs.push({ key: 'customer', label: 'شرح ردیف', align: 'right' });
  }

  const totalGaps = colGap * Math.max(0, specs.length - 1);
  const netW = Math.max(Math.round(180 * s), innerW - totalGaps);
  const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

  const widths: Record<FixedColumnKey, number> = {
    index: 0,
    invoiceNo: 0,
    customer: 0,
    datetime: 0,
    status: 0,
    amount: 0,
  };

  for (const spec of specs) {
    if (spec.key === 'index') {
      widths.index = clamp(
        Math.round((isLandscape ? 32 : isStory ? 40 : 38) * s),
        Math.round(26 * s),
        Math.round(netW * 0.085),
      );
    } else if (spec.key === 'status') {
      // Fixed, stable width so «پرداخت کامل» / «پرداخت‌نشده» ALWAYS sit on the exact same X!
      const minSt = Math.round((isLandscape ? 104 : 122) * s);
      const maxSt = Math.round((isLandscape ? 132 : 148) * s);
      widths.status = clamp(Math.round(netW * 0.152), minSt, maxSt);
    } else if (spec.key === 'amount') {
      const minAmt = Math.round((isLandscape ? 176 : 198) * s);
      const maxAmt = Math.round((isLandscape ? 245 : isPdf ? 286 : 265) * s);
      widths.amount = clamp(Math.round(netW * 0.252), minAmt, maxAmt);
    } else if (spec.key === 'invoiceNo') {
      const minInv = Math.round((isLandscape ? 124 : 134) * s);
      const maxInv = Math.round((isLandscape ? 168 : 184) * s);
      widths.invoiceNo = clamp(Math.round(netW * 0.165), minInv, maxInv);
    } else if (spec.key === 'datetime') {
      const ratio = isLandscape || isPdf ? 0.188 : 0.162;
      const minDt = Math.round((isLandscape ? 132 : 118) * s);
      const maxDt = Math.round((isLandscape ? 212 : isPdf ? 204 : 166) * s);
      widths.datetime = clamp(Math.round(netW * ratio), minDt, maxDt);
    } else if (spec.key === 'customer') {
      // Filled with remaining netW right below
      widths.customer = 0;
    }
  }

  const assignedNonCustomer = specs
    .filter((sp) => sp.key !== 'customer')
    .reduce((sum, sp) => sum + widths[sp.key], 0);

  const hasCustomer = specs.some((sp) => sp.key === 'customer');
  if (hasCustomer) {
    widths.customer = Math.max(Math.round(108 * s), netW - assignedNonCustomer);
  }

  // Normalize widths so sum(widths) === netW EXACTLY (no overflow, no wasted strip)
  let totalAssigned = specs.reduce((sum, sp) => sum + widths[sp.key], 0);
  const flexKeys: FixedColumnKey[] = specs
    .map((sp) => sp.key)
    .filter((k) => k !== 'index' && k !== 'status');
  const distKeys = flexKeys.length ? flexKeys : specs.map((sp) => sp.key);

  if (totalAssigned < netW) {
    let leftover = netW - totalAssigned;
    const share = Math.floor(leftover / distKeys.length);
    for (const key of distKeys) {
      widths[key] += share;
      leftover -= share;
    }
    if (leftover > 0) {
      const firstKey = distKeys[0];
      widths[firstKey] += leftover;
    }
  } else if (totalAssigned > netW) {
    const excess = totalAssigned - netW;
    const reducible = distKeys.reduce((sum, k) => sum + widths[k], 0);
    if (reducible > 0) {
      let toTrim = excess;
      for (let i = 0; i < distKeys.length; i += 1) {
        const key = distKeys[i];
        const cut =
          i === distKeys.length - 1
            ? Math.min(toTrim, Math.max(0, widths[key] - Math.round(70 * s)))
            : Math.min(
                toTrim,
                Math.round((widths[key] / reducible) * excess),
                Math.max(0, widths[key] - Math.round(70 * s)),
              );
        widths[key] -= cut;
        toTrim -= cut;
      }
      // If still over, trim status proportionally down to safe min
      if (toTrim > 0 && widths.status > Math.round(90 * s)) {
        const stCut = Math.min(toTrim, widths.status - Math.round(90 * s));
        widths.status -= stCut;
        toTrim -= stCut;
      }
    }
  }

  // Lay out strictly RTL (right -> left) with immutable X coordinates!
  let cursorRight = rowPadX + innerW;
  const tracks: FixedColumnTrack[] = [];
  for (const spec of specs) {
    const width = Math.max(Math.round(40 * s), widths[spec.key]);
    const x = cursorRight - width;
    tracks.push({
      key: spec.key,
      label: spec.label,
      x,
      width,
      align: spec.align,
    });
    cursorRight = x - colGap;
  }

  return { tracks, colGap, innerW, rowPadX };
}

export type ExportLayoutPlan = {
  W: number;
  H: number;
  s: number;
  padX: number;
  padTop: number;
  padBottom: number;
  contentW: number;
  headerEndY: number;
  addressLines: string[];
  addressFontSize: number;
  addressLineH: number;
  listHeaderH: number;
  rowsStartY: number;
  rowsBottomLimitY: number;
  rowsAvailableH: number;
  footerDividerY: number;
  footerTextY: number;
  footerTotalH: number;
  rowH: number;
  rowGap: number;
  itemsStripH: number;
  rowsPerPage: number;
  columns: FixedColumnLayoutResult;
};

/**
 * Pure layout calculator that measures header (including full wrapped store address),
 * title, date-range pill, KPI grid, fixed-column header, and footer safety zone to compute
 * exact available vertical space and guaranteed non-overlapping pagination.
 */
export function computeInvoiceExportLayout(args: {
  options: InvoiceExportOptions;
  brand: StoreExportBrand;
  scale?: number;
  measureWidth?: (text: string, fontSize: number, weight?: number) => number;
}): ExportLayoutPlan {
  const { options, brand, scale = 1 } = args;
  const measure =
    args.measureWidth ?? ((text: string, fontSize: number, weight = 400) => estimateTextWidth(text, fontSize, weight));

  const [fullW, fullH] = EXPORT_FORMAT_META[options.format].dimensions;
  const W = Math.max(360, Math.round(fullW * scale));
  const H = Math.max(360, Math.round(fullH * scale));
  const s = W / fullW;

  const v = options.visibility;
  const isStory = options.format === 'story';
  const isSquare = options.format === 'square';
  const isLandscape = options.format === 'landscape';
  const isPdf = options.format === 'pdf';

  const padX = Math.round((isStory ? 52 : isPdf ? 54 : isLandscape ? 38 : 44) * s);
  const padTop = Math.round((isStory ? 104 : isSquare ? 46 : isLandscape ? 28 : 50) * s);
  const padBottom = Math.round((isStory ? 140 : isSquare ? 44 : isLandscape ? 28 : 46) * s);
  const contentW = W - padX * 2;

  let cursorY = padTop;

  /* 1) Header (Store name + phone + FULL wrapped store address, never truncated!) */
  let addressLines: string[] = [];
  const addressFontSize = isLandscape ? 12.5 : isSquare ? 14.5 : isStory ? 16.5 : 15;
  const addressLineH = Math.round((isLandscape ? 18 : isSquare ? 21 : isStory ? 25 : 22) * s);

  if (v.showStoreHeader) {
    const nameH = Math.round((isLandscape ? 30 : isSquare ? 36 : isStory ? 46 : 40) * s);
    const logoBox = Math.round((isLandscape ? 38 : isSquare ? 46 : isStory ? 58 : 50) * s);
    const brandName = brand.name || 'فروشگاه لوازم یدکی سلیم‌وند';
    const nameFont = isLandscape ? 20 : isSquare ? 24 : isStory ? 28 : 26;
    const storeTextW = Math.max(
      Math.round(160 * s),
      contentW - logoBox - Math.round(16 * s),
    );

    let headerContentH = Math.max(logoBox, nameH);
    const phoneText = [brand.phone?.trim() ? `تلفن: ${brand.phone.trim()}` : '', brand.instagram?.trim() ? `@${brand.instagram.trim().replace(/^@/, '')}` : '']
      .filter(Boolean)
      .join('  ·  ');
    const phoneH = phoneText ? Math.round((isLandscape ? 20 : isSquare ? 23 : isStory ? 28 : 25) * s) : 0;
    if (phoneH > 0) {
      headerContentH = Math.max(headerContentH, nameH + phoneH + Math.round(4 * s));
    }

    cursorY += headerContentH + Math.round(4 * s);

    const rawAddress = brand.address?.trim() || '';
    if (rawAddress) {
      const fullAddrText = `آدرس: ${rawAddress}`;
      addressLines = wrapTextLines(
        (t) => measure(t, addressFontSize * s, 400),
        fullAddrText,
        contentW,
        4,
      );
      if (addressLines.length) {
        cursorY += Math.round(6 * s) + addressLines.length * addressLineH;
      }
    }
    cursorY += Math.round((isLandscape ? 8 : 12) * s);
  }
  const headerEndY = cursorY;

  /* 2) Report Title & Date-Range Pill */
  const titleText = resolveExportTitleFa(options);
  const titleFont = isLandscape ? 26 : isSquare ? 32 : isStory ? 42 : 34;
  const titleW = Math.min(measure(titleText, titleFont * s, 800), contentW);
  const titleLines = titleW > contentW ? 2 : 1;
  const titleLineH = Math.round((isLandscape ? 34 : isSquare ? 44 : isStory ? 58 : 46) * s);
  cursorY += titleLines * titleLineH;

  if (v.showDateRange) {
    const rangeText = formatRangeSubtitleFa(options);
    const rangeFont = isLandscape ? 13 : isSquare ? 15.5 : isStory ? 18 : 15.5;
    const rangeMaxInnerW = contentW - Math.round(32 * s);
    const rangeLines = wrapTextLines(
      (t) => measure(t, rangeFont * s, 600),
      rangeText,
      rangeMaxInnerW,
      2,
    );
    const rangeLineH = Math.round((isLandscape ? 20 : isSquare ? 23 : isStory ? 28 : 23) * s);
    const pillH = Math.round(
      Math.max(isLandscape ? 28 : isSquare ? 34 : isStory ? 40 : 34, rangeLines.length * rangeLineH + 10 * s),
    );
    cursorY += pillH + Math.round((isLandscape ? 10 : 16) * s);
  } else {
    cursorY += Math.round(8 * s);
  }

  /* 3) Summary KPI Strip */
  let kpiCount = 0;
  if (v.showSummaryKpis) {
    if (v.showKpiCount) kpiCount += 1;
    if (v.showKpiTotalSales) kpiCount += 1;
    if (v.showKpiTotalPaid) kpiCount += 1;
    if (v.showKpiTotalDebt) kpiCount += 1;
    if (v.showKpiAvg) kpiCount += 1;
  }
  if (kpiCount > 0) {
    const kpiH = Math.round((isLandscape ? 54 : isSquare ? 68 : isStory ? 90 : 72) * s);
    const kpiGap = Math.round((isLandscape ? 8 : 12) * s);
    let kpiRows = 1;
    if (isLandscape || isPdf) {
      kpiRows = 1;
    } else if (isSquare) {
      kpiRows = kpiCount <= 3 ? 1 : 2;
    } else {
      // Story: up to 3 on row 1, 4-5 splits cleanly into 2 balanced rows
      kpiRows = kpiCount <= 3 ? 1 : 2;
    }
    cursorY += kpiRows * kpiH + (kpiRows - 1) * kpiGap + Math.round((isLandscape ? 10 : 16) * s);
  }

  /* 4) Footer Safe Zone (guarantees ZERO overlap with last invoice row!) */
  const hasFooterBar = v.showFooter || v.showPageNumber;
  const footerDividerGap = Math.round((isStory ? 26 : isSquare ? 16 : 12) * s);
  const footerBarH = hasFooterBar ? Math.round((isStory ? 42 : isSquare ? 32 : 26) * s) : Math.round(8 * s);
  const footerDividerY = H - padBottom - footerBarH;
  const footerTextY = footerDividerY + Math.round((isStory ? 23 : 18) * s);
  const footerTotalH = footerDividerGap + footerBarH;

  /* 5) Fixed-Column Header Bar */
  const listHeaderH = Math.round((isLandscape ? 28 : isSquare ? 34 : isStory ? 38 : 34) * s);
  const rowsStartY = cursorY + listHeaderH + Math.round((isLandscape ? 6 : 10) * s);
  const rowsBottomLimitY = Math.max(rowsStartY + Math.round(90 * s), H - padBottom - footerTotalH);
  const rowsAvailableH = Math.max(Math.round(90 * s), rowsBottomLimitY - rowsStartY);

  /* 6) Row height & gap for chosen format + density + showItems */
  const hasItems = v.showItems;
  const itemsStripH = hasItems ? Math.round((isLandscape ? 22 : isSquare ? 28 : isStory ? 32 : 24) * s) : 0;
  const baseRowH = isLandscape
    ? hasItems
      ? 74
      : 54
    : isSquare
      ? hasItems
        ? options.density === 'compact'
          ? 96
          : options.density === 'comfortable'
            ? 112
            : 104
        : options.density === 'compact'
          ? 68
          : options.density === 'comfortable'
            ? 84
            : 76
      : isStory
        ? hasItems
          ? options.density === 'compact'
            ? 118
            : options.density === 'comfortable'
              ? 148
              : 132
          : options.density === 'compact'
            ? 82
            : options.density === 'comfortable'
              ? 108
              : 94
        : // A4 PDF
          hasItems
          ? options.density === 'compact'
            ? 76
            : options.density === 'comfortable'
              ? 96
              : 86
          : options.density === 'compact'
            ? 50
            : options.density === 'comfortable'
              ? 68
              : 58;

  const rowH = Math.round(baseRowH * s);
  const rowGap = Math.round(
    (isLandscape
      ? 7
      : isPdf
        ? options.density === 'compact'
          ? 5
          : 7
        : options.density === 'compact'
          ? 8
          : options.density === 'comfortable'
            ? 13
            : 10) * s,
  );

  const naturalFit = Math.max(1, Math.floor((rowsAvailableH + rowGap) / (rowH + rowGap)));
  const rowsPerPage =
    typeof options.maxInvoicesPerPage === 'number' && options.maxInvoicesPerPage > 0
      ? Math.max(1, Math.min(options.maxInvoicesPerPage, naturalFit))
      : naturalFit;

  const columns = resolveFixedColumnTracks({
    format: options.format,
    contentW,
    s,
    visibility: v,
  });

  return {
    W,
    H,
    s,
    padX,
    padTop,
    padBottom,
    contentW,
    headerEndY,
    addressLines,
    addressFontSize,
    addressLineH,
    listHeaderH,
    rowsStartY,
    rowsBottomLimitY,
    rowsAvailableH,
    footerDividerY,
    footerTextY,
    footerTotalH,
    rowH,
    rowGap,
    itemsStripH,
    rowsPerPage,
    columns,
  };
}

/**
 * Paginates invoices dynamically using exact header/address/KPI/footer measurements
 * so EVERY slide and A4 PDF page is guaranteed to fit cleanly without footer overlap.
 */
export function paginateInvoicesForExport(
  invoices: Invoice[],
  options: InvoiceExportOptions,
  brand: StoreExportBrand,
): Invoice[][] {
  if (!invoices.length) return [[]];
  const plan = computeInvoiceExportLayout({ options, brand, scale: 1 });
  const perPage = Math.max(1, plan.rowsPerPage);
  const pages: Invoice[][] = [];
  for (let i = 0; i < invoices.length; i += perPage) {
    pages.push(invoices.slice(i, i + perPage));
  }
  return pages;
}

function formatInvoiceNoLabel(rawNumber: string | number): string {
  const str = String(rawNumber ?? '').trim();
  if (!str) return '';
  if (/[A-Za-z]/.test(str)) return formatPersianNumber(str);
  return `فاکتور ${formatPersianNumber(str)}`;
}

export function renderInvoiceExportCanvas(args: {
  invoices: Invoice[];
  allInvoices: Invoice[];
  options: InvoiceExportOptions;
  brand: StoreExportBrand;
  pageIndex: number;
  pageCount: number;
  startRowOffset: number;
  scale?: number;
  logoImage?: HTMLImageElement | null;
}): HTMLCanvasElement {
  const {
    invoices,
    allInvoices,
    options,
    brand,
    pageIndex,
    pageCount,
    startRowOffset,
    scale = 1,
    logoImage = null,
  } = args;

  const [fullW, fullH] = EXPORT_FORMAT_META[options.format].dimensions;
  const W = Math.max(360, Math.round(fullW * scale));
  const H = Math.max(360, Math.round(fullH * scale));
  const s = W / fullW;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('مرورگر از ساخت تصویر پشتیبانی نمی‌کند');

  const pal = PALETTES[options.theme];
  const v = options.visibility;
  const isStory = options.format === 'story';
  const isSquare = options.format === 'square';
  const isLandscape = options.format === 'landscape';
  const isPdf = options.format === 'pdf';

  const padX = Math.round((isStory ? 52 : isPdf ? 54 : isLandscape ? 38 : 44) * s);
  const padTop = Math.round((isStory ? 104 : isSquare ? 46 : isLandscape ? 28 : 50) * s);
  const padBottom = Math.round((isStory ? 140 : isSquare ? 44 : isLandscape ? 28 : 46) * s);
  const contentW = W - padX * 2;

  const setFont = (size: number, weight = 400) => {
    const scaledSize = Math.max(8, Math.round(size * s));
    ctx.font = `${weight} ${scaledSize}px Vazirmatn, Tahoma, sans-serif`;
    return scaledSize;
  };

  const measureTextPx = (text: string, fontSize: number, weight = 400) => {
    setFont(fontSize, weight);
    const measured = ctx.measureText(text);
    return measured && Number.isFinite(measured.width) && measured.width > 0
      ? measured.width
      : estimateTextWidth(text, fontSize, weight);
  };

  const roundRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string,
    stroke?: string,
  ) => {
    if (w <= 0 || h <= 0) return;
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, rad);
    } else {
      ctx.moveTo(x + rad, y);
      ctx.arcTo(x + w, y, x + w, y + h, rad);
      ctx.arcTo(x + w, y + h, x, y + h, rad);
      ctx.arcTo(x, y + h, x, y, rad);
      ctx.arcTo(x, y, x + w, y, rad);
      ctx.closePath();
    }
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(1, 1.5 * s);
      ctx.stroke();
    }
  };

  const drawText = (
    text: string,
    x: number,
    y: number,
    opts: {
      size: number;
      weight?: number;
      color: string;
      align?: CanvasTextAlign;
      direction?: CanvasDirection;
      maxWidth?: number;
    },
  ) => {
    if (!text) return;
    const { size, weight = 400, color, align = 'right', direction = 'rtl', maxWidth } = opts;
    setFont(size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.direction = direction;

    let output = text;
    if (maxWidth && maxWidth > 0) {
      const m = ctx.measureText(output);
      const measuredW = m && Number.isFinite(m.width) && m.width > 0 ? m.width : estimateTextWidth(output, size * s, weight);
      if (measuredW > maxWidth) {
        const rialSuffix = ' ریال';
        const hasRial = output.endsWith(rialSuffix);
        let body = hasRial ? output.slice(0, -rialSuffix.length) : output;
        const suffix = hasRial ? `…${rialSuffix}` : '…';
        while (body.length > 1) {
          const next = `${body}${suffix}`;
          const nm = ctx.measureText(next);
          const nw = nm && Number.isFinite(nm.width) && nm.width > 0 ? nm.width : estimateTextWidth(next, size * s, weight);
          if (nw <= maxWidth) break;
          body = body.slice(0, -1);
        }
        output = `${body}${suffix}`;
      }
    }
    ctx.fillText(output, x, y);
  };

  const drawWrappedBlock = (
    lines: string[],
    rightX: number,
    startY: number,
    lineH: number,
    opts: {
      size: number;
      weight?: number;
      color: string;
      align?: CanvasTextAlign;
      x?: number;
      maxWidth?: number;
    },
  ): number => {
    lines.forEach((line, idx) => {
      drawText(line, opts.x ?? rightX, startY + idx * lineH + lineH / 2, {
        size: opts.size,
        weight: opts.weight ?? 400,
        color: opts.color,
        align: opts.align ?? 'right',
        maxWidth: opts.maxWidth,
      });
    });
    return lines.length * lineH;
  };

  /* 1) Background */
  if (pal.bgTop === pal.bgBottom) {
    ctx.fillStyle = pal.bgTop;
    ctx.fillRect(0, 0, W, H);
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, pal.bgTop);
    grad.addColorStop(1, pal.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  if (pal.isDark) {
    const barGrad = ctx.createLinearGradient(padX, 0, W - padX, 0);
    barGrad.addColorStop(0, pal.accent);
    barGrad.addColorStop(0.5, pal.okText);
    barGrad.addColorStop(1, pal.warnText);
    ctx.fillStyle = barGrad;
    ctx.fillRect(padX, Math.round(isStory ? 62 * s : 14 * s), contentW, Math.round(5 * s));
  }

  let cursorY = padTop;

  /* 2) Store Header — displays FULL store address across wrapped lines without truncation! */
  const addressFontSize = isLandscape ? 12.5 : isSquare ? 14.5 : isStory ? 16.5 : 15;
  const addressLineH = Math.round((isLandscape ? 18 : isSquare ? 21 : isStory ? 25 : 22) * s);
  const nameFont = isLandscape ? 20 : isSquare ? 24 : isStory ? 28 : 26;
  const phoneFont = isLandscape ? 13 : isSquare ? 15 : isStory ? 16.5 : 15;
  const nameH = Math.round((isLandscape ? 30 : isSquare ? 36 : isStory ? 46 : 40) * s);
  const logoBox = Math.round((isLandscape ? 38 : isSquare ? 46 : isStory ? 58 : 50) * s);

  if (v.showStoreHeader) {
    let storeTextRight = W - padX;

    if (logoImage) {
      const lx = W - padX - logoBox;
      const ly = cursorY;
      roundRect(
        lx,
        ly,
        logoBox,
        logoBox,
        12 * s,
        pal.isDark ? 'rgba(255,255,255,0.12)' : '#ffffff',
        pal.cardBorder,
      );
      const innerPad = Math.round(4 * s);
      ctx.save();
      ctx.beginPath();
      const lr = 10 * s;
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(lx + innerPad, ly + innerPad, logoBox - innerPad * 2, logoBox - innerPad * 2, lr);
      }
      ctx.clip();
      ctx.drawImage(logoImage, lx + innerPad, ly + innerPad, logoBox - innerPad * 2, logoBox - innerPad * 2);
      ctx.restore();
      storeTextRight = lx - Math.round(14 * s);
    }

    const brandName = brand.name?.trim() || 'فروشگاه لوازم یدکی سلیم‌وند';
    const showIssueDateLeft = isPdf || !v.showDateRange;
    const issueDateLabel = showIssueDateLeft
      ? `تاریخ تهیه: ${formatJalaliShortDate(new Date().toISOString())}`
      : '';
    const issueDateW = issueDateLabel ? measureTextPx(issueDateLabel, isLandscape ? 12.5 : 14, 500) + 24 * s : 0;
    const maxNameW = Math.max(Math.round(150 * s), storeTextRight - padX - issueDateW);

    const nameY = cursorY + nameH / 2;
    drawText(brandName, storeTextRight, nameY, {
      size: nameFont,
      weight: 800,
      color: pal.titleText,
      maxWidth: maxNameW,
    });

    if (issueDateLabel) {
      drawText(issueDateLabel, padX, nameY, {
        size: isLandscape ? 12.5 : 14,
        weight: 500,
        color: pal.mutedText,
        align: 'left',
        maxWidth: Math.max(Math.round(110 * s), contentW * 0.32),
      });
    }

    let headerBlockBottom = cursorY + Math.max(logoImage ? logoBox : nameH, nameH);

    const phoneLine = [
      brand.phone?.trim() ? `تلفن: ${brand.phone.trim()}` : '',
      brand.instagram?.trim() ? `@${brand.instagram.trim().replace(/^@/, '')}` : '',
    ]
      .filter(Boolean)
      .join('  ·  ');

    if (phoneLine) {
      const phoneY = cursorY + nameH + Math.round((isLandscape ? 9 : 13) * s);
      drawText(phoneLine, storeTextRight, phoneY, {
        size: phoneFont,
        weight: 500,
        color: pal.secondaryText,
        maxWidth: Math.max(Math.round(160 * s), storeTextRight - padX),
      });
      headerBlockBottom = Math.max(
        headerBlockBottom,
        phoneY + Math.round((isLandscape ? 10 : 13) * s),
      );
    }

    cursorY = headerBlockBottom + Math.round(6 * s);

    // FULL STORE ADDRESS across full contentW — wrapped cleanly, NEVER truncated with "…"!
    const rawAddress = brand.address?.trim() || '';
    if (rawAddress) {
      const fullAddrText = `آدرس: ${rawAddress}`;
      const addrLines = wrapTextLines(
        (t) => measureTextPx(t, addressFontSize * s, 400),
        fullAddrText,
        contentW,
        4,
      );
      if (addrLines.length) {
        cursorY += drawWrappedBlock(addrLines, W - padX, cursorY, addressLineH, {
          size: addressFontSize,
          weight: 400,
          color: pal.secondaryText,
          maxWidth: contentW,
        });
      }
    }

    cursorY += Math.round((isLandscape ? 8 : 12) * s);
  }

  /* 3) Report Title & Date-Range Pill */
  const titleText = resolveExportTitleFa(options);
  const titleFont = isLandscape ? 26 : isSquare ? 32 : isStory ? 42 : 34;
  const titleLineH = Math.round((isLandscape ? 34 : isSquare ? 44 : isStory ? 58 : 46) * s);
  drawText(titleText, W - padX, cursorY + titleLineH / 2, {
    size: titleFont,
    weight: 800,
    color: pal.titleText,
    maxWidth: contentW,
  });
  cursorY += titleLineH;

  if (v.showDateRange) {
    const rangeText = formatRangeSubtitleFa(options);
    const rangeFont = isLandscape ? 13 : isSquare ? 15.5 : isStory ? 18 : 15.5;
    const rangeMaxInnerW = contentW - Math.round(32 * s);
    const rangeLines = wrapTextLines(
      (t) => measureTextPx(t, rangeFont * s, 600),
      rangeText,
      rangeMaxInnerW,
      2,
    );
    const rangeLineH = Math.round((isLandscape ? 20 : isSquare ? 23 : isStory ? 28 : 23) * s);
    const longestRangeW = rangeLines.reduce(
      (max, line) => Math.max(max, measureTextPx(line, rangeFont * s, 600)),
      0,
    );
    const pillH = Math.round(
      Math.max(isLandscape ? 28 : isSquare ? 34 : isStory ? 40 : 34, rangeLines.length * rangeLineH + 10 * s),
    );
    const pillW = Math.min(contentW, Math.max(Math.round(180 * s), Math.ceil(longestRangeW + 36 * s)));
    roundRect(W - padX - pillW, cursorY, pillW, pillH, Math.min(pillH / 2, 18 * s), pal.accentSoft, pal.cardBorder);
    const rangeStartY = cursorY + (pillH - rangeLines.length * rangeLineH) / 2;
    drawWrappedBlock(rangeLines, W - padX, rangeStartY, rangeLineH, {
      size: rangeFont,
      weight: 600,
      color: pal.isDark ? pal.chipText : pal.accent,
      align: 'right',
      x: W - padX - Math.round(16 * s),
    });
    cursorY += pillH + Math.round((isLandscape ? 10 : 16) * s);
  } else {
    cursorY += Math.round(8 * s);
  }

  /* 4) Summary KPI Strip */
  const summary = computeExportSummary(allInvoices);
  const kpis: Array<{ label: string; value: string; tone?: 'accent' | 'ok' | 'warn' | 'danger' }> = [];
  if (v.showSummaryKpis) {
    if (v.showKpiCount) {
      kpis.push({ label: 'تعداد فاکتور', value: `${formatPersianNumber(summary.count)} فاکتور`, tone: 'accent' });
    }
    if (v.showKpiTotalSales) {
      kpis.push({ label: 'جمع کل فروش', value: rial(summary.totalSales), tone: 'ok' });
    }
    if (v.showKpiTotalPaid) {
      kpis.push({ label: 'مجموع دریافتی', value: rial(summary.totalPaid), tone: 'accent' });
    }
    if (v.showKpiTotalDebt) {
      kpis.push({
        label: 'مانده بدهی',
        value: rial(summary.totalDebt),
        tone: summary.totalDebt > 0 ? 'danger' : 'ok',
      });
    }
    if (v.showKpiAvg) {
      kpis.push({ label: 'میانگین فاکتور', value: rial(summary.avgSale), tone: 'warn' });
    }
  }

  if (kpis.length > 0) {
    const kpiH = Math.round((isLandscape ? 54 : isSquare ? 68 : isStory ? 90 : 72) * s);
    const gap = Math.round((isLandscape ? 8 : 12) * s);
    // Build explicit balanced rows so KPIs NEVER squeeze or overlap on Story / Square
    const kpiRowsSpec: Array<typeof kpis> = [];
    if (isLandscape || isPdf || kpis.length <= 3) {
      kpiRowsSpec.push(kpis);
    } else if (kpis.length === 4) {
      kpiRowsSpec.push(kpis.slice(0, 2), kpis.slice(2, 4));
    } else {
      // 5 KPIs on Story/Square -> 3 + 2 balanced rows!
      kpiRowsSpec.push(kpis.slice(0, 3), kpis.slice(3));
    }

    kpiRowsSpec.forEach((rowKpis, rowIdx) => {
      const cols = rowKpis.length;
      const cardW = Math.floor((contentW - gap * Math.max(0, cols - 1)) / cols);
      const y = cursorY + rowIdx * (kpiH + gap);
      rowKpis.forEach((kpi, col) => {
        const x = W - padX - (col + 1) * cardW - col * gap;
        roundRect(x, y, cardW, kpiH, Math.round(13 * s), pal.cardBg, pal.cardBorder);
        const valColor =
          kpi.tone === 'ok'
            ? pal.okText
            : kpi.tone === 'danger'
              ? pal.dangerText
              : kpi.tone === 'warn'
                ? pal.warnText
                : pal.titleText;
        const innerPad = Math.round((isLandscape ? 12 : 15) * s);
        drawText(kpi.label, x + cardW - innerPad, y + kpiH * 0.28, {
          size: isLandscape ? 12 : isSquare ? 13.5 : isStory ? 16.5 : 14,
          weight: 500,
          color: pal.secondaryText,
          maxWidth: cardW - innerPad * 2,
        });
        drawText(kpi.value, x + cardW - innerPad, y + kpiH * 0.68, {
          size: isLandscape ? 14.5 : isSquare ? 16 : isStory ? 20 : 16.5,
          weight: 800,
          color: valColor,
          maxWidth: cardW - innerPad * 2,
        });
      });
    });

    cursorY += kpiRowsSpec.length * kpiH + (kpiRowsSpec.length - 1) * gap + Math.round((isLandscape ? 10 : 16) * s);
  }

  /* 5) Footer Safe Zone — strict mathematical reservation so rows NEVER touch footer! */
  const hasFooterBar = v.showFooter || v.showPageNumber;
  const footerDividerGap = Math.round((isStory ? 26 : isSquare ? 16 : 12) * s);
  const footerBarH = hasFooterBar ? Math.round((isStory ? 42 : isSquare ? 32 : 26) * s) : Math.round(8 * s);
  const footerDividerY = H - padBottom - footerBarH;
  const footerTextY = footerDividerY + Math.round((isStory ? 23 : 18) * s);
  const footerTotalH = footerDividerGap + footerBarH;

  /* 6) Fixed-Column Table Header Bar + Rows Area */
  const colLayout = resolveFixedColumnTracks({
    format: options.format,
    contentW,
    s,
    visibility: v,
  });
  const { tracks, rowPadX, innerW } = colLayout;
  const listHeaderH = Math.round((isLandscape ? 28 : isSquare ? 34 : isStory ? 38 : 34) * s);
  const rowsStartY = cursorY + listHeaderH + Math.round((isLandscape ? 6 : 10) * s);
  const rowsBottomLimitY = Math.max(rowsStartY + Math.round(80 * s), H - padBottom - footerTotalH);
  const rowsAvailableH = Math.max(Math.round(80 * s), rowsBottomLimitY - rowsStartY);

  if (!invoices.length) {
    const emptyH = Math.min(rowsAvailableH, Math.round(210 * s));
    roundRect(padX, cursorY, contentW, emptyH, Math.round(16 * s), pal.cardBg, pal.cardBorder);
    drawText('فاکتوری در این بازهٔ زمانی انتخاب نشده است', W / 2, cursorY + emptyH * 0.42, {
      size: isLandscape ? 18 : 24,
      weight: 700,
      color: pal.primaryText,
      align: 'center',
      maxWidth: contentW - 40 * s,
    });
    drawText('بازهٔ تاریخی، ساعتی یا فیلترها را تغییر دهید', W / 2, cursorY + emptyH * 0.66, {
      size: isLandscape ? 13 : 16.5,
      weight: 400,
      color: pal.secondaryText,
      align: 'center',
      maxWidth: contentW - 40 * s,
    });
  } else {
    const hasItemsStrip = v.showItems;
    const itemsStripH = hasItemsStrip
      ? Math.round((isLandscape ? 22 : isSquare ? 28 : isStory ? 32 : 24) * s)
      : 0;
    const baseRowH = isLandscape
      ? hasItemsStrip
        ? 76
        : 58
      : isSquare
        ? hasItemsStrip
          ? options.density === 'compact'
            ? 96
            : options.density === 'comfortable'
              ? 112
              : 104
          : options.density === 'compact'
            ? 68
            : options.density === 'comfortable'
              ? 84
              : 76
        : isStory
          ? hasItemsStrip
            ? options.density === 'compact'
              ? 118
              : options.density === 'comfortable'
                ? 148
                : 132
            : options.density === 'compact'
              ? 82
              : options.density === 'comfortable'
                ? 108
                : 94
          : // A4 PDF
            hasItemsStrip
            ? options.density === 'compact'
              ? 76
              : options.density === 'comfortable'
                ? 96
                : 86
            : options.density === 'compact'
              ? 50
              : options.density === 'comfortable'
                ? 68
                : 58;

    const baseRowGap = Math.round(
      (isLandscape
        ? 7
        : isPdf
          ? options.density === 'compact'
            ? 5
            : 7
          : options.density === 'compact'
            ? 8
            : options.density === 'comfortable'
              ? 13
              : 10) * s,
    );

    // Guarantee mathematically that ALL rows in this chunk stay strictly above rowsBottomLimitY!
    const n = invoices.length;
    let effectiveRowGap = baseRowGap;
    let effectiveRowH = Math.round(baseRowH * s);
    const totalNeeded = n * effectiveRowH + Math.max(0, n - 1) * effectiveRowGap;
    if (totalNeeded > rowsAvailableH && n > 0) {
      effectiveRowGap = Math.max(Math.round(4 * s), Math.floor(baseRowGap * 0.72));
      const maxRowH = Math.floor((rowsAvailableH - (n - 1) * effectiveRowGap) / n);
      effectiveRowH = Math.max(Math.round((isLandscape ? 36 : 42) * s), Math.min(effectiveRowH, maxRowH));
    }

    // Draw FIXED-COLUMN HEADER BAR aligned to the exact same X tracks as every data row!
    roundRect(padX, cursorY, contentW, listHeaderH, Math.round(10 * s), pal.headerBand, pal.rowBorder);
    const colHeaderFont = isLandscape ? 12 : isSquare ? 13.5 : isStory ? 15.5 : 13.5;
    tracks.forEach((col) => {
      const labelX =
        col.align === 'center'
          ? col.x + col.width / 2
          : col.x + col.width - Math.round(2 * s);
      drawText(col.label, labelX, cursorY + listHeaderH / 2, {
        size: colHeaderFont,
        weight: 700,
        color: pal.isDark ? pal.secondaryText : '#ffffff',
        align: col.align,
        maxWidth: col.width - Math.round(4 * s),
      });
    });

    cursorY += listHeaderH + Math.round((isLandscape ? 6 : 10) * s);

    const invoiceFontSz = isLandscape ? 14 : isSquare ? 15.5 : isStory ? 17.5 : 15.5;
    const custFontSz = isLandscape ? 14.5 : isSquare ? 16.5 : isStory ? 19 : 17;
    const custSubFontSz = isLandscape ? 11.5 : isSquare ? 12.5 : isStory ? 14.5 : 13;
    const dtMainFontSz = isLandscape ? 13.5 : isSquare ? 14.5 : isStory ? 16.5 : 14.5;
    const dtSubFontSz = isLandscape ? 11.5 : isSquare ? 12.5 : isStory ? 14 : 12.5;
    const statusFontSz = isLandscape ? 11.5 : isSquare ? 13 : isStory ? 14.5 : 13;
    const amtMainFontSz = isLandscape ? 16 : isSquare ? 17.5 : isStory ? 20 : 17.5;
    const amtSubFontSz = isLandscape ? 11.5 : isSquare ? 12.5 : isStory ? 14 : 12.5;
    const idxFontSz = isLandscape ? 12 : isSquare ? 13.5 : isStory ? 15 : 13.5;

    invoices.forEach((invoice, localIdx) => {
      const globalIndex = startRowOffset + localIdx + 1;
      const y = cursorY + localIdx * (effectiveRowH + effectiveRowGap);
      const isVoided = invoice.status === 'voided';
      const net = isVoided ? 0 : invoiceNetAmount(invoice);
      const debt = isVoided ? 0 : invoiceRemainingDebt(invoice);
      const paid = isVoided ? 0 : Number(invoice.paidAmount || 0);
      const returned = invoiceReturnedTotal(invoice);
      const discountVal = Number(invoice.discount || 0) + returned;
      const primaryPayMethod = invoicePrimaryPaymentMethod(invoice);

      roundRect(
        padX,
        y,
        contentW,
        effectiveRowH,
        Math.round(13 * s),
        localIdx % 2 === 1 ? pal.rowAltBg : pal.cardBg,
        pal.cardBorder,
      );

      const showItemsNow = hasItemsStrip && invoice.items && invoice.items.length > 0;
      const stripH = showItemsNow
        ? Math.min(itemsStripH, Math.max(Math.round(18 * s), Math.round(effectiveRowH * 0.28)))
        : 0;
      const mainH = effectiveRowH - stripH;
      const isCompactSingle = mainH < Math.round(52 * s);

      const line1Y = isCompactSingle ? y + mainH / 2 : y + mainH * 0.32;
      const line2Y = isCompactSingle ? y + mainH / 2 : y + mainH * 0.72;
      const centerY = y + mainH / 2;

      // Draw EVERY column strictly inside its FIXED track (col.x, col.width) — ZERO horizontal drift!
      tracks.forEach((col) => {
        const rightX = col.x + col.width;
        const centerX = col.x + col.width / 2;

        if (col.key === 'index') {
          const badgeW = Math.min(col.width, Math.round((isLandscape ? 26 : 32) * s));
          const badgeH = Math.min(Math.round((isLandscape ? 24 : 30) * s), Math.max(Math.round(20 * s), mainH - Math.round(8 * s)));
          roundRect(col.x + (col.width - badgeW) / 2, centerY - badgeH / 2, badgeW, badgeH, Math.round(8 * s), pal.accentSoft);
          drawText(formatPersianNumber(globalIndex), centerX, centerY, {
            size: idxFontSz,
            weight: 800,
            color: pal.isDark ? pal.chipText : pal.accent,
            align: 'center',
            direction: 'ltr',
            maxWidth: badgeW - Math.round(4 * s),
          });
          return;
        }

        if (col.key === 'invoiceNo') {
          drawText(formatInvoiceNoLabel(invoice.number), rightX, centerY, {
            size: invoiceFontSz,
            weight: 700,
            color: isVoided ? pal.mutedText : pal.primaryText,
            align: 'right',
            maxWidth: col.width - Math.round(2 * s),
          });
          return;
        }

        if (col.key === 'customer') {
          const custName = v.showCustomerName ? resolveCustomerDisplayName(invoice, v) : '';
          const mobText =
            v.showCustomerMobile && invoice.customerMobile
              ? formatPersianNumber(invoice.customerMobile)
              : '';
          if (custName && mobText && !isCompactSingle) {
            drawText(custName, rightX, line1Y, {
              size: custFontSz,
              weight: 700,
              color: isVoided ? pal.mutedText : pal.primaryText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
            drawText(mobText, rightX, line2Y, {
              size: custSubFontSz,
              weight: 500,
              color: pal.secondaryText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
          } else {
            const combined = [custName, mobText].filter(Boolean).join(' · ') || `مورد ${formatPersianNumber(globalIndex)}`;
            drawText(combined, rightX, centerY, {
              size: custFontSz,
              weight: 700,
              color: isVoided ? pal.mutedText : pal.primaryText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
          }
          return;
        }

        if (col.key === 'datetime') {
          const dateStr = v.showDate ? formatJalaliShortDate(invoice.issuedAt) : '';
          const timeStr = v.showTime ? formatLocalTimeFa(invoice.issuedAt) : '';
          const cntStr = v.showItemCount
            ? `${formatPersianNumber(invoice.itemCount ?? invoice.items?.length ?? 0)} قلم`
            : '';
          const issStr = v.showIssuer && invoice.issuedBy?.name ? `ثبت: ${invoice.issuedBy.name}` : '';

          const subBits = [
            timeStr ? (isLandscape || isPdf ? `ساعت ${timeStr}` : timeStr) : '',
            cntStr,
            issStr,
          ].filter(Boolean);

          if (dateStr && subBits.length && !isCompactSingle) {
            drawText(dateStr, rightX, line1Y, {
              size: dtMainFontSz,
              weight: 700,
              color: isVoided ? pal.mutedText : pal.primaryText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
            drawText(subBits.join(' · '), rightX, line2Y, {
              size: dtSubFontSz,
              weight: 500,
              color: pal.secondaryText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
          } else {
            const singleLine = [
              dateStr,
              timeStr ? `ساعت ${timeStr}` : '',
              cntStr,
              issStr,
            ]
              .filter(Boolean)
              .join(' · ');
            drawText(singleLine, rightX, centerY, {
              size: dtMainFontSz,
              weight: 600,
              color: pal.secondaryText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
          }
          return;
        }

        if (col.key === 'status') {
          const statusText = paymentStatusLabelFa(invoice);
          const isPaid = invoice.paymentStatus === 'paid' || debt === 0;
          const isPartial = invoice.paymentStatus === 'partial';
          const statusColor = isVoided
            ? pal.dangerText
            : isPaid
              ? pal.okText
              : isPartial
                ? pal.warnText
                : pal.dangerText;
          const statusBg = isVoided
            ? pal.dangerBg
            : isPaid
              ? pal.okBg
              : isPartial
                ? pal.warnBg
                : pal.dangerBg;

          // FIXED pill X and width across EVERY SINGLE ROW — NEVER moves even 1 pixel!
          const pillW = col.width;
          const pillH = Math.min(
            Math.round((isLandscape ? 25 : 31) * s),
            Math.max(Math.round(20 * s), mainH - Math.round(8 * s)),
          );
          const pillX = col.x;
          const pillY = y + (mainH - pillH) / 2;
          roundRect(pillX, pillY, pillW, pillH, pillH / 2, statusBg);
          drawText(statusText, centerX, pillY + pillH / 2, {
            size: statusFontSz,
            weight: 700,
            color: statusColor,
            align: 'center',
            maxWidth: pillW - Math.round(8 * s),
          });
          return;
        }

        if (col.key === 'amount') {
          const finBits: string[] = [];
          if (v.showDebt && debt > 0) finBits.push(`مانده: ${rial(debt)}`);
          if (v.showPaid && paid > 0) finBits.push(`دریافتی: ${rial(paid)}`);
          if (v.showDiscount && discountVal > 0) finBits.push(`تخفیف: ${rial(discountVal)}`);
          if (v.showPaymentMethod && primaryPayMethod) finBits.push(primaryPayMethod);
          const finText = finBits.join(' · ');
          const amtRightX = col.x + col.width - Math.round(2 * s);

          // Right-aligned inside fixed column track so «ریال» aligns in ONE straight vertical line under «مبلغ کل»!
          if (v.showTotal && finText && !isCompactSingle) {
            drawText(rial(net), amtRightX, line1Y, {
              size: amtMainFontSz,
              weight: 800,
              color: isVoided ? pal.mutedText : pal.titleText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
            drawText(finText, amtRightX, line2Y, {
              size: amtSubFontSz,
              weight: 600,
              color: v.showDebt && debt > 0 ? pal.dangerText : pal.secondaryText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
          } else if (v.showTotal) {
            const combined = isCompactSingle && finText ? `${rial(net)} (${finText})` : rial(net);
            drawText(combined, amtRightX, centerY, {
              size: amtMainFontSz,
              weight: 800,
              color: isVoided ? pal.mutedText : pal.titleText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
          } else {
            drawText(finText || '—', amtRightX, centerY, {
              size: amtSubFontSz,
              weight: 700,
              color: v.showDebt && debt > 0 ? pal.dangerText : pal.secondaryText,
              align: 'right',
              maxWidth: col.width - Math.round(2 * s),
            });
          }
        }
      });

      // Optional full-width items strip at bottom of card (separated by hairline so columns never shift!)
      if (showItemsNow && stripH > 0 && invoice.items) {
        const divY = y + mainH;
        ctx.beginPath();
        ctx.strokeStyle = pal.rowBorder;
        ctx.lineWidth = Math.max(1, 1 * s);
        ctx.moveTo(padX + rowPadX, divY);
        ctx.lineTo(W - padX - rowPadX, divY);
        ctx.stroke();

        const itemsSummary = invoice.items
          .map((it) => `${it.productName} (${formatPersianNumber(it.quantity)})`)
          .join('، ');
        drawText(itemsSummary, W - padX - rowPadX, divY + stripH / 2, {
          size: isLandscape ? 11 : isSquare ? 12.5 : isStory ? 14.5 : 12,
          weight: 400,
          color: pal.mutedText,
          align: 'right',
          maxWidth: innerW,
        });
      }
    });
  }

  /* 7) Footer — crisp horizontal divider line + clean non-overlapping text & page indicator */
  if (hasFooterBar) {
    ctx.beginPath();
    ctx.strokeStyle = pal.rowBorder;
    ctx.lineWidth = Math.max(1, 1.2 * s);
    ctx.moveTo(padX, footerDividerY);
    ctx.lineTo(W - padX, footerDividerY);
    ctx.stroke();

    if (v.showFooter) {
      const footerText =
        options.customFooter.trim() ||
        [brand.name, brand.phone, brand.instagram ? `@${brand.instagram.replace(/^@/, '')}` : '']
          .filter(Boolean)
          .join('  ·  ');
      drawText(footerText, W - padX, footerTextY, {
        size: isLandscape ? 12.5 : isSquare ? 14 : isStory ? 17 : 14,
        weight: 500,
        color: pal.secondaryText,
        align: 'right',
        maxWidth: v.showPageNumber ? Math.round(contentW * 0.64) : contentW,
      });
    }

    if (v.showPageNumber) {
      const unit = EXPORT_FORMAT_META[options.format].unitLabel;
      drawText(
        `${unit} ${formatPersianNumber(pageIndex + 1)} از ${formatPersianNumber(pageCount)}`,
        padX,
        footerTextY,
        {
          size: isLandscape ? 12.5 : isSquare ? 13.5 : isStory ? 16 : 14,
          weight: 600,
          color: pal.mutedText,
          align: 'left',
          maxWidth: v.showFooter ? Math.round(contentW * 0.32) : contentW,
        },
      );
    }
  }

  return canvas;
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: 'image/png' | 'image/jpeg',
  quality = 0.92,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('ساخت فایل تصویر ناموفق بود'));
      },
      mime,
      mime === 'image/jpeg' ? quality : undefined,
    );
  });
}

/** Renders all slides/pages as PNG or JPEG blobs and immediately frees intermediate canvases. */
export async function renderAllInvoiceImagePages(args: {
  filteredInvoices: Invoice[];
  options: InvoiceExportOptions;
  brand: StoreExportBrand;
  mime: 'image/png' | 'image/jpeg';
  onProgress?: (done: number, total: number) => void;
}): Promise<Blob[]> {
  await ensureVazirmatnFonts();
  const logoImage = await loadBrandLogo(args.brand.logoUrl);
  const chunks = paginateInvoicesForExport(args.filteredInvoices, args.options, args.brand);
  const blobs: Blob[] = [];
  try {
    for (let i = 0; i < chunks.length; i += 1) {
      const startRowOffset = chunks.slice(0, i).reduce((acc, c) => acc + c.length, 0);
      const canvas = renderInvoiceExportCanvas({
        invoices: chunks[i],
        allInvoices: args.filteredInvoices,
        options: args.options,
        brand: args.brand,
        pageIndex: i,
        pageCount: chunks.length,
        startRowOffset,
        logoImage,
      });
      try {
        blobs.push(await canvasToBlob(canvas, args.mime, 0.94));
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
      args.onProgress?.(i + 1, chunks.length);
    }
  } finally {
    if (logoImage) logoImage.src = '';
  }
  return blobs;
}

async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error('خواندن دادهٔ تصویر ناموفق بود'));
    reader.readAsArrayBuffer(blob);
  });
}

/** Renders all A4 archival pages at high resolution and packs them into a standard PDF 1.4 file. */
export async function renderInvoicesAsArchivePdf(args: {
  filteredInvoices: Invoice[];
  options: InvoiceExportOptions;
  brand: StoreExportBrand;
  onProgress?: (done: number, total: number) => void;
}): Promise<Blob> {
  await ensureVazirmatnFonts();
  const logoImage = await loadBrandLogo(args.brand.logoUrl);
  const pdfOptions: InvoiceExportOptions = { ...args.options, format: 'pdf' };
  const chunks = paginateInvoicesForExport(args.filteredInvoices, pdfOptions, args.brand);
  const pdfPages: Array<{ width: number; height: number; jpegBytes: Uint8Array }> = [];
  try {
    for (let i = 0; i < chunks.length; i += 1) {
      const startRowOffset = chunks.slice(0, i).reduce((acc, c) => acc + c.length, 0);
      const canvas = renderInvoiceExportCanvas({
        invoices: chunks[i],
        allInvoices: args.filteredInvoices,
        options: pdfOptions,
        brand: args.brand,
        pageIndex: i,
        pageCount: chunks.length,
        startRowOffset,
        logoImage,
      });
      try {
        const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', 0.93);
        const jpegBytes = await blobToUint8Array(jpegBlob);
        pdfPages.push({ width: canvas.width, height: canvas.height, jpegBytes });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
      args.onProgress?.(i + 1, chunks.length);
    }
  } finally {
    if (logoImage) logoImage.src = '';
  }
  return buildPdfFromJpegs(pdfPages);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 2000);
}

export function canNativeShareFiles(files: File[]): boolean {
  if (typeof navigator === 'undefined' || !navigator.share || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

export async function shareImageFilesNatively(files: File[], title: string): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.share) {
    throw new Error('اشتراک‌گذاری مستقیم در این مرورگر پشتیبانی نمی‌شود');
  }
  await navigator.share({ files, title });
}
