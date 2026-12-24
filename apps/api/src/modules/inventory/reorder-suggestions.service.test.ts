import { describe, expect, it, vi } from 'vitest';
import * as ExcelJS from 'exceljs';
import { ReorderSuggestionsService } from './reorder-suggestions.service';

function createMockPrisma() {
  const items = [
    {
      id: 'i1',
      barcode: '6261001',
      quantity: 0,
      minStock: 4,
      purchasePrice: 1_800_000n,
      salePrice: 2_400_000n,
      supplierId: 's1',
      supplier: { id: 's1', name: 'پخش لوازم مرکزی', phone: '04432220000', mobile: '09141112233' },
      brand: { id: 'b1', name: 'امکو' },
      location: { code: 'A1', name: 'قفسه ۱', parent: { name: 'انبار' } },
      basket: null,
      product: { id: 'p1', name: 'لنت ترمز ۲۰۶', code: 'LP-206', partNumber: 'PN-1' },
    },
    {
      id: 'i2',
      barcode: '6261002',
      quantity: 2,
      minStock: 5,
      purchasePrice: 900_000n,
      salePrice: 1_300_000n,
      supplierId: null,
      supplier: null,
      brand: { id: 'b1', name: 'امکو' },
      location: null,
      basket: null,
      product: { id: 'p2', name: 'دیسک ترمز ۴۰۵', code: 'DS-405', partNumber: null },
    },
    {
      id: 'i3',
      barcode: '6261003',
      quantity: 20,
      minStock: 3,
      purchasePrice: 500_000n,
      salePrice: 700_000n,
      supplierId: null,
      supplier: null,
      brand: { id: 'b2', name: 'سایپا یدک' },
      location: null,
      basket: null,
      product: { id: 'p3', name: 'فیلتر روغن', code: 'FL-1', partNumber: null },
    },
  ];

  const prisma = {
    inventoryItem: { findMany: vi.fn(async () => items) },
    invoiceItem: {
      groupBy: vi.fn(async () => [
        { inventoryItemId: 'i1', _sum: { quantity: 12 } },
        { inventoryItemId: 'i2', _sum: { quantity: 6 } },
      ]),
    },
    purchaseInvoiceItem: {
      findMany: vi.fn(async () => [
        {
          inventoryItemId: 'i2',
          unitPrice: 950_000n,
          inventoryItem: { brandId: 'b1' },
          invoice: {
            supplierId: 's1',
            supplierName: 'پخش لوازم مرکزی',
            supplier: { id: 's1', name: 'پخش لوازم مرکزی', phone: '04432220000', mobile: '09141112233' },
          },
        },
      ]),
    },
    supplier: {
      findMany: vi.fn(async () => [
        { id: 's1', name: 'پخش لوازم مرکزی', phone: '04432220000', mobile: '09141112233' },
      ]),
    },
  };
  return prisma;
}

describe('ReorderSuggestionsService', () => {
  it('groups low-stock items by supplier with inferred supplier, sales velocity, and estimated cost', async () => {
    const service = new ReorderSuggestionsService(createMockPrisma() as never);
    const res = await service.suggestions();

    expect(res.ok).toBe(true);
    // i3 has qty 20 > minStock 3 so it is excluded; i1 and i2 are included
    expect(res.data.summary.totalItems).toBe(2);
    expect(res.data.summary.outOfStockCount).toBe(1);
    expect(res.data.summary.supplierCount).toBe(1);
    // Both i1 (assigned) and i2 (inferred from last purchase) grouped under پخش لوازم مرکزی
    expect(res.data.groups).toHaveLength(1);
    expect(res.data.groups[0].supplierName).toBe('پخش لوازم مرکزی');
    expect(res.data.groups[0].items).toHaveLength(2);
    const inferred = res.data.items.find((item) => item.itemId === 'i2');
    expect(inferred?.supplierSource).toBe('last_purchase');
    expect(inferred?.estimatedUnitPrice).toBe(950_000);
  });

  it('exports supplier reorder requisition as Excel (.xlsx) and CSV', async () => {
    const service = new ReorderSuggestionsService(createMockPrisma() as never);
    const xlsx = await service.exportWorkbook();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet('پیشنهاد خرید از تأمین‌کننده');
    expect(sheet?.rowCount).toBe(3);

    const csv = await service.exportCsv();
    expect(csv).toContain('پخش لوازم مرکزی');
    expect(csv).toContain('لنت ترمز ۲۰۶');
  });
});
