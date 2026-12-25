import { describe, expect, it, vi } from 'vitest';
import { AiCopilotService } from './ai-copilot.service';
import { AiProviderService } from './ai-provider.service';

describe('AiCopilotService', () => {
  it('answers colloquial Persian part search using catalog products', async () => {
    const prismaMock = {
      product: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'p1',
            slug: 'ayene-shagerd-405',
            name: 'آینه بغل شاگرد پژو ۴۰۵ اس‌ال‌ایکس',
            code: 'MIR-405',
            partNumber: '405MIR',
            description: 'آینه بغل سمت شاگرد رنگ سفید',
            priceDisplay: 'show',
            category: { id: 'c1', name: 'لوازم داخل کابین', slug: 'کابین' },
            images: [{ path: '/uploads/mir/large.webp', thumbnailPath: '/uploads/mir/small.webp', alt: 'آینه ۴۰۵' }],
            compatibilities: [
              {
                model: { name: 'پژو ۴۰۵', make: { name: 'ایران خودرو' } },
                trim: { name: 'SLX' },
              },
            ],
            inventoryItems: [
              {
                quantity: 4,
                salePrice: 420_000n,
                isActive: true,
                brand: { id: 'b1', name: 'کبیر' },
                location: { code: 'A2', name: 'قفسه ۲' },
                basket: { code: 'B1', name: 'سبد ۱' },
              },
            ],
          },
        ]),
      },
      setting: { findUnique: vi.fn().mockResolvedValue({ value: { showPrices: true } }) },
    };
    const provider = new AiProviderService();
    const svc = new AiCopilotService(prismaMock as never, provider);

    const res = await svc.smartPartSearch('آینه بغل شاگرد پژو ۴۰۵ اس‌ال‌ایکس سفید می‌خوام');
    expect(res.ok).toBe(true);
    expect(res.data.results).toHaveLength(1);
    expect(res.data.results[0].slug).toBe('ayene-shagerd-405');
    expect(res.data.results[0].inStock).toBe(true);
    expect(res.data.answer).toContain('موجود');
  });

  it('parses voice/text quick product input against DB refs', async () => {
    const prismaMock = {
      category: { findMany: vi.fn().mockResolvedValue([{ id: 'cat1', name: 'ترمز و جلوبندی' }]) },
      brand: { findMany: vi.fn().mockResolvedValue([{ id: 'br1', name: 'ایساکو' }]) },
      vehicleMake: {
        findMany: vi.fn().mockResolvedValue([
          {
            name: 'ایران خودرو',
            models: [{ id: 'm1', name: 'پژو ۲۰۶', trims: [{ id: 't1', name: 'تیپ ۵' }] }],
          },
        ]),
      },
    };
    const svc = new AiCopilotService(prismaMock as never, new AiProviderService());
    const res = await svc.parseQuickProductInput('لنت ترمز جلو پژو ۲۰۶ تیپ ۵ برند ایساکو خرید 450 فروش 590 موجودی 10');
    expect(res.ok).toBe(true);
    expect(res.data.brandId).toBe('br1');
    expect(res.data.categoryId).toBe('cat1');
    expect(res.data.purchasePriceRial).toBe(4_500_000);
    expect(res.data.salePriceRial).toBe(5_900_000);
    expect(res.data.quantity).toBe(10);
  });

  it('generates smart Persian SEO metadata and applies it to product', async () => {
    const updateMock = vi.fn().mockResolvedValue({});
    const prismaMock = {
      product: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'p1',
          name: 'لنت ترمز جلو پژو ۲۰۶',
          code: 'BRK-01',
          partNumber: '206LNT',
          description: null,
          seoTitle: null,
          seoDescription: null,
          seoKeywords: [],
          deletedAt: null,
          category: { name: 'ترمز و جلوبندی' },
          compatibilities: [{ model: { name: 'پژو ۲۰۶', make: { name: 'ایران خودرو' } }, trim: { name: 'تیپ ۵' } }],
          inventoryItems: [{ brand: { name: 'ایساکو' } }],
        }),
        update: updateMock,
      },
      setting: { findUnique: vi.fn().mockResolvedValue({ value: { name: 'آذین خودرو سلیم وند', address: 'میاندوآب، بازار' } }) },
    };
    const svc = new AiCopilotService(prismaMock as never, new AiProviderService());
    const res = await svc.generateProductSeo('p1', { useAi: true, apply: true });
    expect(res.ok).toBe(true);
    expect(res.data.source).toBe('local');
    expect(res.data.seoTitle).toContain('لنت ترمز جلو پژو ۲۰۶');
    expect(res.data.score.score).toBeGreaterThanOrEqual(70);
    expect(updateMock).toHaveBeenCalledTimes(1);
  });
});
