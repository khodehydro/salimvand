// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReportsPage } from './ReportsPage';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  api: mocks.api,
  downloadFile: mocks.downloadFile,
}));

vi.mock('@salimvand/ui', () => ({
  DonutChart: () => <div data-testid="donut-chart" />,
}));

const sampleCashbox = {
  range: { from: '2026-12-01', to: '2026-12-24' },
  openingCash: 10_000_000,
  cashBalance: 25_000_000,
  bankCardBalance: 40_000_000,
  totalLiquidBalance: 65_000_000,
  autoInflow: { cash: 20_000_000, card: 15_000_000, transfer: 5_000_000, credit: 3_000_000, total: 43_000_000, returnsTotal: 0 },
  autoOutflow: { supplierCash: 5_000_000, supplierCard: 0, supplierTransfer: 2_000_000, supplierCredit: 0, supplierTotal: 7_000_000 },
  manual: {
    totalOperatingExpenses: 4_500_000,
    expenseCash: 2_000_000,
    expenseBank: 2_500_000,
    expenseCount: 2,
    totalManualIncome: 1_500_000,
    incomeCash: 1_500_000,
    incomeBank: 0,
    incomeCount: 1,
    manualOtherIncome: 0,
  },
  pnl: {
    grossRevenue: 43_000_000,
    totalCost: 22_000_000,
    grossProfit: 21_000_000,
    totalOperatingExpenses: 4_500_000,
    netOperatingProfit: 16_500_000,
  },
  expensesByCategory: [{ category: 'اجاره و قبوض', amount: 4_500_000, count: 2, percent: 100 }],
  entries: [
    {
      id: 'cb-1',
      type: 'expense',
      category: 'اجاره و قبوض',
      title: 'قبض برق فروشگاه',
      amount: 2_500_000,
      paymentMethod: 'transfer',
      date: '2026-12-22',
    },
  ],
};

describe('ReportsPage harmonized workspace', () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.downloadFile.mockReset();
    window.location.hash = '#/reports';
    mocks.api.mockImplementation(async (path: string) => {
      if (path.startsWith('/reports/sales')) {
        return {
          data: {
            summary: { invoiceCount: 10, revenue: '50000000', paid: '40000000', outstanding: '10000000' },
            products: [{ name: 'فیلتر روغن پراید', quantity: 12, revenue: '12000000' }],
            invoices: [],
          },
        };
      }
      if (path.startsWith('/reports/profit')) {
        return {
          data: {
            summary: { revenue: '50000000', cost: '30000000', profit: '20000000' },
            brands: [{ brand: 'سرکان', quantity: 12, revenue: '12000000', cost: '7000000', profit: '5000000' }],
          },
        };
      }
      if (path.startsWith('/reports/customers')) return { data: { customers: [], debtors: [] } };
      if (path.startsWith('/reports/purchase-debts')) return { data: { suppliers: [], totalDebt: '0' } };
      if (path.startsWith('/dashboard/audit')) return { data: [] };
      if (path.startsWith('/reports/checks')) return { data: [] };
      if (path.startsWith('/reports/returns')) return { data: { rows: [], products: [], customers: [] } };
      if (path.startsWith('/reports/supplier-checks')) return { data: [] };
      if (path.startsWith('/treasury/cashbox/summary')) return { data: sampleCashbox };
      return { data: {} };
    });
  });

  afterEach(() => cleanup());

  it('renders unified reports workspace with 6 tabs including Cashbox & Expenses report', async () => {
    const onNavigate = vi.fn();
    const { container } = render(<ReportsPage onNavigate={onNavigate} />);

    await waitFor(() => expect(screen.getByText('فیلتر روغن پراید')).toBeTruthy());
    expect(container.querySelector('section.reports-workspace')).toBeTruthy();
    expect(container.querySelector('header.pw-header')).toBeTruthy();
    expect(container.querySelectorAll('.pw-nav-tab')).toHaveLength(6);

    // Switch to the 6th tab: صندوق و هزینه‌ها
    fireEvent.click(screen.getByRole('button', { name: 'صندوق و هزینه‌ها' }));
    await waitFor(() => expect(screen.getByText('سود خالص عملیاتی واقعی')).toBeTruthy());
    expect(screen.getByText('قبض برق فروشگاه')).toBeTruthy();

    // Navigate to full Cashbox workspace from report
    fireEvent.click(screen.getByRole('button', { name: 'مدیریت صندوق' }));
    expect(onNavigate).toHaveBeenCalledWith('cashbox');
  });
});
