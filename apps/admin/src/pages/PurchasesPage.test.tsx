// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PurchasesPage } from './PurchasesPage';

let mockApi = vi.fn();
let mockFetchAllPages = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => mockApi(...(args as [string])),
  fetchAllPages: (...args: unknown[]) => mockFetchAllPages(...(args as [string])),
  downloadFile: vi.fn(),
}));

const sampleSuppliers = [
  { id: 'sup-1', name: 'پخش لنت غرب' },
  { id: 'sup-2', name: 'بازرگانی دنسو' },
];

const sampleItems = [
  {
    id: 'item-1',
    barcode: '6001234567890',
    purchasePrice: '650000',
    product: { name: 'لنت ترمز جلو ۲۰۶', code: 'BRK-100' },
    brand: { name: 'بوش' },
    quantity: 8,
  },
  {
    id: 'item-2',
    barcode: '6009999888777',
    purchasePrice: '320000',
    product: { name: 'فیلتر روغن پژو', code: 'FLT-200' },
    brand: null,
    quantity: 15,
  },
];

const samplePurchases = [
  {
    id: 'pur-1',
    number: 'PUR-1001',
    supplierId: 'sup-1',
    supplierName: 'پخش لنت غرب',
    total: '5000000',
    paidAmount: '2000000',
    status: 'issued',
    issuedAt: '2026-12-21T09:00:00Z',
  },
  {
    id: 'pur-2',
    number: 'PUR-1002',
    supplierId: 'sup-2',
    supplierName: 'بازرگانی دنسو',
    total: '3200000',
    paidAmount: '3200000',
    status: 'issued',
    issuedAt: '2026-12-23T09:00:00Z',
  },
];

const sampleDetail = {
  ...samplePurchases[0],
  debt: '3000000',
  items: [
    { id: 'pi-1', productName: 'لنت ترمز جلو ۲۰۶', quantity: 5, unitPrice: '1000000', lineTotal: '5000000' },
  ],
  payments: [
    {
      id: 'pay-1',
      amount: '2000000',
      method: 'credit',
      paidAt: '2026-12-21T10:00:00Z',
      check: {
        id: 'schk-1',
        checkNumber: '445566',
        bank: 'ملی',
        amount: '2000000',
        dueDate: '2026-12-30T00:00:00Z',
        status: 'pending',
      },
    },
  ],
};

