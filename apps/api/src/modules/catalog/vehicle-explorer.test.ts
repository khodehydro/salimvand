import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from './catalog.service';

const FORBIDDEN_KEYS = [
  'purchasePrice',
  'salePrice',
  'minStock',
  'quantity',
  'location',
  'shelf',
  'barcode',
  'issuedBy',
  'inventoryItems',
] as const;

function assertPublicNoInternals(payload: unknown) {
  const serialized = JSON.stringify(payload, (_key, value) =>
    typeof value === 'bigint' ? String(value) : value,
  );
  for (const key of FORBIDDEN_KEYS) {
    expect(serialized, `leaked forbidden key "${key}"`).not.toContain(`"${key}"`);
  }
}

const makesFixture = [
  {
    id: 'make-ikco',
    name: 'ایران خودرو',
    models: [
      {
        id: 'model-206',
        name: 'پژو ۲۰۶',
        productionFrom: null,
        productionTo: null,
        trims: [
          { id: 'trim-t2', name: 'تیپ ۲' },
          { id: 'trim-t5', name: 'تیپ ۵' },
        ],
      },
      {
        id: 'model-405',
        name: 'پژو ۴۰۵',
        productionFrom: null,
        productionTo: null,
        trims: [],
      },
    ],
  },
  {
    id: 'make-saipa',
    name: 'سایپا',
    models: [
      {
        id: 'model-pride-111',
        name: 'پراید ۱۱۱',
        productionFrom: null,
        productionTo: null,
        trims: [],
      },
      {
        id: 'model-pride-131',
        name: 'پراید ۱۳۱',
        productionFrom: null,
        productionTo: null,
        trims: [],
      },
    ],
  },
];

const categoriesFixture = [
  { id: 'cat-brake', name: 'ترمز', slug: 'brake', parentId: null },
  { id: 'cat-filter', name: 'فیلتر و سرویس', slug: 'filter', parentId: null },
  { id: 'cat-interior', name: 'لوازم داخل کابین', slug: 'interior', parentId: null },
  { id: 'cat-misc', name: 'متفرقه', slug: 'misc', parentId: null },
];

const brandsFixture = [
  { id: 'b-issaco', name: 'ایساکو' },
  { id: 'b-mehr', name: 'مهر' },
];

