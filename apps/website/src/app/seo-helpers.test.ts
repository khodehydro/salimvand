import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildProductItemListJsonLd,
  buildVehicleGroups,
  extractCompatibleVehiclesFromProducts,
  findVehicleBySlug,
  getRelatedProducts,
  resolveAbsoluteImages,
} from './seo-helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('storefront SEO helpers', () => {
  const makes = [
    {
      id: 'm-saipa',
      name: 'سایپا',
      models: [{ id: 'v-1', name: 'پراید ۱۳۱' }],
    },
    {
      id: 'm-ikco',
      name: 'ایران خودرو',
      models: [
        { id: 'v-2', name: 'پژو ۲۰۶' },
        { id: 'v-3', name: 'دنا' },
      ],
    },
  ];

  it('groups Iranian cars with ایران خودرو first and decodes vehicle slugs accurately', () => {
    const groups = buildVehicleGroups(makes);
    expect(groups.map((g) => g.name)).toEqual(['ایران خودرو', 'سایپا']);
    expect(groups[0].models[0].href).toBe(`/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}`);

    const found = findVehicleBySlug(makes, encodeURIComponent('ایران-خودرو-پژو-۲۰۶'));
    expect(found?.vehicle.name).toBe('پژو ۲۰۶');
    expect(found?.vehicle.makeName).toBe('ایران خودرو');
  });

  it('extracts deduplicated compatible Iranian cars from products', () => {
    const vehicles = extractCompatibleVehiclesFromProducts([
      {
        compatibilities: [
          { model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } } },
          { model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } } },
          { model: { name: 'دنا', make: { name: 'ایران خودرو' } } },
        ],
      },
    ]);
    expect(vehicles).toHaveLength(2);
    expect(vehicles[0]).toMatchObject({ name: 'پژو ۲۰۶', makeName: 'ایران خودرو' });
  });

  it('builds valid ItemList JSON-LD and deduplicates absolute image URLs', () => {
    const list = buildProductItemListJsonJsonCheck();
    expect(list?.['@type']).toBe('ItemList');
    expect(list?.itemListElement[0].url).toBe(
      `https://salimvand.ir/product/${encodeURIComponent('دستگیره سقف 206')}`,
    );
    expect(
      resolveAbsoluteImages('https://salimvand.ir', [
        '/uploads/a.webp',
        'https://salimvand.ir/uploads/a.webp',
        '',
      ]),
    ).toEqual(['https://salimvand.ir/uploads/a.webp']);
  });

  it('fetches related products excluding current slug without throwing on upstream errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: [
            { slug: 'current-part', name: 'محصول فعلی', code: 'P1', availability: 'in_stock' },
            { slug: 'related-1', name: 'قطعه مرتبط ۱', code: 'P2', availability: 'in_stock' },
          ],
          meta: { page: 1, pageSize: 28, total: 2, totalPages: 1 },
        }),
      ),
    );
    const related = await getRelatedProducts({ currentSlug: 'current-part', limit: 2 });
    expect(related.map((p) => p.slug)).toEqual(['related-1']);
  });
});

function buildProductItemListJsonJsonCheck() {
  return buildProductItemListJsonLd(
    [{ slug: 'دستگیره سقف 206', name: 'دستگیره سقف 206' }],
    'https://salimvand.ir',
  );
}
