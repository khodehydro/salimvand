// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);
import { ProductsPage, sortProductsForAdmin } from './ProductsPage';

const apiMock = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
  downloadFile: vi.fn(),
}));

type Row = {
  name: string;
  createdAt?: string | null;
  inventoryItems?: Array<{ quantity: number; salePrice: string }>;
};

const rows: Row[] = [
  // stock 3 · cheapest 50 · 2 lines · newest
  {
    name: 'ب',
    createdAt: '2026-03-01T00:00:00.000Z',
    inventoryItems: [
      { quantity: 2, salePrice: '100' },
      { quantity: 1, salePrice: '50' },
    ],
  },
  // stock 5 · price 300 · 1 line · oldest
  {
    name: 'الف',
    createdAt: '2026-01-01T00:00:00.000Z',
    inventoryItems: [{ quantity: 5, salePrice: '300' }],
  },
  // stock 10 · price 900 · 1 line · undated
  {
    name: 'د',
    createdAt: null,
    inventoryItems: [{ quantity: 10, salePrice: '900' }],
  },
  // stock 0 · unpriced · no lines · middle date
  { name: 'ج', createdAt: '2026-02-01T00:00:00.000Z', inventoryItems: [] },
];

const names = (list: Row[]) => list.map((row) => row.name);

describe('sortProductsForAdmin', () => {
  it('keeps the server order for the default key', () => {
    expect(names(sortProductsForAdmin(rows, 'server'))).toEqual(['ب', 'الف', 'د', 'ج']);
  });

  it('orders by added-to-list date in both directions, undated last', () => {
    expect(names(sortProductsForAdmin(rows, 'newest'))).toEqual(['ب', 'ج', 'الف', 'د']);
    expect(names(sortProductsForAdmin(rows, 'oldest'))).toEqual(['الف', 'ج', 'ب', 'د']);
  });

  it('orders alphabetically (Persian) in both directions', () => {
    expect(names(sortProductsForAdmin(rows, 'name'))).toEqual(['الف', 'ب', 'ج', 'د']);
    expect(names(sortProductsForAdmin(rows, 'name-desc'))).toEqual(['د', 'ج', 'ب', 'الف']);
  });

  it('orders by total stock quantity in both directions', () => {
    expect(names(sortProductsForAdmin(rows, 'stock-desc'))).toEqual(['د', 'الف', 'ب', 'ج']);
    expect(names(sortProductsForAdmin(rows, 'stock-asc'))).toEqual(['ج', 'ب', 'الف', 'د']);
  });

  it('orders by cheapest line price, unpriced products last either way', () => {
    expect(names(sortProductsForAdmin(rows, 'price-desc'))).toEqual(['د', 'الف', 'ب', 'ج']);
    expect(names(sortProductsForAdmin(rows, 'price-asc'))).toEqual(['ب', 'الف', 'د', 'ج']);
  });

  it('puts out-of-stock products first, then newest', () => {
    expect(names(sortProductsForAdmin(rows, 'out-first'))).toEqual(['ج', 'ب', 'الف', 'د']);
  });

  it('orders by stock-line count descending', () => {
    expect(names(sortProductsForAdmin(rows, 'lines-desc'))).toEqual(['ب', 'الف', 'د', 'ج']);
  });

  it('does not mutate the input list', () => {
    const before = names(rows);
    sortProductsForAdmin(rows, 'price-asc');
    expect(names(rows)).toEqual(before);
  });
});

// ── UI: the sort control is a dropdown menu opened by clicking it ──────────

const uiProducts = [
  {
    id: 'prod-a',
    name: 'محصول الف',
    code: 'SV-1001',
    partNumber: null,
    slug: 'prod-a',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    category: { name: 'ترمز' },
    images: [],
    compatibilities: [],
    inventoryItems: [
      {
        id: 'item-a',
        quantity: 2,
        minStock: 1,
        salePrice: '100000',
        purchasePrice: '80000',
        priceUpdatedAt: null,
        barcode: '6260011223001',
        brand: { name: 'امکو' },
        location: null,
      },
    ],
  },
  {
    id: 'prod-b',
    name: 'محصول ب',
    code: 'SV-1002',
    partNumber: null,
    slug: 'prod-b',
    status: 'active',
    createdAt: '2026-03-01T00:00:00.000Z',
    category: { name: 'ترمز' },
    images: [],
    compatibilities: [],
    inventoryItems: [
      {
        id: 'item-b',
        quantity: 9,
        minStock: 1,
        salePrice: '200000',
        purchasePrice: '150000',
        priceUpdatedAt: null,
        barcode: '6260011223002',
        brand: { name: 'امکو' },
        location: null,
      },
    ],
  },
];

describe('ProductsPage sort menu', () => {
  beforeEach(() => {
    window.localStorage.clear();
    apiMock.mockReset();
    apiMock.mockImplementation((url: string) => {
      if (url === '/products') return Promise.resolve({ data: uiProducts });
      if (url === '/categories') return Promise.resolve({ data: [{ id: 'cat-1', name: 'ترمز' }] });
      if (url === '/brands') return Promise.resolve({ data: [{ id: 'br-1', name: 'امکو' }] });
      if (url === '/suppliers') return Promise.resolve({ data: [] });
      if (url === '/locations') return Promise.resolve({ data: [] });
      if (url === '/vehicles/tree') return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });
  });

  it('opens a grouped menu on click and reorders the list when an option is chosen', async () => {
    const { container } = render(<ProductsPage role="manager" />);
    expect(await screen.findByText('محصول الف')).toBeTruthy();

    const menuButton = screen.getByRole('button', { name: 'مرتب‌سازی محصولات' });
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();

    // Server order first (الف before ب as returned by the API fixture).
    const renderedNames = () =>
      [...container.querySelectorAll('.pw-product-name')].map((node) => node.textContent);
    expect(renderedNames()).toEqual(['محصول الف', 'محصول ب']);

    fireEvent.click(menuButton);
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu')).toBeTruthy();
    // Requested options (and the extras) are all present.
    for (const label of [
      'آخرین افزودن به لیست',
      'اولین افزودن به لیست',
      'الفبا (آ تا ی)',
      'بیشترین تعداد موجودی',
      'کمترین تعداد موجودی',
      'بیشترین قیمت',
      'کمترین قیمت',
    ]) {
      expect(screen.getByRole('menuitemradio', { name: label })).toBeTruthy();
    }

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'بیشترین تعداد موجودی' }));
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    expect(menuButton.textContent).toContain('بیشترین تعداد موجودی');
    expect(renderedNames()).toEqual(['محصول ب', 'محصول الف']);
    expect(window.localStorage.getItem('salimvand:products-sort')).toBe('stock-desc');
  });
});