const productsFixture = [
  {
    id: 'p-206-brake',
    code: 'BRK-206',
    slug: 'لنت-ترمز-جلو-206',
    name: 'لنت ترمز جلو پژو ۲۰۶ تیپ ۵',
    description: 'لنت ترمز باکیفیت',
    specs: { application: 'تیپ ۵' },
    partNumber: '206-BRK-1',
    aparatVideoId: null,
    seoTitle: null,
    seoDescription: null,
    status: 'active',
    availabilityOverride: null,
    priceDisplay: 'inherit',
    category: { id: 'cat-brake', name: 'ترمز', slug: 'brake' },
    images: [{ path: '/uploads/products/brake/large.webp', alt: 'لنت ۲۰۶', isPrimary: true }],
    inventoryItems: [
      {
        quantity: 8,
        minStock: 2,
        salePrice: 1_450_000n,
        priceUpdatedAt: new Date('2026-10-01T00:00:00Z'),
        brandId: 'b-issaco',
        brand: { id: 'b-issaco', name: 'ایساکو' },
      },
    ],
    compatibilities: [
      {
        modelId: 'model-206',
        trimId: 'trim-t5',
        model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } },
        trim: { name: 'تیپ ۵' },
      },
    ],
  },
  {
    id: 'p-206-handle',
    code: 'INT-206',
    slug: 'دستگیره-سقف-206',
    name: 'دستگیره سقف پژو ۲۰۶',
    description: 'مناسب تمام تیپ‌های ۲۰۶',
    specs: null,
    partNumber: '206-INT-2',
    aparatVideoId: null,
    seoTitle: null,
    seoDescription: null,
    status: 'active',
    availabilityOverride: null,
    priceDisplay: 'inherit',
    category: { id: 'cat-interior', name: 'لوازم داخل کابین', slug: 'interior' },
    images: [],
    inventoryItems: [
      {
        quantity: 4,
        minStock: 1,
        salePrice: 850_000n,
        priceUpdatedAt: null,
        brandId: 'b-mehr',
        brand: { id: 'b-mehr', name: 'مهر' },
      },
    ],
    compatibilities: [
      {
        modelId: 'model-206',
        trimId: null,
        model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } },
        trim: null,
      },
    ],
  },
  {
    id: 'p-206-t2-only',
    code: 'INT-206-T2',
    slug: 'قطعه-اختصاصی-تیپ-2',
    name: 'قطعه اختصاصی پژو ۲۰۶ تیپ ۲',
    description: null,
    specs: null,
    partNumber: '206-T2-1',
    aparatVideoId: null,
    seoTitle: null,
    seoDescription: null,
    status: 'active',
    availabilityOverride: null,
    priceDisplay: 'inherit',
    category: { id: 'cat-misc', name: 'متفرقه', slug: 'misc' },
    images: [],
    inventoryItems: [
      {
        quantity: 1,
        minStock: null,
        salePrice: 400_000n,
        priceUpdatedAt: null,
        brandId: 'b-mehr',
        brand: { id: 'b-mehr', name: 'مهر' },
      },
    ],
    compatibilities: [
      {
        modelId: 'model-206',
        trimId: 'trim-t2',
        model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } },
        trim: { name: 'تیپ ۲' },
      },
    ],
  },
  {
    id: 'p-pride-filter',
    code: 'FLT-111',
    slug: 'فیلتر-روغن-پراید-111',
    name: 'فیلتر روغن پراید ۱۱۱',
    description: 'فیلتر پرمصرف پراید',
    specs: null,
    partNumber: 'PRD-FLT-1',
    aparatVideoId: null,
    seoTitle: null,
    seoDescription: null,
    status: 'active',
    availabilityOverride: null,
    priceDisplay: 'inherit',
    category: { id: 'cat-filter', name: 'فیلتر و سرویس', slug: 'filter' },
    images: [],
    inventoryItems: [
      {
        quantity: 12,
        minStock: 2,
        salePrice: 320_000n,
        priceUpdatedAt: null,
        brandId: 'b-issaco',
        brand: { id: 'b-issaco', name: 'ایساکو' },
      },
    ],
    compatibilities: [
      {
        modelId: 'model-pride-111',
        trimId: null,
        model: { name: 'پراید ۱۱۱', make: { name: 'سایپا' } },
        trim: null,
      },
    ],
  },
  {
    id: 'p-pride-131-pad',
    code: 'BRK-131',
    slug: 'لنت-ترمز-پراید-131',
    name: 'لنت ترمز جلو پراید ۱۳۱',
    description: null,
    specs: null,
    partNumber: 'PRD-BRK-2',
    aparatVideoId: null,
    seoTitle: null,
    seoDescription: null,
    status: 'active',
    availabilityOverride: null,
    priceDisplay: 'inherit',
    category: { id: 'cat-brake', name: 'ترمز', slug: 'brake' },
    images: [],
    inventoryItems: [
      {
        quantity: 0,
        minStock: null,
        salePrice: 720_000n,
        priceUpdatedAt: null,
        brandId: 'b-mehr',
        brand: { id: 'b-mehr', name: 'مهر' },
      },
    ],
    compatibilities: [
      {
        modelId: 'model-pride-131',
        trimId: null,
        model: { name: 'پراید ۱۳۱', make: { name: 'سایپا' } },
        trim: null,
      },
    ],
  },
];

const compatsFixture = [
  { productId: 'p-206-brake', modelId: 'model-206', trimId: 'trim-t5' },
  { productId: 'p-206-handle', modelId: 'model-206', trimId: null },
  { productId: 'p-206-t2-only', modelId: 'model-206', trimId: 'trim-t2' },
  { productId: 'p-pride-filter', modelId: 'model-pride-111', trimId: null },
  { productId: 'p-pride-131-pad', modelId: 'model-pride-131', trimId: null },
];

