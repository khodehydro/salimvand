import { describe, expect, it } from 'vitest';
import {
  buildCategorySeo,
  buildLocalStoreFaqs,
  buildProductSeoMeta,
  buildVehicleSeo,
  categoryHref,
  groupVehiclesByMake,
  productHref,
  STORE_GOOGLE_MAPS_URL,
  toAbsoluteUrl,
  toAsciiDigits,
  toPersianDigits,
  vehicleHref,
  vehicleSearchAliases,
  vehicleSlug,
} from './seo';

describe('seo helpers', () => {
  it('converts between Persian and ASCII digits cleanly', () => {
    expect(toAsciiDigits('پژو ۲۰۶ تیپ ۵')).toBe('پژو 206 تیپ 5');
    expect(toPersianDigits('پژو 206 تیپ 5')).toBe('پژو ۲۰۶ تیپ ۵');
  });

  it('builds consistent canonical vehicle, category and product URLs', () => {
    expect(vehicleSlug('ایران خودرو', 'پژو ۲۰۶')).toBe('ایران-خودرو-پژو-۲۰۶');
    expect(vehicleHref('ایران خودرو', 'پژو ۲۰۶')).toBe(
      `/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}`,
    );
    expect(categoryHref('lozazem-tormoz')).toBe('/category/lozazem-tormoz');
    expect(productHref('دستگیره سقف 206')).toBe(
      `/product/${encodeURIComponent('دستگیره سقف 206')}`,
    );
  });

  it('converts relative upload paths into absolute URLs and rejects unsafe schemes', () => {
    expect(toAbsoluteUrl('https://salimvand.ir/', '/uploads/products/a/large.webp')).toBe(
      'https://salimvand.ir/uploads/products/a/large.webp',
    );
    expect(toAbsoluteUrl('https://salimvand.ir', 'https://cdn.example.com/a.webp')).toBe(
      'https://cdn.example.com/a.webp',
    );
    expect(toAbsoluteUrl('https://salimvand.ir', '//cdn.example.com/a.webp')).toBe(
      'https://cdn.example.com/a.webp',
    );
    expect(toAbsoluteUrl('https://salimvand.ir', 'javascript:alert(1)')).toBeUndefined();
    expect(toAbsoluteUrl('https://salimvand.ir', '')).toBeUndefined();
  });

  it('generates Iranian car search aliases across Persian and Latin digits', () => {
    const aliases206 = vehicleSearchAliases('ایران خودرو', 'پژو ۲۰۶');
    expect(aliases206).toContain('پژو 206');
    expect(aliases206).toContain('پژو ۲۰۶');
    expect(aliases206).toContain('لوازم یدکی 206');
    expect(aliases206).toContain('لوازم داخلی 206');
    expect(aliases206).not.toContain('ایران خودرو پژو ۲۰۶ پژو ۲۰۶');

    const aliasesPride = vehicleSearchAliases('سایپا', 'پراید ۱۳۱');
    expect(aliasesPride).toContain('پراید 131');
    expect(aliasesPride).toContain('پراید ۱۳۱');
  });

  it('builds rich Persian SEO metadata and intro copy for vehicle pages', () => {
    const withStock = buildVehicleSeo({
      makeName: 'ایران خودرو',
      modelName: 'پژو ۲۰۶',
      productCount: 2,
    });
    expect(withStock.title).toContain('لوازم یدکی و قطعات پژو 206');
    expect(withStock.title).toContain('ایران خودرو');
    expect(withStock.description).toContain('پژو 206 (پژو ۲۰۶)');
    expect(withStock.description).toContain('۲ قطعه');
    expect(withStock.introText).toContain('پژو 206 (پژو ۲۰۶)');

    const emptyVehicle = buildVehicleSeo({
      makeName: 'سایپا',
      modelName: 'تیبا',
      productCount: 0,
    });
    expect(emptyVehicle.introText).toContain('سراسر ایران');
    expect(emptyVehicle.introText).toContain('سایپا');
  });

  it('groups vehicle makes with ایران خودرو and سایپا prioritized first', () => {
    const groups = groupVehiclesByMake([
      { id: 'm3', name: 'سایپا', models: [{ id: 'v1', name: 'تیبا' }] },
      { id: 'm1', name: 'ایران خودرو', models: [{ id: 'v2', name: 'پژو ۲۰۶' }] },
    ]);
    expect(groups.map((g) => g.name)).toEqual(['ایران خودرو', 'سایپا']);
    expect(groups[0].models[0].href).toBe(`/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶')}`);
  });

  it('builds category SEO metadata referencing compatible Iranian cars', () => {
    const seo = buildCategorySeo({
      categoryName: 'هواکش گوشه داشبورد',
      productCount: 10,
      vehicleNames: ['پژو پارس', 'پژو ۴۰۵', 'پژو 405'],
    });
    expect(seo.title).toBe('خرید و قیمت هواکش گوشه داشبورد خودرو');
    expect(seo.description).toContain('پژو پارس');
    expect(seo.description).toContain('پژو 405');
    expect(seo.keywords).toContain('هواکش گوشه داشبورد پژو 405');
  });

  it('enriches fallback product SEO metadata while preserving explicit operator overrides', () => {
    const fallback = buildProductSeoMeta({
      name: 'دستگیره سقف 206 عقب',
      categoryName: 'دستگیره سقف',
      vehicleNames: ['پژو ۲۰۶'],
      brands: ['شرکتی'],
      availability: 'in_stock',
    });
    expect(fallback.title).toBe('دستگیره سقف 206 عقب مناسب پژو ۲۰۶');
    expect(fallback.description).toContain('موجود در انبار');
    expect(fallback.description).toContain('پژو ۲۰۶');
    expect(fallback.description).toContain('شرکتی');
    expect(fallback.keywords).toContain('دستگیره سقف 206 عقب پژو 206');

    const custom = buildProductSeoMeta({
      name: 'دستگیره سقف 206 عقب',
      seoTitle: 'عنوان اختصاصی',
      seoDescription: 'توضیح اختصاصی مدیر',
    });
    expect(custom.title).toBe('عنوان اختصاصی');
    expect(custom.description).toBe('توضیح اختصاصی مدیر');
  });

  it('builds factual local Q&As covering both میاندوآب and قوشاچای with Google Maps link', () => {
    const faqs = buildLocalStoreFaqs({
      storeName: 'فروشگاه آذین خودرو سلیم وند',
      phones: ['09355217757'],
    });
    expect(faqs).toHaveLength(4);
    expect(faqs[0].answer).toContain('میاندوآب (قوشاچای)');
    expect(faqs[0].answer).toContain(STORE_GOOGLE_MAPS_URL);
    expect(faqs[2].answer).toContain('۰۹۳۵۵۲۱۷۷۵۷');
  });
});
