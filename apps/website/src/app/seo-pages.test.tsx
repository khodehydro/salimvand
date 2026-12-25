import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { STORE_GOOGLE_MAPS_CID_URL, STORE_GOOGLE_MAPS_URL } from '@salimvand/shared';
import RootLayout, { generateMetadata as rootMetadata } from './layout';
import sitemap from './sitemap';
import robots from './robots';
import { GET as getLlmsTxt } from './llms.txt/route';
import VehiclesIndexPage, { generateMetadata as vehiclesMetadata } from './vehicles/page';
import VehiclePage, { generateMetadata as vehicleMetadata } from './vehicle/[slug]/page';
import CategoryPage, { generateMetadata as categoryMetadata } from './category/[slug]/page';
import ProductPage, { generateMetadata as productMetadata } from './product/[slug]/page';
import MiandoabPage, { generateMetadata as miandoabMetadata } from './location/miandoab/page';
import StorePoliciesPage, { generateMetadata as policiesMetadata } from './policies/page';
import { ProductCard } from './ProductCard';
import { VehicleDirectory } from './VehicleDirectory';

vi.mock('./PublicSubHeader', () => ({
  PublicSubHeader: ({ context }: { context: string }) =>
    React.createElement('header', { className: 'sub-header' }, context),
  PublicFooter: () =>
    React.createElement(
      'footer',
      { className: 'sub-footer' },
      React.createElement('a', { href: '/vehicles' }, 'خودروهای ایرانی'),
    ),
  StoreContact: () => React.createElement('section', { id: 'contact' }, 'تماس'),
}));

vi.mock('./analytics', () => ({
  trackVisit: vi.fn(),
}));

const SAMPLE_META = {
  profile: {
    name: 'فروشگاه سلیم وند',
    phones: '09355217757',
    address: 'میاندوآب، آذربایجان غربی',
    open: '09:00',
    close: '20:00',
    logoUrl: '/uploads/site/logo.jpg',
    telegram: 'https://t.me/salimvandir',
    bale: 'https://ble.ir/salimvandir',
  },
  analytics: { enabled: true, googleTagId: 'G-S9E0LY8T41' },
};

const SAMPLE_FILTERS = {
  categories: [
    { id: 'c1', name: 'دستگیره سقف', slug: 'dst-1' },
    { id: 'c2', name: 'لوازم ترمز', slug: 'lozazem-tormoz' },
  ],
  brands: [{ id: 'b1', name: 'شرکتی' }],
  vehicles: [
    {
      id: 'mk-ikco',
      name: 'ایران خودرو',
      models: [
        { id: 'm-206', name: 'پژو ۲۰۶' },
        { id: 'm-405', name: 'پژو ۴۰۵' },
      ],
    },
    {
      id: 'mk-saipa',
      name: 'سایپا',
      models: [{ id: 'm-tiba', name: 'تیبا' }],
    },
  ],
};

const SAMPLE_PRODUCT = {
  name: 'دستگیره سقف 206 عقب',
  slug: 'دستگیره-سقف-206',
  code: 'PRODUCT-00017',
  availability: 'in_stock',
  brands: [{ name: 'شرکتی', inStock: true }],
  compatibilities: [{ model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } } }],
  images: [{ path: '/uploads/products/p1/large.webp' }],
  category: { name: 'دستگیره سقف', slug: 'dst-1' },
};

