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
    inventoryItem: { findFirst: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
    location: { findUnique: vi.fn() },
  };
  return { service: new MobileProductsService(prisma as never), prisma };
}

type CandidateLike = {
  id: string;
  name: string;
  createdAt: Date;
  inventoryItems: Array<{ quantity: number; minStock: number | null; salePrice: bigint }>;
};

/** What a real `groupBy` over active items would return for these candidates. */
function aggregatesFor(candidates: CandidateLike[]) {
  return candidates
    .filter((candidate) => candidate.inventoryItems.length > 0)
    .map((candidate) => ({
      productId: candidate.id,
      _sum: {
        quantity: candidate.inventoryItems.reduce((sum, item) => sum + item.quantity, 0),
      },
      _min: {
        salePrice: candidate.inventoryItems
          .map((item) => item.salePrice)
          .reduce((min, value) => (value < min ? value : min)),
      },
    }));
}

type LowItemLike = {
  quantity: number;
  minStock: number | null;
  brandId?: string | null;
  locationId?: string | null;
  basketId?: string | null;
  location?: { parentId: string | null } | null;
  basket?: { parentId: string | null; parent?: { parentId: string | null } | null } | null;
};

/** What the low-item scan prefilter (quantity>0, minStock set) returns,
 * including the placement fields the service needs for scoped `low`. */
function lowItemsFor(candidates: Array<{ id: string; inventoryItems: LowItemLike[] }>) {
  return candidates.flatMap((candidate) =>
    candidate.inventoryItems
      .filter((item) => item.quantity > 0 && item.minStock != null)
      .map((item) => ({
        productId: candidate.id,
        quantity: item.quantity,
        minStock: item.minStock,
        brandId: item.brandId ?? null,
        locationId: item.locationId ?? null,
        basketId: item.basketId ?? null,
        location: item.location ?? null,
        basket: item.basket ?? null,
      })),
  );
}

/**
 * No-`q` extended-path mock sequence (three phases):
 * product.findMany #1 candidate ids -> #2 lightweight meta rows ->
 * inventoryItem.groupBy aggregates -> product.findMany #3 page rows.
 * The `stock=low` scan is `inventoryItem.findMany` — set it per test.
 */
function extendedNoQ(
  prisma: ReturnType<typeof makeService>['prisma'],
  candidates: CandidateLike[],
  pageRows?: unknown[],
) {
  prisma.product.findMany
    .mockResolvedValueOnce(candidates.map((candidate) => ({ id: candidate.id })))
    .mockResolvedValueOnce(
      candidates.map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
        createdAt: candidate.createdAt,
      })),
    )
    .mockResolvedValueOnce(
      pageRows ?? candidates.map((candidate) => makeRow({ id: candidate.id })),
    );
  prisma.inventoryItem.groupBy.mockResolvedValueOnce(aggregatesFor(candidates));
}

/**
 * `q` extended-path mock sequence: product.findMany #1 candidate ids ->
 * #2 scorer candidate rows -> #3 page rows.
 */
