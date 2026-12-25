import { describe, expect, it, vi } from 'vitest';
import { CampaignsService } from './campaigns.service';

describe('CampaignsService', () => {
  it('targets customers by specific vehicle model and sends personalized SMS campaign', async () => {
    const createCampaign = vi.fn().mockResolvedValue({
      id: 'camp-1',
      title: 'کمپین پژو ۲۰۶',
      segmentType: 'vehicle',
      recipientCount: 1,
      sentCount: 1,
      failedCount: 0,
      status: 'completed',
    });
    const sendDirectMessage = vi.fn().mockResolvedValue({
      ok: true,
      results: [{ channel: 'sms', sent: true, reason: 'sent' }],
    });

    const prisma = {
      customer: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'c1',
            name: 'رضا احمدی',
            mobile: '09121112233',
            isWholesalePartner: false,
            vehicles: [
              {
                trimId: 't1',
                trim: { name: 'تیپ ۵', modelId: 'm206', model: { name: '۲۰۶', make: { name: 'ایران خودرو' } } },
              },
            ],
            invoices: [],
            payments: [],
          },
          {
            id: 'c2',
            name: 'مشتری پراید',
            mobile: '09129998877',
            isWholesalePartner: false,
            vehicles: [
              {
                trimId: 't2',
                trim: { name: '۱۳۱', modelId: 'm131', model: { name: 'پراید', make: { name: 'سایپا' } } },
              },
            ],
            invoices: [],
            payments: [],
          },
        ]),
      },
      smsCampaign: { create: createCampaign },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };

    const svc = new CampaignsService(prisma as never, { sendDirectMessage } as never);
    const res = await svc.sendSmsCampaign(
      {
        title: 'کمپین پژو ۲۰۶',
        segmentType: 'vehicle',
        vehicleModelId: 'm206',
        message: '{name} عزیز، لنت و فیلتر اختصاصی خودروی شما در {store} موجود شد.',
      },
      'u1',
    );

    expect(res.ok).toBe(true);
    expect(res.data.recipientCount).toBe(1);
    expect(res.data.sentCount).toBe(1);
    expect(sendDirectMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        mobile: '09121112233',
        message: 'رضا احمدی عزیز، لنت و فیلتر اختصاصی خودروی شما در فروشگاه سلیم‌وند میاندوآب موجود شد.',
      }),
    );
  });

  it('creates a timed Flash Sale campaign and returns active discounted items for storefront', async () => {
    const now = Date.now();
    const createFlash = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'fs-1',
      ...data,
      items: [{ product: { name: 'لنت ترمز جلو', code: 'LP-101' } }],
    }));
    const prisma = {
      flashSaleCampaign: {
        create: createFlash,
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'fs-1',
            title: 'حراج آخر هفته لنت و فیلتر',
            slug: 'flash-sale-weekend',
            description: 'تخفیف ویژه زمان‌دار',
            startsAt: new Date(now - 3_600_000),
            endsAt: new Date(now + 7_200_000),
            discountPercent: 25,
            isActive: true,
            items: [
              {
                discountPercent: null,
                specialPrice: null,
                product: {
                  id: 'prod-1',
                  slug: 'lent-peugeot-206',
                  name: 'لنت ترمز جلو پژو ۲۰۶',
                  code: 'LP-101',
                  category: { name: 'لنت ترمز', slug: 'لنت-ترمز' },
                  images: [{ path: '/images/lp.webp', alt: 'لنت' }],
                  inventoryItems: [{ salePrice: 1_000_000n, quantity: 4 }],
                },
              },
            ],
          },
        ]),
      },
      setting: { findUnique: vi.fn().mockResolvedValue({ value: { showPrices: true } }) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };

    const svc = new CampaignsService(prisma as never);
    const created = await svc.createFlashSale(
      {
        title: 'حراج آخر هفته لنت و فیلتر',
        discountPercent: 25,
        durationHours: 24,
        productIds: ['prod-1'],
      },
      'u1',
    );
    expect(created.ok).toBe(true);

    const pub = await svc.getActivePublicFlashSales();
    expect(pub.ok).toBe(true);
    expect(pub.data.campaigns).toHaveLength(1);
    expect(pub.data.campaigns[0].remainingSeconds).toBeGreaterThan(0);
    expect(pub.data.campaigns[0].items[0]).toMatchObject({
      slug: 'lent-peugeot-206',
      discountPercent: 25,
      originalPrice: '1000000',
      salePrice: '750000',
    });
  });
});
