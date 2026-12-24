// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CashboxPage, type CashboxSummaryData } from './CashboxPage';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  api: mocks.api,
  downloadFile: mocks.downloadFile,
}));

const sampleSummary: CashboxSummaryData = {
  range: { from: '2026-12-24', to: '2026-12-24' },
  openingCash: 10_000_000,
  cashBalance: 35_000_000,
  bankCardBalance: 22_000_000,
  totalLiquidBalance: 57_000_000,
  autoInflow: { cash: 45_000_000, card: 20_000_000, transfer: 2_000_000, credit: 0, total: 67_000_000, returnsTotal: 0 },
  autoOutflow: { supplierCash: 18_000_000, supplierCard: 0, supplierTransfer: 0, supplierCredit: 0, supplierTotal: 18_000_000 },
  manual: {
    totalOperatingExpenses: 2_000_000,
    expenseCash: 2_000_000,
    expenseBank: 0,
    expenseCount: 1,
    totalManualIncome: 0,
    incomeCash: 0,
    incomeBank: 0,
    incomeCount: 0,
    manualOtherIncome: 0,
  },
  pnl: {
    grossRevenue: 67_000_000,
    totalCost: 45_000_000,
    grossProfit: 22_000_000,
    totalOperatingExpenses: 2_000_000,
    operatingIncome: 0,
    netOperatingProfit: 20_000_000,
  },
  expensesByCategory: [{ category: 'حمل و پست', amount: 2_000_000, count: 1, percent: 100 }],
  entries: [
    {
      id: 'e1',
      type: 'expense',
      category: 'حمل و پست',
      title: 'هزینه باربری',
      amount: 2_000_000,
      paymentMethod: 'cash',
      date: '2026-12-24',
      notes: 'ارسال به میاندوآب',
      createdByName: 'حمید',
      createdAt: '2026-12-24T09:00:00Z',
    },
  ],
  dailyClosings: [],
  openingBalanceEntry: null,
  categories: {
    expense: ['اجاره مغازه', 'حمل و پست', 'سایر هزینه‌ها'],
    income: ['واریز نقدی به صندوق', 'درآمد متفرقه'],
  },
};

describe('CashboxPage', () => {
  beforeEach(() => {
    window.location.hash = '#/cashbox';
    mocks.api.mockReset();
    mocks.downloadFile.mockReset();
  });

  afterEach(() => cleanup());

  it('renders cashbox KPIs, operating expenses ledger, P&L tab and creates a new expense', async () => {
    mocks.api.mockImplementation(async (path: string, options?: RequestInit) => {
      if (path.startsWith('/treasury/cashbox')) return { data: sampleSummary };
      if (path === '/treasury/entries' && options?.method === 'POST') {
        return { data: { id: 'e2' } };
      }
      return { data: {} };
    });

    render(<CashboxPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'صندوق و هزینه‌های جاری' })).toBeTruthy();
    await waitFor(() => expect(screen.getByText('هزینه باربری')).toBeTruthy());
    expect(screen.getByText('مانده نقدی صندوق')).toBeTruthy();
    expect(screen.getByText('سود خالص عملیاتی')).toBeTruthy();

    // Switch to P&L tab and verify breakdown
    fireEvent.click(screen.getByRole('tab', { name: /تحلیل هزینه‌ها و سود و زیان/ }));
    expect(screen.getByText('صورت سود و زیان عملیاتی (P&L)')).toBeTruthy();

    // Return to ledger and submit a quick expense
    fireEvent.click(screen.getByRole('tab', { name: /دفتر هزینه‌ها و صندوق/ }));
    fireEvent.change(screen.getByLabelText('عنوان تراکنش صندوق'), {
      target: { value: 'قبض اینترنت فروشگاه' },
    });
    fireEvent.change(screen.getByLabelText('مبلغ تراکنش صندوق'), {
      target: { value: '1500000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت' }));

    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        '/treasury/entries',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
  });
});
