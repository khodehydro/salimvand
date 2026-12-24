// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Invoice } from '../pages/invoices/InvoiceShared';
import {
  createDefaultExportOptions,
  DEFAULT_STORE_BRAND,
  defaultExportVisibility,
  type ExportOutputFormat,
  type ExportTheme,
} from './invoice-export';
import {
  computeInvoiceExportLayout,
  paginateInvoicesForExport,
  renderAllInvoiceImagePages,
  renderInvoiceExportCanvas,
  renderInvoicesAsArchivePdf,
  resolveFixedColumnTracks,
  wrapTextLines,
} from './invoice-export-render';

type DrawnText = { text: string; x: number; y: number };

function installMockCanvasContext() {
  const drawnByCanvas = new WeakMap<HTMLCanvasElement, DrawnText[]>();
  const createCtx = (canvas: HTMLCanvasElement) => {
    const drawn: DrawnText[] = [];
    drawnByCanvas.set(canvas, drawn);
    const ctx = {
      canvas,
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      textAlign: 'right',
      textBaseline: 'middle',
      direction: 'rtl',
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      roundRect: vi.fn(),
      arcTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      clip: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      drawImage: vi.fn(),
      measureText: (t: string) => {
        const match = /(\d+(?:\.\d+)?)px/.exec(ctx.font);
        const fontPx = match ? Number(match[1]) : 16;
        return { width: t.length * fontPx * 0.55 };
      },
      fillText: (t: string, x: number, y: number) => {
        drawn.push({ text: t, x, y });
      },
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
    };
    return ctx;
  };

  const getContextSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(function (this: HTMLCanvasElement) {
      return createCtx(this) as unknown as CanvasRenderingContext2D;
    });

  const toBlobSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation(function (cb: BlobCallback, type?: string) {
      const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
      const blob = new Blob([bytes], { type: type || 'image/png' }) as Blob & {
        arrayBuffer?: () => Promise<ArrayBuffer>;
      };
      blob.arrayBuffer = async () => bytes.buffer.slice(0);
      cb(blob);
    });

  return { drawnByCanvas, getContextSpy, toBlobSpy };
}

function sampleInvoice(overrides: Partial<Invoice> & { number: string; issuedAt: string }): Invoice {
  return {
    id: `inv-${overrides.number}`,
    subtotal: '1200000',
    discount: '100000',
    total: '1100000',
    paidAmount: '800000',
    status: 'issued',
    paymentStatus: 'partial',
    customerName: 'رضا احمدی',
    customerMobile: '09123456789',
    issuedBy: { name: 'حمید' },
    itemCount: 1,
    items: [
      {
        id: 'it-1',
        productName: 'دیسک ترمز سمند',
        quantity: 1,
        unitPrice: '1200000',
        lineTotal: '1200000',
      },
    ],
    payments: [{ amount: '800000', method: 'cash' }],
    ...overrides,
  };
}

