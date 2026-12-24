import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../../prisma.service';
import { writeAudit } from '../../common/audit/audit-log';
import {
  extractExcelRows,
  normalizeFaDigits,
  normalizeLookupKey,
  parseDelimitedText,
  suggestReorderQuantity,
  type ParsedExcelRow,
} from '../../common/inventory/excel-parse';

export type ExcelExportScope = 'all' | 'low' | 'filtered';

export type ExcelExportFilters = {
  scope?: ExcelExportScope;
  q?: string;
  brandId?: string;
  supplierId?: string;
  categoryId?: string;
};

export type ImportPreviewInput = {
  fileBase64?: string;
  csvText?: string;
  fileName?: string;
};

export type ImportApplyRow = {
  rowNumber?: number;
  itemId?: string;
  barcode?: string;
  code?: string;
  productName?: string;
  brandName?: string;
  categoryName?: string;
  supplierName?: string;
  salePrice?: number | null;
  purchasePrice?: number | null;
  minStock?: number | null;
  quantity?: number | null;
  notes?: string;
};

export type ImportApplyInput = {
  rows: ImportApplyRow[];
  updateSalePrice?: boolean;
  updatePurchasePrice?: boolean;
  updateMinStock?: boolean;
  updateQuantity?: boolean;
  updateSupplier?: boolean;
  updateNotes?: boolean;
  createMissing?: boolean;
  defaultMinStock?: number;
};

export type ImportDiffField = {
  field: 'salePrice' | 'purchasePrice' | 'minStock' | 'quantity' | 'supplierName' | 'notes';
  label: string;
  oldValue: string | number | null;
  newValue: string | number;
  deltaPercent?: number;
};

export type ImportPreviewRow = {
  rowNumber: number;
  status: 'changed' | 'unchanged' | 'unmatched' | 'error';
  matchBy?: 'itemId' | 'barcode' | 'code_brand' | 'name_brand' | 'code' | 'name';
  itemId?: string;
  barcode?: string;
  productName: string;
  brandName: string;
  supplierName: string;
  canCreate: boolean;
  diffs: ImportDiffField[];
  current?: {
    salePrice: number;
    purchasePrice: number;
    minStock: number | null;
    quantity: number;
    supplierName: string;
    notes: string;
  };
  incoming: {
    salePrice: number | null;
    purchasePrice: number | null;
    minStock: number | null;
    quantity: number | null;
    supplierName: string;
    notes: string;
  };
  errors: string[];
};

type InventoryExportRecord = {
  id: string;
  barcode: string;
  quantity: number;
  minStock: number | null;
  purchasePrice: bigint;
  salePrice: bigint;
  notes: string | null;
  product: { id: string; name: string; code: string | null; category?: { id: string; name: string } | null };
  brand: { id: string; name: string } | null;
  supplier: { id: string; name: string } | null;
  location: { code: string; name: string; parent?: { name: string } | null } | null;
  basket: { code: string; name: string } | null;
};

