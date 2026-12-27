import { describe, expect, it, vi } from 'vitest';
import { MobileProductsService } from './mobile-products.service';

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    code: 'SAM-0042',
    slug: 'dastgire-samand',
    name: 'دستگیره سقف سمند راست بژ روشن',
    description: null,
    partNumber: '98012345',
    status: 'active',
    availabilityOverride: null,
    wholesalePrice: 900_000n,
    seoKeywords: [],
    createdAt: new Date('2024-05-01T00:00:00Z'),
    updatedAt: new Date('2025-02-02T00:00:00Z'),
    category: { id: 'c1', name: 'داخلی', slug: 'dakheli' },
    compatibilities: [{ model: { name: 'سمند', make: { name: 'ایران خودرو' } }, trim: null }],
    images: [{ id: 'img1', path: '/uploads/p/large.webp', alt: null, isPrimary: true }],
    inventoryItems: [
      {
        id: 'item1',
        barcode: '6260000000042',
        quantity: 3,
        minStock: 1,
        salePrice: 1_500_000n,
        purchasePrice: 1_200_000n,
        priceUpdatedAt: new Date('2025-01-15T00:00:00Z'),
        brandId: 'b1',
        brand: { id: 'b1', name: 'ایساکو' },
      },
    ],
    ...overrides,
  };
}

function makeService() {
  const prisma = {
    product: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
    inventoryItem: { findFirst: vi.fn() },
    location: { findUnique: vi.fn() },
  };
  return { service: new MobileProductsService(prisma as never), prisma };
}

type CandidateOverrides = Record<string, unknown>;

function makeCandidate(overrides: CandidateOverrides = {}) {
  return {
    id: 'p1',
    name: 'دستگیره سقف سمند راست بژ روشن',
    code: 'SAM-0042',
    partNumber: '98012345',
    description: null,
    seoKeywords: [],
    createdAt: new Date('2024-05-01T00:00:00Z'),
    category: { name: 'داخلی' },
    compatibilities: [{ model: { name: 'سمند', make: { name: 'ایران خودرو' } }, trim: null }],
    inventoryItems: [
      {
        barcode: '6260000000042',
        quantity: 3,
        minStock: 1,
        salePrice: 1_500_000n,
        brandId: 'b1',
        brand: { id: 'b1', name: 'ایساکو' },
      },
    ],
    ...overrides,
  };
}

function candItem(overrides: Record<string, unknown> = {}) {
  return {
    barcode: '6260000000099',
    quantity: 1,
    minStock: null,
    salePrice: 100n,
    brandId: null,
    brand: null,
    ...overrides,
  };
}

/** Extended-path mock: first findMany answers lightweight candidates,
 * second answers the full rows for the requested page. */
function extendedService(
  prisma: ReturnType<typeof makeService>['prisma'],
  candidates: unknown[],
  pageRows?: unknown[],
) {
  prisma.product.findMany
    .mockResolvedValueOnce(candidates)
    .mockResolvedValueOnce(pageRows ?? candidates.map((c) => makeRow({ id: (c as { id: string }).id })));
}

