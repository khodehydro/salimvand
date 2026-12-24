// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CustomersPage } from './CustomersPage';

let mockApi = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => mockApi(...(args as [string])),
  downloadFile: vi.fn(),
}));

const sampleCustomers = [
  {
    id: 'cust-1',
    name: 'احمد رضایی',
    mobile: '09123456789',
    address: 'میاندواب، خیابان امام',
    notes: 'مشتری دائمی',
    debt: '8500000',
    totalPurchase: '42000000',
    lastPurchase: '2026-12-20T10:00:00Z',
    invoiceCount: 3,
  },
  {
    id: 'cust-2',
    name: 'مریم احمدی',
    mobile: '09351112233',
    address: 'ارومیه',
    notes: '',
    debt: '0',
    totalPurchase: '12000000',
    lastPurchase: '2026-12-22T11:00:00Z',
    invoiceCount: 1,
  },
];

const sampleDetail = {
  ...sampleCustomers[0],
  invoices: [
    {
      id: 'inv-101',
      number: '101',
      total: '10000000',
      paidAmount: '1500000',
      paymentStatus: 'partial',
      issuedAt: '2026-12-20T10:00:00Z',
      items: [{ productName: 'لنت ترمز ۲۰۶', quantity: 2 }],
      payments: [
        {
          amount: '1500000',
          method: 'credit',
          checks: [
            {
              id: 'chk-1',
              checkNumber: '778899',
              bank: 'ملت',
              amount: '1500000',
              dueDate: '2026-12-28T00:00:00Z',
              status: 'pending',
            },
          ],
        },
      ],
    },
  ],
  payments: [
    { amount: '1500000', method: 'cash', paidAt: '2026-12-21T12:00:00Z', notes: 'علی‌الحساب' },
  ],
  smsLogs: [{ id: 'sms-1', message: 'فاکتور شما صادر شد', status: 'sent', createdAt: '2026-12-20T10:05:00Z' }],
};

const sampleVehicles = [
  {
    id: 'veh-1',
    plate: 'ایران ۴۴ - ب ۱۲۳',
    year: 1401,
    chassis: 'IR-9911',
    notes: 'رنگ سفید',
    trim: {
      id: 'trim-1',
      name: 'تیپ ۵',
      model: { id: 'mod-1', name: '۲۰۶', make: { id: 'make-1', name: 'پژو' } },
    },
  },
];

