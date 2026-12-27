import { afterEach, describe, expect, it, vi } from 'vitest';
import { enrichLocalSeoText, getStoreInfo, normalizeInstagramUrl } from './store-info';

/** Stub the /public/meta fetch for every test in this file. */
function stubMeta(profile: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () => new Response(JSON.stringify({ ok: true, data: { profile } }), { status: 200 }),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getStoreInfo SEO fields', () => {
  it('uses operator-configured seo title/description from the panel', async () => {
    stubMeta({
      name: 'فروشگاه سلیم وند',
      seo: { title: 'عنوان دلخواه من', description: 'توضیح دلخواه برای گوگل' },
    });
    const info = await getStoreInfo();
    expect(info.seo.title).toBe('عنوان دلخواه من');
    expect(info.seo.description).toBe('توضیح دلخواه برای گوگل');
  });

  it('falls back to defaults when seo values are empty or missing', async () => {
    stubMeta({ name: 'فروشگاه سلیم وند', seo: { title: '  ' } });
    const info = await getStoreInfo();
    expect(info.seo.title).toBe('لوازم یدکی و قطعات خودرو در میاندوآب (قوشاچای)');
    expect(info.seo.description).toContain('میاندوآب (قوشاچای)');
  });

  it('uses verified Google Maps URL and coordinates by default and accepts custom panel overrides', async () => {
    stubMeta({ name: 'فروشگاه سلیم وند' });
    const def = await getStoreInfo();
    expect(def.googleMapsUrl).toBe('https://maps.app.goo.gl/ZEqomRn36pcoajEg7');
    expect(def.nav.lat).toBe(36.9692014);
    expect(def.nav.lng).toBe(46.0884783);

    stubMeta({
      name: 'فروشگاه سلیم وند',
      googleMapsUrl: 'https://maps.app.goo.gl/customListing123',
      navLat: '36.9700',
      navLng: '46.0900',
    });
    const custom = await getStoreInfo();
    expect(custom.googleMapsUrl).toBe('https://maps.app.goo.gl/customListing123');
    expect(custom.nav.lat).toBe(36.97);
    expect(custom.nav.lng).toBe(46.09);
  });

  it('auto-corrects swapped Iran latitude/longitude from admin panel and enriches legacy SEO text with قوشاچای', async () => {
    stubMeta({
      name: 'فروشگاه سلیم وند',
      navLat: '46.09278',
      navLng: '36.97003',
    });
    const swapped = await getStoreInfo();
    expect(swapped.nav.lat).toBe(36.97003);
    expect(swapped.nav.lng).toBe(46.09278);

    expect(enrichLocalSeoText('قطعات خودرو | سلیم وند', 'title')).toBe(
      'قطعات خودرو | سلیم وند — میاندوآب (قوشاچای)',
    );
    expect(
      enrichLocalSeoText('کاتالوگ قطعات خودرو | آذربایجان غربی میاندوآب | سلیم وند', 'description'),
    ).toBe('کاتالوگ قطعات خودرو | آذربایجان غربی میاندوآب (قوشاچای) | سلیم وند');
  });
});

describe('getStoreInfo gallery', () => {
  it('reads ordered slides from public meta without changing other store fields', async () => {
    const slider = { slides: [{ path: '/uploads/site/slide-ab12cd34.webp', alt: 'قفسه‌ها' }] };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ data: { profile: { name: 'نام فروشگاه' }, slider } })),
      ),
    );
    const info = await getStoreInfo();
    expect(info.slider).toEqual(slider);
    expect(info.name).toBe('نام فروشگاه');
  });
  it('tolerates missing or unsafe gallery data from older APIs and restores', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: { slider: { slides: [{ path: 'javascript:alert(1)', alt: '' }] } },
            }),
          ),
      ),
    );
    expect((await getStoreInfo()).slider).toEqual({ slides: [] });
  });
});

describe('getStoreInfo analytics (Google Tag)', () => {
  it('reads validated Google tag settings from /public/meta', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                profile: {},
                analytics: { enabled: true, googleTagId: 'GTM-P4CGDZGR' },
              },
            }),
            { status: 200 },
          ),
      ),
    );
    const info = await getStoreInfo();
    expect(info.analytics).toEqual({ enabled: true, googleTagId: 'GTM-P4CGDZGR' });
  });

  it('preserves disabled Google tag settings and rejects malformed ones', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                profile: {},
                analytics: { enabled: false, googleTagId: '' },
              },
            }),
            { status: 200 },
          ),
      ),
    );
    expect((await getStoreInfo()).analytics).toEqual({ enabled: false, googleTagId: '' });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                profile: {},
                analytics: { enabled: true, googleTagId: '<script>alert(1)</script>' },
              },
            }),
            { status: 200 },
          ),
      ),
    );
    expect((await getStoreInfo()).analytics).toBeNull();
  });
});

describe('getStoreInfo merchant policies (Google structured data)', () => {
  it('defaults merchantPolicies to safely disabled and parses enabled policies from /public/meta', async () => {
    stubMeta({});
    const def = await getStoreInfo();
    expect(def.merchantPolicies.shipping.enabled).toBe(false);
    expect(def.merchantPolicies.returns.enabled).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                profile: {},
                merchantPolicies: {
                  shipping: {
                    enabled: true,
                    country: 'IR',
                    rateRial: 750000,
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
            }),
            { status: 200 },
          ),
      ),
    );
    const configured = await getStoreInfo();
    expect(configured.merchantPolicies.shipping.enabled).toBe(true);
    expect(configured.merchantPolicies.shipping.rateRial).toBe(750000);
    expect(configured.merchantPolicies.returns.enabled).toBe(true);
    expect(configured.merchantPolicies.returns.returnDays).toBe(7);
  });
});

describe('getStoreInfo site verification tokens', () => {
  it('reads Google/Bing verification tokens from /public/meta', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              data: {
                profile: { name: 'فروشگاه سلیم وند' },
                verification: { google: 'googletoken123', bing: 'BINGTOKEN9' },
              },
            }),
            { status: 200 },
          ),
      ),
    );
    expect((await getStoreInfo()).verification).toEqual({
      google: 'googletoken123',
      bing: 'BINGTOKEN9',
    });
  });

  it('defaults to empty tokens when missing from the payload', async () => {
    stubMeta({ name: 'فروشگاه سلیم وند' });
    expect((await getStoreInfo()).verification).toEqual({ google: '', bing: '' });
  });
});

describe('normalizeInstagramUrl', () => {
  it('turns handles and profile links into one canonical profile URL', () => {
    expect(normalizeInstagramUrl('salimvand')).toBe('https://www.instagram.com/salimvand/');
    expect(normalizeInstagramUrl('@salimvand')).toBe('https://www.instagram.com/salimvand/');
    expect(normalizeInstagramUrl('instagram.com/salimvand')).toBe(
      'https://www.instagram.com/salimvand/',
    );
    expect(normalizeInstagramUrl('https://m.instagram.com/salimvand/?hl=fa')).toBe(
      'https://www.instagram.com/salimvand/',
    );
  });

  it('drops empty values, the old placeholder, post links and other sites', () => {
    expect(normalizeInstagramUrl('')).toBe('');
    expect(normalizeInstagramUrl('https://instagram.com/')).toBe('');
    expect(normalizeInstagramUrl('https://instagram.com/p/AbC123/')).toBe('');
    expect(normalizeInstagramUrl('https://t.me/salimvand')).toBe('');
  });
});