describe('invoice-export-render canvas & PDF renderer', () => {
  let mockCtx: ReturnType<typeof installMockCanvasContext>;

  beforeEach(() => {
    mockCtx = installMockCanvasContext();
  });

  afterEach(() => {
    mockCtx.getContextSpy.mockRestore();
    mockCtx.toBlobSpy.mockRestore();
  });

  it('renders all 4 formats and all 4 themes at expected dimensions', () => {
    const invoices = [
      sampleInvoice({ number: '101', issuedAt: '2026-12-24T10:15:00' }),
      sampleInvoice({ number: '102', issuedAt: '2026-12-24T11:40:00', total: '400000', paidAmount: '400000', paymentStatus: 'paid' }),
    ];
    const expectedDims: Record<ExportOutputFormat, [number, number]> = {
      story: [1080, 1920],
      square: [1080, 1080],
      landscape: [1280, 720],
      pdf: [1240, 1754],
    };
    const themes: ExportTheme[] = ['navy', 'emerald', 'light', 'archive'];

    for (const format of ['story', 'square', 'landscape', 'pdf'] as ExportOutputFormat[]) {
      for (const theme of themes) {
        const options = createDefaultExportOptions({ format, theme });
        const canvas = renderInvoiceExportCanvas({
          invoices,
          allInvoices: invoices,
          options,
          brand: DEFAULT_STORE_BRAND,
          pageIndex: 0,
          pageCount: 1,
          startRowOffset: 0,
          scale: 1,
        });
        expect(canvas.width).toBe(expectedDims[format][0]);
        expect(canvas.height).toBe(expectedDims[format][1]);
        const texts = (mockCtx.drawnByCanvas.get(canvas) ?? []).map((d) => d.text);
        expect(texts.some((t) => t.includes('رضا احمدی'))).toBe(true);
        expect(texts.some((t) => t.includes('۱٬۱۰۰٬۰۰۰ ریال'))).toBe(true);
      }
    }
  });

  it('dynamically hides buyer name, invoice number, total price, or masks buyer name when toggled off', () => {
    const invoices = [sampleInvoice({ number: '205', issuedAt: '2026-12-24T14:20:00' })];

    // Hide customer name, hide invoice number, hide total and summary KPIs
    const optsHidden = createDefaultExportOptions({
      format: 'story',
      visibility: {
        ...defaultExportVisibility(),
        showSummaryKpis: false,
        showCustomerName: false,
        showInvoiceNumber: false,
        showTotal: false,
        showDebt: false,
      },
    });
    const canvasHidden = renderInvoiceExportCanvas({
      invoices,
      allInvoices: invoices,
      options: optsHidden,
      brand: DEFAULT_STORE_BRAND,
      pageIndex: 0,
      pageCount: 1,
      startRowOffset: 0,
    });
    const hiddenTexts = (mockCtx.drawnByCanvas.get(canvasHidden) ?? []).map((d) => d.text);
    expect(hiddenTexts.some((t) => t.includes('رضا احمدی'))).toBe(false);
    expect(hiddenTexts.some((t) => t.includes('فاکتور ۲۰۵'))).toBe(false);
    expect(hiddenTexts.some((t) => t.includes('۱٬۱۰۰٬۰۰۰ ریال') || t.includes('۱٬۰۰۰٬۰۰۰ ریال'))).toBe(false);

    // Mask customer name + show items
    const optsMasked = createDefaultExportOptions({
      format: 'story',
      visibility: {
        ...defaultExportVisibility(),
        showCustomerName: true,
        maskCustomerName: true,
        showItems: true,
      },
    });
    const canvasMasked = renderInvoiceExportCanvas({
      invoices,
      allInvoices: invoices,
      options: optsMasked,
      brand: DEFAULT_STORE_BRAND,
      pageIndex: 0,
      pageCount: 1,
      startRowOffset: 0,
    });
    const maskedTexts = (mockCtx.drawnByCanvas.get(canvasMasked) ?? []).map((d) => d.text);
    expect(maskedTexts.some((t) => t.includes('رضا ا…'))).toBe(true);
    expect(maskedTexts.some((t) => t.includes('رضا احمدی'))).toBe(false);
    expect(maskedTexts.some((t) => t.includes('دیسک ترمز سمند'))).toBe(true);
  });

  it('renders empty state cleanly when no invoices match', () => {
    const options = createDefaultExportOptions({ format: 'square' });
    const canvas = renderInvoiceExportCanvas({
      invoices: [],
      allInvoices: [],
      options,
      brand: DEFAULT_STORE_BRAND,
      pageIndex: 0,
      pageCount: 1,
      startRowOffset: 0,
    });
    const texts = (mockCtx.drawnByCanvas.get(canvas) ?? []).map((d) => d.text);
    expect(texts.some((t) => t.includes('فاکتوری در این بازهٔ زمانی انتخاب نشده است'))).toBe(true);
  });

  it('produces multi-page image batches and a valid A4 archive PDF blob', async () => {
    const manyInvoices = Array.from({ length: 10 }, (_, idx) =>
      sampleInvoice({
        number: String(300 + idx),
        issuedAt: `2026-12-24T${String(8 + idx).padStart(2, '0')}:15:00`,
      }),
    );
    const opts = createDefaultExportOptions({ format: 'square' });
    const imageBlobs = await renderAllInvoiceImagePages({
      filteredInvoices: manyInvoices,
      options: opts,
      brand: DEFAULT_STORE_BRAND,
      mime: 'image/png',
    });
    // Square fits 5 invoices per slide -> 10 invoices = 2 slides
    expect(imageBlobs.length).toBe(2);
    expect(imageBlobs[0].type).toBe('image/png');

    const pdfBlob = await renderInvoicesAsArchivePdf({
      filteredInvoices: manyInvoices,
      options: opts,
      brand: DEFAULT_STORE_BRAND,
    });
    expect(pdfBlob.type).toBe('application/pdf');
    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(pdfBlob);
    });
    const header = new TextDecoder('latin1').decode(buf);
    expect(header.startsWith('%PDF-1.4')).toBe(true);
    expect(header).toContain('/Count 1');
    expect(header.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('displays the COMPLETE store address across wrapped lines without ellipsis truncation', () => {
    const fullAddress =
      'آذربایجان غربی · میاندوآب - کمربندی جنوبی - خیابان نسخ - رو به روی مساجد جامع و بانک ملی';
    const brand = {
      name: 'فروشگاه لوازم یدکی سلیم‌وند',
      phone: '09355217757',
      address: fullAddress,
      logoUrl: '',
    };

    // Word-wrap helper preserves every word without dropping content
    const wrapped = wrapTextLines((t) => t.length * 8, `آدرس: ${fullAddress}`, 360, 4);
    expect(wrapped.length).toBeGreaterThanOrEqual(2);
    expect(wrapped.join(' ')).toContain('مساجد جامع و بانک ملی');
    expect(wrapped.some((l) => l.includes('…'))).toBe(false);

    const invoices = [sampleInvoice({ number: '101', issuedAt: '2026-12-24T10:15:00' })];
    for (const format of ['story', 'square', 'landscape', 'pdf'] as ExportOutputFormat[]) {
      const options = createDefaultExportOptions({ format, theme: 'navy' });
      const canvas = renderInvoiceExportCanvas({
        invoices,
        allInvoices: invoices,
        options,
        brand,
        pageIndex: 0,
        pageCount: 1,
        startRowOffset: 0,
      });
      const texts = (mockCtx.drawnByCanvas.get(canvas) ?? []).map((d) => d.text);
      const joined = texts.join(' ');
      expect(joined).toContain('آذربایجان غربی');
      expect(joined).toContain('خیابان نسخ');
      expect(joined).toContain('مساجد جامع و بانک ملی');
      expect(texts.some((t) => t.includes('مساج…'))).toBe(false);
    }
  });

  it('keeps every column in a strict fixed X position across all rows regardless of text length', () => {
    const invoices = [
      sampleInvoice({
        number: 'INV-000018',
        issuedAt: '2026-12-24T09:30:00',
        customerName: 'حمید',
        total: '500000',
        paidAmount: '500000',
        paymentStatus: 'paid',
      }),
      sampleInvoice({
        number: 'INV-000017',
        issuedAt: '2026-12-24T10:15:00',
        customerName: 'محمدرضا عبدالرحیمیان میاندوآبی با نام بسیار طولانی برای تست ستون ثابت',
        total: '23456789000',
        paidAmount: '0',
        paymentStatus: 'unpaid',
      }),
      sampleInvoice({
        number: 'INV-000016',
        issuedAt: '2026-12-24T11:45:00',
        customerName: null,
        total: '1276000',
        paidAmount: '1276000',
        paymentStatus: 'paid',
      }),
    ];

    for (const format of ['story', 'square', 'landscape', 'pdf'] as ExportOutputFormat[]) {
      const options = createDefaultExportOptions({ format, theme: 'navy' });
      const [fullW] = [
        format === 'story' ? 1080 : format === 'square' ? 1080 : format === 'landscape' ? 1280 : 1240,
      ];
      const layout = resolveFixedColumnTracks({
        format,
        contentW: fullW - 108,
        s: 1,
        visibility: options.visibility,
      });

      // Tracks must never overlap each other in RTL
      for (let i = 1; i < layout.tracks.length; i += 1) {
        expect(layout.tracks[i].x + layout.tracks[i].width).toBeLessThanOrEqual(
          layout.tracks[i - 1].x,
        );
      }

      const canvas = renderInvoiceExportCanvas({
        invoices,
        allInvoices: invoices,
        options,
        brand: DEFAULT_STORE_BRAND,
        pageIndex: 0,
        pageCount: 1,
        startRowOffset: 0,
      });
      const drawn = mockCtx.drawnByCanvas.get(canvas) ?? [];

      // Every payment status label («پرداخت کامل» / «پرداخت‌نشده») MUST sit at the EXACT same X (aligned under «وضعیت پرداخت» header)!
      const statusHeaderDraw = drawn.find((d) => d.text === 'وضعیت پرداخت');
      expect(statusHeaderDraw).toBeTruthy();
      const statusDraws = drawn.filter(
        (d) => d.text === 'پرداخت کامل' || d.text === 'پرداخت‌نشده',
      );
      expect(statusDraws.length).toBe(3);
      const statusXs = new Set(statusDraws.map((d) => d.x));
      expect(statusXs.size).toBe(1);
      expect(statusDraws[0].x).toBe(statusHeaderDraw!.x);

      // Every main amount («... ریال») row cell AND its financial sub-lines MUST sit at the EXACT same X (aligned under «مبلغ کل» header)!
      const amountHeaderDraw = drawn.find((d) => d.text === 'مبلغ کل');
      expect(amountHeaderDraw).toBeTruthy();
      const amountX = amountHeaderDraw!.x;
      const mainAmountDraws = drawn.filter(
        (d) => d.x === amountX && /^[۰-۹…].* ریال$/.test(d.text),
      );
      expect(mainAmountDraws.map((d) => d.text), `format=${format}`).toHaveLength(3);
      const allAmountColRialDraws = drawn.filter(
        (d) => d.x === amountX && d.text.endsWith(' ریال'),
      );
      expect(allAmountColRialDraws.length).toBeGreaterThanOrEqual(3);

      // Every invoice number cell MUST sit at the EXACT same X!
      const invNoDraws = drawn.filter((d) => d.text.startsWith('INV-'));
      expect(invNoDraws.length).toBe(3);
      const invNoXs = new Set(invNoDraws.map((d) => d.x));
      expect(invNoXs.size).toBe(1);
    }
  });

  it('prevents invoice rows from ever overlapping the footer even with long address, 5 KPIs, and many invoices', () => {
    const longBrand = {
      name: 'فروشگاه لوازم یدکی سلیم‌وند',
      phone: '09355217757',
      address:
        'آذربایجان غربی · میاندوآب - کمربندی جنوبی - خیابان نسخ - رو به روی مساجد جامع و بانک ملی شعبه مرکزی',
      logoUrl: '',
    };
    const manyInvoices = Array.from({ length: 14 }, (_, idx) =>
      sampleInvoice({
        number: `INV-${String(100 + idx).padStart(6, '0')}`,
        issuedAt: `2026-12-24T${String(8 + (idx % 12)).padStart(2, '0')}:15:00`,
        customerName: idx % 2 === 0 ? 'حمید' : null,
        total: String((idx + 1) * 950000),
        paidAmount: idx % 3 === 0 ? '0' : String((idx + 1) * 950000),
        paymentStatus: idx % 3 === 0 ? 'unpaid' : 'paid',
      }),
    );

    const options = createDefaultExportOptions({
      format: 'story',
      theme: 'navy',
      visibility: {
        ...defaultExportVisibility(),
        showKpiAvg: true,
        showItems: false,
      },
    });

    const plan = computeInvoiceExportLayout({ options, brand: longBrand, scale: 1 });
    expect(plan.rowsBottomLimitY).toBeLessThanOrEqual(plan.footerDividerY);
    expect(plan.footerDividerY).toBeLessThan(plan.footerTextY);

    const pages = paginateInvoicesForExport(manyInvoices, options, longBrand);
    expect(pages.length).toBeGreaterThanOrEqual(2);

    // Even if forced with more invoices than natural fit, rows still stay strictly above footerDividerY!
    const canvas = renderInvoiceExportCanvas({
      invoices: manyInvoices.slice(0, Math.min(12, manyInvoices.length)),
      allInvoices: manyInvoices,
      options,
      brand: longBrand,
      pageIndex: 0,
      pageCount: pages.length,
      startRowOffset: 0,
    });
    const drawn = mockCtx.drawnByCanvas.get(canvas) ?? [];
    const footerDraws = drawn.filter(
      (d) =>
        d.text.includes('اسلاید ۱ از') ||
        (d.text.includes('فروشگاه لوازم یدکی سلیم‌وند') && d.text.includes('09355217757')),
    );
    expect(footerDraws.length).toBe(2);
    const footerY = Math.min(...footerDraws.map((d) => d.y));
    const rowInvoiceDraws = drawn.filter((d) => d.text.startsWith('INV-') || d.text.includes('…'));
    expect(rowInvoiceDraws.length, `drawn=${JSON.stringify(drawn.map((d) => d.text))}`).toBeGreaterThan(0);
    for (const row of rowInvoiceDraws) {
      expect(row.y).toBeLessThan(plan.footerDividerY);
      expect(footerY - row.y).toBeGreaterThan(20);
    }
  });
});
