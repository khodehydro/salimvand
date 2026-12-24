// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SuppliersPage } from './SuppliersPage';

let mockApi = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => mockApi(...(args as [string])),
  downloadFile: vi.fn(),
}));

const sampleSuppliers = [
  {
    id: 'sup-1',
    name: 'پخش لنت غرب',
    mobile: '09124445566',
    phone: '04432223344',
    address: 'میاندواب، شهرک صنعتی',
    taxId: '14001234567',
    notes: 'ارسال سریع',
    isActive: true,
  },
  {
    id: 'sup-2',
    name: 'بازرگانی دنسو',
    mobile: '09127778899',
    phone: null,
    address: 'ارومیه',
    taxId: null,
    notes: null,
    isActive: true,
  },
];

const sampleDebtors = [
  { id: 'sup-1', name: 'پخش لنت غرب', mobile: '09124445566', debt: '6000000', invoiceCount: 2 },
];

const sampleProfile = {
  ...sampleSuppliers[0],
  debt: '6000000',
  invoiceCount: 2,
  purchases: [
    {
      id: 'pur-1',
      number: 'PUR-1001',
      total: '5000000',
      paidAmount: '2000000',
      status: 'issued',
      issuedAt: '2026-12-21T09:00:00Z',
      items: [{ id: 'pi-1', productName: 'لنت ۲۰۶', quantity: 5, unitPrice: '1000000', lineTotal: '5000000' }],
    },
  ],
  supplierPayments: [
    { id: 'sp-1', amount: '2000000', method: 'transfer', paidAt: '2026-12-21T10:00:00Z', notes: 'واریز پایا' },
  ],
};

function defaultApi(path: string, init?: RequestInit) {
  if (path === '/settings') return Promise.resolve({ data: { 'store.profile': {} } });
  if (path === '/suppliers/debtors') return Promise.resolve({ data: sampleDebtors });
  if (path === '/suppliers' && init?.method === 'POST') return Promise.resolve({ data: { id: 'sup-3' } });
  if (path === '/suppliers') return Promise.resolve({ data: sampleSuppliers });
  if (path === '/suppliers/sup-1') return Promise.resolve({ data: sampleProfile });
  if (path === '/suppliers/sup-2') return Promise.resolve({ data: { ...sampleSuppliers[1], debt: '0', invoiceCount: 0, purchases: [], supplierPayments: [] } });
  return Promise.reject(new Error(`Unexpected api path: ${path}`));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('SuppliersPage unified workspace («تأمین‌کنندگان»)', () => {
  it('renders unified workspace header, 4 KPI cards, searchable table, and zero aside/main/nav/editor elements', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/suppliers';
    const { container } = render(<SuppliersPage />);

    expect(await screen.findByText('پخش لنت غرب')).toBeTruthy();
    expect(screen.getByText('بازرگانی دنسو')).toBeTruthy();

    expect(container.querySelector('section.suppliers-workspace')).toBeTruthy();
    expect(container.querySelector('header.pw-header')).toBeTruthy();
    expect(container.querySelectorAll('.pw-kpis .pw-kpi')).toHaveLength(4);
    expect(container.querySelectorAll('.pw-nav-tab')).toHaveLength(2);

    expect(container.querySelector('aside')).toBeNull();
    expect(container.querySelector('main')).toBeNull();
    expect(container.querySelector('nav')).toBeNull();
    expect(container.querySelector('.editor')).toBeNull();
  });

  it('searches live in table and switches to full debtors accounts tab', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/suppliers';
    render(<SuppliersPage />);

    expect(await screen.findByText('پخش لنت غرب')).toBeTruthy();

    // Live client-side search
    fireEvent.change(screen.getByLabelText('جست‌وجوی تأمین‌کنندگان'), {
      target: { value: 'دنسو' },
    });
    expect(screen.getByText('بازرگانی دنسو')).toBeTruthy();
    expect(screen.queryByText('پخش لنت غرب')).toBeNull();

    // Switch to debtors tab
    fireEvent.click(screen.getByRole('tab', { name: /بدهکاران حساب/ }));
    expect(screen.getByText('پخش لنت غرب')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'مشاهده حساب' })).toBeTruthy();
  });

  it('creates a new supplier in a modal dialog and normalizes Persian mobile digits', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/suppliers';
    render(<SuppliersPage />);

    expect(await screen.findByText('پخش لنت غرب')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'تأمین‌کننده جدید' }));

    const dialog = await screen.findByRole('dialog', { name: 'ثبت تأمین‌کننده' });
    fireEvent.change(within(dialog).getByPlaceholderText('مثلاً پخش لنت غرب'), {
      target: { value: 'شرکت برتر یدک' },
    });
    fireEvent.change(within(dialog).getByPlaceholderText('09123456789'), {
      target: { value: '۰۹۱۲۹۹۹۸۸۷۷' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'ثبت تأمین‌کننده' }));

    await waitFor(() =>
      expect(mockApi).toHaveBeenCalledWith(
        '/suppliers',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"mobile":"09129998877"'),
        }),
      ),
    );
  });

  it('opens supplier account profile as a real modal (including deep link) showing purchases and payments', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/suppliers?supplier=sup-1';
    render(<SuppliersPage />);

    const dialog = await screen.findByRole('dialog', { name: 'حساب تأمین‌کننده پخش لنت غرب' });
    expect(within(dialog).getByText('واریز پایا', { exact: false })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'ثبت خرید جدید' })).toBeTruthy();
    expect(within(dialog).getByText('PUR-۱۰۰۱')).toBeTruthy();
  });

  it('respects canManage=false by hiding create, edit, and deactivate actions', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/suppliers';
    render(<SuppliersPage canManage={false} />);

    expect(await screen.findByText('پخش لنت غرب')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'تأمین‌کننده جدید' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ویرایش' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'غیرفعال' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'حساب' }).length).toBeGreaterThan(0);
  });
});
