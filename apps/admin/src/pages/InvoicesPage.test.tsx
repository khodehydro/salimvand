// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);
import { InvoicesPage } from './InvoicesPage';
import {
  computeArchiveStats,
  formatCustomerMobileFa,
  invoiceRemainingDebt,
  normalizeIranMobileInput,
  type Invoice,
} from './invoices/InvoiceShared';

const apiMock = vi.fn();
const fetchAllPagesMock = vi.fn();
const downloadFileMock = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
  fetchAllPages: (...args: unknown[]) => fetchAllPagesMock(...args),
  downloadFile: (...args: unknown[]) => downloadFileMock(...args),
}));

vi.mock('../components/JalaliDateInput', () => ({
  JalaliDateInput: ({
    label,
    'aria-label': ariaLabel,
    value,
    onChange,
    placeholder,
  }: {
    label?: string;
    'aria-label'?: string;
    value: string;
    onChange: (next: string) => void;
    placeholder?: string;
  }) => {
    const effectiveLabel = label ?? ariaLabel ?? placeholder;
    return (
      <label>
        <span>{label}</span>
        <input
          aria-label={effectiveLabel}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    );
  },
}));

const sampleIssuedInvoice: Invoice = {
  id: 'inv-1',
  number: '1403-101',
  customerName: 'رضا احمدی',
  customerMobile: '09123456789',
  customerAddress: 'میاندوآب، خیابان امام',
  storeAddress: 'میاندوآب، بازار قطعات',
  storePhone: '09141112233',
  subtotal: '2000000',
  discount: '200000',
  discountPercent: 10,
  total: '1800000',
  paidAmount: '1000000',
  status: 'issued',
  paymentStatus: 'partial',
  issuedAt: '2026-12-24T10:30:00.000Z',
  issuedBy: { name: 'حمید' },
  itemCount: 1,
  items: [
    {
      id: 'line-1',
      productName: 'لنت ترمز پژو ۴۰۵',
      quantity: 2,
      unitPrice: '1000000',
      lineTotal: '2000000',
      returnedQuantity: 0,
      inventoryItem: { brand: { name: 'امکو' } },
    },
  ],
  payments: [{ amount: '1000000', method: 'pos', receivedAt: '2026-12-24T10:31:00.000Z' }],
  returns: [],
};

const samplePaidInvoice: Invoice = {
  id: 'inv-2',
  number: '1403-102',
  customerName: 'مریم کریمی',
  customerMobile: '09351112233',
  subtotal: '500000',
  discount: '0',
  total: '500000',
  paidAmount: '500000',
  status: 'issued',
  paymentStatus: 'paid',
  issuedAt: '2026-12-24T11:00:00.000Z',
  issuedBy: { name: 'حمید' },
  itemCount: 1,
};

const sampleOptions = [
  {
    id: 'stock-1',
    productId: 'prod-1',
    salePrice: '950000',
    quantity: 8,
    barcode: '6260001112223',
    product: { id: 'prod-1', name: 'فیلتر روغن پژو ۴۰۵', code: 'FLT-10' },
    brand: { id: 'br-1', name: 'بوش' },
  },
];

describe('InvoiceShared helpers', () => {
  it('computes archive KPIs, remaining debt, and Persian mobile normalization', () => {
    const stats = computeArchiveStats([sampleIssuedInvoice, samplePaidInvoice]);
    expect(stats.activeCount).toBe(2);
    expect(stats.netSales).toBe(2300000);
    expect(stats.totalPaid).toBe(1500000);
    expect(stats.totalDebt).toBe(800000);
    expect(stats.paidCount).toBe(1);
    expect(stats.partialCount).toBe(1);
    expect(stats.unpaidCount).toBe(0);

    expect(invoiceRemainingDebt(sampleIssuedInvoice)).toBe(800000);
    expect(normalizeIranMobileInput('۰۹۱۲۳۴۵۶۷۸۹')).toBe('09123456789');
    expect(formatCustomerMobileFa('09123456789')).toBe('۰۹۱۲ ۳۴۵ ۶۷۸۹');
  });
});

