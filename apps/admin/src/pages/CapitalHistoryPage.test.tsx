// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CapitalHistoryPage } from './CapitalHistoryPage';

const mocks = vi.hoisted(() => ({ api: vi.fn() }));

vi.mock('../lib/api', () => ({ api: mocks.api }));

const seriesFixture = {
  from: '2026-12-22',
  to: '2026-12-24',
  days: [
    {
      date: '2026-12-23',
      saleValue: '10000',
      totalQuantity: 10,
      productCount: 1,
      itemCount: 1,
      lowStockCount: 0,
      outOfStockCount: 0,
    },
    {
      date: '2026-12-24',
      saleValue: '8400',
      totalQuantity: 7,
      productCount: 1,
      itemCount: 1,
      lowStockCount: 0,
      outOfStockCount: 0,
    },
  ],
};

const compareFixture = {
  from: '2026-12-22',
  to: '2026-12-24',
  start: {
    date: '2026-12-22',
    saleValue: '10000',
    totalQuantity: 10,
    productCount: 1,
    itemCount: 1,
    lowStockCount: 0,
    outOfStockCount: 0,
  },
  end: {
    date: '2026-12-24',
    saleValue: '8400',
    totalQuantity: 7,
    productCount: 1,
    itemCount: 1,
    lowStockCount: 0,
    outOfStockCount: 0,
  },
  deltaValue: '-1600',
  deltaPercent: -16,
  quantityEffect: '-3000',
  priceEffect: '2000',
  interactionEffect: '-600',
  movers: [
    {
      itemId: 'i1',
      productId: 'p1',
      productName: 'چراغ جلو',
      productCode: 'P1',
      brandName: 'برند آ',
      barcode: '111',
      quantityFrom: 10,
      quantityTo: 7,
      salePriceFrom: '1000',
      salePriceTo: '1200',
      valueFrom: '10000',
      valueTo: '8400',
      deltaValue: '-1600',
      quantityEffect: '-3000',
      priceEffect: '2000',
      interactionEffect: '-600',
    },
  ],
};

describe('CapitalHistoryPage', () => {
  beforeEach(() => {
    mocks.api.mockImplementation((path: string) =>
      Promise.resolve({
        data: path.includes('/series') ? seriesFixture : compareFixture,
      }),
    );
  });

  afterEach(() => {
    cleanup();
    mocks.api.mockReset();
  });

  it('renders start/end capital KPIs, the effect split and top movers', async () => {
    render(<CapitalHistoryPage />);
    expect(await screen.findByText('بیشترین نوسان کالا در بازهٔ مقایسه')).toBeTruthy();
    expect(await screen.findByText('چراغ جلو')).toBeTruthy();
    // Start-of-period capital KPI (10,000 rials) and the signed delta.
    expect(screen.getAllByText(/۱۰٬۰۰۰ ریال/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/۱٬۶۰۰ ریال/).length).toBeGreaterThan(0);
    expect(mocks.api).toHaveBeenCalledWith(expect.stringContaining('/capital-history/series?'));
    expect(mocks.api).toHaveBeenCalledWith(expect.stringContaining('/capital-history/compare?'));
  });
});
