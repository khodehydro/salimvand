import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from './catalog.service';
import { InvoiceService } from '../invoice/invoice.service';

/**
 * Contract guard required by the architecture doc (§4.2) and the delivery spec:
 * the public API surface must never expose prices, shelf/location, purchase
 * cost, stock counters or the issuing user.
 */
/** Catalog surface: even the stock counter is internal — only `availability` is public. */
const CATALOG_FORBIDDEN = [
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

/** Invoice surface: quantities and unit prices belong to the customer. */
const INVOICE_FORBIDDEN = [
  'purchasePrice',
  'salePrice',
  'minStock',
  'location',
  'shelf',
  'barcode',
  'issuedBy',
  'inventoryItemId',
  'publicTokenHash',
  'publicShortCodeHash',
] as const;

function assertPublic(payload: unknown, forbidden: readonly string[] = CATALOG_FORBIDDEN) {
  const serialized = JSON.stringify(payload, (_key, value) =>
    typeof value === 'bigint' ? String(value) : value,
  );
  for (const key of forbidden) {
    expect(serialized, `public payload leaked "${key}"`).not.toContain(`"${key}"`);
  }
  return serialized;
}

const productRow = {
  id: 'p1',
  priceDisplay: 'inherit',
  code: 'BRK-00452',
  slug: 'لنت-۲۰۶',
  name: 'لنت ترمز جلو پژو ۲۰۶',
  description: null,
  seoTitle: null,
  seoDescription: null,
  status: 'active',
  availabilityOverride: null,
  category: { name: 'ترمز', slug: 'brake' },
  images: [{ path: '/uploads/products/image-1/large.webp', alt: null, isPrimary: true }],
  // Prisma only selects public columns, but the serializer must stay safe even
  // if a future `select` widens: these fields must never reach the response.
  inventoryItems: [
    {
      quantity: 5,
      minStock: 2,
      brand: { name: 'ایساکو' },
      purchasePrice: 900000n,
      salePrice: 1500000n,
      barcode: '626000123457',
      location: { code: 'A-03' },
    },
    { quantity: 0, minStock: 1, brand: { name: 'مهر' } },
  ],
  compatibilities: [{ model: { name: '۲۰۶', make: { name: 'پژو' } }, trim: { name: 'تیپ ۵' } }],
};

function makeCatalog() {
  const prisma = {
    product: { findMany: vi.fn(), count: vi.fn() },
    category: { findMany: vi.fn() },
    vehicleMake: { findMany: vi.fn() },
    brand: { findMany: vi.fn() },
    setting: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return { service: new CatalogService(prisma as never), prisma };
}

describe('public API contract — no internal data', () => {
  it('serialises the catalog without prices, counters, barcode or shelf', async () => {
    const { service, prisma } = makeCatalog();
    prisma.product.findMany.mockResolvedValue([productRow]);
    prisma.product.count.mockResolvedValue(1);

    const result = await service.listPublicProducts({ page: 1, pageSize: 12 });
    const serialized = assertPublic(result.data);

    expect(serialized).toContain('لنت ترمز جلو پژو ۲۰۶');
    expect(result.data[0]).toMatchObject({
      images: [
        {
          path: '/uploads/products/image-1/large.webp',
          thumbnailPath: '/uploads/products/image-1/small.webp',
        },
      ],
      availability: 'in_stock',
      brands: [
        { name: 'ایساکو', inStock: true },
        { name: 'مهر', inStock: false },
      ],
    });
  });

  it('keeps the single-product route on the same public contract', async () => {
    const { service, prisma } = makeCatalog();
    prisma.product.findMany.mockResolvedValue([productRow]);
    prisma.product.count.mockResolvedValue(1);

    const result = await service.getPublicProduct('لنت-۲۰۶');
    assertPublic(result.data);
  });

  it('publishes the display price but never internal pricing when prices are on', async () => {
    const { service, prisma } = makeCatalog();
    prisma.setting.findMany.mockResolvedValue([
      { key: 'store.pricing', value: { showPrices: true } },
    ]);
    prisma.product.findMany.mockResolvedValue([productRow]);
    prisma.product.count.mockResolvedValue(1);

    const result = await service.listPublicProducts({ page: 1, pageSize: 12 });
    const serialized = assertPublic(result.data);
    // The storefront sees only the resolved display price...
    expect(result.data[0].price).toBe('1500000');
    expect(serialized).toContain('"price":"1500000"');
    // ...not per-brand sale prices, purchase cost or counters.
    expect(serialized).not.toContain('900000');
  });

  it('exposes store meta and filters without inventory internals', async () => {
    const { service, prisma } = makeCatalog();
    prisma.setting.findMany.mockResolvedValue([
      { key: 'store.profile', value: { name: 'سلیم‌وند', phones: '09123456789' } },
      { key: 'integrations.telegram', value: { link: 'https://t.me/salimvand' } },
      { key: 'integrations.bale', value: { link: 'https://ble.ir/salimvand' } },
    ]);
    prisma.category.findMany.mockResolvedValue([
      { id: 'c1', name: 'ترمز', slug: 'brake', parentId: null },
    ]);
    prisma.vehicleMake.findMany.mockResolvedValue([
      {
        id: 'v1',
        name: 'پژو',
        models: [{ id: 'm1', name: '۲۰۶', trims: [{ id: 't1', name: 'تیپ ۵' }] }],
      },
    ]);
    prisma.brand.findMany.mockResolvedValue([{ id: 'b1', name: 'ایساکو' }]);

    assertPublic(await service.meta());
    assertPublic(await service.listFilters());
  });

  it('serialises the public invoice without internal identifiers', async () => {
    const invoice = {
      id: 'inv-1',
      number: 'INV-0005',
      status: 'issued',
      publicTokenExpiresAt: new Date(Date.now() + 86_400_000),
      publicTokenHash: 'hash',
      customerName: 'علی محمدی',
      customerMobile: '09123456789',
      subtotal: 230_200_000n,
      discount: 1_500_000n,
      total: 228_700_000n,
      paymentStatus: 'partial',
      paymentMethod: 'card',
      paidAmount: 150_000_000n,
      paidAt: null,
      issuedAt: new Date(),
      voidedAt: null,
      items: [
        {
          productName: 'لنت ترمز',
          quantity: 2,
          unitPrice: 18_500_000n,
          lineTotal: 37_000_000n,
          inventoryItemId: 'i1',
          inventoryItem: { brand: { name: 'ایساکو' } },
        },
      ],
    };
    const prisma = { invoice: { findFirst: async () => invoice } };
    const result = await new InvoiceService(prisma as never).getPublic('short-code');

    const serialized = assertPublic(result.data, INVOICE_FORBIDDEN);
    expect(serialized).toContain('ایساکو');
    expect(serialized).toContain('لنت ترمز');
    expect(result.data).not.toHaveProperty('id');
    expect(result.data.items[0]).not.toHaveProperty('inventoryItemId');
  });
});

it('publishes only validated, non-secret mini-app settings and defaults safely to disabled', async () => {
  const { service } = makeCatalog();
  const fallback = await service.meta();
  expect(fallback.data.miniapp.channelButtonsEnabled).toBe(false);
  const configured = makeCatalog();
  configured.prisma.setting.findMany.mockResolvedValue([
    {
      key: 'store.miniapp',
      value: {
        channelButtonsEnabled: true,
        buttonText: 'فروشگاه',
        telegramBotUsername: '@shop_bot',
        baleBotUsername: '',
        botToken: 'must-not-be-public',
      },
    },
  ]);
  const result = await configured.service.meta();
  expect(result.data.miniapp).toEqual({
    channelButtonsEnabled: true,
    buttonText: 'فروشگاه',
    telegramBotUsername: 'shop_bot',
    baleBotUsername: '',
  });
  expect(JSON.stringify(result)).not.toContain('must-not-be-public');
});

it('exposes validated store.analytics in /public/meta and defaults to null when unset', async () => {
  const unset = makeCatalog();
  expect((await unset.service.meta()).data.analytics).toBeNull();

  const configured = makeCatalog();
  configured.prisma.setting.findMany.mockResolvedValue([
    {
      key: 'store.analytics',
      value: { enabled: true, googleTagId: 'GTM-P4CGDZGR', secretIgnored: 'nope' },
    },
  ]);
  const result = await configured.service.meta();
  expect(result.data.analytics).toEqual({ enabled: true, googleTagId: 'GTM-P4CGDZGR' });
  expect(JSON.stringify(result)).not.toContain('secretIgnored');
  assertPublic(result.data);

  const malformed = makeCatalog();
  malformed.prisma.setting.findMany.mockResolvedValue([
    { key: 'store.analytics', value: { enabled: true, googleTagId: '<script>x</script>' } },
  ]);
  expect((await malformed.service.meta()).data.analytics).toBeNull();
});

it('exposes safe default and validated merchantPolicies in /public/meta and exposes valid GS1 gtin without leaking barcode', async () => {
  const { service, prisma } = makeCatalog();
  const defaultMeta = await service.meta();
  expect(defaultMeta.data.merchantPolicies).toEqual({
    shipping: {
      enabled: false,
      country: 'IR',
      rateRial: 0,
      handlingMinDays: 0,
      handlingMaxDays: 1,
      transitMinDays: 1,
      transitMaxDays: 4,
    },
    returns: {
      enabled: false,
      country: 'IR',
      policyType: 'finite_window',
      returnDays: 7,
      returnMethod: 'both',
      returnFees: 'customer_responsibility',
      policyUrl: '',
    },
  });

  prisma.setting.findMany.mockResolvedValue([
    {
      key: 'store.merchant_policies',
      value: {
        shipping: { enabled: true, country: 'IR', rateRial: 500000, handlingMinDays: 0, handlingMaxDays: 1, transitMinDays: 1, transitMaxDays: 3 },
        returns: { enabled: true, country: 'IR', policyType: 'finite_window', returnDays: 7, returnMethod: 'both', returnFees: 'customer_responsibility', policyUrl: 'https://salimvand.ir/policies' },
      },
    },
  ]);
  const configuredMeta = await service.meta();
  expect(configuredMeta.data.merchantPolicies.shipping.enabled).toBe(true);
  expect(configuredMeta.data.merchantPolicies.returns.enabled).toBe(true);
  assertPublic(configuredMeta.data);

  // Valid GS1 EAN-13 barcode becomes public `gtin`, while internal invalid barcode stays hidden.
  prisma.product.findMany.mockResolvedValue([
    {
      ...productRow,
      inventoryItems: [{ quantity: 3, minStock: 1, brand: { name: 'ایساکو' }, salePrice: 100000n, barcode: '4006381333931' }],
    },
  ]);
  prisma.product.count.mockResolvedValue(1);
  const prodRes = await service.getPublicProduct('لنت-۲۰۶');
  expect(prodRes.data.gtin).toBe('4006381333931');
  assertPublic(prodRes.data);
  expect(prodRes.data).not.toHaveProperty('barcode');
});

it('publishes public sitemap entries with primary images and consistent vehicle slugs', async () => {
  const { service, prisma } = makeCatalog();
  prisma.product.findMany.mockResolvedValue([
    {
      slug: 'دستگیره-سقف-206',
      updatedAt: new Date('2026-10-07T00:00:00.000Z'),
      images: [{ path: '/uploads/products/1/large.webp' }],
    },
  ]);
  prisma.category.findMany.mockResolvedValue([
    { slug: 'lozazem-tormoz', updatedAt: new Date('2026-10-07T00:00:00.000Z') },
  ]);
  prisma.vehicleMake.findMany.mockResolvedValue([
    { name: 'ایران خودرو', models: [{ id: 'm1', name: 'پژو ۲۰۶' }] },
  ]);

  const result = await service.sitemap();
  assertPublic(result.data);
  expect(result.data.products[0]).toEqual({
    slug: 'دستگیره-سقف-206',
    updatedAt: new Date('2026-10-07T00:00:00.000Z'),
    images: ['/uploads/products/1/large.webp'],
  });
  expect(result.data.vehicles[0].slug).toBe('ایران-خودرو-پژو-۲۰۶');
});