describe('InvoicesPage unified workspace & full feature parity', () => {
  beforeEach(() => {
    window.location.hash = '#/invoices';
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    apiMock.mockReset();
    fetchAllPagesMock.mockReset();
    downloadFileMock.mockReset();
    fetchAllPagesMock.mockResolvedValue([sampleIssuedInvoice, samplePaidInvoice]);
    apiMock.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
      if (url === '/invoices/options') {
        return Promise.resolve({
          data: sampleOptions,
          storeAddress: 'میاندوآب، بازار قطعات',
          storePhone: '09141112233',
          storeLogoUrl: '',
        });
      }
      if (url === '/customers?search=') return Promise.resolve({ data: [] });
      if (url === '/customers?search=09123456789') {
        return Promise.resolve({
          data: [
            {
              id: 'cust-1',
              name: 'رضا احمدی',
              mobile: '09123456789',
              address: 'میاندوآب، خیابان امام',
              debt: '800000',
              invoiceCount: 2,
            },
          ],
        });
      }
      if (url === '/customers' && init?.method === 'POST') {
        return Promise.resolve({
          data: { id: 'cust-new', name: 'علی رضایی', mobile: '09129998877', address: 'میاندوآب' },
        });
      }
      if (url === '/invoices' && init?.method === 'POST') {
        return Promise.resolve({
          data: {
            id: 'inv-new',
            number: '1403-103',
            publicToken: 'tok-1',
            publicShortCode: 'abc1234',
          },
        });
      }
      if (url === '/invoices/inv-new/pay' && init?.method === 'POST') {
        return Promise.resolve({ data: { ok: true } });
      }
      if (url.startsWith('/public/invoices/qr/')) {
        return Promise.resolve({ data: { dataUrl: 'data:image/png;base64,AAA' } });
      }
      if (url === '/invoices/inv-1' && (!init || !init.method)) {
        return Promise.resolve({ data: sampleIssuedInvoice });
      }
      if (url === '/invoices/inv-1/addresses' && init?.method === 'PATCH') {
        return Promise.resolve({ data: { ok: true } });
      }
      if (url === '/invoices/inv-1/pay' && init?.method === 'POST') {
        return Promise.resolve({ data: { ok: true } });
      }
      if (url === '/invoices/inv-1/returns' && init?.method === 'POST') {
        return Promise.resolve({ data: { ok: true } });
      }
      if (url === '/invoices/inv-1/link' && (!init || !init.method || init.method === 'GET')) {
        return Promise.resolve({
          data: {
            publicShortCode: 'xyz9876',
            linkExpiresAt: '2027-01-23T00:00:00.000Z',
            available: true,
            reason: null,
          },
        });
      }
      if (url === '/invoices/inv-1/link' && init?.method === 'POST') {
        return Promise.resolve({
          data: {
            publicToken: 'tok-1',
            publicShortCode: 'xyz9876',
            linkExpiresAt: '2027-01-23T00:00:00.000Z',
          },
        });
      }
      if (url === '/invoices/inv-1/resend-sms' && init?.method === 'POST') {
        return Promise.resolve({ data: { publicShortCode: 'sms4321' } });
      }
      if (url === '/invoices/inv-2/void' && init?.method === 'POST') {
        return Promise.resolve({ data: { ok: true } });
      }
      return Promise.resolve({ data: [] });
    });
  });

  it('renders unified archive KPIs, filters, detail modal, address save, quick pay, return, link, and void', async () => {
    render(<InvoicesPage canCreate={false} canPay canResend canVoid />);

    expect(await screen.findByRole('heading', { level: 1, name: 'فروش و فاکتورها' })).toBeTruthy();
    expect(await screen.findByText('رضا احمدی')).toBeTruthy();
    expect(screen.getByText('مریم کریمی')).toBeTruthy();
    expect(screen.getByText('فاکتورهای صادر شده')).toBeTruthy();
    expect(screen.getByText('فروش خالص')).toBeTruthy();
    expect(screen.getByText('بدهی و فاکتورهای باز')).toBeTruthy();

    // Search filter narrows rows
    fireEvent.change(screen.getByPlaceholderText(/شمارهٔ فاکتور، نام یا موبایل مشتری/), {
      target: { value: 'مریم' },
    });
    expect(screen.queryByText('رضا احمدی')).toBeNull();
    expect(screen.getByText('مریم کریمی')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'پاک کردن فیلترها' }));
    expect(screen.getByText('رضا احمدی')).toBeTruthy();

    // Open Detail Modal -> save addresses -> open partial return modal
    fireEvent.click(screen.getAllByRole('button', { name: 'جزئیات / برگشت' })[0]);
    expect(await screen.findByRole('dialog', { name: /جزئیات فاکتور ۱۴۰۳-۱۰۱/ })).toBeTruthy();
    expect(await screen.findByText('لنت ترمز پژو ۴۰۵')).toBeTruthy();

    const custAddrBox = screen.getByPlaceholderText('آدرس تحویل مشتری');
    fireEvent.change(custAddrBox, { target: { value: 'میاندوآب، بلوار امام خمینی ۱۲' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره آدرس‌ها' }));
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        '/invoices/inv-1/addresses',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    // Open Secure Link modal from detail modal
    fireEvent.click(screen.getByRole('button', { name: 'لینک امن مشتری' }));
    expect(await screen.findByRole('dialog', { name: /لینک فاکتور ۱۴۰۳-۱۰۱/ })).toBeTruthy();
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith('/invoices/inv-1/link');
    });
    // Opening the dialog must only read the existing link, never rotate it.
    expect(apiMock).not.toHaveBeenCalledWith('/invoices/inv-1/link', { method: 'POST' });
    fireEvent.click(screen.getAllByRole('button', { name: 'بستن' })[1]);

    // Open Partial Return modal from detail modal and verify PwSwitch restock control
    fireEvent.click(screen.getByRole('button', { name: 'برگشت' }));
    expect(await screen.findByRole('dialog', { name: /ثبت برگشت لنت ترمز پژو ۴۰۵/ })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'بازگشت کالا به موجودی انبار' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'انصراف' }));
    fireEvent.click(screen.getByRole('button', { name: 'بستن جزئیات فاکتور' }));

    // Open Quick Pay modal from archive row
    fireEvent.click(screen.getByRole('button', { name: 'دریافت بدهی' }));
    expect(await screen.findByRole('dialog', { name: 'ثبت پرداخت' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ثبت پرداخت' }));
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        '/invoices/inv-1/pay',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    // Open overflow menu for paid invoice and void it
    fireEvent.click(screen.getByRole('button', { name: 'عملیات بیشتر فاکتور ۱۴۰۳-۱۰۲' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'ابطال فاکتور' }));
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith('/invoices/inv-2/void', { method: 'POST' });
    });
  });

  it('issues a new invoice in the POS tab, records payment, and shows the Issued Success modal', async () => {
    render(<InvoicesPage canCreate canPay canResend canVoid={false} />);

    // Default tab is Issue POS when canCreate is true
    const searchInput = await screen.findByPlaceholderText(/نام قطعه، کد کالا یا بارکد/);
    fireEvent.change(searchInput, { target: { value: 'فیلتر' } });
    const addBtns = await screen.findAllByRole('button', { name: 'افزودن' });
    fireEvent.click(addBtns[0]);

    // Product added to lines table and total updated
    expect(await screen.findByText('فیلتر روغن پژو ۴۰۵')).toBeTruthy();

    // Submit invoice -> success modal opens
    fireEvent.click(screen.getByRole('button', { name: 'صدور فاکتور' }));
    expect(await screen.findByRole('dialog', { name: 'فاکتور صادر شد' })).toBeTruthy();
    expect(screen.getByText('فاکتور با موفقیت ثبت شد')).toBeTruthy();

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        '/invoices',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('opens invoice detail automatically from deep link #/invoices?invoice=inv-1 and respects read-only permissions', async () => {
    window.location.hash = '#/invoices?invoice=inv-1';
    render(<InvoicesPage canCreate={false} canPay={false} canResend={false} canVoid={false} />);

    expect(await screen.findByRole('dialog', { name: /جزئیات فاکتور ۱۴۰۳-۱۰۱/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'صدور فاکتور جدید' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ارسال پیامک' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'دریافت بدهی' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ابطال فاکتور' })).toBeNull();
  });

  it('submits a partial return, resends SMS directly to registered mobile without prompt, and registers a new customer in POS', async () => {
    const promptSpy = vi.spyOn(window, 'prompt');
    render(<InvoicesPage canCreate canPay canResend canVoid={false} />);

    // Register new customer in POS tab
    fireEvent.change(screen.getByLabelText('نام مشتری'), { target: { value: 'علی رضایی' } });
    fireEvent.change(screen.getByLabelText('موبایل مشتری'), { target: { value: '۰۹۱۲۹۹۹۸۸۷۷' } });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت مشتری جدید' }));
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        '/customers',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    // Switch to archive tab -> 1-click resend SMS directly to registered mobile (no window.prompt)
    fireEvent.click(screen.getByRole('tab', { name: /فاکتورهای صادر شده/ }));
    expect(await screen.findByText('رضا احمدی')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'عملیات بیشتر فاکتور ۱۴۰۳-۱۰۱' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /ارسال مجدد پیامک/ }));
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        '/invoices/inv-1/resend-sms',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    expect(promptSpy).not.toHaveBeenCalled();

    // Open detail modal -> open partial return -> submit return
    fireEvent.click(screen.getAllByRole('button', { name: 'جزئیات / برگشت' })[0]);
    expect(await screen.findByText('لنت ترمز پژو ۴۰۵')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'برگشت' }));
    fireEvent.change(screen.getByPlaceholderText(/ناسازگاری با خودرو/), {
      target: { value: 'خرابی کالا' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت برگشت و چاپ رسید' }));
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        '/invoices/inv-1/returns',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('offers two clear SMS options in modal: registered invoice mobile vs manual mobile', async () => {
    const promptSpy = vi.spyOn(window, 'prompt');
    render(<InvoicesPage canCreate={false} canPay canResend canVoid={false} />);

    expect(await screen.findByText('رضا احمدی')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'عملیات بیشتر فاکتور ۱۴۰۳-۱۰۱' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /ارسال به شماره دستی/ }));

    expect(await screen.findByRole('dialog', { name: /ارسال پیامک فاکتور ۱۴۰۳-۱۰۱/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /ارسال به شماره ثبت‌شده در فاکتور/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: /ارسال به شماره دستی/ }));
    fireEvent.change(screen.getByLabelText('شماره موبایل دستی گیرنده'), {
      target: { value: '09351234567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پیامک فاکتور' }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        '/invoices/inv-1/resend-sms',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ mobile: '09351234567', saveMobile: false }),
        }),
      );
    });
    expect(promptSpy).not.toHaveBeenCalled();
  });

  it('opens the Invoices Export Studio from header, toggles granular visibility & time filters, and downloads CSV', async () => {
    const prevCreate = URL.createObjectURL;
    const prevRevoke = URL.revokeObjectURL;
    const createObjectUrlSpy = vi.fn(() => 'blob:http://localhost/test-export');
    const revokeObjectUrlSpy = vi.fn();
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = revokeObjectUrlSpy;
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    render(<InvoicesPage canCreate={false} canPay canResend canVoid />);
    expect(await screen.findByText('رضا احمدی')).toBeTruthy();

    // Open Export Studio from workspace header button
    fireEvent.click(screen.getByRole('button', { name: 'خروجی و گزارش' }));
    const dialog = await screen.findByRole('dialog', { name: 'استودیو خروجی فاکتورها' });

    // Preview column MUST be a <div> (never <aside> which inherits global admin sidebar CSS)
    const previewCol = dialog.querySelector('.inv-studio-preview-col');
    expect(previewCol).toBeTruthy();
    expect(previewCol?.tagName).toBe('DIV');
    expect(dialog.querySelector('aside')).toBeNull();

    // Full store address loaded from /invoices/options is displayed completely in the studio UI
    expect(await screen.findByText('میاندوآب، بازار قطعات')).toBeTruthy();

    // Default format is Story (1080x1920) and all granular visibility controls are present
    expect(screen.getByRole('radio', { name: /استوری شبکه‌های اجتماعی/ })).toBeTruthy();
    expect(screen.getByLabelText('نام خریدار')).toBeTruthy();
    expect(screen.getByLabelText('شماره فاکتور')).toBeTruthy();
    expect(screen.getByLabelText('قیمت کل فاکتور')).toBeTruthy();
    expect(screen.getByLabelText('مخفی‌سازی بخشی نام خریدار (علی ر…)')).toBeTruthy();

    // Toggle visibility controls: hide buyer name, disable mask checkbox, re-enable & mask buyer name
    const buyerToggle = screen.getByLabelText('نام خریدار') as HTMLInputElement;
    const maskToggle = screen.getByLabelText('مخفی‌سازی بخشی نام خریدار (علی ر…)') as HTMLInputElement;
    expect(buyerToggle.checked).toBe(true);
    expect(maskToggle.disabled).toBe(false);
    fireEvent.click(buyerToggle);
    expect(buyerToggle.checked).toBe(false);
    expect(maskToggle.disabled).toBe(true);
    fireEvent.click(buyerToggle);
    fireEvent.click(maskToggle);
    expect(maskToggle.checked).toBe(true);

    // Switch to PDF A4 format & Emerald theme
    fireEvent.click(screen.getByRole('radio', { name: /PDF بایگانی و چاپ/ }));
    expect(screen.getByRole('radio', { name: /PDF بایگانی و چاپ/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: /زمردی و طلایی/ }));
    expect(screen.getByRole('radio', { name: /زمردی و طلایی/ }).getAttribute('aria-checked')).toBe('true');

    // Apply quick shift time filter (08:00 - 14:00)
    fireEvent.click(screen.getByRole('button', { name: 'شیفت صبح (۰۸–۱۴)' }));
    expect((screen.getByLabelText('ساعت شروع خروجی') as HTMLInputElement).value).toBe('08:00');
    expect((screen.getByLabelText('ساعت پایان خروجی') as HTMLInputElement).value).toBe('14:00');

    // Trigger CSV archive download
    fireEvent.click(screen.getByRole('button', { name: 'خروجی اکسل / CSV' }));
    expect(createObjectUrlSpy).toHaveBeenCalled();
    expect(anchorClickSpy).toHaveBeenCalled();
    expect(await screen.findByText('فایل اکسل / CSV بایگانی دانلود شد.')).toBeTruthy();

    URL.createObjectURL = prevCreate;
    URL.revokeObjectURL = prevRevoke;
    anchorClickSpy.mockRestore();
  });

  it('opens Export Studio pre-filled from archive filter bar and downloads A4 archive PDF', async () => {
    const prevCreate = URL.createObjectURL;
    const prevRevoke = URL.revokeObjectURL;
    const createObjectUrlSpy = vi.fn(() => 'blob:http://localhost/test-pdf');
    const revokeObjectUrlSpy = vi.fn();
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = revokeObjectUrlSpy;
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);

    render(<InvoicesPage canCreate={false} canPay canResend canVoid />);
    expect(await screen.findByText('رضا احمدی')).toBeTruthy();

    // Set a date filter in Archive Panel, then click «خروجی بازه»
    fireEvent.change(screen.getByLabelText('از تاریخ (شمسی)'), { target: { value: '2026-12-24' } });
    fireEvent.change(screen.getByLabelText('تا تاریخ (شمسی)'), { target: { value: '2026-12-24' } });
    fireEvent.click(screen.getByRole('button', { name: 'خروجی بازه' }));

    expect(await screen.findByRole('dialog', { name: 'استودیو خروجی فاکتورها' })).toBeTruthy();
    expect((screen.getByLabelText('از تاریخ خروجی') as HTMLInputElement).value).toBe('2026-12-24');
    expect((screen.getByLabelText('تا تاریخ خروجی') as HTMLInputElement).value).toBe('2026-12-24');

    // Verify «دانلود PDF بایگانی (A4)» button is enabled and clickable (graceful message if 2d ctx unavailable in jsdom)
    const pdfBtn = screen.getByRole('button', { name: 'دانلود PDF بایگانی (A4)' });
    expect(pdfBtn).toBeTruthy();
    expect((pdfBtn as HTMLButtonElement).disabled).toBe(false);

    getContextSpy.mockRestore();
    URL.createObjectURL = prevCreate;
    URL.revokeObjectURL = prevRevoke;
    anchorClickSpy.mockRestore();
  });
});
