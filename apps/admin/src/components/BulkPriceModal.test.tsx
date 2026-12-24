// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);
import { BulkPriceModal } from './BulkPriceModal';

const apiMock = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
}));

const basePreviewResponse = {
  data: {
    totalMatched: 3,
    affectedCount: 3,
    unchangedCount: 0,
    skippedZeroCount: 0,
    clampedToZeroCount: 0,
    avgOldSalePrice: '1000000',
    avgNewSalePrice: '1100000',
    avgOldPurchasePrice: '750000',
    avgNewPurchasePrice: '750000',
    samples: [
      {
        itemId: 'item-1',
        productId: 'p-1',
        productName: 'لنت جلو پژو ۲۰۶',
        productCode: 'SV-1001',
        brandName: 'امکو',
        barcode: '6260000000011',
        quantity: 5,
        oldSalePrice: '1000000',
        newSalePrice: '1100000',
        oldPurchasePrice: '750000',
        newPurchasePrice: '750000',
        saleChanged: true,
        purchaseChanged: false,
        skippedZero: false,
        clampedToZero: false,
      },
    ],
  },
};

describe('BulkPriceModal', () => {
  beforeEach(() => {
    apiMock.mockReset();
  });

  it('previews and applies a percentage increase on sale price', async () => {
    apiMock.mockImplementation((url: string) => {
      if (url === '/inventory/bulk-prices/preview') return Promise.resolve(basePreviewResponse);
      if (url === '/inventory/bulk-prices') {
        return Promise.resolve({
          data: { updated: 3, unchanged: 0, skippedZero: 0, clampedToZero: 0, totalMatched: 3 },
        });
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    const onApplied = vi.fn();
    const onClose = vi.fn();

    render(
      <BulkPriceModal
        open
        onClose={onClose}
        onApplied={onApplied}
        categories={[{ id: 'c1', name: 'لنت' }]}
        brands={[{ id: 'b1', name: 'امکو' }]}
        suppliers={[]}
        selectedProductIds={[]}
        selectedItemIds={[]}
        filteredProductIds={['p-1', 'p-2', 'p-3']}
        totalProductCount={10}
      />,
    );

    expect(screen.getByRole('dialog', { name: /تغییر گروهی قیمت‌ها/ })).toBeTruthy();

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        '/inventory/bulk-prices/preview',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    const previewCall = apiMock.mock.calls.find((c) => c[0] === '/inventory/bulk-prices/preview');
    expect(previewCall).toBeTruthy();
    const body = JSON.parse(previewCall![1].body);
    expect(body.sale).toEqual({
      mode: 'percent',
      direction: 'increase',
      value: 10,
      roundTo: 1000,
      skipZeroPrices: true,
    });
    expect(body.purchase).toBeNull();

    await screen.findByText('لنت جلو پژو ۲۰۶');
    expect(screen.getAllByText('۱٬۱۰۰٬۰۰۰ ریال').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: /اعمال تغییر قیمت‌ها/ }));

    await waitFor(() => {
      expect(onApplied).toHaveBeenCalledWith(expect.stringContaining('۳ قلم به‌روزرسانی شد'));
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('supports fixed-amount decrease on both sale and purchase prices with Persian digits and clamping notice', async () => {
    apiMock.mockResolvedValue({
      data: {
        totalMatched: 2,
        affectedCount: 2,
        unchangedCount: 0,
        skippedZeroCount: 1,
        clampedToZeroCount: 1,
        avgOldSalePrice: '300000',
        avgNewSalePrice: '100000',
        avgOldPurchasePrice: '200000',
        avgNewPurchasePrice: '0',
        samples: [],
      },
    });

    render(
      <BulkPriceModal
        open
        onClose={vi.fn()}
        onApplied={vi.fn()}
        categories={[]}
        brands={[]}
        suppliers={[]}
        selectedProductIds={['p-1']}
        selectedItemIds={['item-1']}
        filteredProductIds={['p-1']}
        totalProductCount={4}
      />,
    );

    // Switch to fixed amount (عددی) and decrease (کاهش) on sale price
    fireEvent.click(screen.getByRole('tab', { name: /عددی \(ریال\)/ }));
    fireEvent.click(screen.getByRole('tab', { name: /کاهش \(−\)/ }));

    // Also enable purchase price editing and set fixed decrease there too
    fireEvent.click(screen.getByRole('button', { name: 'قیمت خرید' }));
    const fixedTabs = screen.getAllByRole('tab', { name: /عددی \(ریال\)/ });
    fireEvent.click(fixedTabs[1]);
    const decreaseTabs = screen.getAllByRole('tab', { name: /کاهش \(−\)/ });
    fireEvent.click(decreaseTabs[1]);

    await waitFor(() => {
      const calls = apiMock.mock.calls.filter((c) => c[0] === '/inventory/bulk-prices/preview');
      expect(calls.length).toBeGreaterThan(0);
      const lastBody = JSON.parse(calls[calls.length - 1][1].body);
      expect(lastBody.itemIds).toEqual(['item-1']);
      expect(lastBody.sale?.mode).toBe('fixed');
      expect(lastBody.sale?.direction).toBe('decrease');
      expect(lastBody.purchase?.mode).toBe('fixed');
      expect(lastBody.purchase?.direction).toBe('decrease');
    });

    await screen.findByText(/پس از کاهش به صفر ریال می‌رسد/);
  });
});
