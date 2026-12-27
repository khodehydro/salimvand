// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);
import { ProductsPage } from './ProductsPage';

const apiMock = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
  downloadFile: vi.fn(),
}));

const NEWER = '2026-12-01T12:00:00.000Z';

// Two products with deliberately different optional data: one has a part
// number + suppliers + stamped lines, the other has none of those. Every
// card must still render the SAME fixed slots (blank when data is absent)
// so no element shifts position from card to card.
const sampleProducts = [
  {
    id: 'prod-1',
    name: 'دیسک ترمز پژو ۴۰۵',
    code: 'SV-2001',
    partNumber: 'PN-405-11',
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
        priceUpdatedAt: NEWER,
        barcode: '6260011223344',
        brand: { name: 'امکو' },
        supplier: { name: 'حیدری' },
        location: { id: 'loc-1', code: '1.1', name: 'قفسه ۱.۱' },
      },
    ],
  },
  {
    id: 'prod-2',
    name: 'فیلتر روغن',
    code: 'SV-2002',
    partNumber: null,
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

describe('ProductsPage fixed card slots', () => {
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

  it('renders identical code/date/meta slots on every product card regardless of optional data', async () => {
    const { container } = render(<ProductsPage role="manager" />);
    expect(await screen.findByText('دیسک ترمز پژو ۴۰۵')).toBeTruthy();
    expect(await screen.findByText('فیلتر روغن')).toBeTruthy();

    // One fixed codes grid per card, each with ALL four slots present.
    const codeGrids = container.querySelectorAll('.pw-product-codes');
    expect(codeGrids).toHaveLength(2);
    codeGrids.forEach((grid) => {
      expect(grid.querySelectorAll('.pw-codes-slot')).toHaveLength(4);
      expect(grid.querySelector('.pw-codes-part')).toBeTruthy();
      expect(grid.querySelector('.pw-codes-suppliers')).toBeTruthy();
      // The price stamp always lives in its own full-width slot — never a
      // free-floating sibling that can wrap beside the supplier badges.
      const dateSlot = grid.querySelector('.pw-codes-date');
      expect(dateSlot).toBeTruthy();
      expect(dateSlot!.closest('.pw-product-codes')).toBe(grid);
    });

    // Date slot content: stamped product shows the date, unstamped shows
    // the warning badge — both inside the same fixed slot.
    const dateSlots = container.querySelectorAll('.pw-codes-date');
    expect(dateSlots[0].textContent).toContain('آخرین قیمت فروش');
    expect(dateSlots[1].textContent).toContain('بدون تاریخ قیمت فروش');

    // Meta badges: category row + second row always rendered; products
    // without vehicle links get the empty placeholder slot.
    expect(container.querySelectorAll('.pw-meta-cat')).toHaveLength(2);
    expect(container.querySelectorAll('.pw-meta-row2')).toHaveLength(2);
    expect(container.querySelectorAll('.pw-meta-empty-slot')).toHaveLength(2);
  });

  it('keeps per-line subtable slots fixed (supplier, price date, min-stock, basket)', async () => {
    const { container } = render(<ProductsPage role="manager" />);
    expect(await screen.findByText('دیسک ترمز پژو ۴۰۵')).toBeTruthy();

    // 2 stock lines total → every fixed per-line slot rendered twice.
    expect(container.querySelectorAll('.pw-brand-supplier')).toHaveLength(2);
    expect(container.querySelectorAll('.pw-qty-minslot')).toHaveLength(2);
    expect(container.querySelectorAll('.pw-place-basket')).toHaveLength(2);

    // Price-date line always rendered; blank (NBSP) when the line has no
    // stamp yet, so sale-price cells keep identical heights.
    const dateLines = container.querySelectorAll('.pw-price-date-line');
    expect(dateLines).toHaveLength(2);
    expect(dateLines[0].textContent).toContain('قیمت فروش از');
    expect(dateLines[1].textContent).toBe('\u00A0');

    // Healthy lines still carry the min-stock slot (invisible) so the
    // stepper never shifts; supplier slot shows the badge when present.
    container
      .querySelectorAll('.pw-qty-minslot')
      .forEach((slot) => expect(slot.getAttribute('aria-hidden')).toBe('true'));
    const supplierSlots = container.querySelectorAll('.pw-brand-supplier');
    expect(supplierSlots[0].textContent).toContain('حیدری');
    expect(supplierSlots[1].textContent.trim()).toBe('');
  });
});
