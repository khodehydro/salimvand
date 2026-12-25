import { describe, expect, it, vi } from 'vitest';
import { StocktakeService } from './stocktake.service';

describe('StocktakeService', () => {
  it('looks up a shelf code and returns its items', async () => {
    const prisma = {
      location: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'loc-1',
            type: 'shelf',
            code: 'A1',
            name: 'قفسه ۱',
            parent: null,
            items: [
              {
                id: 'inv-1',
                barcode: '6260000000018',
                quantity: 5,
                purchasePrice: 200_000n,
                salePrice: 320_000n,
                minStock: 2,
                product: { id: 'p1', name: 'لنت جلو ۲۰۶', code: 'BRK-01', partNumber: '206L' },
                brand: { id: 'b1', name: 'ایساکو' },
                location: { id: 'loc-1', code: 'A1', name: 'قفسه ۱' },
                basket: null,
              },
            ],
            basketItems: [],
          },
        ]),
      },
    };
    const svc = new StocktakeService(prisma as never);
    const res = await svc.lookupBarcode('A1');
    expect(res.ok).toBe(true);
    expect(res.data.matchType).toBe('location');
    expect(res.data.items).toHaveLength(1);
    expect(res.data.items[0].expectedQty).toBe(5);
  });

  it('commits stocktake discrepancy and auto-adjusts inventory quantity', async () => {
    const updateItem = vi.fn().mockResolvedValue({});
    const createTx = vi.fn().mockResolvedValue({});
    const updateSession = vi.fn().mockResolvedValue({ id: 's1', status: 'completed', completedAt: new Date() });
    const tx = {
      stocktakeSession: {
        findUnique: vi.fn().mockResolvedValue({
          id: 's1',
          title: 'انبارگردانی قفسه A1',
          status: 'open',
          items: [
            { id: 'si1', inventoryItemId: 'inv-1', expectedQty: 5, countedQty: 3, variance: -2, countedById: 'u1' },
          ],
        }),
        update: updateSession,
      },
      inventoryItem: {
        findUnique: vi.fn().mockResolvedValue({ id: 'inv-1', quantity: 5 }),
        update: updateItem,
      },
      inventoryTransaction: { create: createTx },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };
    const svc = new StocktakeService(prisma as never);
    const res = await svc.commitSession('s1', { applyAdjustment: true, onlyCounted: true }, 'u1');
    expect(res.ok).toBe(true);
    expect((res.data as { adjustedItems: number }).adjustedItems).toBe(1);
    expect(updateItem).toHaveBeenCalledWith({ where: { id: 'inv-1' }, data: { quantity: 3 } });
    expect(createTx).toHaveBeenCalledTimes(1);
  });
});
