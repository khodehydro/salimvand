import { describe, expect, it, vi } from 'vitest';
import { resolvePartnerUnitPrice, WholesalePortalService } from './wholesale-portal.service';

describe('WholesalePortalService', () => {
  it('prioritizes per-partner custom price override over wholesale price and partner discount', () => {
    expect(resolvePartnerUnitPrice(1_000_000n, 800_000n, 650_000n, 15)).toEqual({
      unitPrice: 650_000n,
      source: 'override',
    });
    expect(resolvePartnerUnitPrice(1_000_000n, 800_000n, undefined, 15)).toEqual({
      unitPrice: 800_000n,
      source: 'wholesale',
    });
    expect(resolvePartnerUnitPrice(1_000_000n, null, undefined, 15)).toEqual({
      unitPrice: 850_000n,
      source: 'partner_discount',
    });
    expect(resolvePartnerUnitPrice(1_000_000n, null, undefined, 0)).toEqual({
      unitPrice: 1_000_000n,
      source: 'sale',
    });
  });

  it('authenticates a mechanic partner via mobile + portalCode and verifies signed JWT token', async () => {
    const update = vi.fn().mockResolvedValue({});
    const prisma = {
      wholesalePartner: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'partner-1',
          name: 'استاد کریمی',
          shopName: 'تعمیرگاه کریمی',
          mobile: '09125556677',
          portalCode: 'MK-1234',
          discountPercent: 15,
          creditLimit: 20_000_000n,
          address: 'میاندوآب',
          isActive: true,
        }),
        update,
      },
    };
    const svc = new WholesalePortalService(prisma as never);
    const res = await svc.partnerLogin('09125556677', 'mk-1234');
    expect(res.ok).toBe(true);
    expect(res.data.token).toBeTruthy();
    const payload = svc.verifyPartnerToken(res.data.token);
    expect(payload.sub).toBe('partner-1');
    expect(payload.kind).toBe('wholesale_partner');
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('submits a direct mechanic order using server-calculated exclusive partner prices', async () => {
    const createOrder = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'ord-1',
      number: data.number,
      partnerId: 'p1',
      subtotal: data.subtotal,
      discount: data.discount,
      total: data.total,
      createdAt: new Date(),
      partner: { name: 'استاد کریمی', mobile: '09125556677' },
      items: [
        {
          productName: 'لنت ترمز جلو ۲۰۶',
          quantity: 2,
          unitPrice: 700_000n,
          lineTotal: 1_400_000n,
        },
      ],
    }));
    const prisma = {
      wholesalePartner: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'p1',
          name: 'استاد کریمی',
          shopName: 'تعمیرگاه کریمی',
          mobile: '09125556677',
          discountPercent: 10,
          isActive: true,
          priceOverrides: [{ productId: 'prod-1', wholesalePrice: 700_000n }],
        }),
      },
      product: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'prod-1',
          name: 'لنت ترمز جلو ۲۰۶',
          wholesalePrice: 800_000n,
          inventoryItems: [{ id: 'inv-1', salePrice: 900_000n, quantity: 5, brand: { name: 'ایساکو' } }],
        }),
      },
      wholesaleOrder: { create: createOrder },
    };
    const svc = new WholesalePortalService(prisma as never);
    const res = await svc.createPartnerOrder('p1', { items: [{ productId: 'prod-1', quantity: 2 }] });
    expect(res.ok).toBe(true);
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subtotal: 1_800_000n,
          total: 1_400_000n,
          discount: 400_000n,
        }),
      }),
    );
    expect(res.data.share.whatsappUrl).toContain('wa.me/989125556677');
  });
});