describe('MobileProductsService.searchProducts', () => {
  it('lists products with phone-shaped fields when no query is given', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([makeRow()]);
    prisma.product.count.mockResolvedValue(1);
    const result = await service.searchProducts({});
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 24,
        where: expect.objectContaining({ deletedAt: null, status: 'active' }),
      }),
    );
    expect(result.data[0]).toMatchObject({
      id: 'p1',
      code: 'SAM-0042',
      totalQuantity: 3,
      availability: 'in_stock',
      price: '1500000',
      wholesalePrice: '900000',
      priceUpdatedAt: '2025-01-15T00:00:00.000Z',
      brands: [{ id: 'b1', name: 'ایساکو' }],
    });
    expect(result.data[0].images[0]).toMatchObject({
      imageUrl: expect.stringContaining('/uploads/p/large.webp'),
      thumbUrl: expect.stringContaining('/uploads/p/small.webp'),
    });
    expect(result.data[0]).not.toHaveProperty('score');
    expect(result.meta).toEqual({
      page: 1,
      pageSize: 24,
      total: 1,
      totalPages: 1,
      q: '',
      tokens: [],
    });
  });

  it('finds the same product for shuffled word order and ranks it first', async () => {
    const { service, prisma } = makeService();
    const wrongSide = makeRow({
      id: 'p2',
      name: 'دستگیره سقف سمند چپ بژ مشکی',
      createdAt: new Date('2025-06-01T00:00:00Z'),
    });
    prisma.product.findMany.mockResolvedValue([wrongSide, makeRow()]);
    prisma.product.count.mockResolvedValue(2);
    const result = await service.searchProducts({ q: 'سقف سمند دستگیره بژ روشن راست' });
    expect(result.data.map((product) => product.id)).toEqual(['p1']);
    expect(result.data[0].score).toBeGreaterThan(0);
    expect(result.meta.tokens).toHaveLength(6);
    expect(result.meta.total).toBe(2);
    const where = prisma.product.findMany.mock.calls[0][0].where;
    expect(where.AND).toHaveLength(6);
  });

  it('falls back to any-token candidates when a typo empties the strict filter', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([makeRow()]);
    prisma.product.count.mockResolvedValue(0);
    const result = await service.searchProducts({ q: 'دستگره سقف سمند' });
    expect(result.data.map((product) => product.id)).toEqual(['p1']);
    expect(result.meta.total).toBe(1);
    expect(prisma.product.findMany).toHaveBeenCalledTimes(2);
    const fallbackWhere = prisma.product.findMany.mock.calls[1][0].where;
    expect(fallbackWhere.OR).toBeDefined();
  });

  it('clamps page size and applies the in-stock filter', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([]);
    prisma.product.count.mockResolvedValue(0);
    const result = await service.searchProducts({ page: 2, pageSize: 500, inStock: true });
    expect(result.meta.pageSize).toBe(50);
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 50,
        take: 50,
        where: expect.objectContaining({
          inventoryItems: {
            some: { quantity: { gt: 0 }, isActive: true },
          },
        }),
      }),
    );
  });

  it('returns an empty page for a punctuation-only query without hitting the database', async () => {
    const { service, prisma } = makeService();
    const result = await service.searchProducts({ q: '!!!' });
    expect(result.data).toEqual([]);
    expect(result.meta).toMatchObject({ total: 0, totalPages: 0, tokens: [] });
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });

  it('rejects over-long queries', async () => {
    const { service, prisma } = makeService();
    await expect(service.searchProducts({ q: 'x'.repeat(101) })).rejects.toThrow(
      'عبارت جست‌وجو بیش از حد مجاز است',
    );
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });
});

