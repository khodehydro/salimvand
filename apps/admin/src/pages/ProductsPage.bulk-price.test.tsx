// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);
import { ProductsPage } from './ProductsPage';

const apiMock = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
  downloadFile: vi.fn(),
}));

const sampleProduct = {
  id: 'prod-1',
  name: 'دیسک ترمز پژو ۴۰۵',
  code: 'SV-2001',
  slug: 'disk-peugeot-405',
  status: 'active',
  category: { name: 'ترمز' },
  images: [],
  compatibilities: [{ model: { name: 'GLX', make: { name: 'پژو' } } }],
  inventoryItems: [
    {
      id: 'item-1',
      quantity: 4,
      minStock: 2,
      salePrice: '1850000',
      purchasePrice: '1400000',
      barcode: '6260011223344',
      brand: { name: 'امکو' },
      location: { id: 'loc-1', code: '1.1', name: 'قفسه ۱.۱' },
    },
  ],
};

describe('ProductsPage unified workspace & bulk pricing flow', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockImplementation((url: string) => {
      if (url === '/products') return Promise.resolve({ data: [sampleProduct] });
      if (url === '/categories') return Promise.resolve({ data: [{ id: 'cat-1', name: 'ترمز' }] });
      if (url === '/brands') return Promise.resolve({ data: [{ id: 'br-1', name: 'امکو' }] });
      if (url === '/suppliers') return Promise.resolve({ data: [] });
      if (url === '/locations') return Promise.resolve({ data: [] });
      if (url === '/vehicles/tree') return Promise.resolve({ data: [] });
      if (url === '/inventory/bulk-prices/preview') {
        return Promise.resolve({
          data: {
            totalMatched: 1,
            affectedCount: 1,
            unchangedCount: 0,
            skippedZeroCount: 0,
            clampedToZeroCount: 0,
            avgOldSalePrice: '1850000',
            avgNewSalePrice: '1950000',
            avgOldPurchasePrice: '1400000',
            avgNewPurchasePrice: '1400000',
            samples: [],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
  });

  it('renders unified shell, KPI strip, bulk selection bar, and opens BulkPriceModal pre-scoped to selection', async () => {
    render(<ProductsPage role="manager" />);

    expect(await screen.findByText('دیسک ترمز پژو ۴۰۵')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'محصولات و انبار' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'محصول جدید' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'تغییر گروهی قیمت‌ها' })).toBeTruthy();
    expect(screen.getByText('کل محصولات')).toBeTruthy();
    expect(screen.getByText('ارزش ریالی موجودی')).toBeTruthy();

    // Select product checkbox -> bulk bar appears -> open bulk price modal
    fireEvent.click(screen.getByLabelText('انتخاب دیسک ترمز پژو ۴۰۵'));
    const bulkAction = await screen.findByRole('button', { name: 'تغییر گروهی قیمت انتخاب‌شده‌ها' });
    expect(bulkAction).toBeTruthy();

    fireEvent.click(bulkAction);
    expect(await screen.findByRole('dialog', { name: /تغییر گروهی قیمت‌ها/ })).toBeTruthy();

    await waitFor(() => {
      const previewCall = apiMock.mock.calls.find((c) => c[0] === '/inventory/bulk-prices/preview');
      expect(previewCall).toBeTruthy();
      const body = JSON.parse(previewCall![1].body);
      expect(body.productIds).toEqual(['prod-1']);
    });
  });

  it('switches cleanly between products list and warehouse structure tab', async () => {
    render(<ProductsPage role="super_admin" initialMode="inventory" />);
    expect(await screen.findByText('دیسک ترمز پژو ۴۰۵')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /ساختار انبار/ }));
    expect(await screen.findByRole('button', { name: /قفسه‌ها · ۰/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /محصولات و موجودی/ }));
    expect(await screen.findByText('دیسک ترمز پژو ۴۰۵')).toBeTruthy();
  });
});
