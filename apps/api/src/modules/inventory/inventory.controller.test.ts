import { describe, expect, it, vi } from 'vitest';
import { InventoryController } from './inventory.controller';
import { ROLES_KEY } from '../../common/auth/roles.decorator';

const request = { user: { id: 'user-1' } } as never;

describe('InventoryController', () => {
  it('allows accountants to read purchase inventory without granting write access', () => {
    expect(Reflect.getMetadata(ROLES_KEY, InventoryController.prototype.list)).toEqual([
      'warehouse',
      'accountant',
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, InventoryController.prototype.create)).toBeUndefined();
  });

  it('passes inventory filters to the service', async () => {
    const list = vi.fn(
      async (filters: {
        q?: string;
        brandId?: string;
        locationId?: string;
        status?: 'low' | 'out';
      }) => ({ ok: true, data: [filters] }),
    );
    const controller = new InventoryController({ list } as never);
    await expect(controller.list('لنت', 'brand-1', 'location-1', 'low')).resolves.toEqual({
      ok: true,
      data: [{ q: 'لنت', brandId: 'brand-1', locationId: 'location-1', status: 'low' }],
    });
  });

  it('routes adjustment, receipt, transfer, and history with actor', async () => {
    const adjust = vi.fn(async () => ({ ok: true, data: {} }));
    const receive = vi.fn(async () => ({ ok: true, data: {} }));
    const transfer = vi.fn(async () => ({ ok: true, data: {} }));
    const transactions = vi.fn(async () => ({ ok: true, data: [] }));
    const updateItem = vi.fn(async () => ({ ok: true, data: {} }));
    const reconciliation = vi.fn(async () => ({ ok: true, data: { anomalies: [] } }));
    const controller = new InventoryController({
      adjust,
      receive,
      transfer,
      transactions,
      updateItem,
      reconciliation,
    } as never);
    await controller.adjust('item-1', { quantity: '-2', reason: 'شمارش' } as never, request);
    await controller.receive({ itemId: 'item-1', quantity: 3, reason: 'خرید' } as never, request);
    await controller.transfer(
      { itemId: 'item-1', locationId: 'location-2', basketId: 'basket-9' } as never,
      request,
    );
    await controller.transactions('item-1');
    await controller.updateItem('item-1', { minStock: 5 } as never, request);
    await controller.reconciliation();
    expect(adjust).toHaveBeenCalledWith({
      itemId: 'item-1',
      quantity: -2,
      userId: 'user-1',
      reason: 'شمارش',
    });
    expect(receive).toHaveBeenCalledWith({
      itemId: 'item-1',
      quantity: 3,
      userId: 'user-1',
      reason: 'خرید',
    });
    // A transfer may carry the destination basket (سبد) alongside the shelf.
    expect(transfer).toHaveBeenCalledWith('item-1', 'location-2', 'user-1', undefined, 'basket-9');
    expect(transactions).toHaveBeenCalledWith('item-1');
    expect(updateItem).toHaveBeenCalledWith('item-1', { minStock: 5 }, 'user-1');
    expect(reconciliation).toHaveBeenCalled();
  });

  it('allows warehouse, manager, and seller to publish item to channels', async () => {
    expect(Reflect.getMetadata(ROLES_KEY, InventoryController.prototype.publishItem)).toEqual([
      'manager',
      'warehouse',
      'seller',
    ]);
    const publishProduct = vi.fn(async (id: string) => ({
      telegram: { ok: true },
      bale: { ok: true },
      caption: 'caption',
    }));
    const controller = new InventoryController({} as never, { publishProduct } as never);
    const res = await controller.publishItem('item-1');
    expect(res).toEqual({
      ok: true,
      data: { telegram: { ok: true }, bale: { ok: true }, caption: 'caption' },
    });
    expect(publishProduct).toHaveBeenCalledWith('item-1');
  });

  it('parses and forwards bulk price preview and apply requests with actor id', async () => {
    const previewBulkPrices = vi.fn(async () => ({ ok: true, data: { totalMatched: 3 } }));
    const bulkUpdatePrices = vi.fn(async () => ({ ok: true, data: { updated: 3 } }));
    const controller = new InventoryController({ previewBulkPrices, bulkUpdatePrices } as never);
    const payload = {
      itemIds: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'],
      sale: { mode: 'fixed', direction: 'decrease', value: '۲۰۰٬۰۰۰', roundTo: '۱۰۰۰' },
      purchase: { mode: 'percent', direction: 'increase', value: 5 },
      inStockOnly: true,
    };
    await controller.previewBulkPrices(payload);
    await controller.bulkPrices(payload, request);
    expect(previewBulkPrices).toHaveBeenCalledWith({
      itemIds: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'],
      productIds: undefined,
      brandId: undefined,
      categoryId: undefined,
      supplierId: undefined,
      vehicleModelId: undefined,
      search: undefined,
      activeOnly: undefined,
      inStockOnly: true,
      sale: { mode: 'fixed', direction: 'decrease', value: '۲۰۰٬۰۰۰', roundTo: '۱۰۰۰', skipZeroPrices: undefined },
      purchase: { mode: 'percent', direction: 'increase', value: 5, roundTo: undefined, skipZeroPrices: undefined },
      salePercent: undefined,
      purchasePercent: undefined,
      roundTo: undefined,
    });
    expect(bulkUpdatePrices).toHaveBeenCalledWith(expect.objectContaining({ itemIds: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] }), 'user-1');
  });
});