describe('MobileProductsService.searchProducts extended filters/sort', () => {
  it('keeps the legacy query shape when sort=server and stock=all are sent explicitly', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([makeRow()]);
    prisma.product.count.mockResolvedValue(1);
    const result = await service.searchProducts({ sort: 'server', stock: 'all', pageSize: 10 });
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 10 }),
    );
    expect(result.data[0]).toMatchObject({ id: 'p1', price: '1500000' });
    // Placement fields are additive nulls on legacy rows without them.
    expect(result.data[0].items[0]).toMatchObject({
      locationId: null,
      basketId: null,
      location: null,
      basket: null,
    });
  });

  it('stock=out is pushed as a `none` filter over active positive items and stays uncapped', async () => {
    const { service, prisma } = makeService();
    extendedService(prisma, [makeCandidate({ id: 'p-out' })]);
    const result = await service.searchProducts({ stock: 'out' });
    const call = prisma.product.findMany.mock.calls[0][0];
    expect(call.take).toBeUndefined();
    expect(call.where.inventoryItems).toEqual({
      none: { isActive: true, quantity: { gt: 0 } },
    });
    expect(call.where).toMatchObject({ deletedAt: null, status: 'active' });
    expect(result.meta.total).toBe(1);
  });

  it('stock=low uses mobile semantics in memory: 0<quantity<=minStock, quantity=0 and minStock=null excluded', async () => {
    const { service, prisma } = makeService();
    const low = makeCandidate({
      id: 'p-low',
      inventoryItems: [candItem({ quantity: 2, minStock: 5 })],
    });
    const atLimit = makeCandidate({
      id: 'p-eq',
      inventoryItems: [candItem({ quantity: 5, minStock: 5 })],
    });
    const zero = makeCandidate({
      id: 'p-zero',
      inventoryItems: [candItem({ quantity: 0, minStock: 5 })],
    });
    const noMin = makeCandidate({
      id: 'p-nomin',
      inventoryItems: [candItem({ quantity: 1, minStock: null })],
    });
    const above = makeCandidate({
      id: 'p-above',
      inventoryItems: [candItem({ quantity: 9, minStock: 5 })],
    });
    extendedService(prisma, [low, zero, atLimit, noMin, above]);
    const result = await service.searchProducts({ stock: 'low' });
    expect(result.data.map((product) => product.id).sort()).toEqual(['p-eq', 'p-low']);
    expect(result.meta).toMatchObject({ total: 2, totalPages: 1 });
  });

  it('locationId follows InventoryService.locationScope for shelf, basket and warehouse', async () => {
    const shelf = makeService();
    shelf.prisma.location.findUnique.mockResolvedValue({ id: 'shelf-1', type: 'shelf' });
    extendedService(shelf.prisma, []);
    await shelf.service.searchProducts({ locationId: 'shelf-1' });
    expect(shelf.prisma.product.findMany.mock.calls[0][0].where.inventoryItems.some.AND).toContainEqual(
      { OR: [{ locationId: 'shelf-1' }, { basket: { parentId: 'shelf-1' } }] },
    );

    const basket = makeService();
    basket.prisma.location.findUnique.mockResolvedValue({ id: 'basket-1', type: 'basket' });
    extendedService(basket.prisma, []);
    await basket.service.searchProducts({ locationId: 'basket-1' });
    expect(
      basket.prisma.product.findMany.mock.calls[0][0].where.inventoryItems.some.AND,
    ).toContainEqual({ basketId: 'basket-1' });

    const warehouse = makeService();
    warehouse.prisma.location.findUnique.mockResolvedValue({ id: 'wh-1', type: 'warehouse' });
    extendedService(warehouse.prisma, []);
    await warehouse.service.searchProducts({ locationId: 'wh-1' });
    expect(
      warehouse.prisma.product.findMany.mock.calls[0][0].where.inventoryItems.some.AND,
    ).toContainEqual({
      OR: [
        { location: { parentId: 'wh-1' } },
        { basket: { parent: { parentId: 'wh-1' } } },
      ],
    });
  });

  it('brandId (id, not name) ANDs with location scope inside one active-item `some`', async () => {
    const { service, prisma } = makeService();
    prisma.location.findUnique.mockResolvedValue({ id: 'shelf-1', type: 'shelf' });
    extendedService(prisma, [makeCandidate({ id: 'p1' })]);
    await service.searchProducts({ brandId: 'b1', locationId: 'shelf-1', stock: 'low' });
    const some = prisma.product.findMany.mock.calls[0][0].where.inventoryItems.some;
    expect(some.isActive).toBe(true);
    expect(some.AND).toContainEqual({ brandId: 'b1' });
    expect(some.AND).toContainEqual({
      OR: [{ locationId: 'shelf-1' }, { basket: { parentId: 'shelf-1' } }],
    });
  });

  it('nameQuery tokenizes onto Product.name only and ANDs with q', async () => {
    const { service, prisma } = makeService();
    extendedService(prisma, [makeCandidate()]);
    await service.searchProducts({ q: 'سمند بژ', nameQuery: 'دستگیره سقف' });
    const where = prisma.product.findMany.mock.calls[0][0].where;
    // 2 q tokens + 2 name tokens, all ANDed.
    expect(where.AND).toHaveLength(4);
    const nameConds = where.AND.slice(2) as Array<{ OR: Array<Record<string, unknown>> }>;
    for (const cond of nameConds) {
      for (const alternative of cond.OR) expect(Object.keys(alternative)).toEqual(['name']);
    }
  });

  it('price bounds are inclusive on effectivePrice and exclude priceless products', async () => {
    const { service, prisma } = makeService();
    const priced = (id: string, salePrice: bigint) =>
      makeCandidate({ id, inventoryItems: [candItem({ salePrice })] });
    extendedService(prisma, [
      priced('p-100', 100n),
      priced('p-200', 200n),
      priced('p-300', 300n),
      makeCandidate({ id: 'p-null', inventoryItems: [] }),
    ]);
    const result = await service.searchProducts({ minPrice: '۲۰۰', maxPrice: '300' });
    expect(result.data.map((product) => product.id).sort()).toEqual(['p-200', 'p-300']);
    expect(result.meta.total).toBe(2);
  });

  it('effectivePrice is the cheapest ACTIVE item price', async () => {
    const { service, prisma } = makeService();
    extendedService(prisma, [
      makeCandidate({
        id: 'p-multi',
        inventoryItems: [
          candItem({ salePrice: 500n, barcode: 'a' }),
          candItem({ salePrice: 250n, barcode: 'b' }),
        ],
      }),
    ]);
    const result = await service.searchProducts({ maxPrice: '250' });
    expect(result.data.map((product) => product.id)).toEqual(['p-multi']);
  });

  it('rejects inverted or malformed price bounds and unknown enum values with 400s', async () => {
    const { service, prisma } = makeService();
    await expect(service.searchProducts({ minPrice: '300', maxPrice: '200' })).rejects.toThrow(
      'minPrice نمی‌تواند از maxPrice بزرگ‌تر باشد',
    );
    await expect(service.searchProducts({ minPrice: 'abc' })).rejects.toThrow(
      'پارامتر minPrice باید رشته عددی ریال باشد',
    );
    await expect(service.searchProducts({ stock: 'almost' })).rejects.toThrow('stock نامعتبر');
    await expect(service.searchProducts({ sort: 'random' })).rejects.toThrow('sort نامعتبر');
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });

  it('stock/price sorts keep global order across pages, priceless last both ways', async () => {
    const mk = (id: string, quantity: number, salePrice: bigint | null, name = 'قطعه') =>
      makeCandidate({
        id,
        name,
        inventoryItems:
          salePrice == null ? [] : [candItem({ quantity, salePrice })],
      });
    const candidates = [
      mk('p-a', 10, 300n),
      mk('p-b', 1, 100n),
      mk('p-c', 5, 200n),
      mk('p-d', 5, null, 'قطعه بدون قیمت'),
    ];

    const byStock = makeService();
    // Phase-2 rows arrive unordered (real DB returns by id set); the
    // service must re-order them to the sorted page ids [p-c, p-a].
    extendedService(byStock.prisma, candidates, [makeRow({ id: 'p-a' }), makeRow({ id: 'p-c' })]);
    const stockPage2 = await byStock.service.searchProducts({
      sort: 'stock-asc',
      page: 2,
      pageSize: 2,
    });
    expect(stockPage2.data.map((product) => product.id)).toEqual(['p-c', 'p-a']);
    expect(stockPage2.meta).toMatchObject({ total: 4, totalPages: 2 });

    const byPriceDesc = makeService();
    const descRows = ['p-a', 'p-c', 'p-b', 'p-d'].map((id) => makeRow({ id }));
    extendedService(byPriceDesc.prisma, candidates, descRows);
    const priceDesc = await byPriceDesc.service.searchProducts({
      sort: 'price-desc',
      pageSize: 50,
    });
    expect(priceDesc.data.map((product) => product.id)).toEqual(['p-a', 'p-c', 'p-b', 'p-d']);

    const byPriceAscAll = makeService();
    const ascRows = ['p-b', 'p-c', 'p-a', 'p-d'].map((id) => makeRow({ id }));
    extendedService(byPriceAscAll.prisma, candidates, ascRows);
    const priceAscAll = await byPriceAscAll.service.searchProducts({
      sort: 'price-asc',
      pageSize: 50,
    });
    // Ascending must mirror descending with the priceless product still last.
    expect(priceAscAll.data.map((product) => product.id)).toEqual([
      'p-b',
      'p-c',
      'p-a',
      'p-d',
    ]);
  });

  it('name sort is Persian-alphabetical with id tie-break', async () => {
    const { service, prisma } = makeService();
    const named = (id: string, name: string) => makeCandidate({ id, name });
    extendedService(prisma, [named('p3', 'لنت جلو'), named('p2', 'دستگیره'), named('p1', 'آینه بغل')], [
      makeRow({ id: 'p1' }),
      makeRow({ id: 'p2' }),
      makeRow({ id: 'p3' }),
    ]);
    const result = await service.searchProducts({ sort: 'name', pageSize: 50 });
    expect(result.data.map((product) => product.id)).toEqual(['p1', 'p2', 'p3']);
  });

  it('explicit sort is primary over relevance when q is present (q only tie-breaks)', async () => {
    const { service, prisma } = makeService();
    // Newer + exact-name product must NOT win: stock-desc is primary.
    const newerLowStock = makeCandidate({
      id: 'p-new',
      name: 'دستگیره سقف سمند',
      createdAt: new Date('2025-06-01T00:00:00Z'),
      inventoryItems: [candItem({ quantity: 1, barcode: 'n1' })],
    });
    const olderHighStock = makeCandidate({
      id: 'p-old',
      name: 'دستگیره در سمند دستگیره سقف',
      createdAt: new Date('2024-01-01T00:00:00Z'),
      inventoryItems: [candItem({ quantity: 99, barcode: 'o1' })],
    });
    extendedService(prisma, [newerLowStock, olderHighStock], [
      makeRow({ id: 'p-old' }),
      makeRow({ id: 'p-new' }),
    ]);
    const result = await service.searchProducts({ q: 'دستگیره سقف سمند', sort: 'stock-desc' });
    expect(result.data.map((product) => product.id)).toEqual(['p-old', 'p-new']);
    expect(result.data[0].score).toBeGreaterThan(0);
  });

  it('typo fallback still fires in the extended path (broader OR, filters kept)', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeCandidate()])
      .mockResolvedValueOnce([makeRow()]);
    const result = await service.searchProducts({
      q: 'دستگره سقف سمند',
      sort: 'name',
      categoryId: 'c1',
    });
    expect(result.data.map((product) => product.id)).toEqual(['p1']);
    const broaderWhere = prisma.product.findMany.mock.calls[1][0].where;
    expect(broaderWhere.OR).toBeDefined();
    expect(broaderWhere).toMatchObject({ categoryId: 'c1', deletedAt: null });
  });

  it('returns locationId/basketId and shelf/basket refs on items', async () => {
    const { service, prisma } = makeService();
    const shelf = { id: 'loc-1', code: 'A1', name: 'قفسه یک', type: 'shelf', parentId: 'wh-1' };
    const basket = { id: 'bask-1', code: 'B2', name: 'سبد دو', type: 'basket', parentId: 'loc-1' };
    extendedService(prisma, [makeCandidate()], [
      makeRow({
        inventoryItems: [
          {
            id: 'item1',
            barcode: '6260000000042',
            quantity: 3,
            minStock: 1,
            salePrice: 1_500_000n,
            purchasePrice: 1_200_000n,
            priceUpdatedAt: null,
            brandId: 'b1',
            brand: { id: 'b1', name: 'ایساکو' },
            locationId: 'loc-1',
            basketId: 'bask-1',
            location: shelf,
            basket,
          },
        ],
      }),
    ]);
    const result = await service.searchProducts({ sort: 'name' });
    expect(result.data[0].items[0]).toMatchObject({
      locationId: 'loc-1',
      basketId: 'bask-1',
      location: shelf,
      basket,
    });
  });
});

describe('MobileProductsService.productByBarcode', () => {
  it('returns the product behind a scanned barcode', async () => {
    const { service, prisma } = makeService();
    prisma.inventoryItem.findFirst.mockResolvedValue({ id: 'item1', productId: 'p1' });
    prisma.product.findFirst.mockResolvedValue(makeRow());
    const result = await service.productByBarcode('۶۲۶۰۰۰۰۰۰۰۰۴۲');
    expect(prisma.inventoryItem.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isActive: true,
          barcode: { in: ['۶۲۶۰۰۰۰۰۰۰۰۴۲', '6260000000042'] },
        }),
      }),
    );
    expect(result.data).toMatchObject({ id: 'p1', totalQuantity: 3 });
  });

  it('returns null data (not an error) for unknown barcodes', async () => {
    const { service, prisma } = makeService();
    prisma.inventoryItem.findFirst.mockResolvedValue(null);
    await expect(service.productByBarcode('0000000000000')).resolves.toEqual({
      ok: true,
      data: null,
    });
    expect(prisma.product.findFirst).not.toHaveBeenCalled();
  });
});
