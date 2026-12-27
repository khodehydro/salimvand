import { describe, expect, it, vi } from 'vitest';
import { CapitalHistoryService } from './capital-history.service';
import type { PrismaService } from '../../prisma.service';

const at = (iso: string) => new Date(iso);

function itemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'i1',
    productId: 'p1',
    barcode: '111',
    quantity: 7,
    salePrice: 1200n,
    minStock: 2,
    product: { name: 'چراغ جلو', code: 'P1', createdAt: at('2026-01-01T00:00:00Z') },
    brand: { name: 'برند آ' },
    ...overrides,
  };
}

/** i1: +10 on Jan 1, −3 on Jan 10 (Tehran), price 1000→1200 on Jan 15.
 * i3 (same product p1): +2 on Jan 5, price 500, minStock 3.
 * i2 (product p2): first appears Feb 1 with +5 @ 500. */
function basePrisma() {
  const items = [
    itemRow(),
    itemRow({
      id: 'i3',
      barcode: '333',
      quantity: 2,
      salePrice: 500n,
      minStock: 3,
      brand: null,
    }),
    itemRow({
      id: 'i2',
      productId: 'p2',
      barcode: '222',
      quantity: 5,
      salePrice: 500n,
      minStock: 0,
      product: { name: 'آینه', code: 'P2', createdAt: at('2026-02-01T00:00:00Z') },
    }),
  ];
  const txns = [
    { itemId: 'i1', quantityChange: 10, quantityAfter: 10, createdAt: at('2026-01-01T10:00:00Z') },
    { itemId: 'i3', quantityChange: 2, quantityAfter: 2, createdAt: at('2026-01-05T10:00:00Z') },
    { itemId: 'i1', quantityChange: -3, quantityAfter: 7, createdAt: at('2026-01-10T10:00:00Z') },
    { itemId: 'i2', quantityChange: 5, quantityAfter: 5, createdAt: at('2026-02-01T10:00:00Z') },
  ];
  const prices = [
    { itemId: 'i1', oldSalePrice: 1000n, newSalePrice: 1200n, createdAt: at('2026-01-15T10:00:00Z') },
  ];
  return {
    inventoryItem: { findMany: vi.fn().mockResolvedValue(items) },
    inventoryTransaction: { findMany: vi.fn().mockResolvedValue(txns) },
    inventoryPriceHistory: { findMany: vi.fn().mockResolvedValue(prices) },
  } as unknown as PrismaService;
}

describe('CapitalHistoryService series', () => {
  it('replays quantity and sale price per Tehran day-end', async () => {
    const service = new CapitalHistoryService(basePrisma());
    const result = await service.series('2026-01-09', '2026-01-16');
    const byDate = new Map(result.data.days.map((day) => [day.date, day]));
    // Jan 9: i1 10×1000 + i3 2×500
    expect(byDate.get('2026-01-09')).toMatchObject({
      saleValue: '11000',
      totalQuantity: 12,
      productCount: 1,
      itemCount: 2,
      lowStockCount: 1,
      outOfStockCount: 0,
    });
    // Jan 10: the −3 sale landed that Tehran day
    expect(byDate.get('2026-01-10')?.saleValue).toBe('8000');
    expect(byDate.get('2026-01-10')?.totalQuantity).toBe(9);
    // Jan 15: price change to 1200 took effect (7×1200 + 2×500)
    expect(byDate.get('2026-01-15')?.saleValue).toBe('9400');
    expect(byDate.get('2026-01-16')?.saleValue).toBe('9400');
  });

  it('cuts days on the Tehran (+03:30) boundary, not UTC', async () => {
    const prisma = {
      inventoryItem: { findMany: vi.fn().mockResolvedValue([itemRow()]) },
      inventoryTransaction: {
        findMany: vi.fn().mockResolvedValue([
          { itemId: 'i1', quantityChange: 10, quantityAfter: 10, createdAt: at('2026-01-01T10:00:00Z') },
          // 21:00Z on Jan 10 is 00:30 Tehran on Jan 11.
          { itemId: 'i1', quantityChange: -3, quantityAfter: 7, createdAt: at('2026-01-10T21:00:00Z') },
        ]),
      },
      inventoryPriceHistory: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const service = new CapitalHistoryService(prisma);
    const result = await service.series('2026-01-10', '2026-01-11');
    expect(result.data.days[0].totalQuantity).toBe(10);
    expect(result.data.days[1].totalQuantity).toBe(7);
  });

  it('rejects invalid dates, reversed ranges and over-long ranges', async () => {
    const service = new CapitalHistoryService(basePrisma());
    await expect(service.series('not-a-date')).rejects.toThrow('از تاریخ معتبر نیست');
    await expect(service.series('2026-01-01', '2026-02-31')).rejects.toThrow('تا تاریخ معتبر نیست');
    await expect(service.series('2026-01-10', '2026-01-01')).rejects.toThrow('بازهٔ تاریخ نامعتبر است');
    await expect(service.series('2025-01-01', '2026-06-01')).rejects.toThrow(/۳۶۶/);
  });
});

describe('CapitalHistoryService compare', () => {
  it('decomposes the change into quantity, price and interaction effects', async () => {
    const service = new CapitalHistoryService(basePrisma());
    const result = await service.compare('2026-01-01', '2026-01-16');
    // Jan 1: only i1 existed (10×1000). Jan 16: i1 7×1200 + i3 2×500.
    expect(result.data.start.saleValue).toBe('10000');
    expect(result.data.end.saleValue).toBe('9400');
    expect(result.data.deltaValue).toBe('-600');
    expect(result.data.deltaPercent).toBe(-6);
    expect(result.data.quantityEffect).toBe('-2000');
    expect(result.data.priceEffect).toBe('2000');
    expect(result.data.interactionEffect).toBe('-600');
    const effectsSum =
      BigInt(result.data.quantityEffect) +
      BigInt(result.data.priceEffect) +
      BigInt(result.data.interactionEffect);
    expect(effectsSum.toString()).toBe(result.data.deltaValue);

    expect(result.data.movers[0]).toMatchObject({
      itemId: 'i1',
      productName: 'چراغ جلو',
      quantityFrom: 10,
      quantityTo: 7,
      salePriceFrom: '1000',
      salePriceTo: '1200',
      valueFrom: '10000',
      valueTo: '8400',
      deltaValue: '-1600',
      quantityEffect: '-3000',
      priceEffect: '2000',
      interactionEffect: '-600',
    });
    // i3 did not exist at `from`: its whole value lands in the quantity effect.
    expect(result.data.movers[1]).toMatchObject({
      itemId: 'i3',
      valueFrom: '0',
      valueTo: '1000',
      deltaValue: '1000',
      quantityEffect: '1000',
      priceEffect: '0',
    });
    expect(result.data.movers).toHaveLength(2);
  });

  it('counts lines that appear later and reports null percent from a zero base', async () => {
    const service = new CapitalHistoryService(basePrisma());
    const later = await service.compare('2026-01-16', '2026-02-02');
    expect(later.data.end.saleValue).toBe('11900');
    expect(later.data.deltaValue).toBe('2500');
    expect(later.data.movers[0]).toMatchObject({ itemId: 'i2', deltaValue: '2500' });

    const fromZero = await service.compare('2025-12-01', '2026-01-01');
    expect(fromZero.data.start.saleValue).toBe('0');
    expect(fromZero.data.deltaPercent).toBeNull();
  });
});
