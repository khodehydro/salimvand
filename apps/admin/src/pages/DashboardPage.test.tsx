// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DashboardPage } from './DashboardPage';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  api: mocks.api,
  downloadFile: mocks.downloadFile,
}));

vi.mock('@salimvand/ui', () => ({
  DonutChart: ({ data }: { data: Array<{ label: string }> }) => (
    <div data-testid="donut-chart">{data.length} categories</div>
  ),
}));

const sampleSummary = {
  products: 120,
  inventoryItems: 140,
  lowStock: 3,
  lowStockItems: [
    {
      id: 'li-1',
      quantity: 1,
      minStock: 4,
      product: { name: 'لنت ترمز پژو ۲۰۶', code: 'LP-206' },
      brand: { name: 'امکو' },
      location: { code: 'A1', name: 'قفسه A1' },
    },
  ],
  stockComposition: [{ quantity: 20, brand: { name: 'امکو' } }],
  categoryComposition: [{ quantity: 20, product: { category: { name: 'ترمز' } } }],
  unpaidInvoices: 2,
  productsWithoutImages: 4,
  productsWithoutPartNumber: 1,
  productsWithoutVehicles: 2,
  productsWithoutBrand: 0,
  inventoryWithoutLocation: 3,
  productsWithoutSalePrice: 1,
  pendingPurchases: 1,
  todaySales: '15000000',
  todayReceived: '12000000',
  todayInvoiceCount: 5,
  dueChecks: [],
  recentTransactions: [
    {
      id: 'tx-1',
      type: 'sale',
      quantityChange: -2,
      quantityAfter: 8,
      createdAt: '2026-12-24T10:30:00Z',
      item: { product: { name: 'لنت ترمز پژو ۲۰۶' }, brand: { name: 'امکو' } },
    },
  ],
};

describe('DashboardPage harmonized workspace', () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.downloadFile.mockReset();
    mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/dashboard/summary') return { data: sampleSummary };
      if (path.startsWith('/dashboard/sales-trend')) {
        return {
          data: [
            { date: '2026-12-23', revenue: '10000000', paid: '10000000', invoiceCount: 3 },
            { date: '2026-12-24', revenue: '15000000', paid: '12000000', invoiceCount: 5 },
          ],
        };
      }
      if (path.startsWith('/dashboard/inventory-trend')) return { data: [] };
      if (path.startsWith('/dashboard/profit-trend')) return { data: [] };
      if (path === '/customers/debtors') {
        return {
          data: [{ id: 'c-1', name: 'علی احمدی', mobile: '09121112233', debt: '4500000', invoiceCount: 2 }],
        };
      }
      if (path === '/customers/c-1/payments' && init?.method === 'POST') {
        return { data: { remainingDebt: '1500000' } };
      }
      if (path === '/notifications/health') {
        return {
          data: {
            channels: { sms: { configured: true, provider: 'sms.ir' }, telegram: { configured: false, provider: null } },
            queue: { waiting: 1 },
          },
        };
      }
      if (path.startsWith('/notifications/failed')) return { data: [] };
      if (path === '/dashboard/system') {
        return {
          data: {
            memory: { total: 8_589_934_592, used: 4_294_967_296, free: 4_294_967_296 },
            disk: { total: 100_000_000_000, used: 40_000_000_000, free: 60_000_000_000 },
            uptimeSeconds: 3600,
          },
        };
      }
      return { data: {} };
    });
  });

  afterEach(() => cleanup());

  it('renders harmonized workspace header, operational KPIs, debtors, and records quick debtor payment', async () => {
    const onNavigate = vi.fn();
    const { container } = render(<DashboardPage canBackup onNavigate={onNavigate} />);

    await waitFor(() => expect(screen.getByText('علی احمدی')).toBeTruthy());

    expect(container.querySelector('section.dashboard-workspace')).toBeTruthy();
    expect(container.querySelector('header.pw-header')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'خلاصهٔ عملیاتی امروز' })).toBeTruthy();

    // Shortcut to Cashbox works
    fireEvent.click(screen.getByRole('button', { name: 'صندوق و هزینه‌ها' }));
    expect(onNavigate).toHaveBeenCalledWith('cashbox');

    // Quick debtor payment modal works end-to-end
    fireEvent.click(screen.getByRole('button', { name: 'دریافت بدهی' }));
    expect(screen.getByRole('dialog', { name: 'دریافت بدهی علی احمدی' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ثبت دریافت بدهی' }));

    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        '/customers/c-1/payments',
        expect.objectContaining({ method: 'POST' }),
      ),
    );

    // Backup modal opens cleanly in harmonized style
    fireEvent.click(screen.getByRole('button', { name: 'پشتیبان‌گیری' }));
    expect(screen.getByRole('dialog', { name: 'پشتیبان‌گیری کامل' })).toBeTruthy();
  });

  it('keeps dashboard-workspace.css strictly token-clean with zero raw hex colors', () => {
    const css = fs.readFileSync(path.resolve(__dirname, './dashboard-workspace.css'), 'utf8');
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull();
  });
});