function defaultApi(path: string, init?: RequestInit) {
  if (path === '/settings') return Promise.resolve({ data: { 'store.profile': {} } });
  if (path === '/suppliers') return Promise.resolve({ data: sampleSuppliers });
  if (path.startsWith('/purchases?')) return Promise.resolve({ data: samplePurchases });
  if (path === '/purchases' && init?.method === 'POST') {
    return Promise.resolve({ data: { ...samplePurchases[0], id: 'pur-3', number: 'PUR-1003' } });
  }
  if (path === '/purchases') return Promise.resolve({ data: samplePurchases });
  if (path === '/purchases/pur-1' || path === '/purchases/pur-3') {
    return Promise.resolve({ data: sampleDetail });
  }
  if (path === '/purchases/pur-1/payments' && init?.method === 'POST') {
    return Promise.resolve({ data: { ok: true } });
  }
  if (path === '/purchases/checks/schk-1/status' && init?.method === 'PATCH') {
    return Promise.resolve({ data: { ok: true } });
  }
  return Promise.reject(new Error(`Unexpected api path: ${path}`));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('PurchasesPage unified workspace («خرید و تأمین»)', () => {
  it('renders unified workspace shell, 4 KPI cards, searchable invoice list, and zero aside/main/nav/editor blocks', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    mockFetchAllPages = vi.fn(() => Promise.resolve(sampleItems));
    window.location.hash = '#/purchases';
    const { container } = render(<PurchasesPage />);

    expect((await screen.findAllByText('پخش لنت غرب')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('بازرگانی دنسو')).length).toBeGreaterThan(0);

    expect(container.querySelector('section.purchases-workspace')).toBeTruthy();
    expect(container.querySelector('header.pw-header')).toBeTruthy();
    expect(container.querySelectorAll('.pw-kpis .pw-kpi')).toHaveLength(4);
    expect(container.querySelectorAll('.pw-nav-tab')).toHaveLength(3);

    expect(container.querySelector('aside')).toBeNull();
    expect(container.querySelector('main')).toBeNull();
    expect(container.querySelector('nav')).toBeNull();
    expect(container.querySelector('.editor')).toBeNull();
  });

  it('filters purchase invoices by unpaid status and search query', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    mockFetchAllPages = vi.fn(() => Promise.resolve(sampleItems));
    window.location.hash = '#/purchases';
    const { container } = render(<PurchasesPage />);

    await screen.findAllByText('پخش لنت غرب');

    fireEvent.click(screen.getByRole('tab', { name: /دارای مانده/ }));
    expect(container.querySelector('.pur-table-wrap')?.textContent).toContain('پخش لنت غرب');
    expect(container.querySelector('.pur-table-wrap')?.textContent).not.toContain('بازرگانی دنسو');

    fireEvent.click(screen.getByRole('tab', { name: 'همه' }));
    fireEvent.change(screen.getByLabelText('جست‌وجوی فاکتورهای خرید'), {
      target: { value: 'دنسو' },
    });
    expect(container.querySelector('.pur-table-wrap')?.textContent).toContain('بازرگانی دنسو');
    expect(container.querySelector('.pur-table-wrap')?.textContent).not.toContain('پخش لنت غرب');
  });

  it('creates a purchase invoice in POS-style builder tab and auto-opens created invoice detail modal', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    mockFetchAllPages = vi.fn(() => Promise.resolve(sampleItems));
    window.location.hash = '#/purchases';
    render(<PurchasesPage />);

    await screen.findAllByText('پخش لنت غرب');
    fireEvent.click(screen.getByRole('button', { name: 'ثبت خرید جدید' }));

    // Pick supplier & inventory item
    fireEvent.change(screen.getByLabelText('تأمین‌کننده'), { target: { value: 'sup-1' } });
    fireEvent.focus(screen.getByRole('combobox', { name: 'قلم انبار' }));
    fireEvent.click(await screen.findByRole('option', { name: /لنت ترمز جلو ۲۰۶/ }));

    // Unit price auto-filled from last purchasePrice (650000); set qty=2 & add line
    fireEvent.change(screen.getByPlaceholderText('۱'), { target: { value: '۲' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن قلم' }));

    const submitBtn = screen.getByRole('button', { name: 'ثبت خرید و افزایش موجودی' }) as HTMLButtonElement;
    await waitFor(() => expect(submitBtn.disabled).toBe(false));
    fireEvent.click(submitBtn);

    await waitFor(() =>
      expect(mockApi).toHaveBeenCalledWith(
        '/purchases',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(await screen.findByRole('dialog', { name: /جزئیات فاکتور خرید/ })).toBeTruthy();
  });

  it('opens purchase invoice detail as a real modal dialog and updates supplier check status', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    mockFetchAllPages = vi.fn(() => Promise.resolve(sampleItems));
    window.location.hash = '#/purchases?purchase=pur-1';
    render(<PurchasesPage />);

    const dialog = await screen.findByRole('dialog', { name: 'جزئیات فاکتور خرید PUR-۱۰۰۱' });
    expect(within(dialog).getByText('لنت ترمز جلو ۲۰۶')).toBeTruthy();
    const checkSelect = within(dialog).getByLabelText('وضعیت چک تأمین‌کننده');
    fireEvent.change(checkSelect, { target: { value: 'cleared' } });

    await waitFor(() =>
      expect(mockApi).toHaveBeenCalledWith('/purchases/checks/schk-1/status', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cleared' }),
      }),
    );
  });

  it('opens supplier payment modal with check details and enforces dueDate on check payments', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    mockFetchAllPages = vi.fn(() => Promise.resolve(sampleItems));
    window.location.hash = '#/purchases';
    render(<PurchasesPage />);

    await screen.findAllByText('پخش لنت غرب');
    fireEvent.click(screen.getByRole('button', { name: 'پرداخت' }));

    const dialog = await screen.findByRole('dialog', { name: 'ثبت پرداخت فاکتور PUR-۱۰۰۱' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'تسویه کامل مانده' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'اعتباری / چک' }));

    // Submitting check payment without dueDate shows inline validation
    fireEvent.click(within(dialog).getByRole('button', { name: 'ثبت پرداخت' }));
    expect(await within(dialog).findByText('تاریخ سررسید چک تأمین‌کننده الزامی است.')).toBeTruthy();
  });

  it('respects canCreate=false by hiding new-purchase tab and header CTA', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    mockFetchAllPages = vi.fn(() => Promise.resolve(sampleItems));
    window.location.hash = '#/purchases';
    const { container } = render(<PurchasesPage canCreate={false} />);

    await screen.findAllByText('پخش لنت غرب');
    expect(screen.queryByRole('button', { name: 'ثبت خرید جدید' })).toBeNull();
    expect(within(container.querySelector('.pw-nav-tabs')!).getAllByRole('tab')).toHaveLength(1);
  });
});
