// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { VehicleSmartExplorer } from './VehicleSmartExplorer';
import type { VehicleExplorerData } from './vehicle-explorer-data';

function makeExplorerData(overrides?: Partial<VehicleExplorerData>): VehicleExplorerData {
  return {
    selection: {
      make: { id: 'mk-ikco', name: 'ایران خودرو', slug: 'ایران-خودرو' },
      model: { id: 'm-206', name: 'پژو ۲۰۶', slug: 'ایران-خودرو-پژو-۲۰۶', bareSlug: 'پژو-۲۰۶' },
      trim: { id: 't-5', name: 'تیپ ۵', slug: 'ایران-خودرو-پژو-۲۰۶-تیپ-۵', isVirtual: false },
      year: null,
      productionFrom: 1379,
      productionTo: 1404,
      yearInProductionRange: null,
      isFamilyMatch: false,
      familyModels: [],
      label: 'پژو ۲۰۶ تیپ ۵',
      heading: 'همهٔ قطعات پژو ۲۰۶ تیپ ۵',
      href: `/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۵')}`,
      hasVehicleScope: true,
    },
    tree: [
      {
        id: 'mk-ikco',
        name: 'ایران خودرو',
        slug: 'ایران-خودرو',
        href: `/vehicle/${encodeURIComponent('ایران-خودرو')}`,
        productCount: 2,
        models: [
          {
            id: 'm-206',
            name: 'پژو ۲۰۶',
            slug: 'ایران-خودرو-پژو-۲۰۶',
            bareSlug: 'پژو-۲۰۶',
            href: `/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}`,
            productionFrom: 1379,
            productionTo: 1404,
            years: [1404, 1403, 1398, 1385],
            productCount: 2,
            trims: [
              {
                id: 't-2',
                name: 'تیپ ۲',
                slug: 'ایران-خودرو-پژو-۲۰۶-تیپ-۲',
                href: `/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۲')}`,
                productCount: 0,
                isVirtual: false,
              },
              {
                id: 't-5',
                name: 'تیپ ۵',
                slug: 'ایران-خودرو-پژو-۲۰۶-تیپ-۵',
                href: `/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۵')}`,
                productCount: 1,
                isVirtual: false,
              },
            ],
          },
        ],
      },
      {
        id: 'mk-saipa',
        name: 'سایپا',
        slug: 'سایپا',
        href: `/vehicle/${encodeURIComponent('سایپا')}`,
        productCount: 1,
        models: [
          {
            id: 'm-pride',
            name: 'پراید',
            slug: 'سایپا-پراید',
            bareSlug: 'پراید',
            href: `/vehicle/${encodeURIComponent('سایپا-پراید')}`,
            productionFrom: 1372,
            productionTo: 1400,
            years: [1400, 1398, 1395],
            productCount: 1,
            trims: [],
          },
        ],
      },
    ],
    categories: [
      { id: 'c1', name: 'ترمز', slug: 'brake', productCount: 1 },
      { id: 'c2', name: 'لوازم داخل کابین', slug: 'interior', productCount: 1 },
    ],
    brands: [{ id: 'b1', name: 'ایساکو', count: 1 }],
    siblingTrims: [
      {
        id: 't-2',
        name: 'تیپ ۲',
        slug: 'ایران-خودرو-پژو-۲۰۶-تیپ-۲',
        href: `/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۲')}`,
        productCount: 0,
        isSelected: false,
      },
      {
        id: 't-5',
        name: 'تیپ ۵',
        slug: 'ایران-خودرو-پژو-۲۰۶-تیپ-۵',
        href: `/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۵')}`,
        productCount: 1,
        isSelected: true,
      },
    ],
    popularAndBestSellers: [
      {
        slug: 'لنت-ترمز-جلو-206',
        name: 'لنت ترمز جلو پژو ۲۰۶ تیپ ۵',
        code: 'BRK-206',
        availability: 'in_stock',
        brands: [{ name: 'ایساکو', inStock: true }],
        category: { name: 'ترمز', slug: 'brake' },
        trimMatch: 'exact_trim',
        isBestSeller: true,
        isHighConsumption: true,
        salesCount: 6,
        viewCount: 4,
        reason: 'best_seller',
        reasonLabel: 'پرفروش فروشگاه',
      },
    ],
    products: [
      {
        slug: 'لنت-ترمز-جلو-206',
        name: 'لنت ترمز جلو پژو ۲۰۶ تیپ ۵',
        code: 'BRK-206',
        availability: 'in_stock',
        brands: [{ name: 'ایساکو', inStock: true }],
        category: { name: 'ترمز', slug: 'brake' },
        trimMatch: 'exact_trim',
      },
      {
        slug: 'دستگیره-سقف-206',
        name: 'دستگیره سقف پژو ۲۰۶',
        code: 'INT-206',
        availability: 'in_stock',
        brands: [{ name: 'مهر', inStock: true }],
        category: { name: 'لوازم داخل کابین', slug: 'interior' },
        trimMatch: 'all_trims',
      },
    ],
    suggestionsWhenEmpty: { sameMakeModels: [], popularVehicles: [] },
    meta: { page: 1, pageSize: 24, total: 2, totalPages: 1 },
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('VehicleSmartExplorer', () => {
  it('renders 4-step selector, «همهٔ قطعات پژو ۲۰۶ تیپ ۵», «قطعات پرمصرف و پرفروش این خودرو», and trim badges', () => {
    const data = makeExplorerData();
    render(<VehicleSmartExplorer initialData={data} mode="hub" />);

    expect(screen.getByText('سازنده، مدل، تیپ و سال ساخت خودرو را انتخاب کنید')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'همهٔ قطعات پژو ۲۰۶ تیپ ۵' })).toBeTruthy();
    expect(
      screen.getByRole('heading', { level: 2, name: 'قطعات پرمصرف و پرفروش پژو ۲۰۶ تیپ ۵' }),
    ).toBeTruthy();
    expect(screen.getByText('پرفروش فروشگاه')).toBeTruthy();
    expect(screen.getAllByText('اختصاصی تیپ').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('سازگار با تمام تیپ‌ها').length).toBeGreaterThanOrEqual(1);
  });

  it('calls same-origin /catalog/vehicles/explorer when selecting a Jalali year', async () => {
    const updated = makeExplorerData({
      selection: {
        ...makeExplorerData().selection,
        year: 1398,
        yearInProductionRange: true,
        label: 'پژو ۲۰۶ تیپ ۵ (مدل ۱۳۹۸)',
        heading: 'همهٔ قطعات پژو ۲۰۶ تیپ ۵ (مدل ۱۳۹۸)',
      },
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: updated }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<VehicleSmartExplorer initialData={makeExplorerData()} mode="hub" />);
    fireEvent.click(screen.getByRole('button', { name: '۱۳۹۸' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    const calledUrl = String(fetchMock.mock.calls[0]?.[0] ?? '');
    expect(calledUrl).toContain('/catalog/vehicles/explorer');
    expect(calledUrl).toContain('year=1398');
    expect(await screen.findByRole('heading', { level: 2, name: 'همهٔ قطعات پژو ۲۰۶ تیپ ۵ (مدل ۱۳۹۸)' })).toBeTruthy();
    expect(screen.getByText('✓ در بازهٔ تولید این خودرو')).toBeTruthy();
  });

  it('resolves quick shortcut «پراید» interactively', async () => {
    const prideData = makeExplorerData({
      selection: {
        make: { id: 'mk-saipa', name: 'سایپا', slug: 'سایپا' },
        model: { id: 'm-pride', name: 'پراید', slug: 'سایپا-پراید', bareSlug: 'پراید' },
        trim: null,
        year: null,
        productionFrom: 1372,
        productionTo: 1400,
        yearInProductionRange: null,
        isFamilyMatch: true,
        familyModels: [{ id: 'm-pride', name: 'پراید', slug: 'سایپا-پراید' }],
        label: 'پراید',
        heading: 'همهٔ قطعات پراید',
        href: `/vehicle/${encodeURIComponent('سایپا-پراید')}`,
        hasVehicleScope: true,
      },
      siblingTrims: [],
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: prideData }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<VehicleSmartExplorer initialData={makeExplorerData()} mode="hub" />);
    fireEvent.click(screen.getByRole('link', { name: 'پراید' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    const calledUrl = String(fetchMock.mock.calls[0]?.[0] ?? '');
    expect(calledUrl).toContain('modelId=m-pride');
    expect(await screen.findByRole('heading', { level: 2, name: 'همهٔ قطعات پراید' })).toBeTruthy();
  });
});
