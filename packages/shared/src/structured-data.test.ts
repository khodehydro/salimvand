import { describe, expect, it } from 'vitest';
import {
  buildMerchantReturnPolicyJsonLd,
  buildOfferShippingDetailsJsonLd,
  buildOrganizationShippingServiceJsonLd,
  buildProductPageJsonLd,
  buildStoreGraphJsonLd,
  DEFAULT_MERCHANT_POLICIES,
  extractValidGtin,
  GOOGLE_PRODUCT_TAXONOMY_URL,
  mapAvailabilityToSchemaOrg,
  parseValidOfferPrice,
  parseStoreMerchantPolicies,
  resolveGoogleProductCategoryCode,
  resolvePrimaryBrandName,
  sanitizeSchemaSku,
  serializeJsonLd,
  STORE_GOOGLE_MAPS_CID_URL,
  validateStoreMerchantPolicies,
} from './index';

describe('Google Search Console structured-data helpers', () => {
  it('parses only strictly positive offer prices (supporting Persian/Arabic digits) and rejects zero/invalid values', () => {
    expect(parseValidOfferPrice('1250000')).toBe(1250000);
    expect(parseValidOfferPrice('۱٬۲۵۰٬۰۰۰')).toBe(1250000);
    expect(parseValidOfferPrice('١,٥٠٠,٠٠٠')).toBe(1500000);
    expect(parseValidOfferPrice(450000)).toBe(450000);
    expect(parseValidOfferPrice('0')).toBeNull();
    expect(parseValidOfferPrice(0)).toBeNull();
    expect(parseValidOfferPrice('-500')).toBeNull();
    expect(parseValidOfferPrice('')).toBeNull();
    expect(parseValidOfferPrice(null)).toBeNull();
    expect(parseValidOfferPrice('استعلامی')).toBeNull();
    expect(parseValidOfferPrice(Number.NaN)).toBeNull();
  });

  it('maps catalog availability states to official schema.org ItemAvailability URLs', () => {
    expect(mapAvailabilityToSchemaOrg('in_stock')).toBe('https://schema.org/InStock');
    expect(mapAvailabilityToSchemaOrg('low_stock')).toBe('https://schema.org/InStock');
    expect(mapAvailabilityToSchemaOrg('coming_soon')).toBe('https://schema.org/PreOrder');
    expect(mapAvailabilityToSchemaOrg('discontinued')).toBe('https://schema.org/Discontinued');
    expect(mapAvailabilityToSchemaOrg('out_of_stock')).toBe('https://schema.org/OutOfStock');
    expect(mapAvailabilityToSchemaOrg('unknown')).toBe('https://schema.org/OutOfStock');
  });

  it('maps Persian auto-parts categories to official Google Product Category (GPC) IDs', () => {
    expect(resolveGoogleProductCategoryCode('لوازم ترمز', 'لنت ترمز ۲۰۶').codeValue).toBe('2977');
    expect(resolveGoogleProductCategoryCode('روشنایی و چراغ', 'چراغ جلو').codeValue).toBe('3318');
    expect(resolveGoogleProductCategoryCode('آینه و شیشه', 'آینه بغل').codeValue).toBe('2642');
    expect(resolveGoogleProductCategoryCode('سیستم صوتی', 'توری بلندگو دنا').codeValue).toBe('895');
    expect(resolveGoogleProductCategoryCode('لوازم موتوری', 'فیلتر روغن پراید').codeValue).toBe('913');
    expect(resolveGoogleProductCategoryCode('دستگیره سقف', 'دستگیره سقف 206 عقب').codeValue).toBe(
      '899',
    );
  });

  it('validates GS1 GTIN check digits and rejects internal/non-GTIN barcodes', () => {
    // Official valid GS1 EAN-13 example: 4006381333931 (valid Mod-10 check digit = 1)
    expect(extractValidGtin('4006381333931')).toEqual({ key: 'gtin13', value: '4006381333931' });
    // Persian digits valid EAN-13
    expect(extractValidGtin('۴۰۰۶۳۸۱۳۳۳۹۳۱')).toEqual({ key: 'gtin13', value: '4006381333931' });
    // Valid UPC-12: 036000291452
    expect(extractValidGtin('036000291452')).toEqual({ key: 'gtin12', value: '036000291452' });
    // Invalid check digit / internal 20-char barcode / repeated zeros
    expect(extractValidGtin('4006381333932')).toBeNull();
    expect(extractValidGtin('626000123457')).toBeNull();
    expect(extractValidGtin('12345678901234567890')).toBeNull();
    expect(extractValidGtin('0000000000000')).toBeNull();
    expect(extractValidGtin('')).toBeNull();
  });

  it('sanitizes SKU whitespace, resolves primary brand and escapes < in JSON-LD serialization', () => {
    expect(sanitizeSchemaSku('  PRODUCT 00017  ')).toBe('PRODUCT-00017');
    expect(resolvePrimaryBrandName([{ name: 'مهر', inStock: false }, { name: 'ایساکو', inStock: true }])).toBe(
      'ایساکو',
    );
    expect(resolvePrimaryBrandName([])).toBeUndefined();
    expect(serializeJsonLd({ name: '</script><img>' })).toBe('{"name":"\\u003c/script>\\u003cimg>"}');
  });

  it('emits clean ItemPage + Thing without invalid Offer or plain-string category when product has no visible price (inquiry-only)', () => {
    const jsonLd = buildProductPageJsonLd({
      siteUrl: 'https://salimvand.ir',
      canonicalUrl: 'https://salimvand.ir/product/handle-206',
      product: {
        name: 'دستگیره سقف 206 عقب',
        code: 'PRODUCT-00017',
        partNumber: '12345-AB',
        price: null,
        availability: 'in_stock',
        category: { name: 'دستگیره سقف', slug: 'dgs-1' },
        brands: [{ name: 'شرکتی', inStock: true }],
        images: [{ path: '/uploads/products/p1/large.webp' }],
        specs: [{ label: 'رنگ', value: 'کرم' }],
        compatibilities: [{ label: 'ایران خودرو پژو ۲۰۶' }],
        gtin: '4006381333931',
      },
      seoDescription: 'معرفی و استعلام دستگیره سقف 206 عقب',
      storeName: 'فروشگاه آذین خودرو سلیم وند',
      availabilityLabel: 'موجود در انبار',
      breadcrumbItems: [
        { '@type': 'ListItem', position: 1, name: 'خانه', item: 'https://salimvand.ir' },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'دستگیره سقف 206 عقب',
          item: 'https://salimvand.ir/product/handle-206',
        },
      ],
      merchantPolicies: DEFAULT_MERCHANT_POLICIES,
    });

    const graph = jsonLd['@graph'] as Array<Record<string, unknown>>;
    const types = graph.map((node) => node['@type']);
    expect(types).toContain('ItemPage');
    expect(types).toContain('BreadcrumbList');
    expect(types).not.toContain('Product');

    const webpage = graph.find((node) => node['@type'] === 'ItemPage') as Record<string, unknown>;
    const mainEntity = webpage.mainEntity as Record<string, unknown>;
    expect(mainEntity['@type']).toBe('Thing');
    expect(mainEntity.sku).toBeUndefined();
    expect(mainEntity.gtin13).toBeUndefined();
    expect(mainEntity.brand).toBeUndefined();
    expect(mainEntity.category).toBe('دستگیره سقف');
    expect(mainEntity.offers).toBeUndefined();
    expect(mainEntity.image).toEqual(['https://salimvand.ir/uploads/products/p1/large.webp']);
    expect(mainEntity.additionalProperty).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ '@type': 'PropertyValue', name: 'کد محصول', value: 'PRODUCT-00017' }),
        expect.objectContaining({ '@type': 'PropertyValue', name: 'برند', value: 'شرکتی' }),
        expect.objectContaining({ '@type': 'PropertyValue', name: 'بارکد استاندارد', value: '4006381333931' }),
      ]),
    );
  });

  it('emits complete Google Merchant Listing & Product Snippet compliant Product + Offer when real price is present', () => {
    const policies = parseStoreMerchantPolicies({
      shipping: {
        enabled: true,
        country: 'IR',
        rateRial: 850000,
        handlingMinDays: 0,
        handlingMaxDays: 1,
        transitMinDays: 1,
        transitMaxDays: 3,
      },
      returns: {
        enabled: true,
        country: 'IR',
        policyType: 'finite_window',
        returnDays: 7,
        returnMethod: 'both',
        returnFees: 'customer_responsibility',
        policyUrl: '',
      },
    })!;

    const jsonLd = buildProductPageJsonLd({
      siteUrl: 'https://salimvand.ir',
      canonicalUrl: 'https://salimvand.ir/product/brake-pad-206',
      product: {
        name: 'لنت ترمز جلو 206',
        code: 'BRK 001',
        partNumber: 'E405-123',
        price: '۱٬۲۵۰٬۰۰۰',
        availability: 'in_stock',
        category: { name: 'لوازم ترمز', slug: 'brake' },
        brands: [{ name: 'ایساکو', inStock: true }],
        images: [{ path: '/uploads/products/brk1/large.webp' }],
        specs: [{ label: 'محل نصب', value: 'جلو' }],
        compatibilities: [{ label: 'ایران خودرو پژو ۲۰۶' }],
        gtin: '4006381333931',
      },
      seoDescription: 'لنت ترمز جلو 206 برند ایساکو',
      storeName: 'فروشگاه آذین خودرو سلیم وند',
      availabilityLabel: 'موجود در انبار',
      breadcrumbItems: [
        { '@type': 'ListItem', position: 1, name: 'خانه', item: 'https://salimvand.ir' },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'لنت ترمز جلو 206',
          item: 'https://salimvand.ir/product/brake-pad-206',
        },
      ],
      merchantPolicies: policies,
    });

    const graph = jsonLd['@graph'] as Array<Record<string, unknown>>;
    const product = graph.find((node) => node['@type'] === 'Product') as Record<string, unknown>;
    expect(product).toBeDefined();
    expect(product.sku).toBe('BRK-001');
    expect(product.mpn).toBe('E405-123');
    expect(product.gtin13).toBe('4006381333931');
    expect(product.brand).toEqual({ '@type': 'Brand', name: 'ایساکو' });
    expect(product.category).toEqual({
      '@type': 'CategoryCode',
      inCodeSet: GOOGLE_PRODUCT_TAXONOMY_URL,
      codeValue: '2977',
    });

    const offer = product.offers as Record<string, unknown>;
    expect(offer['@type']).toBe('Offer');
    expect(offer.price).toBe(1250000);
    expect(offer.priceCurrency).toBe('IRR');
    expect(offer.availability).toBe('https://schema.org/InStock');
    expect(offer.shippingDetails).toMatchObject({
      '@type': 'OfferShippingDetails',
      shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'IR' },
      shippingRate: { '@type': 'MonetaryAmount', value: 850000, currency: 'IRR' },
    });
    expect(offer.hasMerchantReturnPolicy).toMatchObject({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'IR',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 7,
      returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
      merchantReturnLink: 'https://salimvand.ir/policies',
    });
  });

  it('validates merchant policies and builds Organization-level ShippingService & MerchantReturnPolicy', () => {
    expect(validateStoreMerchantPolicies('bad').ok).toBe(false);
    expect(
      validateStoreMerchantPolicies({
        shipping: { handlingMinDays: 5, handlingMaxDays: 2 },
        returns: {},
      }).ok,
    ).toBe(false);
    expect(
      validateStoreMerchantPolicies({
        shipping: {},
        returns: { enabled: true, policyType: 'link_only', policyUrl: '' },
      }).ok,
    ).toBe(false);

    const parsed = parseStoreMerchantPolicies({
      shipping: {
        enabled: true,
        country: 'ir',
        rateRial: '۵۰۰٬۰۰۰',
        handlingMinDays: 0,
        handlingMaxDays: 1,
        transitMinDays: 1,
        transitMaxDays: 3,
      },
      returns: {
        enabled: true,
        country: 'IR',
        policyType: 'link_only',
        policyUrl: 'https://salimvand.ir/policies',
      },
      unknownField: 'ignored',
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.shipping.country).toBe('IR');
    expect(parsed?.shipping.rateRial).toBe(500000);

    expect(buildOfferShippingDetailsJsonLd(parsed?.shipping)).toBeDefined();
    expect(buildOrganizationShippingServiceJsonLd(parsed?.shipping, ['باربری', 'پست پیشتاز'])).toEqual([
      expect.objectContaining({
        '@type': 'ShippingService',
        fulfillmentType: 'FulfillmentTypeDelivery',
      }),
    ]);
    expect(buildMerchantReturnPolicyJsonLd(parsed?.returns)).toEqual({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'IR',
      merchantReturnLink: 'https://salimvand.ir/policies',
    });

    const storeGraph = buildStoreGraphJsonLd({
      siteUrl: 'https://salimvand.ir',
      storeName: 'فروشگاه آذین خودرو سلیم وند',
      localSeoDescription: 'توضیح محلی',
      seoDescription: 'توضیح سئو',
      phones: ['09355217757'],
      address: 'میاندوآب',
      sameAs: [STORE_GOOGLE_MAPS_CID_URL],
      shippingMethods: ['باربری و پست پیشتاز'],
      merchantPolicies: parsed,
    });
    const nodes = storeGraph['@graph'] as Array<Record<string, unknown>>;
    const org = nodes.find((n) => n['@type'] === 'Organization') as Record<string, unknown>;
    const store = nodes.find((n) => n['@type'] === 'AutoPartsStore') as Record<string, unknown>;
    expect(org.hasMerchantReturnPolicy).toBeDefined();
    expect(org.hasShippingService).toBeDefined();
    expect(store.hasMap).toBe(STORE_GOOGLE_MAPS_CID_URL);
    expect(store.hasMerchantReturnPolicy).toBeDefined();
    expect(store.hasShippingService).toBeDefined();
  });
});
