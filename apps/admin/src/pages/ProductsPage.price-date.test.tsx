// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatJalaliDate } from '@salimvand/shared';

afterEach(cleanup);
import { ProductsPage, latestPriceUpdatedAt } from './ProductsPage';

const apiMock = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
  downloadFile: vi.fn(),
}));

const OLDER = '2026-09-18T12:00:00.000Z';
const NEWER = '2026-12-01T12:00:00.000Z';

const sampleProducts = [
  {
    id: 'prod-1',
    name: 'دیسک ترمز پژو ۴۰۵',
    code: 'SV-2001',
    slug: 'disk-peugeot-405',
    status: 'active',
    category: { name: 'ترمز' },
    images: [],
    compatibilities: [],
    inventoryItems: [
      {
        id: 'item-1',
        quantity: 4,
        minStock: 2,
        salePrice: '1850000',
        purchasePrice: '1400000',
        priceUpdatedAt: OLDER,
        barcode: '6260011223344',
        brand: { name: 'امکو' },
        location: { id: 'loc-1', code: '1.1', name: 'قفسه ۱.۱' },
      },
      {
        id: 'item-2',
        quantity: 2,
        minStock: 1,
        salePrice: '1900000',
        purchasePrice: '1500000',
        priceUpdatedAt: NEWER,
        barcode: '6260011223351',
        brand: { name: 'ایساکو' },
        location: { id: 'loc-1', code: '1.1', name: 'قفسه ۱.۱' },
      },
    ],
  },
  {
    id: 'prod-2',
    name: 'فیلتر روغن',
    code: 'SV-2002',
    slug: 'oil-filter',
    status: 'active',
    category: { name: 'موتور' },
    images: [],
    compatibilities: [],
    inventoryItems: [
      {
        id: 'item-3',
        quantity: 5,
        minStock: 1,
        salePrice: '300000',
        purchasePrice: '200000',
        priceUpdatedAt: null,
        barcode: '6260011223368',
        brand: { name: 'سرکان' },
        location: { id: 'loc-2', code: '1.2', name: 'قفسه ۱.۲' },
      },
    ],
  },
];

describe('ProductsPage last sale-price date in the list', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockImplementation((url: string) => {
      if (url === '/products') return Promise.resolve({ data: sampleProducts });
      if (url === '/categories') return Promise.resolve({ data: [{ id: 'cat-1', name: 'ترمز' }] });
      if (url === '/brands') return Promise.resolve({ data: [{ id: 'br-1', name: 'امکو' }] });
      if (url === '/suppliers') return Promise.resolve({ data: [] });
      if (url === '/locations') return Promise.resolve({ data: [] });
      if (url === '/vehicles/tree') return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });
  });

  it('picks the newest priceUpdatedAt across a product’s lines and ignores null/invalid stamps', () => {
    const product = sampleProducts[0] as never;
    expect(latestPriceUpdatedAt(product)).toBe(NEWER);
    expect(
      latestPriceUpdatedAt({
        ...sampleProducts[0],
        inventoryItems: [{ priceUpdatedAt: null }, { priceUpdatedAt: 'invalid' }],
      } as never),
    ).toBeNull();
    expect(latestPriceUpdatedAt({ inventoryItems: [] } as never)).toBeNull();
    expect(latestPriceUpdatedAt({} as never)).toBeNull();
  });

  it('shows the latest sale-price date on the product row and per line in the subtable', async () => {
    render(<ProductsPage role="manager" />);

    expect(await screen.findByText('دیسک ترمز پژو ۴۰۵')).toBeTruthy();

    // Product row (visible even before expanding anything): newest of the
    // two lines wins — never the older line's date.
    const rowStamp = screen.getByText(/آخرین قیمت فروش/);
    expect(rowStamp.textContent).toContain(formatJalaliDate(NEWER));
    expect(rowStamp.textContent).not.toContain(formatJalaliDate(OLDER));

    // Subtable keeps each line's own stamp.
    expect(screen.getByText(`قیمت فروش از ${formatJalaliDate(OLDER)}`)).toBeTruthy();
    expect(screen.getByText(`قیمت فروش از ${formatJalaliDate(NEWER)}`)).toBeTruthy();

    // A priced product whose lines carry no stamp is flagged instead of
    // silently showing nothing.
    expect(await screen.findByText('فیلتر روغن')).toBeTruthy();
    expect(screen.getByText('بدون تاریخ قیمت فروش')).toBeTruthy();
  });
});
