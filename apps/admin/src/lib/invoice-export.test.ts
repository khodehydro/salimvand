import { describe, expect, it } from 'vitest';
import type { Invoice } from '../pages/invoices/InvoiceShared';
import {
  buildArchiveCsv,
  buildPdfFromJpegs,
  chunkInvoicesForExport,
  computeExportSummary,
  createDefaultExportOptions,
  datePresetRange,
  defaultExportVisibility,
  exportFilename,
  filterInvoicesForExport,
  formatJalaliShortDate,
  formatLocalTimeFa,
  formatRangeSubtitleFa,
  jalaliPartsToGregorianIso,
  maskPersianName,
  resolveCustomerDisplayName,
  resolveExportTitleFa,
} from './invoice-export';

type InvoiceOverrides = Omit<Partial<Invoice>, 'number' | 'total' | 'discount' | 'paidAmount'> & {
  number: string | number;
  issuedAt: string;
  total?: string | number;
  discount?: string | number;
  paidAmount?: string | number;
};

function makeInvoice(overrides: InvoiceOverrides): Invoice {
  const totalNum = Number(overrides.total ?? 500_000);
  const discountNum = Number(overrides.discount ?? 0);
  const paidNum = Number(overrides.paidAmount ?? totalNum - discountNum);
  const numberStr = String(overrides.number);
  const totalStr = String(totalNum);
  const discountStr = String(discountNum);
  const paidStr = String(paidNum);
  const { number: _n, total: _t, discount: _d, paidAmount: _p, issuedAt, ...rest } = overrides;
  return {
    id: `inv-${numberStr}`,
    number: numberStr,
    subtotal: String(totalNum + discountNum),
    total: totalStr,
    discount: discountStr,
    paidAmount: paidStr,
    status: 'issued',
    paymentStatus: paidNum >= totalNum - discountNum ? 'paid' : paidNum > 0 ? 'partial' : 'unpaid',
    issuedAt,
    customerName: 'علی رضایی',
    customerMobile: '09123456789',
    issuedBy: { name: 'حمید سلیم‌وند' },
    itemCount: 2,
    items: [
      {
        id: `it-${numberStr}`,
        productName: 'لنت ترمز پراید',
        quantity: 2,
        unitPrice: String(Math.round(totalNum / 2)),
        lineTotal: totalStr,
      },
    ],
    payments: [{ amount: paidStr, method: 'cash' }],
    ...rest,
  };
}