function defaultApi(path: string, init?: RequestInit) {
  if (path === '/settings') {
    return Promise.resolve({ data: { 'store.profile': { logoUrl: '/uploads/site/logo.webp' } } });
  }
  if (path === '/customers') {
    if (init?.method === 'POST') return Promise.resolve({ data: { id: 'cust-3' } });
    return Promise.resolve({ data: sampleCustomers });
  }
  if (path === '/customers/cust-1' && (!init || !init.method || init.method === 'GET')) {
    return Promise.resolve({ data: sampleDetail });
  }
  if (path === '/customers/cust-1/vehicles') return Promise.resolve({ data: sampleVehicles });
  if (path === '/customers/cust-2/vehicles') return Promise.resolve({ data: [] });
  if (path === '/vehicles/tree') {
    return Promise.resolve({
      data: [
        {
          id: 'make-1',
          name: 'پژو',
          models: [{ id: 'mod-1', name: '۲۰۶', trims: [{ id: 'trim-1', name: 'تیپ ۵' }] }],
        },
      ],
    });
  }
  if (path === '/customers/cust-1/payments' && init?.method === 'POST') {
    return Promise.resolve({ data: { remainingDebt: '0' } });
  }
  if (path === '/customers/cust-1' && init?.method === 'PATCH') {
    return Promise.resolve({ data: { ok: true } });
  }
  return Promise.reject(new Error(`Unexpected api path: ${path}`));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('CustomersPage unified workspace («مشتریان»)', () => {
  it('renders unified workspace header, 4 interactive KPIs, aligned table, and zero aside/main/nav elements', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/customers';
    const { container } = render(<CustomersPage />);

    expect(await screen.findByText('احمد رضایی')).toBeTruthy();
    expect(screen.getByText('مریم احمدی')).toBeTruthy();

    expect(container.querySelector('section.customers-workspace')).toBeTruthy();
    expect(container.querySelector('header.pw-header')).toBeTruthy();
    expect(container.querySelectorAll('.pw-kpis .pw-kpi')).toHaveLength(4);
    expect(container.querySelectorAll('.pw-nav-tab')).toHaveLength(2);

    // Regression guard: never use <aside>, <main>, or <nav> inside .admin section
    expect(container.querySelector('aside')).toBeNull();
    expect(container.querySelector('main')).toBeNull();
    expect(container.querySelector('nav')).toBeNull();

    const emblemImg = container.querySelector('.pw-header-emblem img') as HTMLImageElement | null;
    expect(emblemImg?.getAttribute('src')).toBe('/uploads/site/logo.webp');
  });

  it('filters instantly by name/Persian mobile and toggles debtor filter', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/customers';
    render(<CustomersPage />);

    expect(await screen.findByText('احمد رضایی')).toBeTruthy();

    // Click debtors filter segment
    fireEvent.click(screen.getByRole('tab', { name: /بدهکاران/ }));
    expect(screen.getByText('احمد رضایی')).toBeTruthy();
    expect(screen.queryByText('مریم احمدی')).toBeNull();

    // Reset to all and search with Persian digits
    fireEvent.click(screen.getByRole('tab', { name: 'همه' }));
    fireEvent.change(screen.getByLabelText('جست‌وجوی مشتریان'), { target: { value: '۰۹۳۵' } });
    expect(screen.getByText('مریم احمدی')).toBeTruthy();
    expect(screen.queryByText('احمد رضایی')).toBeNull();
  });

  it('creates a new customer normalizing Persian mobile digits', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/customers';
    render(<CustomersPage />);

    expect(await screen.findByText('احمد رضایی')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'مشتری جدید' }));

    fireEvent.change(screen.getByPlaceholderText('مثلاً احمد رضایی'), {
      target: { value: 'علی کریمی' },
    });
    fireEvent.change(screen.getByPlaceholderText('09123456789'), {
      target: { value: '۰۹۱۲۱۱۱۲۲۳۳' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت مشتری' }));

    await waitFor(() =>
      expect(mockApi).toHaveBeenCalledWith(
        '/customers',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"mobile":"09121112233"'),
        }),
      ),
    );
  });

  it('opens customer dossier modal (including deep link) and displays invoices, checks, payments, vehicles & SMS', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/customers?customer=cust-1';
    render(<CustomersPage />);

    const dialog = await screen.findByRole('dialog', { name: 'پروندهٔ احمد رضایی' });
    expect(within(dialog).getByText('پژو ۲۰۶ · تیپ ۵')).toBeTruthy();
    expect(within(dialog).getByText('لنت ترمز ۲۰۶')).toBeTruthy();
    expect(within(dialog).getByText(/تاریخچه پرداخت‌ها/)).toBeTruthy();
    expect(within(dialog).getByText('علی‌الحساب', { exact: false })).toBeTruthy();
    expect(within(dialog).getByText('فاکتور شما صادر شد')).toBeTruthy();
  });

  it('opens quick debt payment modal with «تسویه کامل» fill and submits payment', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/customers';
    render(<CustomersPage />);

    expect(await screen.findByText('احمد رضایی')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'دریافت بدهی' }));

    const dialog = await screen.findByRole('dialog', { name: 'ثبت پرداخت مشتری' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'تسویه کامل' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'کارت‌خوان' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'ثبت پرداخت' }));

    await waitFor(() =>
      expect(mockApi).toHaveBeenCalledWith(
        '/customers/cust-1/payments',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ amount: '8500000', method: 'card' }),
        }),
      ),
    );
  });

  it('respects canManage=false and canPay=false permissions', async () => {
    mockApi = vi.fn((path: string, init?: RequestInit) => defaultApi(path, init));
    window.location.hash = '#/customers';
    render(<CustomersPage canManage={false} canPay={false} />);

    expect(await screen.findByText('احمد رضایی')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'مشتری جدید' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'دریافت بدهی' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ویرایش' })).toBeNull();
  });

  it('keeps broken legacy customer CSS removed and harmonizes all shared .pw-* rules across customers, purchases & suppliers', () => {
    const globalCss = readFileSync('src/styles.css', 'utf8');
    const pwCss = readFileSync('src/products-workspace.css', 'utf8');
    const ptCss = readFileSync('src/partners-workspace.css', 'utf8');

    expect(globalCss).not.toContain('.customer-head');
    expect(globalCss).not.toContain('.customer-vehicle-form');
    expect(globalCss).not.toContain('.purchase-builder');
    expect(globalCss).not.toContain('.supplier-debt-cards');
    expect(pwCss).toContain('.customers-workspace');
    expect(pwCss).toContain('.purchases-workspace');
    expect(pwCss).toContain('.suppliers-workspace');
    expect(ptCss).toContain('.admin section.customers-workspace');
    expect(ptCss).toContain('.admin section.purchases-workspace');
    expect(ptCss).toContain('.admin section.suppliers-workspace');
    expect(ptCss).toContain('.pws-card');
    expect(ptCss.replace(/\/\*[\s\S]*?\*\//g, '')).not.toContain('.pt-card');

    // Regression guard: every scoped shared .pw-* rule (header, kpis, nav, icon, empty)
    // must include .customers-workspace, .purchases-workspace AND .suppliers-workspace.
    const strippedPw = pwCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const ruleRe = /([^{}@]+)\{[^}]*\}/g;
    let match: RegExpExecArray | null;
    const brokenSharedRules: string[] = [];
    while ((match = ruleRe.exec(strippedPw))) {
      const sels = match[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const isProductOnly = sels.every((s) =>
        /pw-(thead|row|subhead|subrow|subtable|sub-|card|cell|check|product-|thumb|collapse|code|line-pill|meta-badges|stock-|actions-cell|price-cell|qty-cell|place-|bulk-bar|menu|table-card)|stock-stepper|inv-structure-panel/.test(
          s,
        ),
      );
      if (isProductOnly) continue;
      if (sels.some((s) => s.includes('.labels-workspace .pw-'))) {
        const joined = sels.join(', ');
        if (
          !joined.includes('.customers-workspace') ||
          !joined.includes('.purchases-workspace') ||
          !joined.includes('.suppliers-workspace')
        ) {
          brokenSharedRules.push(joined);
        }
      }
    }
    expect(brokenSharedRules).toEqual([]);
  });
});