function isUuidLike(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

@Injectable()
export class InventoryExcelService {
  constructor(private readonly prisma: PrismaService) {}

  async exportProductsWorkbook(filters: ExcelExportFilters = {}): Promise<Buffer> {
    const prismaExt = this.prisma as unknown as {
      inventoryItem: { findMany: (args: unknown) => Promise<InventoryExportRecord[]> };
    };
    const where: Record<string, unknown> = { isActive: true };
    if (filters.brandId) where.brandId = filters.brandId;
    if (filters.supplierId) where.supplierId = filters.supplierId;
    if (filters.categoryId) where.product = { categoryId: filters.categoryId };
    if (filters.q && filters.q.trim()) {
      const q = filters.q.trim();
      where.OR = [
        { barcode: { contains: q } },
        { product: { name: { contains: q, mode: 'insensitive' } } },
        { product: { code: { contains: q, mode: 'insensitive' } } },
        { brand: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    let items = await prismaExt.inventoryItem.findMany({
      where,
      include: {
        product: { include: { category: true } },
        brand: true,
        supplier: true,
        location: { include: { parent: true } },
        basket: true,
      },
      orderBy: [{ product: { name: 'asc' } }, { barcode: 'asc' }],
    });

    if (filters.scope === 'low') {
      items = items.filter((item) => item.quantity <= (item.minStock ?? 0));
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'فروشگاه سلیم‌وند';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('کالاها و قیمت‌ها');
    sheet.views = [{ rightToLeft: true, state: 'frozen', ySplit: 1 }];

    const headers = [
      'شناسه قلم',
      'بارکد',
      'کد کالا',
      'نام کالا',
      'برند',
      'دسته‌بندی',
      'تأمین‌کننده',
      'موجودی فعلی',
      'نقطه سفارش (حداقل موجودی)',
      'قیمت خرید (ریال)',
      'قیمت فروش (ریال)',
      'پیشنهاد خرید',
      'قفسه و سبد',
      'یادداشت',
    ];
    sheet.addRow(headers);

    for (const item of items) {
      const locationText = [
        item.location?.parent?.name,
        item.location?.name,
        item.location?.code,
        item.basket?.name,
      ]
        .filter(Boolean)
        .join(' / ');
      const needsReorder = item.quantity <= (item.minStock ?? 0);
      const suggested = needsReorder
        ? suggestReorderQuantity({ currentQty: item.quantity, minStock: item.minStock, soldLast90Days: 0 }).suggestedQty
        : 0;
      sheet.addRow([
        item.id,
        item.barcode,
        item.product.code ?? '',
        item.product.name,
        item.brand?.name ?? '',
        item.product.category?.name ?? '',
        item.supplier?.name ?? '',
        item.quantity,
        item.minStock ?? 0,
        Number(item.purchasePrice),
        Number(item.salePrice),
        suggested,
        locationText,
        item.notes ?? '',
      ]);
    }

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Vazirmatn' };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF143A5C' } };
    headerRow.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    headerRow.height = 30;

    for (let r = 2; r <= sheet.rowCount; r += 1) {
      const row = sheet.getRow(r);
      row.alignment = { vertical: 'middle', horizontal: 'right' };
      row.getCell(8).numFmt = '#,##0';
      row.getCell(9).numFmt = '#,##0';
      row.getCell(10).numFmt = '#,##0';
      row.getCell(11).numFmt = '#,##0';
      row.getCell(12).numFmt = '#,##0';
    }

    const widths = [38, 16, 14, 32, 18, 18, 20, 14, 20, 18, 18, 14, 24, 24];
    widths.forEach((width, idx) => {
      sheet.getColumn(idx + 1).width = width;
    });

    this.appendGuideSheet(workbook);
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  async exportTemplateWorkbook(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'فروشگاه سلیم‌وند';
    const sheet = workbook.addWorksheet('کالاها و قیمت‌ها');
    sheet.views = [{ rightToLeft: true, state: 'frozen', ySplit: 1 }];

    sheet.addRow([
      'شناسه قلم',
      'بارکد',
      'کد کالا',
      'نام کالا',
      'برند',
      'دسته‌بندی',
      'تأمین‌کننده',
      'موجودی فعلی',
      'نقطه سفارش (حداقل موجودی)',
      'قیمت خرید (ریال)',
      'قیمت فروش (ریال)',
      'یادداشت',
    ]);
    sheet.addRow([
      '',
      '6260001000011',
      'BRK-206',
      'لنت ترمز جلو پژو ۲۰۶',
      'امکو',
      'ترمز',
      'پخش لوازم یدکی مرکزی',
      12,
      5,
      1850000,
      2450000,
      'نمونهٔ ردیف برای راهنمایی',
    ]);

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF143A5C' } };
    headerRow.height = 28;
    const widths = [22, 16, 14, 30, 16, 16, 20, 14, 20, 18, 18, 26];
    widths.forEach((width, idx) => {
      sheet.getColumn(idx + 1).width = width;
    });

    this.appendGuideSheet(workbook);
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  private appendGuideSheet(workbook: ExcelJS.Workbook) {
    const guide = workbook.addWorksheet('راهنمای ویرایش و ورود');
    guide.views = [{ rightToLeft: true }];
    guide.addRow(['راهنمای خروجی و ورودی اکسل کالاها و قیمت‌ها — فروشگاه سلیم‌وند']);
    guide.addRow(['۱. برای به‌روزرسانی گروهی قیمت‌ها و نقطه سفارش، ابتدا از همین پنل خروجی اکسل بگیرید.']);
    guide.addRow(['۲. ستون‌های «قیمت فروش (ریال)»، «قیمت خرید (ریال)»، «نقطه سفارش (حداقل موجودی)» و «موجودی فعلی» را در اکسل ویرایش کنید.']);
    guide.addRow(['۳. ستون «شناسه قلم»، «بارکد» یا «کد کالا» را برای تطبیق دقیق با انبار حذف نکنید.']);
    guide.addRow(['۴. پس از بارگذاری فایل در پنل، ابتدا پیش‌نمایش تغییرات را بررسی و سپس دکمه «تأیید و اعمال تغییرات» را بزنید.']);
    guide.addRow(['۵. اعداد فارسی یا انگلیسی و جداکنندهٔ سه‌رقمی مانند ۲٬۴۵۰٬۰۰۰ به‌صورت خودکار پشتیبانی می‌شوند.']);
    guide.getRow(1).font = { bold: true, size: 13 };
    guide.getColumn(1).width = 95;
  }

  async previewImport(input: ImportPreviewInput) {
    const parsedRows = await this.parseUploadedFile(input);
    if (!parsedRows.length) {
      throw new BadRequestException('هیچ ردیف داده‌ای در فایل یافت نشد');
    }
    if (parsedRows.length > 3000) {
      throw new BadRequestException('حداکثر ۳۰۰۰ ردیف در هر نوبت ورود اکسل مجاز است');
    }

    const prismaExt = this.prisma as unknown as {
      inventoryItem: { findMany: (args: unknown) => Promise<InventoryExportRecord[]> };
      supplier?: { findMany: (args: unknown) => Promise<Array<{ id: string; name: string }>> };
    };
    const [items, suppliers] = await Promise.all([
      prismaExt.inventoryItem.findMany({
        where: { isActive: true },
        include: {
          product: { include: { category: true } },
          brand: true,
          supplier: true,
          location: true,
          basket: true,
        },
      }),
      prismaExt.supplier?.findMany
        ? prismaExt.supplier.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, name: true } })
        : Promise.resolve([]),
    ]);

    const supplierByKey = new Map<string, { id: string; name: string }>();
    for (const s of suppliers) supplierByKey.set(normalizeLookupKey(s.name), s);

    // Build fast multi-key indexes for deterministic matching
    const byId = new Map<string, InventoryExportRecord>();
    const byBarcode = new Map<string, InventoryExportRecord>();
    const byCodeBrand = new Map<string, InventoryExportRecord>();
    const byNameBrand = new Map<string, InventoryExportRecord>();
    const byCode = new Map<string, InventoryExportRecord | null>();
    const byName = new Map<string, InventoryExportRecord | null>();

    for (const item of items) {
      byId.set(item.id, item);
      byBarcode.set(normalizeFaDigits(item.barcode).trim(), item);
      const codeKey = normalizeLookupKey(item.product.code);
      const nameKey = normalizeLookupKey(item.product.name);
      const brandKey = normalizeLookupKey(item.brand?.name);
      if (codeKey && brandKey) byCodeBrand.set(`${codeKey}||${brandKey}`, item);
      if (nameKey && brandKey) byNameBrand.set(`${nameKey}||${brandKey}`, item);
      if (codeKey) byCode.set(codeKey, byCode.has(codeKey) ? null : item);
      if (nameKey) byName.set(nameKey, byName.has(nameKey) ? null : item);
    }

    const previewRows: ImportPreviewRow[] = [];
    let changedCount = 0;
    let unchangedCount = 0;
    let unmatchedCount = 0;
    let errorCount = 0;
    let creatableCount = 0;
    let salePriceChangeCount = 0;
    let purchasePriceChangeCount = 0;
    let minStockChangeCount = 0;

    for (const row of parsedRows) {
      if (row.errors.length > 0) {
        errorCount += 1;
        previewRows.push({
          rowNumber: row.rowNumber,
          status: 'error',
          productName: row.productName,
          brandName: row.brandName,
          supplierName: row.supplierName,
          canCreate: false,
          diffs: [],
          incoming: {
            salePrice: row.salePrice,
            purchasePrice: row.purchasePrice,
            minStock: row.minStock,
            quantity: row.quantity,
            supplierName: row.supplierName,
            notes: row.notes,
          },
          errors: row.errors,
        });
        continue;
      }

      const matched = this.matchRow(row, {
        byId,
        byBarcode,
        byCodeBrand,
        byNameBrand,
        byCode,
        byName,
      });

      if (!matched) {
        unmatchedCount += 1;
        const canCreate = Boolean(row.productName && (row.salePrice !== null || row.purchasePrice !== null));
        if (canCreate) creatableCount += 1;
        previewRows.push({
          rowNumber: row.rowNumber,
          status: 'unmatched',
          productName: row.productName || row.code || row.barcode,
          brandName: row.brandName,
          supplierName: row.supplierName,
          canCreate,
          diffs: [],
          incoming: {
            salePrice: row.salePrice,
            purchasePrice: row.purchasePrice,
            minStock: row.minStock,
            quantity: row.quantity,
            supplierName: row.supplierName,
            notes: row.notes,
          },
          errors: [],
        });
        continue;
      }

      const diffs: ImportDiffField[] = [];
      const currentSale = Number(matched.item.salePrice);
      const currentPurchase = Number(matched.item.purchasePrice);
      const currentSupplierName = matched.item.supplier?.name ?? '';
      const currentNotes = matched.item.notes ?? '';

      if (row.salePrice !== null && row.salePrice !== currentSale) {
        const deltaPercent =
          currentSale > 0 ? Math.round(((row.salePrice - currentSale) / currentSale) * 1000) / 10 : undefined;
        diffs.push({
          field: 'salePrice',
          label: 'قیمت فروش',
          oldValue: currentSale,
          newValue: row.salePrice,
          ...(deltaPercent !== undefined ? { deltaPercent } : {}),
        });
        salePriceChangeCount += 1;
      }
      if (row.purchasePrice !== null && row.purchasePrice !== currentPurchase) {
        const deltaPercent =
          currentPurchase > 0
            ? Math.round(((row.purchasePrice - currentPurchase) / currentPurchase) * 1000) / 10
            : undefined;
        diffs.push({
          field: 'purchasePrice',
          label: 'قیمت خرید',
          oldValue: currentPurchase,
          newValue: row.purchasePrice,
          ...(deltaPercent !== undefined ? { deltaPercent } : {}),
        });
        purchasePriceChangeCount += 1;
      }
      if (row.minStock !== null && row.minStock !== (matched.item.minStock ?? 0)) {
        diffs.push({
          field: 'minStock',
          label: 'نقطه سفارش',
          oldValue: matched.item.minStock ?? 0,
          newValue: row.minStock,
        });
        minStockChangeCount += 1;
      }
      if (row.quantity !== null && row.quantity !== matched.item.quantity) {
        diffs.push({
          field: 'quantity',
          label: 'موجودی انبار',
          oldValue: matched.item.quantity,
          newValue: row.quantity,
        });
      }
      if (row.supplierName) {
        const resolvedSup = supplierByKey.get(normalizeLookupKey(row.supplierName));
        if (resolvedSup && resolvedSup.id !== matched.item.supplier?.id) {
          diffs.push({
            field: 'supplierName',
            label: 'تأمین‌کننده',
            oldValue: currentSupplierName || '—',
            newValue: resolvedSup.name,
          });
        }
      }
      if (row.notes && row.notes !== currentNotes) {
        diffs.push({
          field: 'notes',
          label: 'یادداشت',
          oldValue: currentNotes || '—',
          newValue: row.notes,
        });
      }

      const isChanged = diffs.length > 0;
      if (isChanged) changedCount += 1;
      else unchangedCount += 1;

      previewRows.push({
        rowNumber: row.rowNumber,
        status: isChanged ? 'changed' : 'unchanged',
        matchBy: matched.matchBy,
        itemId: matched.item.id,
        barcode: matched.item.barcode,
        productName: matched.item.product.name,
        brandName: matched.item.brand?.name ?? '',
        supplierName: currentSupplierName,
        canCreate: false,
        diffs,
        current: {
          salePrice: currentSale,
          purchasePrice: currentPurchase,
          minStock: matched.item.minStock,
          quantity: matched.item.quantity,
          supplierName: currentSupplierName,
          notes: currentNotes,
        },
        incoming: {
          salePrice: row.salePrice,
          purchasePrice: row.purchasePrice,
          minStock: row.minStock,
          quantity: row.quantity,
          supplierName: row.supplierName,
          notes: row.notes,
        },
        errors: [],
      });
    }

    return {
      ok: true,
      data: {
        totalRows: parsedRows.length,
        matchedCount: changedCount + unchangedCount,
        changedCount,
        unchangedCount,
        unmatchedCount,
        creatableCount,
        errorCount,
        salePriceChangeCount,
        purchasePriceChangeCount,
        minStockChangeCount,
        rows: previewRows,
      },
    };
  }

  async applyImport(input: ImportApplyInput, actor: { userId?: string; ip?: string }) {
    const rows = Array.isArray(input.rows) ? input.rows : [];
    if (!rows.length) throw new BadRequestException('هیچ ردیفی برای ارسال تغییرات انتخاب نشده است');
    if (rows.length > 3000) throw new BadRequestException('حداکثر ۳۰۰۰ ردیف در هر نوبت مجاز است');

    const updateSalePrice = input.updateSalePrice !== false;
    const updatePurchasePrice = input.updatePurchasePrice !== false;
    const updateMinStock = input.updateMinStock !== false;
    const updateQuantity = Boolean(input.updateQuantity);
    const updateSupplier = input.updateSupplier !== false;
    const updateNotes = Boolean(input.updateNotes);
    const createMissing = Boolean(input.createMissing);
    const defaultMinStock =
      input.defaultMinStock !== undefined && Number.isFinite(Number(input.defaultMinStock))
        ? Math.max(0, Math.round(Number(input.defaultMinStock)))
        : 0;

    const prismaExt = this.prisma as unknown as {
      inventoryItem: {
        findMany: (args: unknown) => Promise<InventoryExportRecord[]>;
        update: (args: unknown) => Promise<unknown>;
        create: (args: unknown) => Promise<unknown>;
      };
      product: {
        create: (args: unknown) => Promise<{ id: string }>;
      };
      brand?: {
        findMany: (args: unknown) => Promise<Array<{ id: string; name: string }>>;
        create: (args: unknown) => Promise<{ id: string; name: string }>;
      };
      supplier?: {
        findMany: (args: unknown) => Promise<Array<{ id: string; name: string }>>;
      };
      inventoryPriceHistory?: { create: (args: unknown) => Promise<unknown> };
      inventoryTransaction?: { create: (args: unknown) => Promise<unknown> };
      $transaction: <T>(cb: (tx: unknown) => Promise<T>) => Promise<T>;
    };

    const [items, suppliers, brands, defaultCategory] = await Promise.all([
      prismaExt.inventoryItem.findMany({
        where: { isActive: true },
        include: { product: true, brand: true, supplier: true, location: true, basket: true },
      }),
      prismaExt.supplier?.findMany
        ? prismaExt.supplier.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, name: true } })
        : Promise.resolve([]),
      prismaExt.brand?.findMany
        ? prismaExt.brand.findMany({ select: { id: true, name: true } })
        : Promise.resolve([]),
      (this.prisma as unknown as { category?: { findFirst: (args: unknown) => Promise<{ id: string } | null> } })
        .category?.findFirst
        ? (this.prisma as unknown as { category: { findFirst: (args: unknown) => Promise<{ id: string } | null> } }).category.findFirst({
            orderBy: { sort: 'asc' },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    const byId = new Map<string, InventoryExportRecord>();
    const byBarcode = new Map<string, InventoryExportRecord>();
    const byCodeBrand = new Map<string, InventoryExportRecord>();
    const byNameBrand = new Map<string, InventoryExportRecord>();
    const byCode = new Map<string, InventoryExportRecord | null>();
    const byName = new Map<string, InventoryExportRecord | null>();
    for (const item of items) {
      byId.set(item.id, item);
      byBarcode.set(normalizeFaDigits(item.barcode).trim(), item);
      const ck = normalizeLookupKey(item.product.code);
      const nk = normalizeLookupKey(item.product.name);
      const bk = normalizeLookupKey(item.brand?.name);
      if (ck && bk) byCodeBrand.set(`${ck}||${bk}`, item);
      if (nk && bk) byNameBrand.set(`${nk}||${bk}`, item);
      if (ck) byCode.set(ck, byCode.has(ck) ? null : item);
      if (nk) byName.set(nk, byName.has(nk) ? null : item);
    }

    const supplierByKey = new Map(suppliers.map((s) => [normalizeLookupKey(s.name), s]));
    const brandByKey = new Map(brands.map((b) => [normalizeLookupKey(b.name), b]));

    let updatedCount = 0;
    let createdCount = 0;
    let skippedCount = 0;
    let priceChangesCount = 0;
    const errors: string[] = [];

    const now = new Date();
    const generateBarcode = () => `626${randomBytes(5).readUIntBE(0, 5).toString().padStart(12, '0').slice(0, 10)}`;

    const runInTx = async (tx: Record<string, unknown>) => {
      const txExt = tx as unknown as typeof prismaExt;
      for (const rawRow of rows) {
        const parsed: ParsedExcelRow = {
          rowNumber: Number(rawRow.rowNumber ?? 0),
          itemId: String(rawRow.itemId ?? '').trim(),
          barcode: normalizeFaDigits(rawRow.barcode).trim(),
          code: normalizeFaDigits(rawRow.code).trim(),
          productName: String(rawRow.productName ?? '').trim(),
          brandName: String(rawRow.brandName ?? '').trim(),
          categoryName: String(rawRow.categoryName ?? '').trim(),
          supplierName: String(rawRow.supplierName ?? '').trim(),
          quantity: rawRow.quantity !== undefined && rawRow.quantity !== null ? Math.max(0, Math.round(Number(rawRow.quantity))) : null,
          minStock: rawRow.minStock !== undefined && rawRow.minStock !== null ? Math.max(0, Math.round(Number(rawRow.minStock))) : null,
          purchasePrice: rawRow.purchasePrice !== undefined && rawRow.purchasePrice !== null ? Math.max(0, Math.round(Number(rawRow.purchasePrice))) : null,
          salePrice: rawRow.salePrice !== undefined && rawRow.salePrice !== null ? Math.max(0, Math.round(Number(rawRow.salePrice))) : null,
          notes: String(rawRow.notes ?? '').trim(),
          errors: [],
        };

        const matched = this.matchRow(parsed, {
          byId,
          byBarcode,
          byCodeBrand,
          byNameBrand,
          byCode,
          byName,
        });

        if (matched) {
          const existing = matched.item;
          const currentSale = BigInt(existing.salePrice);
          const currentPurchase = BigInt(existing.purchasePrice);
          const nextSale =
            updateSalePrice && parsed.salePrice !== null ? BigInt(parsed.salePrice) : currentSale;
          const nextPurchase =
            updatePurchasePrice && parsed.purchasePrice !== null
              ? BigInt(parsed.purchasePrice)
              : currentPurchase;
          const nextMinStock =
            updateMinStock && parsed.minStock !== null ? parsed.minStock : existing.minStock;
          const nextQty =
            updateQuantity && parsed.quantity !== null ? parsed.quantity : existing.quantity;
          const nextSupplier =
            updateSupplier && parsed.supplierName
              ? supplierByKey.get(normalizeLookupKey(parsed.supplierName))
              : undefined;
          const nextNotes = updateNotes && parsed.notes ? parsed.notes : existing.notes;

          const saleChanged = nextSale !== currentSale;
          const purchaseChanged = nextPurchase !== currentPurchase;
          const minStockChanged = nextMinStock !== existing.minStock;
          const qtyChanged = nextQty !== existing.quantity;
          const supplierChanged = Boolean(nextSupplier && nextSupplier.id !== existing.supplier?.id);
          const notesChanged = nextNotes !== existing.notes;

          if (!saleChanged && !purchaseChanged && !minStockChanged && !qtyChanged && !supplierChanged && !notesChanged) {
            skippedCount += 1;
            continue;
          }

          await txExt.inventoryItem.update({
            where: { id: existing.id },
            data: {
              ...(saleChanged ? { salePrice: nextSale, priceUpdatedAt: now } : {}),
              ...(purchaseChanged ? { purchasePrice: nextPurchase } : {}),
              ...(minStockChanged ? { minStock: nextMinStock } : {}),
              ...(supplierChanged && nextSupplier ? { supplierId: nextSupplier.id } : {}),
              ...(notesChanged ? { notes: nextNotes } : {}),
            },
          });

          if (saleChanged) {
            priceChangesCount += 1;
            await txExt.inventoryPriceHistory?.create({
              data: {
                itemId: existing.id,
                oldSalePrice: currentSale,
                newSalePrice: nextSale,
                userId: actor.userId ?? null,
                source: 'excel_import',
              },
            });
          }

          if (qtyChanged) {
            await txExt.inventoryItem.update({
              where: { id: existing.id },
              data: { quantity: nextQty },
            });
            if (actor.userId) {
              await txExt.inventoryTransaction?.create({
                data: {
                  itemId: existing.id,
                  type: 'adjustment',
                  quantityChange: nextQty - existing.quantity,
                  quantityAfter: nextQty,
                  reason: 'به‌روزرسانی موجودی از طریق ورود اکسل',
                  userId: actor.userId,
                },
              });
            }
          }

          updatedCount += 1;
        } else if (createMissing && parsed.productName) {
          try {
            let brandId: string | null = null;
            if (parsed.brandName) {
              const bk = normalizeLookupKey(parsed.brandName);
              const foundBrand = brandByKey.get(bk);
              if (foundBrand) {
                brandId = foundBrand.id;
              } else if (txExt.brand?.create) {
                const createdBrand = await txExt.brand.create({ data: { name: parsed.brandName } });
                brandByKey.set(bk, createdBrand);
                brandId = createdBrand.id;
              }
            }
            const createdProduct = await txExt.product.create({
              data: {
                name: parsed.productName,
                code: parsed.code || `P-${Date.now().toString().slice(-6)}`,
                categoryId: defaultCategory?.id ?? undefined,
                status: 'active',
              },
            });
            const barcode = parsed.barcode || generateBarcode();
            const createdItem = await txExt.inventoryItem.create({
              data: {
                productId: createdProduct.id,
                brandId,
                barcode,
                quantity: parsed.quantity ?? 0,
                minStock: parsed.minStock ?? defaultMinStock,
                purchasePrice: BigInt(parsed.purchasePrice ?? 0),
                salePrice: BigInt(parsed.salePrice ?? 0),
                supplierId: parsed.supplierName
                  ? (supplierByKey.get(normalizeLookupKey(parsed.supplierName))?.id ?? null)
                  : null,
                notes: parsed.notes || null,
                priceUpdatedAt: now,
                isActive: true,
              },
            });
            createdCount += 1;
            byId.set(String((createdItem as { id: string }).id), {
              id: String((createdItem as { id: string }).id),
              barcode,
              quantity: parsed.quantity ?? 0,
              minStock: parsed.minStock ?? defaultMinStock,
              purchasePrice: BigInt(parsed.purchasePrice ?? 0),
              salePrice: BigInt(parsed.salePrice ?? 0),
              notes: parsed.notes || null,
              product: { id: createdProduct.id, name: parsed.productName, code: parsed.code || null },
              brand: brandId ? { id: brandId, name: parsed.brandName } : null,
              supplier: null,
              location: null,
              basket: null,
            });
          } catch (err) {
            errors.push(
              `ردیف ${parsed.rowNumber || '—'} (${parsed.productName}): ${(err as Error).message}`,
            );
          }
        } else {
          skippedCount += 1;
        }
      }

      if (actor.userId && (updatedCount > 0 || createdCount > 0)) {
        await writeAudit(tx as never, {
          userId: actor.userId,
          action: 'excel_import',
          entityType: 'inventory',
          after: {
            updatedCount,
            createdCount,
            priceChangesCount,
            skippedCount,
            totalRows: rows.length,
          },
          ip: actor.ip,
        });
      }
    };

    await prismaExt.$transaction((tx) => runInTx(tx as Record<string, unknown>));

    return {
      ok: true,
      data: {
        updatedCount,
        createdCount,
        skippedCount,
        priceChangesCount,
        errors,
      },
    };
  }

  private matchRow(
    row: ParsedExcelRow,
    idx: {
      byId: Map<string, InventoryExportRecord>;
      byBarcode: Map<string, InventoryExportRecord>;
      byCodeBrand: Map<string, InventoryExportRecord>;
      byNameBrand: Map<string, InventoryExportRecord>;
      byCode: Map<string, InventoryExportRecord | null>;
      byName: Map<string, InventoryExportRecord | null>;
    },
  ): { item: InventoryExportRecord; matchBy: ImportPreviewRow['matchBy'] } | null {
    if (row.itemId && isUuidLike(row.itemId)) {
      const found = idx.byId.get(row.itemId);
      if (found) return { item: found, matchBy: 'itemId' };
    }
    if (row.barcode) {
      const found = idx.byBarcode.get(row.barcode);
      if (found) return { item: found, matchBy: 'barcode' };
    }
    const codeKey = normalizeLookupKey(row.code);
    const nameKey = normalizeLookupKey(row.productName);
    const brandKey = normalizeLookupKey(row.brandName);
    if (codeKey && brandKey) {
      const found = idx.byCodeBrand.get(`${codeKey}||${brandKey}`);
      if (found) return { item: found, matchBy: 'code_brand' };
    }
    if (nameKey && brandKey) {
      const found = idx.byNameBrand.get(`${nameKey}||${brandKey}`);
      if (found) return { item: found, matchBy: 'name_brand' };
    }
    if (codeKey) {
      const found = idx.byCode.get(codeKey);
      if (found) return { item: found, matchBy: 'code' };
    }
    if (nameKey) {
      const found = idx.byName.get(nameKey);
      if (found) return { item: found, matchBy: 'name' };
    }
    return null;
  }

  private async parseUploadedFile(input: ImportPreviewInput): Promise<ParsedExcelRow[]> {
    const fileName = String(input.fileName ?? '').toLowerCase();
    if (input.csvText && input.csvText.trim()) {
      return extractExcelRows(parseDelimitedText(input.csvText));
    }
    if (!input.fileBase64 || !input.fileBase64.trim()) {
      throw new BadRequestException('لطفاً یک فایل اکسل (.xlsx) یا CSV انتخاب کنید');
    }
    const cleaned = input.fileBase64.includes(',')
      ? input.fileBase64.slice(input.fileBase64.indexOf(',') + 1)
      : input.fileBase64;
    const buffer = Buffer.from(cleaned, 'base64');
    if (!buffer.length) throw new BadRequestException('فایل بارگذاری‌شده خالی است');
    if (buffer.length > 15 * 1024 * 1024) {
      throw new BadRequestException('حجم فایل اکسل نباید بیشتر از ۱۵ مگابایت باشد');
    }

    const isCsv = fileName.endsWith('.csv') || (!fileName.endsWith('.xlsx') && !fileName.endsWith('.xls') && !fileName);
    if (fileName.endsWith('.csv')) {
      return extractExcelRows(parseDelimitedText(buffer.toString('utf8')));
    }

    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
      const sheet =
        workbook.getWorksheet('کالاها و قیمت‌ها') ??
        workbook.worksheets.find((ws) => ws.name !== 'راهنمای ویرایش و ورود') ??
        workbook.worksheets[0];
      if (!sheet) throw new BadRequestException('برگهٔ معتبری در فایل اکسل یافت نشد');
      const matrix: unknown[][] = [];
      sheet.eachRow({ includeEmpty: false }, (row) => {
        const values = Array.isArray(row.values) ? row.values.slice(1) : [];
        matrix.push(
          values.map((cell) => {
            if (cell && typeof cell === 'object' && 'text' in cell) return (cell as { text: unknown }).text;
            if (cell && typeof cell === 'object' && 'result' in cell) return (cell as { result: unknown }).result;
            return cell;
          }),
        );
      });
      return extractExcelRows(matrix);
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      if (isCsv) {
        return extractExcelRows(parseDelimitedText(buffer.toString('utf8')));
      }
      throw new BadRequestException('خواندن فایل اکسل ناموفق بود؛ لطفاً فرمت .xlsx یا CSV استاندارد بارگذاری کنید');
    }
  }

  /** Throws not found helper kept for consistency when needed. */
  assertFound(condition: unknown, message: string): void {
    if (!condition) throw new NotFoundException(message);
  }
}
