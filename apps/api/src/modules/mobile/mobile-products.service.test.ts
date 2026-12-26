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
  };
  return { service: new MobileProductsService(prisma as never), prisma };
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