function makeCatalog(overrides?: {
  makes?: typeof makesFixture;
  products?: typeof productsFixture;
  compats?: typeof compatsFixture;
  invoiceItems?: Array<{ quantity: number; inventoryItem: { productId: string } }>;
  pageVisits?: Array<{ productId: string | null }>;
}) {
  const products = overrides?.products ?? productsFixture;
  const prisma = {
    vehicleMake: { findMany: vi.fn().mockResolvedValue(overrides?.makes ?? makesFixture) },
    category: { findMany: vi.fn().mockResolvedValue(categoriesFixture) },
    brand: { findMany: vi.fn().mockResolvedValue(brandsFixture) },
    setting: { findMany: vi.fn().mockResolvedValue([]) },
    productVehicleCompat: { findMany: vi.fn().mockResolvedValue(overrides?.compats ?? compatsFixture) },
    product: {
      findMany: vi.fn().mockImplementation((args?: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in;
        if (!ids) return Promise.resolve(products);
        return Promise.resolve(products.filter((p) => ids.includes(p.id)));
      }),
      count: vi.fn().mockResolvedValue(products.length),
    },
    invoiceItem: {
      findMany: vi.fn().mockResolvedValue(
        overrides?.invoiceItems ?? [
          { quantity: 6, inventoryItem: { productId: 'p-206-brake' } },
          { quantity: 3, inventoryItem: { productId: 'p-206-handle' } },
        ],
      ),
    },
    pageVisit: {
      findMany: vi.fn().mockResolvedValue(
        overrides?.pageVisits ?? [
          { productId: 'p-206-brake' },
          { productId: 'p-206-brake' },
          { productId: 'p-206-brake' },
          { productId: 'p-206-handle' },
        ],
      ),
    },
  };
  const service = new CatalogService(prisma as never);
  return { service, prisma };
}

