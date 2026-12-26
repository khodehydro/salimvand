// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);
import { ProductsPage } from './ProductsPage';

const apiMock = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
  downloadFile: vi.fn(),
}));

const sampleProducts = [
  {
    id: 'prod-1',
    name: 'دستگیره سقف سمند راست بژ روشن',
    code: 'SAM-0042',
    slug: 'dastgire-samand-rast',
    status: 'active',
    category: { name: 'داخلی' },
    images: [],
    compatibilities: [],
    inventoryItems: [
      {
        id: 'item-1',
        quantity: 4,
        minStock: 1,
        salePrice: '450000',
        purchasePrice: '380000',
        priceUpdatedAt: null,
        barcode: '6260011223344',
        brand: { name: 'ایساکو' },
        location: null,
      },
    ],
  },
  {
    id: 'prod-2',
    name: 'دیسک ترمز پژو ۴۰۵',
    code: 'SV-2001',
    slug: 'disk-405',
    status: 'active',
    category: { name: 'ترمز' },
    images: [],
    compatibilities: [],
    inventoryItems: [
      {
        id: 'item-2',
        quantity: 2,
        minStock: 1,
        salePrice: '1850000',
        purchasePrice: '1400000',
        priceUpdatedAt: null,
        barcode: '6260011223351',
        brand: { name: 'امکو' },
        location: null,
      },
    ],
  },
];

describe('ProductsPage order-independent product search', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockImplementation((url: string) => {
      if (url === '/products') return Promise.resolve({ data: sampleProducts });
      if (url === '/categories') return Promise.resolve({ data: [] });
      if (url === '/brands') return Promise.resolve({ data: [] });
      if (url === '/suppliers') return Promise.resolve({ data: [] });
      if (url === '/locations') return Promise.resolve({ data: [] });
      if (url === '/vehicles/tree') return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });
  });

  it('finds the handle for a shuffled-word query exactly like the natural order', async () => {
    render(<ProductsPage role="manager" />);
    expect(await screen.findByText('دستگیره سقف سمند راست بژ روشن')).toBeTruthy();

    const search = screen.getByLabelText('جست‌وجوی محصولات و انبار');

    fireEvent.change(search, { target: { value: 'سقف سمند دستگیره بژ روشن راست' } });
    expect(screen.queryByText('دستگیره سقف سمند راست بژ روشن')).toBeTruthy();
    expect(screen.queryByText('دیسک ترمز پژو ۴۰۵')).toBeNull();

    // Same words, natural order — same single result.
    fireEvent.change(search, { target: { value: 'دستگیره سقف سمند راست بژ روشن' } });
    expect(screen.queryByText('دستگیره سقف سمند راست بژ روشن')).toBeTruthy();
    expect(screen.queryByText('دیسک ترمز پژو ۴۰۵')).toBeNull();

    // A token the product does not have hides it again.
    fireEvent.change(search, { target: { value: 'دستگیره سقف سمند آبی' } });
    expect(screen.queryByText('دستگیره سقف سمند راست بژ روشن')).toBeNull();
  });
});
