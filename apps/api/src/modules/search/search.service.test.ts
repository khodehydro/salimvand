import { describe, expect, it, vi } from 'vitest';
import { SearchService } from './search.service';

describe('SearchService', () => {
  it('returns empty grouped results for blank queries', async () => {
    const service = new SearchService({} as never);
    await expect(service.all('   ')).resolves.toEqual({
      ok: true,
      data: { products: [], customers: [], invoices: [], brands: [], locations: [] },
    });
  });

  it('matches products by tokens in any word order and keeps full matches', async () => {
    const handle = {
      id: 'p1',
      name: 'دستگیره سقف سمند راست بژ روشن',
      code: 'SAM-0042',
      slug: 'samand-handle',
      partNumber: null,
      description: null,
      seoKeywords: [],
      createdAt: new Date('2024-01-01T00:00:00Z'),
      category: { name: 'داخلی' },
      compatibilities: [],
      inventoryItems: [{ quantity: 2, barcode: null, brand: { name: 'ایساکو' } }],
    };
    const wrongSide = {
      ...handle,
      id: 'p2',
      name: 'دستگیره سقف سمند چپ بژ مشکی',
      code: 'SAM-0043',
      createdAt: new Date('2025-01-01T00:00:00Z'),
    };
    const empty = vi.fn().mockResolvedValue([]);
    const prisma = {
      product: { findMany: vi.fn().mockResolvedValue([wrongSide, handle]) },
      customer: { findMany: empty },
      invoice: { findMany: empty },
      brand: { findMany: empty },
      location: { findMany: empty },
    };
    const result = await new SearchService(prisma as never).all(
      'روشن بژ راست سقف سمند دستگیره',
    );
    expect(result.data.products.map((product) => product.id)).toEqual(['p1']);
    const where = prisma.product.findMany.mock.calls[0][0].where;
    expect(where.deletedAt).toBeNull();
    expect(where.AND).toHaveLength(6);
  });

  it('rejects unreasonably long queries before database access', async () => {
    const prisma = { product: { findMany: vi.fn() } };
    await expect(new SearchService(prisma as never).all('x'.repeat(101))).rejects.toThrow(
      'عبارت جست‌وجو بیش از حد مجاز است',
    );
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });
});