describe('CatalogService.vehicleExplorer', () => {
  it('resolves «پژو ۲۰۶ تیپ ۵» and returns exact trim + universal parts, excluding other trims', async () => {
    const { service } = makeCatalog();
    const res = await service.vehicleExplorer({
      trim: 'ایران-خودرو-پژو-۲۰۶-تیپ-۵',
    });

    expect(res.data.selection.make?.name).toBe('ایران خودرو');
    expect(res.data.selection.model?.name).toBe('پژو ۲۰۶');
    expect(res.data.selection.trim?.name).toBe('تیپ ۵');
    expect(res.data.selection.heading).toBe('همهٔ قطعات پژو ۲۰۶ تیپ ۵');
    expect(res.data.selection.href).toBe(
      `/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۵')}`,
    );

    // Exact trim part first, universal model part second, tip 2 part excluded
    expect(res.data.products.map((p) => p.id)).toEqual(['p-206-brake', 'p-206-handle']);
    expect(res.data.products[0].trimMatch).toBe('exact_trim');
    expect(res.data.products[1].trimMatch).toBe('all_trims');

    // Sibling trims are available for switching
    expect(res.data.siblingTrims.map((t) => t.name)).toContain('تیپ ۲');
    expect(res.data.siblingTrims.map((t) => t.name)).toContain('تیپ ۵');

    assertPublicNoInternals(res);
  });

  it('aggregates all «پراید» family models when searching «پراید» or opening /vehicle/پراید', async () => {
    const { service } = makeCatalog();
    const res = await service.vehicleExplorer({ model: 'پراید' });

    expect(res.data.selection.hasVehicleScope).toBe(true);
    expect(res.data.selection.make?.name).toBe('سایپا');
    expect(res.data.selection.isFamilyMatch).toBe(true);
    expect(res.data.selection.familyModels.map((m) => m.name)).toEqual(['پراید ۱۱۱', 'پراید ۱۳۱']);
    expect(res.data.products.map((p) => p.id)).toEqual(['p-pride-filter', 'p-pride-131-pad']);
    expect(res.data.selection.heading).toBe('همهٔ قطعات پراید');
    assertPublicNoInternals(res);
  });

  it('handles free-text query «پژو 206 تیپ 5» with ASCII digits and optional part keyword', async () => {
    const { service } = makeCatalog();

    const fullCar = await service.vehicleExplorer({ q: 'پژو 206 تیپ 5' });
    expect(fullCar.data.selection.model?.name).toBe('پژو ۲۰۶');
    expect(fullCar.data.selection.trim?.name).toBe('تیپ ۵');
    expect(fullCar.meta.total).toBe(2);

    const withPartKeyword = await service.vehicleExplorer({ q: 'پژو ۲۰۶ تیپ ۵ لنت' });
    expect(withPartKeyword.data.selection.trim?.name).toBe('تیپ ۵');
    expect(withPartKeyword.data.products.map((p) => p.id)).toEqual(['p-206-brake']);
  });

  it('ranks «قطعات پرمصرف و پرفروش این خودرو» using real sales, views, stock, and essential spare-parts score', async () => {
    const { service } = makeCatalog();
    const res = await service.vehicleExplorer({ model: 'ایران-خودرو-پژو-۲۰۶' });

    const popular = res.data.popularAndBestSellers;
    expect(popular.length).toBeGreaterThanOrEqual(2);
    // Brake pad has highest sales (6) + views (3) + in-stock + essential brake score
    expect(popular[0].id).toBe('p-206-brake');
    expect(popular[0].isBestSeller).toBe(true);
    expect(popular[0].salesCount).toBe(6);
    expect(popular[0].reasonLabel).toBe('پرفروش فروشگاه');
    expect(popular[1].id).toBe('p-206-handle');
    expect(popular[1].isHighConsumption).toBe(true);
    assertPublicNoInternals(res);
  });

  it('supports virtual Iranian fallback trims when DB has model without explicit trim rows', async () => {
    const { service } = makeCatalog({
      makes: [
        {
          id: 'make-ikco',
          name: 'ایران خودرو',
          models: [
            {
              id: 'model-206',
              name: 'پژو ۲۰۶',
              productionFrom: null,
              productionTo: null,
              trims: [], // No explicit DB trim rows yet
            },
          ],
        },
      ],
    });
    const res = await service.vehicleExplorer({ trim: 'پژو-۲۰۶-تیپ-۵' });
    expect(res.data.selection.model?.name).toBe('پژو ۲۰۶');
    expect(res.data.selection.trim?.name).toBe('تیپ ۵');
    expect(res.data.selection.trim?.isVirtual).toBe(true);
    expect(res.data.selection.productionFrom).toBe(1379);
    expect(res.data.selection.productionTo).toBe(1404);
    expect(res.data.selection.yearInProductionRange).toBeNull();
  });

  it('validates Jalali production year and provides suggestionsWhenEmpty on zero matches', async () => {
    const { service } = makeCatalog();
    const res = await service.vehicleExplorer({
      model: 'پژو-۲۰۶',
      year: '1360',
      categorySlug: 'nonexistent-cat',
    });

    expect(res.meta.total).toBe(0);
    expect(res.data.selection.year).toBe(1360);
    expect(res.data.selection.yearInProductionRange).toBe(false);
    expect(res.data.suggestionsWhenEmpty.sameMakeModels.map((m) => m.name)).toContain('پژو ۴۰۵');
    expect(res.data.suggestionsWhenEmpty.popularVehicles.length).toBeGreaterThan(0);
  });

  it('returns vehicleTrims and vehicleMakes in sitemap alongside existing vehicle models', async () => {
    const { service, prisma } = makeCatalog();
    prisma.category.findMany.mockResolvedValue([]);
    const sitemap = await service.sitemap();
    expect(sitemap.data.vehicles.map((v) => v.slug)).toContain('ایران-خودرو-پژو-۲۰۶');
    expect(sitemap.data.vehicleTrims.map((t) => t.slug)).toContain('ایران-خودرو-پژو-۲۰۶-تیپ-۵');
    expect(sitemap.data.vehicleMakes.map((m) => m.slug)).toContain('ایران-خودرو');
    assertPublicNoInternals(sitemap.data);
  });
});
