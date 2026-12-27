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

describe('ProductsPage low-stock filter scoping', () => {
  const item = (
    id: string,
    brand: string,
    quantity: number,
    minStock: number,
    isActive = true,
  ) => ({
    id,
    quantity,
    minStock,
    isActive,
    salePrice: '100000',
    purchasePrice: '80000',
    priceUpdatedAt: null,
    barcode: `bc-${id}`,
    brand: { name: brand },
    location: null,
  });
  const product = (id: string, name: string, inventoryItems: unknown[]) => ({
    id,
    name,
    code: id.toUpperCase(),
    slug: id,
    status: 'active',
    category: { name: 'داخلی' },
    images: [],
    compatibilities: [],
    inventoryItems,
  });

  it('low + brand filter require the SAME line to be low (mobile parity)', async () => {
    apiMock.mockImplementation((url: string) => {
      if (url === '/products')
        return Promise.resolve({
          data: [
            // Low line is امکو; the ایساکو line is healthy.
            product('prod-a', 'محصول الف', [
              item('a-isaco', 'ایساکو', 10, 1),
              item('a-emco', 'امکو', 1, 5),
            ]),
            // The ایساکو line itself is low.
            product('prod-b', 'محصول ب', [item('b-isaco', 'ایساکو', 2, 5)]),
            // Only line is INACTIVE (and would be low + ایساکو if counted).
            product('prod-c', 'محصول ج', [item('c-isaco', 'ایساکو', 1, 5, false)]),
          ],
        });
      if (url === '/brands')
        return Promise.resolve({
          data: [
            { id: 'b1', name: 'ایساکو' },
            { id: 'b2', name: 'امکو' },
          ],
        });
      return Promise.resolve({ data: [] });
    });

    render(<ProductsPage role="manager" />);
    expect(await screen.findByText('محصول الف')).toBeTruthy();
    expect(await screen.findByText('محصول ب')).toBeTruthy();
    expect(await screen.findByText('محصول ج')).toBeTruthy();

    // Brand only: ج's sole ایساکو line is inactive, so it must not match.
    const brandSelectEarly = screen
      .getAllByLabelText('فیلتر برند')
      .find((element) => element.tagName === 'SELECT');
    fireEvent.change(brandSelectEarly!, { target: { value: 'ایساکو' } });
    expect(screen.queryByText('محصول الف')).toBeTruthy();
    expect(screen.queryByText('محصول ب')).toBeTruthy();
    expect(screen.queryByText('محصول ج')).toBeNull();
    fireEvent.change(brandSelectEarly!, { target: { value: '' } });
    expect(screen.queryByText('محصول ج')).toBeTruthy();

    // Low only (no brand filter): الف/ب have an active low line somewhere;
    // ج's only low line is inactive, so it drops out (active-only parity
    // with the mobile API).
    fireEvent.click(screen.getByRole('button', { name: /فقط زیرِ حد نصاب/ }));
    expect(screen.queryByText('محصول الف')).toBeTruthy();
    expect(screen.queryByText('محصول ب')).toBeTruthy();
    expect(screen.queryByText('محصول ج')).toBeNull();

    // Low + brand ایساکو: الف's low line is امکو, so الف drops out (same
    // item-scoped semantics as the mobile stock=low + brandId filter).
    const brandSelect = screen
      .getAllByLabelText('فیلتر برند')
      .find((element) => element.tagName === 'SELECT');
    fireEvent.change(brandSelect!, { target: { value: 'ایساکو' } });
    expect(screen.queryByText('محصول الف')).toBeNull();
    expect(screen.queryByText('محصول ب')).toBeTruthy();
    expect(screen.queryByText('محصول ج')).toBeNull();
  });
});