function stubStoreApi(
  productPayload?: Record<string, unknown>,
  metaOverride?: Record<string, unknown>,
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/public/meta')) {
        return Response.json({ ok: true, data: metaOverride ?? SAMPLE_META });
      }
      if (url.includes('/public/filters')) {
        return Response.json({ ok: true, data: SAMPLE_FILTERS });
      }
      if (url.includes('/public/sitemap')) {
        return Response.json({
          ok: true,
          data: {
            products: [
              {
                slug: 'دستگیره-سقف-206',
                updatedAt: '2026-10-07T00:00:00.000Z',
                images: ['/uploads/products/p1/large.webp'],
              },
            ],
            categories: [{ slug: 'dst-1', updatedAt: '2026-10-07T00:00:00.000Z' }],
            vehicles: [{ slug: 'ایران-خودرو-پژو-۲۰۶' }],
            vehicleTrims: [
              { id: 't-5', slug: 'ایران-خودرو-پژو-۲۰۶-تیپ-۵', name: 'ایران خودرو پژو ۲۰۶ تیپ ۵' },
            ],
            vehicleMakes: [{ id: 'mk-ikco', slug: 'ایران-خودرو', name: 'ایران خودرو' }],
          },
        });
      }
      if (url.includes('/public/vehicles/explorer')) {
        return new Response('not found', { status: 404 });
      }
      if (url.includes('/public/products/')) {
        return Response.json({ ok: true, data: productPayload ?? null });
      }
      if (url.includes('/public/products')) {
        return Response.json({
          ok: true,
          data: productPayload
            ? [
                {
                  slug: 'دستگیره-سقف-206',
                  name: 'دستگیره سقف 206 عقب',
                  code: 'PRODUCT-00017',
                  availability: 'in_stock',
                  brands: [{ name: 'شرکتی', inStock: true }],
                  compatibilities: [{ model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } } }],
                  images: [{ path: '/uploads/products/p1/large.webp' }],
                },
                {
                  slug: 'دستگیره-سقف-206-جلو',
                  name: 'دستگیره سقف 206 جلو',
                  code: 'PRODUCT-00016',
                  availability: 'in_stock',
                  brands: [{ name: 'شرکتی', inStock: true }],
                  compatibilities: [{ model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } } }],
                  images: [{ path: '/uploads/products/p2/large.webp' }],
                },
              ]
            : [],
          meta: { page: 1, pageSize: 28, total: productPayload ? 2 : 0, totalPages: 1 },
        });
      }
      return new Response('not found', { status: 404 });
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('SEO upgrade across Iranian auto parts storefront', () => {
  it('includes /vehicles, vehicle models/trims/makes and absolute product/homepage images in sitemap.xml', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi();
    const entries = await sitemap();
    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://salimvand.ir/vehicles');
    expect(urls).toContain('https://salimvand.ir/location/miandoab');
    expect(urls).toContain('https://salimvand.ir/policies');
    expect(urls).toContain(
      `https://salimvand.ir/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}`,
    );
    expect(urls).toContain(
      `https://salimvand.ir/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۵')}`,
    );
    expect(urls).toContain(
      `https://salimvand.ir/vehicle/${encodeURIComponent('ایران-خودرو')}`,
    );
    const home = entries.find((e) => e.url === 'https://salimvand.ir');
    expect(home?.images).toContain('https://salimvand.ir/uploads/site/logo.jpg');
    const productEntry = entries.find((e) => e.url.includes(encodeURIComponent('دستگیره-سقف-206')));
    expect(productEntry?.images).toContain('https://salimvand.ir/uploads/products/p1/large.webp');
  });

  it('renders dedicated «لوازم یدکی هر خودرو» smart explorer, crawlable links and JSON-LD on /vehicles', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi();
    const meta = await vehiclesMetadata();
    expect(meta.alternates?.canonical).toBe('/vehicles');
    expect(meta.title).toContain('خودروهای ایرانی');

    const html = renderToStaticMarkup(await VehiclesIndexPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('لوازم یدکی هر خودرو');
    expect(html).toContain('سازنده، مدل، تیپ و سال ساخت خودرو را انتخاب کنید');
    expect(html).toContain(`href="/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}"`);
    expect(html).toContain(`href="/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۵')}"`);
    expect(html).toContain(`href="/vehicle/${encodeURIComponent('سایپا-تیبا')}"`);
    expect(html).toContain('href="/category/dst-1"');
    expect(html).toContain('"@type":"ItemList"');
    expect(html).toContain('"@type":"FAQPage"');
  });

  it('renders dedicated trim SEO page (/vehicle/ایران-خودرو-پژو-۲۰۶-تیپ-۵) and bare family page (/vehicle/پراید)', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi();
    const trimParams = Promise.resolve({ slug: encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۵') });
    const trimSearch = Promise.resolve({});
    const trimMeta = await vehicleMetadata({ params: trimParams, searchParams: trimSearch });
    expect(String(trimMeta.title)).toContain('پژو 206 تیپ ۵');
    const trimHtml = renderToStaticMarkup(
      await VehiclePage({ params: trimParams, searchParams: trimSearch }),
    );
    expect(trimHtml).toContain('همهٔ قطعات پژو ۲۰۶ تیپ ۵');
    expect(trimHtml).toContain('"@type":"FAQPage"');

    const prideParams = Promise.resolve({ slug: encodeURIComponent('پراید') });
    const prideHtml = renderToStaticMarkup(
      await VehiclePage({ params: prideParams, searchParams: trimSearch }),
    );
    expect(prideHtml).toContain('همهٔ قطعات پراید');
  });

  it('renders rich Persian+Latin SEO metadata and sibling links on /vehicle/[slug] even with 0 products', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi();
    const params = Promise.resolve({ slug: encodeURIComponent('ایران-خودرو-پژو-۲۰۶') });
    const searchParams = Promise.resolve({});
    const meta = await vehicleMetadata({ params, searchParams });
    expect(String(meta.title)).toContain('پژو 206');
    expect(String(meta.description)).toContain('پژو 206 (پژو ۲۰۶)');

    const html = renderToStaticMarkup(await VehiclePage({ params, searchParams }));
    expect(html).toContain('لوازم یدکی و قطعات پژو 206 (پژو ۲۰۶)');
    expect(html).toContain('سایر مدل‌های ایران خودرو');
    expect(html).toContain(`href="/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۴۰۵')}"`);
    expect(html).toContain('"@type":"CollectionPage"');
  });

  it('renders category SEO metadata, compatible Iranian car links and ItemList on /category/[slug]', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi(SAMPLE_PRODUCT);
    const params = Promise.resolve({ slug: 'dst-1' });
    const searchParams = Promise.resolve({});
    const meta = await categoryMetadata({ params, searchParams });
    expect(String(meta.title)).toContain('خرید و قیمت دستگیره سقف خودرو');
    expect(String(meta.description)).toContain('پژو ۲۰۶');

    const html = renderToStaticMarkup(await CategoryPage({ params, searchParams }));
    expect(html).toContain('خودروهای سازگار در این دسته');
    expect(html).toContain(`href="/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}"`);
    expect(html).toContain('"@type":"ItemList"');
  });

  it('emits clean ItemPage JSON-LD (no invalid Offer without price) for inquiry-only /product/[slug] and fixes absolute images', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi(SAMPLE_PRODUCT);

    const params = Promise.resolve({ slug: encodeURIComponent('دستگیره-سقف-206') });
    const meta = await productMetadata({ params });
    expect(String(meta.title)).toBe('دستگیره سقف 206 عقب مناسب پژو ۲۰۶');
    expect(String(meta.description)).toContain('ایران خودرو پژو ۲۰۶');
    expect(meta.openGraph?.images).toEqual([
      { url: 'https://salimvand.ir/uploads/products/p1/large.webp', alt: 'دستگیره سقف 206 عقب' },
    ]);

    const html = renderToStaticMarkup(await ProductPage({ params }));
    expect(html).toContain('"@type":"ItemPage"');
    expect(html).toContain('"image":["https://salimvand.ir/uploads/products/p1/large.webp"]');
    expect(html).not.toContain('"@type":"Offer"');
    expect(html).not.toContain('"@type":"Product"');
    expect(html).toContain('سایر قطعات مرتبط');
    expect(html).toContain(`href="/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}"`);
  });

  it('emits Google Merchant Listing compliant Product + Offer JSON-LD with GPC CategoryCode, IRR price, GTIN and policies when priced', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi(
      {
        ...SAMPLE_PRODUCT,
        name: 'لنت ترمز جلو 206',
        code: 'BRK-001',
        price: '1250000',
        gtin: '4006381333931',
        category: { name: 'لوازم ترمز', slug: 'lozazem-tormoz' },
      },
      {
        ...SAMPLE_META,
        merchantPolicies: {
          shipping: {
            enabled: true,
            country: 'IR',
            rateRial: 650000,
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
            policyUrl: 'https://salimvand.ir/policies',
          },
        },
      },
    );

    const params = Promise.resolve({ slug: encodeURIComponent('دستگیره-سقف-206') });
    const html = renderToStaticMarkup(await ProductPage({ params }));
    expect(html).toContain('"@type":"Product"');
    expect(html).toContain('"@type":"Offer"');
    expect(html).toContain('"price":1250000');
    expect(html).toContain('"priceCurrency":"IRR"');
    expect(html).toContain('"@type":"CategoryCode"');
    expect(html).toContain('"codeValue":"2977"');
    expect(html).not.toContain('"category":"لوازم ترمز"');
    expect(html).toContain('"gtin13":"4006381333931"');
    expect(html).toContain('"@type":"OfferShippingDetails"');
    expect(html).toContain('"@type":"MerchantReturnPolicy"');
  });

  it('renders /policies shipping & returns page and links Organization-level merchant policies when enabled', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi(undefined, {
      ...SAMPLE_META,
      merchantPolicies: {
        shipping: {
          enabled: true,
          country: 'IR',
          rateRial: 500000,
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
          policyUrl: 'https://salimvand.ir/policies',
        },
      },
    });
    const meta = await policiesMetadata();
    expect(meta.alternates?.canonical).toBe('/policies');
    const html = renderToStaticMarkup(await StorePoliciesPage());
    expect(html).toContain('شرایط و روش‌های ارسال قطعات');
    expect(html).toContain('باربری و پست پیشتاز');
    expect(html).toContain('"@type":"WebPage"');
    expect(html).toContain('"@type":"MerchantReturnPolicy"');

    const layoutHtml = renderToStaticMarkup(
      await RootLayout({ children: React.createElement('div', null, 'ok') }),
    );
    expect(layoutHtml).toContain('"hasShippingService"');
    expect(layoutHtml).toContain('"hasMerchantReturnPolicy"');
  });

  it('upgrades /location/miandoab with میاندوآب (قوشاچای), Google Maps entity, FAQPage AEO/GEO and vehicle links', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi();
    const meta = await miandoabMetadata();
    expect(meta.alternates?.canonical).toBe('/location/miandoab');
    expect(String(meta.title)).toContain('میاندوآب (قوشاچای)');
    const html = renderToStaticMarkup(await MiandoabPage());
    expect(html).toContain('میاندوآب (قوشاچای)');
    expect(html).toContain('"telephone":"09355217757"');
    expect(html).toContain(`href="${STORE_GOOGLE_MAPS_URL}"`);
    expect(html).toContain(`"hasMap":"${STORE_GOOGLE_MAPS_CID_URL}"`);
    expect(html).toContain(`"sameAs":["${STORE_GOOGLE_MAPS_CID_URL}"`);
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('فروشگاه لوازم یدکی آذین خودرو سلیم وند در کجای میاندوآب (قوشاچای) قرار دارد؟');
    expect(html).toContain(`href="/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}"`);
  });

  it('exposes factual /llms.txt for AI answer engines (AEO/GEO) and allows AI crawlers in robots.txt', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi();
    const res = await getLlmsTxt();
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/plain');
    const body = await res.text();
    expect(body).toContain('میاندوآب (قوشاچای)');
    expect(body).toContain(STORE_GOOGLE_MAPS_URL);
    expect(body).toContain('09355217757');

    const robotConfig = robots();
    const agents = Array.isArray(robotConfig.rules)
      ? robotConfig.rules.map((r) => (Array.isArray(r) ? r[0]?.userAgent : r.userAgent))
      : [];
    expect(agents).toEqual(expect.arrayContaining(['*', 'GPTBot', 'OAI-SearchBot', 'PerplexityBot', 'ClaudeBot', 'Google-Extended']));
  });

  it('links AutoPartsStore & Organization JSON-LD to verified Google Maps CID and قوشاچای in root layout', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://salimvand.ir');
    stubStoreApi();
    const meta = await rootMetadata();
    expect(meta.keywords).toEqual(expect.arrayContaining(['لوازم یدکی خودرو قوشاچای', 'فروشگاه آذین خودرو سلیم وند']));
    const html = renderToStaticMarkup(await RootLayout({ children: React.createElement('div', null, 'ok') }));
    expect(html).toContain(`"hasMap":"${STORE_GOOGLE_MAPS_CID_URL}"`);
    expect(html).toContain(STORE_GOOGLE_MAPS_CID_URL);
    expect(html).toContain('قوشاچای');
    expect(html).toContain('آذین خودرو سلیم وند');
  });

  it('renders crawlable Iranian car links in ProductCard and VehicleDirectory', () => {
    const cardHtml = renderToStaticMarkup(
      <ProductCard
        product={{
          slug: 'دستگیره-سقف-206',
          name: 'دستگیره سقف 206 عقب',
          code: 'PRODUCT-00017',
          availability: 'in_stock',
          compatibilities: [{ model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } } }],
        }}
      />,
    );
    expect(cardHtml).toContain(`href="/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}"`);
    expect(cardHtml).toContain('ایران خودرو پژو ۲۰۶');

    const dirHtml = renderToStaticMarkup(
      <VehicleDirectory
        vehicles={SAMPLE_FILTERS.vehicles}
        categories={SAMPLE_FILTERS.categories}
      />,
    );
    expect(dirHtml).toContain(`href="/vehicle/${encodeURIComponent('سایپا-تیبا')}"`);
    expect(dirHtml).toContain('href="/category/lozazem-tormoz"');
  });
});
