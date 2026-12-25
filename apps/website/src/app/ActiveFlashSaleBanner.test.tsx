import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ActiveFlashSaleBanner } from './ActiveFlashSaleBanner';
import { ProductCard } from './ProductCard';

describe('Flash Sale storefront rendering', () => {
  it('renders Flash Sale banner with «٪ تخفیف» badge and countdown timer without emojis', () => {
    const endsAt = new Date(Date.now() + 3_600_000).toISOString();
    const html = renderToStaticMarkup(
      <ActiveFlashSaleBanner
        initialCampaigns={[
          {
            id: 'fs1',
            title: 'حراج آخر هفته',
            slug: 'weekend-sale',
            description: 'تخفیف ویژه',
            endsAt,
            discountPercent: 25,
            remainingSeconds: 3600,
            items: [
              {
                productId: 'p1',
                slug: 'lent-206',
                name: 'لنت ترمز جلو پژو ۲۰۶',
                code: 'LP-1',
                categoryName: 'لنت ترمز',
                image: null,
                discountPercent: 25,
                originalPrice: '1000000',
                salePrice: '750000',
                campaignTitle: 'حراج آخر هفته',
                endsAt,
              },
            ],
          },
        ]}
      />,
    );
    expect(html).toContain('پیشنهاد شگفت‌انگیز');
    expect(html).toContain('٪۲۵ تخفیف');
    expect(html).toContain('flash-countdown');
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)).toBe(false);
  });

  it('renders «٪ تخفیف» badge and countdown on ProductCard when flashSale is active', () => {
    const endsAt = new Date(Date.now() + 7_200_000).toISOString();
    const html = renderToStaticMarkup(
      <ProductCard
        product={{
          slug: 'filter-206',
          name: 'فیلتر روغن پژو ۲۰۶',
          code: 'FL-206',
          availability: 'in_stock',
          price: '400000',
          flashSale: {
            campaignTitle: 'حراج فیلتر',
            endsAt,
            discountPercent: 30,
            originalPrice: '400000',
            salePrice: '280000',
          },
        }}
      />,
    );
    expect(html).toContain('٪۳۰ تخفیف');
    expect(html).toContain('flash-countdown');
    expect(html).toContain('۲۸۰');
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)).toBe(false);
  });
});