function extendedQ(
  prisma: ReturnType<typeof makeService>['prisma'],
  candidates: CandidateLike[],
  pageRows?: unknown[],
) {
  prisma.product.findMany
    .mockResolvedValueOnce(candidates.map((candidate) => ({ id: candidate.id })))
    .mockResolvedValueOnce(candidates)
    .mockResolvedValueOnce(
      pageRows ?? candidates.map((candidate) => makeRow({ id: candidate.id })),
    );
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
  const SHELF_ID = '11111111-1111-4111-8111-111111111111';
  const BASKET_ID = '22222222-2222-4222-8222-222222222222';
  const WAREHOUSE_ID = '33333333-3333-4333-8333-333333333333';

  it('keeps the legacy query shape when sort=server and stock=all are sent explicitly', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany.mockResolvedValue([makeRow()]);
    prisma.product.count.mockResolvedValue(1);
    const result = await service.searchProducts({ sort: 'server', stock: 'all', pageSize: 10 });
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 10 }),
    );
    expect(result.data[0]).toMatchObject({ id: 'p1', price: '1500000' });
    // Placement fields are additive nulls on legacy rows without them, and
    // with no item-level filter matchedItems mirrors items.
    expect(result.data[0].items[0]).toMatchObject({
      locationId: null,
      basketId: null,
      location: null,
      basket: null,
    });
    expect(result.data[0].matchedItems).toHaveLength(1);
    expect(result.data[0].matchedItems[0].id).toBe('item1');
  });

  it('legacy matchedItems narrows to the brandId/inStock item filters while items stays complete', async () => {
    const { service, prisma } = makeService();
    const item = (id: string, brandId: string, quantity: number) => ({
      id,
      barcode: `bc-${id}`,
      quantity,
      minStock: 1,
      salePrice: 100n,
      purchasePrice: 80n,
      priceUpdatedAt: null,
      brandId,
      brand: { id: brandId, name: brandId },
    });
    prisma.product.findMany.mockResolvedValue([
      makeRow({ inventoryItems: [item('i-b1', 'b1', 2), item('i-b2', 'b2', 0)] }),
    ]);
    prisma.product.count.mockResolvedValue(1);
    const result = await service.searchProducts({ brandId: 'b1', inStock: true });
    expect(result.data[0].items.map((entry) => entry.id)).toEqual(['i-b1', 'i-b2']);
    expect(result.data[0].matchedItems.map((entry) => entry.id)).toEqual(['i-b1']);
  });

  it('rejects a malformed locationId as UUID before touching the database', async () => {
    const { service, prisma } = makeService();
    await expect(service.searchProducts({ locationId: 'not-a-uuid' })).rejects.toThrow(
      'پارامتر locationId باید یک UUID معتبر باشد',
    );
    await expect(service.searchProducts({ locationId: '123' })).rejects.toThrow(
      'پارامتر locationId باید یک UUID معتبر باشد',
    );
    expect(prisma.product.findMany).not.toHaveBeenCalled();
    expect(prisma.location.findUnique).not.toHaveBeenCalled();
  });

  it('nameQuery that tokenizes to nothing returns an explicit empty result (never the unfiltered list)', async () => {
    const { service, prisma } = makeService();
    const dotted = await service.searchProducts({ nameQuery: '!!!' });
    expect(dotted.data).toEqual([]);
    expect(dotted.meta).toMatchObject({ total: 0, totalPages: 0 });
    const withStock = await service.searchProducts({ nameQuery: '!!!', stock: 'low' });
    expect(withStock.data).toEqual([]);
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });

  it('stock=out is pushed as a `none` filter over active positive items; ids are walked in bounded batches', async () => {
    const { service, prisma } = makeService();
    extendedNoQ(prisma, [
      makeCandidate({ id: 'p-out', inventoryItems: [candItem({ quantity: 0 })] }),
    ]);
    const result = await service.searchProducts({ stock: 'out' });
    const call = prisma.product.findMany.mock.calls[0][0];
    expect(call.take).toBe(1000);
    expect(call.select).toEqual({ id: true });
    expect(call.where.inventoryItems).toEqual({
      none: { isActive: true, quantity: { gt: 0 } },
    });
    expect(call.where).toMatchObject({ deletedAt: null, status: 'active' });
    expect(result.meta.total).toBe(1);
  });

  it('stock=low uses mobile semantics: 0<quantity<=minStock via the targeted low scan', async () => {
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
    const candidates = [low, zero, atLimit, noMin, above];
    extendedNoQ(prisma, candidates);
    // What the DB-side prefilter (qty>0, minStock set) would return; the
    // service then applies quantity<=minStock itself.
    prisma.inventoryItem.findMany.mockResolvedValueOnce(lowItemsFor(candidates));
    const result = await service.searchProducts({ stock: 'low' });
    expect(result.data.map((product) => product.id).sort()).toEqual(['p-eq', 'p-low']);
    expect(result.meta).toMatchObject({ total: 2, totalPages: 1 });
    const lowCall = prisma.inventoryItem.findMany.mock.calls[0][0];
    expect(lowCall.where).toMatchObject({
      isActive: true,
      quantity: { gt: 0 },
      minStock: { not: null },
    });
    // Aggregates come from groupBy, not full candidate rows.
    expect(prisma.inventoryItem.groupBy).toHaveBeenCalled();
  });

  it('scoped low: a low item outside brand/location scope does not pull the product in (no-q path)', async () => {
    const { service, prisma } = makeService();
    prisma.location.findUnique.mockResolvedValue({ id: SHELF_ID, type: 'shelf' });
    const inScope = makeCandidate({
      id: 'p-in',
      inventoryItems: [
        candItem({ quantity: 1, minStock: 5, brandId: 'b1', locationId: SHELF_ID }),
      ],
    });
    const outOfScope = makeCandidate({
      id: 'p-out-item',
      inventoryItems: [
        // Meets brand+location but is NOT low (9 > 1)...
        candItem({ quantity: 9, minStock: 1, brandId: 'b1', locationId: SHELF_ID }),
        // ...while a different brand elsewhere IS low — must not count.
        candItem({
          quantity: 1,
          minStock: 5,
          brandId: 'b2',
          locationId: '99999999-9999-4999-8999-999999999999',
          barcode: 'other-item',
        }),
      ],
    });
    const candidates = [inScope, outOfScope];
    extendedNoQ(prisma, candidates);
    prisma.inventoryItem.findMany.mockResolvedValueOnce(lowItemsFor(candidates));
    const result = await service.searchProducts({
      brandId: 'b1',
      locationId: SHELF_ID,
      stock: 'low',
    });
    expect(result.data.map((product) => product.id)).toEqual(['p-in']);
    expect(result.meta.total).toBe(1);
  });

  it('scoped low also applies on the q path (same-item brand+location+low)', async () => {
    const { service, prisma } = makeService();
    prisma.location.findUnique.mockResolvedValue({ id: SHELF_ID, type: 'shelf' });
    const pIn = makeCandidate({
      id: 'p-in',
      inventoryItems: [
        candItem({
          quantity: 1,
          minStock: 5,
          brandId: 'b1',
          locationId: SHELF_ID,
          barcode: 'in-scope',
        }),
        candItem({
          quantity: 1,
          minStock: 5,
          brandId: 'b2',
          locationId: '99999999-9999-4999-8999-999999999999',
          barcode: 'low-elsewhere',
        }),
      ],
    });
    const pOut = makeCandidate({
      id: 'p-out',
      inventoryItems: [
        candItem({
          quantity: 9,
          minStock: 1,
          brandId: 'b1',
          locationId: SHELF_ID,
          barcode: 'in-scope-healthy',
        }),
        candItem({
          quantity: 1,
          minStock: 5,
          brandId: 'b1',
          locationId: '99999999-9999-4999-8999-999999999999',
          barcode: 'low-other-shelf',
        }),
      ],
    });
    extendedQ(prisma, [pIn, pOut]);
    const result = await service.searchProducts({
      q: 'دستگیره سقف',
      brandId: 'b1',
      locationId: SHELF_ID,
      stock: 'low',
    });
    expect(result.data.map((product) => product.id)).toEqual(['p-in']);
  });

  it('locationId follows InventoryService.locationScope for shelf, basket and warehouse', async () => {
    const shelf = makeService();
    shelf.prisma.location.findUnique.mockResolvedValue({ id: SHELF_ID, type: 'shelf' });
    extendedNoQ(shelf.prisma, []);
    await shelf.service.searchProducts({ locationId: SHELF_ID });
    expect(shelf.prisma.product.findMany.mock.calls[0][0].where.inventoryItems.some.AND).toContainEqual(
      { OR: [{ locationId: SHELF_ID }, { basket: { parentId: SHELF_ID } }] },
    );

    const basket = makeService();
    basket.prisma.location.findUnique.mockResolvedValue({ id: BASKET_ID, type: 'basket' });
    extendedNoQ(basket.prisma, []);
    await basket.service.searchProducts({ locationId: BASKET_ID });
    expect(
      basket.prisma.product.findMany.mock.calls[0][0].where.inventoryItems.some.AND,
    ).toContainEqual({ basketId: BASKET_ID });

    const warehouse = makeService();
    warehouse.prisma.location.findUnique.mockResolvedValue({
      id: WAREHOUSE_ID,
      type: 'warehouse',
    });
    extendedNoQ(warehouse.prisma, []);
    await warehouse.service.searchProducts({ locationId: WAREHOUSE_ID });
    expect(
      warehouse.prisma.product.findMany.mock.calls[0][0].where.inventoryItems.some.AND,
    ).toContainEqual({
      OR: [
        { location: { parentId: WAREHOUSE_ID } },
        { basket: { parent: { parentId: WAREHOUSE_ID } } },
      ],
    });
  });

  it('brandId+locationId+low+price combine; matchedItems narrows by item filters only (price stays product-level)', async () => {
    const { service, prisma } = makeService();
    prisma.location.findUnique.mockResolvedValue({ id: SHELF_ID, type: 'shelf' });
    const rowItem = (id: string, overrides: Record<string, unknown> = {}) => ({
      id,
      barcode: `bc-${id}`,
      quantity: 1,
      minStock: 5,
      salePrice: 100n,
      purchasePrice: 80n,
      priceUpdatedAt: null,
      brandId: 'b1',
      brand: { id: 'b1', name: 'ایساکو' },
      locationId: SHELF_ID,
      basketId: null,
      location: { id: SHELF_ID, code: 'A1', name: 'قفسه یک', type: 'shelf', parentId: WAREHOUSE_ID },
      basket: null,
      ...overrides,
    });
    const candidate = makeCandidate({
      id: 'p1',
      inventoryItems: [
        candItem({
          quantity: 1,
          minStock: 5,
          salePrice: 100n,
          brandId: 'b1',
          locationId: SHELF_ID,
        }),
        candItem({
          quantity: 1,
          minStock: 5,
          salePrice: 999n,
          brandId: 'b1',
          barcode: 'other',
          locationId: SHELF_ID,
        }),
      ],
    });
    extendedNoQ(prisma, [candidate], [
      makeRow({
        inventoryItems: [
          rowItem('i-match'),
          rowItem('i-expensive', { salePrice: 999n }),
          rowItem('i-other-brand', { brandId: 'b2', brand: { id: 'b2', name: 'دیگر' } }),
          rowItem('i-zero', { quantity: 0 }),
          rowItem('i-elsewhere', { locationId: '22222222-2222-4222-8222-222222222222' }),
        ],
      }),
    ]);
    prisma.inventoryItem.findMany.mockResolvedValueOnce(lowItemsFor([candidate]));
    const result = await service.searchProducts({
      brandId: 'b1',
      locationId: SHELF_ID,
      stock: 'low',
      minPrice: '50',
      maxPrice: '150',
    });
    const some = prisma.product.findMany.mock.calls[0][0].where.inventoryItems.some;
    expect(some.isActive).toBe(true);
    expect(some.AND).toContainEqual({ brandId: 'b1' });
    expect(some.AND).toContainEqual({
      OR: [{ locationId: SHELF_ID }, { basket: { parentId: SHELF_ID } }],
    });
    expect(result.data.map((product) => product.id)).toEqual(['p1']);
    expect(result.data[0].items).toHaveLength(5);
    // i-expensive stays matched (price bounds are product-level); the
    // other-brand, zero-quantity and out-of-shelf items drop out.
    expect(result.data[0].matchedItems.map((entry) => entry.id)).toEqual([
      'i-match',
      'i-expensive',
    ]);
  });

  it('nameQuery tokenizes onto Product.name only and ANDs with q', async () => {
    const { service, prisma } = makeService();
    extendedQ(prisma, [makeCandidate()]);
    await service.searchProducts({ q: 'سمند بژ', nameQuery: 'دستگیره سقف' });
    const where = prisma.product.findMany.mock.calls[0][0].where;
    // 2 q tokens + 2 name tokens, all ANDed.
    expect(where.AND).toHaveLength(4);
    const nameConds = where.AND.slice(2) as Array<{ OR: Array<Record<string, unknown>> }>;
    for (const cond of nameConds) {
      for (const alternative of cond.OR) expect(Object.keys(alternative)).toEqual(['name']);
    }
  });

  it('price bounds are inclusive on effectivePrice (groupBy _min) and exclude priceless products', async () => {
    const { service, prisma } = makeService();
    const priced = (id: string, salePrice: bigint) =>
      makeCandidate({ id, inventoryItems: [candItem({ salePrice })] });
    extendedNoQ(prisma, [
      priced('p-100', 100n),
      priced('p-200', 200n),
      priced('p-300', 300n),
      makeCandidate({ id: 'p-null', inventoryItems: [] }),
    ]);
    const result = await service.searchProducts({ minPrice: '200', maxPrice: '300' });
    expect(result.data.map((product) => product.id).sort()).toEqual(['p-200', 'p-300']);
    expect(result.meta.total).toBe(2);
  });

  it('effectivePrice is the cheapest ACTIVE item price', async () => {
    const { service, prisma } = makeService();
    extendedNoQ(prisma, [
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
        inventoryItems: salePrice == null ? [] : [candItem({ quantity, salePrice })],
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
    extendedNoQ(byStock.prisma, candidates, [makeRow({ id: 'p-a' }), makeRow({ id: 'p-c' })]);
    const stockPage2 = await byStock.service.searchProducts({
      sort: 'stock-asc',
      page: 2,
      pageSize: 2,
    });
    expect(stockPage2.data.map((product) => product.id)).toEqual(['p-c', 'p-a']);
    expect(stockPage2.meta).toMatchObject({ total: 4, totalPages: 2 });

    const byPriceDesc = makeService();
    extendedNoQ(byPriceDesc.prisma, candidates, [
      makeRow({ id: 'p-d' }),
      makeRow({ id: 'p-b' }),
      makeRow({ id: 'p-c' }),
      makeRow({ id: 'p-a' }),
    ]);
    const priceDesc = await byPriceDesc.service.searchProducts({
      sort: 'price-desc',
      pageSize: 50,
    });
    expect(priceDesc.data.map((product) => product.id)).toEqual(['p-a', 'p-c', 'p-b', 'p-d']);

    const byPriceAsc = makeService();
    extendedNoQ(byPriceAsc.prisma, candidates, [
      makeRow({ id: 'p-d' }),
      makeRow({ id: 'p-a' }),
      makeRow({ id: 'p-c' }),
      makeRow({ id: 'p-b' }),
    ]);
    const priceAsc = await byPriceAsc.service.searchProducts({
      sort: 'price-asc',
      pageSize: 50,
    });
    // Ascending must mirror descending with the priceless product still last.
    expect(priceAsc.data.map((product) => product.id)).toEqual(['p-b', 'p-c', 'p-a', 'p-d']);
  });

  it('name sort is Persian-alphabetical', async () => {
    const { service, prisma } = makeService();
    const named = (id: string, name: string) => makeCandidate({ id, name });
    extendedNoQ(
      prisma,
      [named('p3', 'لنت جلو'), named('p2', 'دستگیره'), named('p1', 'آینه بغل')],
      [makeRow({ id: 'p3' }), makeRow({ id: 'p1' }), makeRow({ id: 'p2' })],
    );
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
    extendedQ(prisma, [newerLowStock, olderHighStock], [
      makeRow({ id: 'p-new' }),
      makeRow({ id: 'p-old' }),
    ]);
    const result = await service.searchProducts({ q: 'دستگیره سقف سمند', sort: 'stock-desc' });
    expect(result.data.map((product) => product.id)).toEqual(['p-old', 'p-new']);
    expect(result.data[0].score).toBeGreaterThan(0);
  });

  it('tie-break after an explicit primary sort: Persian name before relevance score, then id', async () => {
    const { service, prisma } = makeService();
    // Same stock (primary tie). B is far more relevant (all tokens in the
    // name, score 210) but A sorts first by Persian name (آینه < دستگیره,
    // score 74 via description) — name must win over score.
    const a = makeCandidate({
      id: 'p-a',
      name: 'آینه سمند',
      description: 'دستگیره سقف',
      inventoryItems: [candItem({ quantity: 5, barcode: 'a1' })],
    });
    const b = makeCandidate({
      id: 'p-b',
      name: 'دستگیره سقف سمند',
      inventoryItems: [candItem({ quantity: 5, barcode: 'b1' })],
    });
    extendedQ(prisma, [b, a], [makeRow({ id: 'p-b' }), makeRow({ id: 'p-a' })]);
    const result = await service.searchProducts({ q: 'دستگیره سقف سمند', sort: 'stock-desc' });
    expect(result.data.map((product) => product.id)).toEqual(['p-a', 'p-b']);
    expect(result.data[0].score ?? 0).toBeLessThan(result.data[1].score ?? 0);
  });

  it('stock=out stays product-wide (none over ALL active items) while matchedItems scopes by brand/location', async () => {
    const { service, prisma } = makeService();
    prisma.location.findUnique.mockResolvedValue({ id: SHELF_ID, type: 'shelf' });
    const scopedZero = {
      id: 'i-scoped-zero',
      barcode: 'bc-zero',
      quantity: 0,
      minStock: 3,
      salePrice: 100n,
      purchasePrice: 80n,
      priceUpdatedAt: null,
      brandId: 'b1',
      brand: { id: 'b1', name: 'ایساکو' },
      locationId: SHELF_ID,
      basketId: null,
      location: { id: SHELF_ID, code: 'A1', name: 'قفسه یک', type: 'shelf', parentId: WAREHOUSE_ID },
      basket: null,
    };
    const positiveElsewhere = {
      ...scopedZero,
      id: 'i-positive',
      barcode: 'bc-pos',
      quantity: 3,
      brandId: 'b2',
      brand: { id: 'b2', name: 'امکو' },
      locationId: '99999999-9999-4999-8999-999999999999',
      location: null,
    };
    extendedNoQ(
      prisma,
      [makeCandidate({ id: 'p1', inventoryItems: [candItem({ quantity: 0 })] })],
      [makeRow({ inventoryItems: [scopedZero, positiveElsewhere] })],
    );
    const result = await service.searchProducts({
      brandId: 'b1',
      locationId: SHELF_ID,
      stock: 'out',
    });
    const inventoryItemsWhere = prisma.product.findMany.mock.calls[0][0].where.inventoryItems;
    // `out` exclusion is product-wide and lives in the DB `none` clause:
    // in a real database the positive elsewhere item excludes the product;
    // the mock only pins the where shape + matchedItems predicate here.
    expect(inventoryItemsWhere.none).toEqual({ isActive: true, quantity: { gt: 0 } });
    expect(inventoryItemsWhere.some.AND).toContainEqual({ brandId: 'b1' });
    expect(result.data[0].items).toHaveLength(2);
    expect(result.data[0].matchedItems.map((entry) => entry.id)).toEqual(['i-scoped-zero']);
  });

  it('typo fallback still fires in the extended path (broader OR, filters kept)', async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany
      .mockResolvedValueOnce([]) // strict ids
      .mockResolvedValueOnce([{ id: 'p1' }]) // broader ids
      .mockResolvedValueOnce([makeCandidate()]) // scorer batch
      .mockResolvedValueOnce([makeRow()]); // page rows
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

  it('returns locationId/basketId and shelf/basket refs on items (matchedItems mirrors items when only sorting)', async () => {
    const { service, prisma } = makeService();
    const shelf = { id: 'loc-1', code: 'A1', name: 'قفسه یک', type: 'shelf', parentId: 'wh-1' };
    const basket = {
      id: 'bask-1',
      code: 'B2',
      name: 'سبد دو',
      type: 'basket',
      parentId: 'loc-1',
      // The shelf ref rides along so basket-only items (locationId null)
      // can still be labelled with their shelf on the client.
      parent: shelf,
    };
    extendedNoQ(prisma, [makeCandidate()], [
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
    expect(result.data[0].matchedItems[0]).toMatchObject({ locationId: 'loc-1' });
    // basket.parent carries the shelf ref (id/code/name/type/parentId) so
    // the client can resolve the shelf label for basket-only items.
    expect(result.data[0].items[0].basket?.parent?.name).toBe('قفسه یک');
    expect(result.data[0].items[0].basket?.parent?.parentId).toBe('wh-1');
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
