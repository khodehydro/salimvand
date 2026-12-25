import { describe, expect, it } from 'vitest';
import {
  applyFlashSaleDiscount,
  buildSmartProductSeo,
  calculateProductSeoScore,
  calculateWeightedAverageCost,
  parseColloquialPartQuery,
  parseQuickProductInput,
  rankProductsForColloquialQuery,
} from './ai-copilot';

describe('ai-copilot shared helpers', () => {
  it('parses colloquial Persian part queries accurately', () => {
    const parsed = parseColloquialPartQuery('آینه بغل شاگرد پژو ۴۰۵ اس‌ال‌ایکس سفید می‌خوام');
    expect(parsed.modelHints).toContain('پژو ۴۰۵');
    expect(parsed.trimHints).toContain('SLX');
    expect(parsed.side).toBe('شاگرد');
    expect(parsed.colorHints).toContain('سفید');
    expect(parsed.partTokens).toContain('آینه');
  });

  it('ranks exact compatible in-stock product higher than unrelated items', () => {
    const query = parseColloquialPartQuery('لنت ترمز جلو پژو ۲۰۶ تیپ ۵ موجود');
    const ranked = rankProductsForColloquialQuery(query, [
      {
        id: '1',
        slug: 'lent-jelo-206',
        name: 'لنت ترمز جلو پژو ۲۰۶ تیپ ۵',
        code: 'BRK-101',
        categoryName: 'ترمز و جلوبندی',
        inStock: true,
        compatibilities: [{ makeName: 'ایران خودرو', modelName: 'پژو ۲۰۶', trimName: 'تیپ ۵' }],
      },
      {
        id: '2',
        slug: 'ayene-405',
        name: 'آینه بغل شاگرد پژو ۴۰۵',
        code: 'MIR-202',
        categoryName: 'لوازم داخل کابین',
        inStock: true,
        compatibilities: [{ makeName: 'ایران خودرو', modelName: 'پژو ۴۰۵', trimName: 'SLX' }],
      },
    ]);
    expect(ranked.length).toBe(1);
    expect(ranked[0].product.id).toBe('1');
  });

  it('parses quick spoken/text product entry in Persian', () => {
    const draft = parseQuickProductInput(
      'لنت ترمز جلو پژو ۲۰۶ تیپ ۵ برند ایساکو خرید 450 فروش 590 قفسه A1 موجودی 12',
      {
        categories: [{ id: 'cat-1', name: 'ترمز و جلوبندی' }],
        brands: [{ id: 'br-1', name: 'ایساکو' }],
        vehicles: [
          {
            id: 'm-206',
            makeName: 'ایران خودرو',
            modelName: 'پژو ۲۰۶',
            trims: [{ id: 't-5', name: 'تیپ ۵' }],
          },
        ],
      },
    );
    expect(draft.brandId).toBe('br-1');
    expect(draft.categoryId).toBe('cat-1');
    expect(draft.compatibilities[0]?.modelId).toBe('m-206');
    expect(draft.compatibilities[0]?.trimId).toBe('t-5');
    expect(draft.purchasePriceRial).toBe(4_500_000);
    expect(draft.salePriceRial).toBe(5_900_000);
    expect(draft.quantity).toBe(12);
    expect(draft.locationCode).toBe('A1');
    expect(draft.seoTitle).toContain('لنت ترمز جلو');
  });

  it('computes product SEO score and smart Persian SEO metadata', () => {
    const seo = buildSmartProductSeo({
      name: 'آینه بغل شاگرد پژو ۴۰۵',
      categoryName: 'لوازم داخل کابین',
      vehicleNames: ['پژو ۴۰۵ SLX'],
      brandNames: ['کبیر'],
      partNumber: 'MIR-405R',
    });
    const score = calculateProductSeoScore({
      name: 'آینه بغل شاگرد پژو ۴۰۵',
      code: 'MIR-001',
      partNumber: 'MIR-405R',
      description: seo.description,
      seoTitle: seo.seoTitle,
      seoDescription: seo.seoDescription,
      seoKeywords: seo.seoKeywords,
      images: [{ alt: 'آینه بغل شاگرد پژو ۴۰۵' }],
      compatibilities: [{}],
    });
    expect(score.score).toBeGreaterThanOrEqual(80);
    expect(score.grade).toBe('excellent');
  });

  it('computes weighted average cost accurately', () => {
    // 10 units @ 1000 + 10 units @ 2000 => 20 units @ 1500
    const res = calculateWeightedAverageCost(10, 1000n, 10, 2000n);
    expect(res.weightedAverageCost).toBe(1500n);
    expect(res.newQty).toBe(20);
  });

  it('applies flash sale discount percentage and special price', () => {
    const byPct = applyFlashSaleDiscount(1_000_000n, 15);
    expect(byPct.finalPriceRial).toBe(850_000n);
    expect(byPct.discountPercent).toBe(15);

    const bySpecial = applyFlashSaleDiscount(1_000_000n, 0, 780_000n);
    expect(bySpecial.finalPriceRial).toBe(780_000n);
    expect(bySpecial.discountPercent).toBe(22);
  });
});
