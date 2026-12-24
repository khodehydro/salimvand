import { describe, expect, it } from 'vitest';
import {
  POPULAR_IRANIAN_VEHICLE_SHORTCUTS,
  buildVehicleExplorerFaqs,
  buildVehicleTrimSeo,
  expandVehicleYears,
  formatVehiclePartsHeading,
  formatVehicleSelectionLabel,
  getDefaultIranianVehicleSpec,
  normalizeVehicleKey,
  scoreEssentialSparePart,
  vehicleMakeHref,
  vehicleMakeSlug,
  vehicleModelBareSlug,
  vehicleTrimHref,
  vehicleTrimSlug,
} from './vehicle-catalog';

describe('vehicle-catalog shared helpers', () => {
  it('normalizes Persian/Arabic variants, digits, and ZWNJ consistently', () => {
    expect(normalizeVehicleKey('پژو ۲۰۶ تیپ ۵')).toBe(normalizeVehicleKey('پژو-206-تیپ-5'));
    expect(normalizeVehicleKey('ايران‌خودرو-پژو-٢٠٦')).toBe('ایران خودرو پژو 206');
    expect(normalizeVehicleKey('ایران‌خودرو')).toBe(normalizeVehicleKey('ایران خودرو'));
    expect(normalizeVehicleKey('پراید_۱۱۱')).toBe('پراید 111');
  });

  it('builds deterministic crawlable make, model, and trim slugs and hrefs', () => {
    expect(vehicleMakeSlug('ایران خودرو')).toBe('ایران-خودرو');
    expect(vehicleMakeHref('ایران خودرو')).toBe(`/vehicle/${encodeURIComponent('ایران-خودرو')}`);
    expect(vehicleModelBareSlug('پژو ۲۰۶')).toBe('پژو-۲۰۶');
    expect(vehicleTrimSlug('ایران خودرو', 'پژو ۲۰۶', 'تیپ ۵')).toBe('ایران-خودرو-پژو-۲۰۶-تیپ-۵');
    expect(vehicleTrimHref('ایران خودرو', 'پژو ۲۰۶', 'تیپ ۵')).toBe(
      `/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۵')}`,
    );
  });

  it('provides fallback Jalali years and trims for common Iranian cars', () => {
    const p206 = getDefaultIranianVehicleSpec('ایران خودرو', 'پژو ۲۰۶');
    expect(p206).not.toBeNull();
    expect(p206?.trims).toContain('تیپ ۵');
    expect(p206?.productionFrom).toBe(1379);
    expect(p206?.productionTo).toBe(1404);

    const pride = getDefaultIranianVehicleSpec('سایپا', 'پراید');
    expect(pride?.productionFrom).toBe(1372);
    expect(pride?.trims.length).toBeGreaterThanOrEqual(4);

    const years = expandVehicleYears({ makeName: 'ایران خودرو', modelName: 'پژو ۲۰۶' });
    expect(years[0]).toBe(1404);
    expect(years).toContain(1385);
    expect(years[years.length - 1]).toBe(1379);

    const explicitYears = expandVehicleYears({ productionFrom: 1398, productionTo: 1402 });
    expect(explicitYears).toEqual([1402, 1401, 1400, 1399, 1398]);
  });

  it('formats Persian vehicle selection labels and headings cleanly', () => {
    expect(
      formatVehicleSelectionLabel({
        makeName: 'ایران خودرو',
        modelName: 'پژو ۲۰۶',
        trimName: 'تیپ ۵',
      }),
    ).toBe('پژو ۲۰۶ تیپ ۵');
    expect(formatVehiclePartsHeading({ modelName: 'پژو ۲۰۶', trimName: 'تیپ ۵' })).toBe(
      'همهٔ قطعات پژو ۲۰۶ تیپ ۵',
    );
    expect(formatVehiclePartsHeading({ modelName: 'پژو ۲۰۶', trimName: 'تیپ ۵', year: 1398 })).toBe(
      'همهٔ قطعات پژو ۲۰۶ تیپ ۵ (مدل ۱۳۹۸)',
    );
    expect(formatVehiclePartsHeading({ modelName: 'پراید' })).toBe('همهٔ قطعات پراید');
  });

  it('scores high-consumption Iranian spare parts higher than low-turnover items', () => {
    const brake = scoreEssentialSparePart('لنت ترمز جلو پژو ۲۰۶', 'ترمز');
    const roofHandle = scoreEssentialSparePart('دستگیره سقف پژو ۲۰۶', 'لوازم داخل کابین');
    const random = scoreEssentialSparePart('جاکلیدی تزئینی', 'متفرقه');
    expect(brake.score).toBeGreaterThanOrEqual(30);
    expect(roofHandle.score).toBeGreaterThanOrEqual(25);
    expect(random.score).toBe(0);
  });

  it('builds trim SEO metadata and Persian FAQs', () => {
    const seo = buildVehicleTrimSeo({
      makeName: 'ایران خودرو',
      modelName: 'پژو ۲۰۶',
      trimName: 'تیپ ۵',
      productCount: 12,
    });
    expect(seo.heading).toBe('همهٔ قطعات پژو ۲۰۶ تیپ ۵');
    expect(seo.title).toContain('پژو 206 تیپ ۵');
    expect(seo.description).toContain('۱۲ قطعه');
    expect(seo.keywords).toContain('لوازم یدکی پژو 206 تیپ ۵');
    expect(seo.keywords).toContain('لوازم یدکی پژو ۲۰۶ تیپ ۵');

    const faqs = buildVehicleExplorerFaqs({ vehicleLabel: 'پژو ۲۰۶ تیپ ۵', makeName: 'ایران خودرو' });
    expect(faqs).toHaveLength(3);
    expect(faqs[0].question).toContain('پژو ۲۰۶ تیپ ۵');
    expect(POPULAR_IRANIAN_VEHICLE_SHORTCUTS.some((s) => s.label === 'پژو ۲۰۶ تیپ ۵')).toBe(true);
  });
});