describe('invoice-export core logic', () => {
  it('masks Persian names cleanly into first name plus initial', () => {
    expect(maskPersianName('علی رضایی')).toBe('علی ر…');
    expect(maskPersianName('محمد')).toBe('م…');
    expect(maskPersianName('')).toBe('مشتری');
    expect(maskPersianName('آرش  موسوی‌نژاد')).toBe('آرش م…');
  });

  it('respects showCustomerName and maskCustomerName toggles', () => {
    const inv = makeInvoice({ number: 101, issuedAt: '2026-12-24T10:30:00' });
    expect(resolveCustomerDisplayName(inv, { showCustomerName: true, maskCustomerName: false })).toBe('علی رضایی');
    expect(resolveCustomerDisplayName(inv, { showCustomerName: true, maskCustomerName: true })).toBe('علی ر…');
    expect(resolveCustomerDisplayName(inv, { showCustomerName: false, maskCustomerName: false })).toBe('');
    const walkIn = makeInvoice({ number: 102, issuedAt: '2026-12-24T10:30:00', customerName: null, customerMobile: null });
    expect(resolveCustomerDisplayName(walkIn, { showCustomerName: true, maskCustomerName: false })).toBe('مشتری حضوری');
  });

  it('filters invoices by BOTH date range AND time-of-day window (تاریخی و ساعتی)', () => {
    const invoices = [
      makeInvoice({ number: 1, issuedAt: '2026-12-24T09:15:00', total: '200000' }),
      makeInvoice({ number: 2, issuedAt: '2026-12-24T14:45:00', total: '400000' }),
      makeInvoice({ number: 3, issuedAt: '2026-12-24T21:10:00', total: '600000' }),
      makeInvoice({ number: 4, issuedAt: '2026-12-25T14:00:00', total: '300000' }),
      makeInvoice({ number: 5, issuedAt: '2026-12-24T15:00:00', status: 'voided', total: '900000' }),
    ];
    const options = createDefaultExportOptions(new Date(2026, 11, 24, 16, 0));
    options.dateFrom = '2026-12-24';
    options.dateTo = '2026-12-24';
    options.timeFrom = '12:00';
    options.timeTo = '18:00';
    options.includeVoided = false;

    const filtered = filterInvoicesForExport(invoices, options);
    expect(filtered.map((x) => x.number)).toEqual(['2']);

    // When includeVoided is true, voided invoice at 15:00 is included too
    options.includeVoided = true;
    expect(filterInvoicesForExport(invoices, options).map((x) => x.number)).toEqual(['5', '2']);
  });

  it('filters by intra-day exact datetime when applyTimeDaily is false', () => {
    const invoices = [
      makeInvoice({ number: 10, issuedAt: '2026-12-23T16:30:00' }),
      makeInvoice({ number: 11, issuedAt: '2026-12-24T08:30:00' }),
      makeInvoice({ number: 12, issuedAt: '2026-12-24T15:30:00' }),
    ];
    const options = createDefaultExportOptions(new Date(2026, 11, 24, 18, 0));
    options.dateFrom = '2026-12-23';
    options.dateTo = '2026-12-24';
    options.timeFrom = '16:00';
    options.timeTo = '10:00';
    // Exact datetime window [23 Dec 16:00 .. 24 Dec 10:00]: includes 10 and 11, excludes 12
    options.applyTimeDaily = false;
    expect(filterInvoicesForExport(invoices, options).map((x) => x.number)).toEqual(['11', '10']);
    // Daily daytime hours [09:00..17:00] applied every day: includes 10 (16:30) and 12 (15:30), excludes 11 (08:30)
    options.timeFrom = '09:00';
    options.timeTo = '17:00';
    options.applyTimeDaily = true;
    expect(filterInvoicesForExport(invoices, options).map((x) => x.number)).toEqual(['12', '10']);
  });

  it('filters by payment status, issuer, and manual selection checklist', () => {
    const invoices = [
      makeInvoice({ number: 1, issuedAt: '2026-12-24T10:00:00', paymentStatus: 'paid', issuedBy: { name: 'حمید' } }),
      makeInvoice({ number: 2, issuedAt: '2026-12-24T11:00:00', paymentStatus: 'partial', paidAmount: '200000', issuedBy: { name: 'رضا' } }),
      makeInvoice({ number: 3, issuedAt: '2026-12-24T12:00:00', paymentStatus: 'unpaid', paidAmount: '0', issuedBy: { name: 'رضا' } }),
    ];
    const options = createDefaultExportOptions(new Date(2026, 11, 24, 15, 0));
    options.dateFrom = '2026-12-24';
    options.dateTo = '2026-12-24';

    options.paymentStatus = 'debtors';
    expect(filterInvoicesForExport(invoices, options).map((x) => x.number)).toEqual(['3', '2']);

    options.paymentStatus = 'all';
    options.issuer = 'رضا';
    expect(filterInvoicesForExport(invoices, options).map((x) => x.number)).toEqual(['3', '2']);

    options.issuer = '';
    options.selectedIds = ['inv-2'];
    expect(filterInvoicesForExport(invoices, options).map((x) => x.number)).toEqual(['2']);
  });

  it('computes accurate financial summary skipping voided invoices', () => {
    const invoices = [
      makeInvoice({ number: 1, issuedAt: '2026-12-24T10:00:00', total: '1000000', discount: '100000', paidAmount: '1000000' }),
      makeInvoice({ number: 2, issuedAt: '2026-12-24T11:00:00', total: '500000', discount: '0', paidAmount: '200000' }),
      makeInvoice({ number: 3, issuedAt: '2026-12-24T12:00:00', status: 'voided', total: '9000000', paidAmount: '0' }),
    ];
    const summary = computeExportSummary(invoices);
    expect(summary.count).toBe(3);
    expect(summary.activeCount).toBe(2);
    expect(summary.totalSales).toBe(1_500_000);
    expect(summary.totalPaid).toBe(1_200_000);
    expect(summary.totalDebt).toBe(300_000);
    expect(summary.totalDiscount).toBe(100_000);
    expect(summary.debtorCount).toBe(1);
    expect(summary.avgSale).toBe(750_000);
  });

  it('generates valid Jalali date presets, subtitles, and titles', () => {
    const today = new Date(2026, 11, 24, 15, 0); // 3 Dey 1405
    const todayRange = datePresetRange('today', today);
    expect(todayRange.dateFrom).toBe('2026-12-24');
    expect(todayRange.dateTo).toBe('2026-12-24');

    expect(jalaliPartsToGregorianIso(1405, 10, 3)).toBe('2026-12-24');
    expect(formatJalaliShortDate('2026-12-24')).toBe('۳ دی');
    expect(formatLocalTimeFa('2026-12-24T14:35:00')).toBe('۱۴:۳۵');

    const options = createDefaultExportOptions({}, today);
    options.dateFrom = '2026-12-24';
    options.dateTo = '2026-12-24';
    options.timeFrom = '09:00';
    options.timeTo = '18:00';
    expect(formatRangeSubtitleFa(options)).toContain('۳ دی');
    expect(formatRangeSubtitleFa(options)).toContain('۰۹:۰۰ تا ۱۸:۰۰');
    expect(resolveExportTitleFa({ ...options, preset: 'today', customTitle: '' })).toBe('گزارش فروش روزانه');
    expect(resolveExportTitleFa({ ...options, preset: 'all', customTitle: '' })).toBe('گزارش فاکتورهای فروش');
    expect(resolveExportTitleFa({ ...options, customTitle: 'فروش ویژه پنجشنبه' })).toBe('فروش ویژه پنجشنبه');
  });

  it('builds privacy-aware UTF-8 CSV and chunks multi-page exports', () => {
    const invoices = [
      makeInvoice({ number: 1, issuedAt: '2026-12-24T10:00:00' }),
      makeInvoice({ number: 2, issuedAt: '2026-12-24T11:00:00' }),
      makeInvoice({ number: 3, issuedAt: '2026-12-24T12:00:00' }),
    ];
    const options = createDefaultExportOptions({}, new Date(2026, 11, 24, 15, 0));
    options.visibility = { ...defaultExportVisibility(), maskCustomerName: true, showCustomerMobile: false };
    const csv = buildArchiveCsv(invoices, options, {
      name: 'فروشگاه لوازم یدکی سلیم‌وند',
      phone: '09355217757',
      address: 'آذربایجان غربی · میاندوآب - کمربندی جنوبی - خیابان نسخ - رو به روی مساجد جامع',
      logoUrl: '',
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('شماره فاکتور');
    expect(csv).toContain('آذربایجان غربی · میاندوآب - کمربندی جنوبی - خیابان نسخ - رو به روی مساجد جامع');
    expect(csv).toContain('علی ر…');
    expect(csv).not.toContain('09123456789');

    const chunks = chunkInvoicesForExport(invoices, options);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(chunks.flat().length).toBe(3);

    expect(exportFilename('story', 'png', options)).toMatch(/^invoices-story-.*\.png$/);
  });

  it('builds a valid binary PDF 1.4 document containing JPEG stream pages', async () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdfBlob = buildPdfFromJpegs([
      { width: 1240, height: 1754, jpegBytes: fakeJpeg },
      { width: 1240, height: 1754, jpegBytes: fakeJpeg },
    ]);
    expect(pdfBlob.type).toBe('application/pdf');
    expect(pdfBlob.size).toBeGreaterThan(200);
    const text = new TextDecoder('latin1').decode(await pdfBlob.arrayBuffer());
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text).toContain('/Filter /DCTDecode');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  });
});
