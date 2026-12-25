import { describe, expect, it, vi } from 'vitest';
import { PurchaseService } from './purchase.service';

describe('PurchaseService WAC & Fast Barcode/Excel Purchase', () => {
  it('computes weighted average cost (WAC) and increases inventory on purchase', async () => {
    const updateItem = vi.fn().mockResolvedValue({});
    const tx = {
      supplier: {
        findFirst: vi.fn().mockResolvedValue({ id: 'sup-1', name: 'پخش ایساکو' }),
      },
      purchaseInvoice: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'pur-1', number: 'PUR-1', total: 600_000n, items: [] }),
      },
      inventoryItem: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({
            id: 'inv-1',
            product: { id: 'p1', name: 'لنت ۲۰۶' },
          })
          .mockResolvedValueOnce({
            quantity: 10,
            purchasePrice: 200_000n,
            salePrice: 300_000n,
          }),
        update: updateItem,
      },
      inventoryTransaction: { create: vi.fn().mockResolvedValue({}) },
      inventoryPriceHistory: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };

    const svc = new PurchaseService(prisma as never);
    // Existing: 10 @ 200,000; Incoming: 10 @ 400,000 -> New WAC = (2,000,000 + 4,000,000) / 20 = 300,000
    const res = await svc.create(
      'sup-1',
      [{ inventoryItemId: 'inv-1', quantity: 10, unitPrice: '400000' }],
      '0',
      'u1',
      undefined,
      undefined,
      { pricingMode: 'wac', autoUpdateSalePrice: true, markupPercent: 30 },
    );

    expect(res.ok).toBe(true);
    expect(updateItem).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inv-1' },
        data: expect.objectContaining({
          quantity: 20,
          purchasePrice: 300_000n,
          salePrice: 390_000n,
        }),
      }),
    );
  });

  it('matches supplier CSV rows to inventory and computes WAC preview', async () => {
    const prisma = {
      inventoryItem: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'inv-1',
            barcode: '6260000000018',
            quantity: 5,
            purchasePrice: 100_000n,
            salePrice: 150_000n,
            product: { id: 'p1', name: 'فیلتر روغن پراید', code: 'FLT-01', partNumber: 'PRF' },
            brand: { id: 'b1', name: 'سرکان' },
            location: null,
          },
        ]),
      },
    };
    const svc = new PurchaseService(prisma as never);
    const csvText = 'بارکد,نام کالا,تعداد,قیمت خرید\n6260000000018,فیلتر روغن پراید,5,200000';
    const res = await svc.previewSupplierExcel({ csvText, markupPercent: 30 });
    expect(res.ok).toBe(true);
    expect(res.data.matchedCount).toBe(1);
    // 5 @ 100k + 5 @ 200k -> WAC = 150k -> +30% = 195k -> rounded to nearest 10k rial = 200k
    expect(res.data.rows[0].newWacPrice).toBe(150_000);
    expect(res.data.rows[0].suggestedSalePrice).toBe(200_000);
  });
});
