import { describe, expect, it, vi } from 'vitest';
import * as ExcelJS from 'exceljs';
import { InventoryExcelService } from './inventory-excel.service';

const ITEM_ID = '11111111-1111-4111-8111-111111111111';

function buildMockPrisma() {
  const items = [
    {
      id: ITEM_ID,
      barcode: '6260001112223',
      quantity: 2,
      minStock: 5,
      purchasePrice: 1_500_000n,
      salePrice: 2_000_000n,
      notes: null,
      product: { id: 'p1', name: 'دیسک ترمز ۴۰۵', code: 'DSC-405', category: { id: 'c1', name: 'ترمز' } },
      brand: { id: 'b1', name: 'امکو' },
      supplier: { id: 's1', name: 'پخش مرکزی' },
      location: { code: 'A1', name: 'قفسه ۱', parent: { name: 'انبار اصلی' } },
      basket: { code: 'B1', name: 'سبد ۱' },
    },
  ];
  const priceHistoryCreate = vi.fn(async (args: unknown) => args);
  const itemUpdate = vi.fn(async (args: unknown) => args);
  const auditCreate = vi.fn(async (args: unknown) => args);

  const tx = {
    inventoryItem: {
      findMany: vi.fn(async () => items),
      update: itemUpdate,
      create: vi.fn(async () => ({ id: 'new-item-1' })),
    },
    inventoryPriceHistory: { create: priceHistoryCreate },
    inventoryTransaction: { create: vi.fn(async (args: unknown) => args) },
    auditLog: { create: auditCreate },
    syncChange: { create: vi.fn(), deleteMany: vi.fn() },
  };

  const prisma = {
    inventoryItem: {
      findMany: vi.fn(async () => items),
    },
    supplier: {
      findMany: vi.fn(async () => [{ id: 's1', name: 'پخش مرکزی' }]),
    },
    brand: {
      findMany: vi.fn(async () => [{ id: 'b1', name: 'امکو' }]),
    },
    category: {
      findFirst: vi.fn(async () => ({ id: 'c1' })),
    },
    $transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
  };

  return { prisma, itemUpdate, priceHistoryCreate, auditCreate };
}

describe('InventoryExcelService', () => {
  it('exports a styled RTL .xlsx workbook and a blank template', async () => {
    const { prisma } = buildMockPrisma();
    const service = new InventoryExcelService(prisma as never);

    const buf = await service.exportProductsWorkbook();
    expect(Buffer.isBuffer(buf)).toBe(true);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('کالاها و قیمت‌ها');
    expect(ws).toBeTruthy();
    expect(ws?.rowCount).toBe(2);
    expect(ws?.getRow(2).getCell(4).value).toBe('دیسک ترمز ۴۰۵');
    expect(wb.getWorksheet('راهنمای ویرایش و ورود')).toBeTruthy();

    const tpl = await service.exportTemplateWorkbook();
    expect(Buffer.isBuffer(tpl)).toBe(true);
  });

  it('previews CSV diffs in dry-run mode and applies confirmed changes with price history', async () => {
    const { prisma, itemUpdate, priceHistoryCreate } = buildMockPrisma();
    const service = new InventoryExcelService(prisma as never);

    const csvText = [
      'بارکد,نام کالا,قیمت خرید,قیمت فروش,نقطه سفارش',
      '6260001112223,دیسک ترمز ۴۰۵,۱٬۷۰۰٬۰۰۰,۲٬۴۰۰٬۰۰۰,۸',
    ].join('\n');

    const preview = await service.previewImport({ csvText, fileName: 'prices.csv' });
    expect(preview.data.totalRows).toBe(1);
    expect(preview.data.changedCount).toBe(1);
    expect(preview.data.salePriceChangeCount).toBe(1);
    expect(preview.data.purchasePriceChangeCount).toBe(1);
    expect(preview.data.minStockChangeCount).toBe(1);
    expect(preview.data.rows[0].diffs).toHaveLength(3);
    expect(preview.data.rows[0].diffs.find((d) => d.field === 'salePrice')?.deltaPercent).toBe(20);

    const applied = await service.applyImport(
      {
        rows: [
          {
            rowNumber: 2,
            barcode: '6260001112223',
            productName: 'دیسک ترمز ۴۰۵',
            purchasePrice: 1_700_000,
            salePrice: 2_400_000,
            minStock: 8,
          },
        ],
        updateSalePrice: true,
        updatePurchasePrice: true,
        updateMinStock: true,
      },
      { userId: 'u1', ip: '127.0.0.1' },
    );
    expect(applied.data.updatedCount).toBe(1);
    expect(applied.data.priceChangesCount).toBe(1);
    expect(itemUpdate).toHaveBeenCalledTimes(1);
    expect(priceHistoryCreate).toHaveBeenCalledTimes(1);
  });
});
