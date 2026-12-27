import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { CatalogService } from './catalog.service';

function makeService() {
  const prisma = {
    product: { findMany: vi.fn(), count: vi.fn() },
    category: { findMany: vi.fn() },
    vehicleMake: { findMany: vi.fn() },
    brand: { findMany: vi.fn() },
    setting: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return { service: new CatalogService(prisma as never), prisma };
}

const row = {
  id: 'p1',
  code: 'P-1',
  slug: 'قاب-پژو',
  name: 'قاب ستون',
  description: null,
  seoTitle: null,
  seoDescription: null,
  status: 'active',
  availabilityOverride: null,
  category: { name: 'داخلی', slug: 'dakheli' },
  images: [],
  inventoryItems: [{ quantity: 3, minStock: null, brand: { name: 'اصلی' } }],
  compatibilities: [],
};
/** Row shape used by the price-visibility tests. */
const pricedRow = {
  ...row,
  priceDisplay: 'inherit',
  inventoryItems: [
    { quantity: 3, minStock: null, salePrice: 1_800_000n, brand: { name: 'اصلی' } },
    { quantity: 1, minStock: null, salePrice: 1_500_000n, brand: { name: 'ایساکو' } },
  ],
};

describe('CatalogService', () => {
  it('applies filters and returns public stock metadata with pagination', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([row]);
    prisma.product.count.mockResolvedValue(25);
    const result = await service.listPublicProducts({
      q: 'قاب',
      brandId: 'b1',
      inStock: true,
      page: 1,
      pageSize: 100,
    });
    // Token searches pull every candidate (then slice the ranked list in
    // memory) instead of paginating in the database, so relevance order —
    // not creation order — decides what lands on each page.
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 2000,
        where: expect.objectContaining({
          status: 'active',
          deletedAt: null,
          AND: expect.any(Array),
          inventoryItems: expect.objectContaining({
            some: expect.objectContaining({ brandId: 'b1', quantity: { gt: 0 } }),
          }),
        }),
      }),
    );
    expect(result.data[0]).toMatchObject({
      slug: 'قاب-پژو',
      availability: 'in_stock',
      brands: [{ name: 'اصلی', inStock: true }],
    });
    expect(result.meta).toEqual({ page: 1, pageSize: 50, total: 25, totalPages: 1 });
  });
  it('filters by multiple vehicle models (story logos) unioned with the single-model param', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([row]);
    prisma.product.count.mockResolvedValue(1);
    await service.listPublicProducts({ vehicleModelIds: ['m1', 'm2'], page: 1, pageSize: 24 });
    let where = prisma.product.findMany.mock.calls[0][0].where;
    expect(where.compatibilities).toEqual({ some: { modelId: { in: ['m1', 'm2'] } } });

    prisma.product.findMany.mockClear();
    await service.listPublicProducts({
      vehicleModelId: 'm0',
      vehicleModelIds: ['m1', 'm1'],
      page: 1,
      pageSize: 24,
    });
    where = prisma.product.findMany.mock.calls[0][0].where;
    expect(where.compatibilities).toEqual({ some: { modelId: { in: ['m0', 'm1'] } } });
  });

  it('finds a product whatever order its name words are typed in', async () => {
    const { service, prisma } = makeService();
    const rightHandle = {
      ...row,
      id: 'p-right',
      name: 'دستگیره سقف سمند راست بژ روشن',
      seoKeywords: [],
      createdAt: new Date('2024-01-01T00:00:00Z'),
    };
    const wrongSide = {
      ...row,
      id: 'p-wrong',
      name: 'دستگیره سقف سمند چپ بژ مشکی',
      seoKeywords: [],
      createdAt: new Date('2025-01-01T00:00:00Z'),
    };
    prisma.product.findMany.mockResolvedValue([wrongSide, rightHandle]);
    prisma.product.count.mockResolvedValue(2);
    const result = await service.listPublicProducts({
      q: 'سقف سمند دستگیره بژ روشن راست',
    });
    // Only the product containing every token survives, even though the
    // database returned the newer wrong-side handle first.
    expect(result.data.map((product) => product.id)).toEqual(['p-right']);
    const where = prisma.product.findMany.mock.calls[0][0].where;
    expect(where.AND).toHaveLength(6);
  });

  it('returns identical result sets for differently ordered queries', async () => {
    const { service, prisma } = makeService();
    const rows = [
      { ...row, id: 'p1', name: 'دستگیره سقف سمند راست بژ روشن', seoKeywords: [] },
      { ...row, id: 'p2', name: 'سقف سمند دستگیره بژ روشن راست', seoKeywords: [] },
    ];
    prisma.product.findMany.mockResolvedValue(rows);
    prisma.product.count.mockResolvedValue(2);
    const forward = await service.listPublicProducts({ q: 'دستگیره سقف سمند راست بژ روشن' });
    const shuffled = await service.listPublicProducts({ q: 'روشن سمند بژ دستگیره راست سقف' });
    const ids = (r: typeof forward) => r.data.map((product) => product.id).sort();
    expect(ids(shuffled)).toEqual(ids(forward));
    expect(ids(forward)).toEqual(['p1', 'p2']);
  });

  it('falls back to any-token candidates when a typo empties the strict token filter', async () => {
    const { service, prisma } = makeService();
    const handle = {
      ...row,
      id: 'p-handle',
      name: 'دستگیره سقف سمند',
      seoKeywords: [],
    };
    prisma.product.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([handle]);
    prisma.product.count.mockResolvedValue(0);
    const result = await service.listPublicProducts({ q: 'دستگره سقف سمند' });
    expect(result.data.map((product) => product.id)).toEqual(['p-handle']);
    expect(result.meta.total).toBe(1);
    expect(prisma.product.findMany).toHaveBeenCalledTimes(2);
    const fallbackWhere = prisma.product.findMany.mock.calls[1][0].where;
    expect(fallbackWhere.OR).toBeDefined();
    expect(fallbackWhere.AND).toBeUndefined();
  });

  it('uses stable ordering and a 28-item offset for incremental storefront pages', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([row]);
    prisma.product.count.mockResolvedValue(84);
    const result = await service.listPublicProducts({ page: 2, pageSize: 28 });
    expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: 28, take: 28,
    }));
    expect(result.meta).toEqual({ page: 2, pageSize: 28, total: 84, totalPages: 3 });
  });

  it('marks a product low when stock reaches its public threshold', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([
      { ...row, inventoryItems: [{ quantity: 2, minStock: 2, brand: { name: 'اصلی' } }] },
    ]);
    prisma.product.count.mockResolvedValue(1);
    const result = await service.listPublicProducts({});
    expect(result.data[0].availability).toBe('low_stock');
  });
  it('returns out of stock when every active item is empty', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([
      { ...row, inventoryItems: [{ quantity: 0, brand: { name: 'اصلی' } }] },
    ]);
    prisma.product.count.mockResolvedValue(1);
    const result = await service.listPublicProducts({});
    expect(result.data[0].availability).toBe('out_of_stock');
  });
  it('never serializes internal inventory fields in the public contract', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([
      { ...row, inventoryItems: [{ quantity: 17, minStock: 4, brand: { name: 'اصلی' } }] },
    ]);
    prisma.product.count.mockResolvedValue(1);
    const result = await service.listPublicProducts({});
    const serialized = JSON.stringify(result.data[0]);
    expect(serialized).toContain('اصلی');
    expect(serialized).toContain('in_stock');
    expect(serialized).not.toContain('purchasePrice');
    expect(serialized).not.toContain('salePrice');
    expect(serialized).not.toContain('quantity');
    expect(serialized).not.toContain('minStock');
    expect(serialized).not.toContain('location');
    expect(serialized).not.toContain('inventoryItemId');
  });
  it('throws a not found error for an unknown slug', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([]);
    prisma.product.count.mockResolvedValue(0);
    await expect(service.getPublicProduct('unknown')).rejects.toBeInstanceOf(NotFoundException);
  });
});
describe('storefront price visibility', () => {
  it('hides prices by default even when the panel has sale prices', async () => {
    const { service, prisma } = makeService();
    prisma.setting.findMany.mockResolvedValue([]);
    prisma.product.findMany.mockResolvedValue([pricedRow]);
    prisma.product.count.mockResolvedValue(1);

    const result = await service.listPublicProducts({});
    expect(result.data[0].price).toBeNull();
  });

  it('exposes the cheapest active brand price when the site-wide switch is on', async () => {
    const { service, prisma } = makeService();
    prisma.setting.findMany.mockResolvedValue([
      { key: 'store.pricing', value: { showPrices: true } },
    ]);
    prisma.product.findMany.mockResolvedValue([pricedRow]);
    prisma.product.count.mockResolvedValue(1);

    const result = await service.listPublicProducts({});
    expect(result.data[0].price).toBe('1500000');
  });

  it('stamps the public price with the Shamsi date it took effect', async () => {
    const { service, prisma } = makeService();
    prisma.setting.findMany.mockResolvedValue([
      { key: 'store.pricing', value: { showPrices: true } },
    ]);
    // The cheapest line (ایساکو, 1.5M) carries the price stamp — that is the
    // number the storefront shows, so the badge must use its date.
    prisma.product.findMany.mockResolvedValue([
      {
        ...pricedRow,
        inventoryItems: [
          {
            quantity: 3,
            minStock: null,
            salePrice: 1_800_000n,
            priceUpdatedAt: new Date('2026-09-10T08:00:00Z'),
            brand: { name: 'اصلی' },
          },
          {
            quantity: 1,
            minStock: null,
            salePrice: 1_500_000n,
            priceUpdatedAt: new Date('2026-09-18T08:30:00Z'),
            brand: { name: 'ایساکو' },
          },
        ],
      },
    ]);
    prisma.product.count.mockResolvedValue(1);

    const result = await service.listPublicProducts({});
    expect(result.data[0].price).toBe('1500000');
    expect(result.data[0].priceUpdatedAtJalali).toBe(
      new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date('2026-09-18T08:30:00Z')),
    );
    // JSON view stays free of the internal price columns.
    expect(JSON.stringify(result.data[0])).not.toContain('salePrice');
    // Pre-feature lines without a recorded change show no badge at all.
    prisma.product.findMany.mockResolvedValue([pricedRow]);
    const withoutStamp = await service.listPublicProducts({});
    expect(withoutStamp.data[0].price).toBe('1500000');
    expect(withoutStamp.data[0].priceUpdatedAtJalali).toBeNull();
  });

  it('lets a single product hide its price while prices are globally on', async () => {
    const { service, prisma } = makeService();
    prisma.setting.findMany.mockResolvedValue([
      { key: 'store.pricing', value: { showPrices: true } },
    ]);
    prisma.product.findMany.mockResolvedValue([{ ...pricedRow, priceDisplay: 'hide' }]);
    prisma.product.count.mockResolvedValue(1);

    const result = await service.listPublicProducts({});
    expect(result.data[0].price).toBeNull();
  });

  it('lets a single product show its price while prices are globally off', async () => {
    const { service, prisma } = makeService();
    prisma.setting.findMany.mockResolvedValue([]);
    prisma.product.findMany.mockResolvedValue([{ ...pricedRow, priceDisplay: 'show' }]);
    prisma.product.count.mockResolvedValue(1);

    const result = await service.listPublicProducts({});
    expect(result.data[0].price).toBe('1500000');
  });

  it('returns null price for products without active inventory items', async () => {
    const { service, prisma } = makeService();
    prisma.setting.findMany.mockResolvedValue([
      { key: 'store.pricing', value: { showPrices: true } },
    ]);
    prisma.product.findMany.mockResolvedValue([{ ...pricedRow, inventoryItems: [] }]);
    prisma.product.count.mockResolvedValue(1);

    const result = await service.listPublicProducts({});
    expect(result.data[0].price).toBeNull();
  });

  it('reports the pricing switch on the public meta payload', async () => {
    const { service, prisma } = makeService();
    prisma.setting.findMany.mockResolvedValue([
      { key: 'store.pricing', value: { showPrices: true } },
    ]);

    const meta = await service.meta();
    expect(meta.data.pricing).toEqual({ showPrices: true });
  });
});
