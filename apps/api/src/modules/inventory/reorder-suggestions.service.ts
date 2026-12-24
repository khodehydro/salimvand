import { BadRequestException, Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../../prisma.service';
import {
  suggestReorderQuantity,
  type ReorderCoverageMode,
} from '../../common/inventory/excel-parse';

export type ReorderQueryFilters = {
  supplierId?: string;
  brandId?: string;
  coverage?: ReorderCoverageMode;
  includeNearReorder?: boolean;
};

type RawStockItem = {
  id: string;
  barcode: string;
  quantity: number;
  minStock: number | null;
  purchasePrice: bigint;
  salePrice: bigint;
  supplierId: string | null;
  supplier: { id: string; name: string; phone: string | null; mobile: string | null } | null;
  brand: { id: string; name: string } | null;
  location: { code: string; name: string; parent?: { name: string } | null } | null;
  basket: { code: string; name: string } | null;
  product: { id: string; name: string; code: string | null; partNumber: string | null };
};

export type ReorderSuggestionItem = {
  itemId: string;
  productId: string;
  productName: string;
  productCode: string | null;
  partNumber: string | null;
  brandId: string | null;
  brandName: string;
  barcode: string;
  locationLabel: string;
  currentQty: number;
  minStock: number;
  soldLast90Days: number;
  urgency: 'out_of_stock' | 'critical' | 'low';
  suggestedQty: number;
  estimatedUnitPrice: number;
  estimatedTotalCost: number;
  supplierId: string | null;
  supplierName: string;
  supplierSource: 'assigned' | 'last_purchase' | 'brand_history' | 'unassigned';
  lastPurchasePrice: number | null;
};

export type ReorderSupplierGroup = {
  supplierId: string | null;
  supplierName: string;
  supplierPhone: string | null;
  supplierMobile: string | null;
  supplierSource: 'assigned' | 'last_purchase' | 'brand_history' | 'unassigned';
  itemCount: number;
  urgentCount: number;
  totalSuggestedQty: number;
  estimatedTotalCost: number;
  items: ReorderSuggestionItem[];
};

function csvCell(value: unknown): string {
  const text = String(value ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

@Injectable()
export class ReorderSuggestionsService {
  constructor(private readonly prisma: PrismaService) {}

  async suggestions(filters: ReorderQueryFilters = {}) {
    const coverage: ReorderCoverageMode =
      filters.coverage === 'min_only' || filters.coverage === 'monthly'
        ? filters.coverage
        : 'standard';

    const prismaExt = this.prisma as unknown as {
      inventoryItem: { findMany: (args: unknown) => Promise<RawStockItem[]> };
      invoiceItem?: { groupBy: (args: unknown) => Promise<Array<{ inventoryItemId: string; _sum: { quantity: number | null } }>> };
      purchaseInvoiceItem?: {
        findMany: (args: unknown) => Promise<
          Array<{
            inventoryItemId: string;
            unitPrice: bigint | number;
            inventoryItem?: { brandId: string | null } | null;
            invoice: {
              supplierId: string;
              supplierName: string;
              supplier?: { id: string; name: string; phone: string | null; mobile: string | null } | null;
            };
          }>
        >;
      };
      supplier?: {
        findMany: (args: unknown) => Promise<Array<{ id: string; name: string; phone: string | null; mobile: string | null }>>;
      };
    };

    const itemWhere: Record<string, unknown> = { isActive: true };
    if (filters.brandId) itemWhere.brandId = filters.brandId;
    if (filters.supplierId) itemWhere.supplierId = filters.supplierId;

    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

    const [allItems, salesGroups, recentPurchases, allSuppliers] = await Promise.all([
      prismaExt.inventoryItem.findMany({
        where: itemWhere,
        include: {
          supplier: { select: { id: true, name: true, phone: true, mobile: true } },
          brand: { select: { id: true, name: true } },
          location: { include: { parent: true } },
          basket: true,
          product: { select: { id: true, name: true, code: true, partNumber: true } },
        },
        orderBy: [{ quantity: 'asc' }, { id: 'asc' }],
      }),
      prismaExt.invoiceItem?.groupBy
        ? prismaExt.invoiceItem.groupBy({
            by: ['inventoryItemId'],
            where: { invoice: { status: 'issued', issuedAt: { gte: ninetyDaysAgo } } },
            _sum: { quantity: true },
          })
        : Promise.resolve([]),
      prismaExt.purchaseInvoiceItem?.findMany
        ? prismaExt.purchaseInvoiceItem.findMany({
            orderBy: { invoice: { issuedAt: 'desc' } },
            take: 800,
            select: {
              inventoryItemId: true,
              unitPrice: true,
              inventoryItem: { select: { brandId: true } },
              invoice: {
                select: {
                  supplierId: true,
                  supplierName: true,
                  supplier: { select: { id: true, name: true, phone: true, mobile: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
      prismaExt.supplier?.findMany
        ? prismaExt.supplier.findMany({
            where: { isActive: true, deletedAt: null },
            select: { id: true, name: true, phone: true, mobile: true },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    const sold90Map = new Map<string, number>();
    for (const row of salesGroups) {
      sold90Map.set(row.inventoryItemId, Number(row._sum?.quantity ?? 0));
    }

    const lastPurchaseByItem = new Map<
      string,
      { unitPrice: number; supplierId: string; supplierName: string; phone: string | null; mobile: string | null }
    >();
    const brandSupplierVotes = new Map<
      string,
      Map<string, { supplierId: string; supplierName: string; phone: string | null; mobile: string | null; count: number }>
    >();

    for (const row of recentPurchases) {
      const unitPrice = Number(row.unitPrice ?? 0);
      const sup = row.invoice?.supplier;
      const supplierId = row.invoice?.supplierId;
      const supplierName = sup?.name ?? row.invoice?.supplierName ?? 'تأمین‌کننده';
      if (!lastPurchaseByItem.has(row.inventoryItemId) && supplierId) {
        lastPurchaseByItem.set(row.inventoryItemId, {
          unitPrice,
          supplierId,
          supplierName,
          phone: sup?.phone ?? null,
          mobile: sup?.mobile ?? null,
        });
      }
      const brandId = row.inventoryItem?.brandId;
      if (brandId && supplierId) {
        const votes = brandSupplierVotes.get(brandId) ?? new Map();
        const cur = votes.get(supplierId) ?? {
          supplierId,
          supplierName,
          phone: sup?.phone ?? null,
          mobile: sup?.mobile ?? null,
          count: 0,
        };
        cur.count += 1;
        votes.set(supplierId, cur);
        brandSupplierVotes.set(brandId, votes);
      }
    }

    const bestSupplierByBrand = new Map<
      string,
      { supplierId: string; supplierName: string; phone: string | null; mobile: string | null }
    >();
    for (const [brandId, votes] of brandSupplierVotes.entries()) {
      const sorted = [...votes.values()].sort((a, b) => b.count - a.count);
      if (sorted[0]) bestSupplierByBrand.set(brandId, sorted[0]);
    }

    const candidateItems = allItems.filter((item) => {
      const min = item.minStock ?? 0;
      if (filters.includeNearReorder && min > 0) {
        return item.quantity <= Math.ceil(min * 1.2);
      }
      return item.quantity <= min;
    });

    const urgencyRank = { out_of_stock: 0, critical: 1, low: 2 } as const;
    const suggestions: ReorderSuggestionItem[] = [];

    for (const item of candidateItems) {
      const soldLast90Days = sold90Map.get(item.id) ?? 0;
      const lastPurchase = lastPurchaseByItem.get(item.id);
      const { suggestedQty, urgency } = suggestReorderQuantity({
        currentQty: item.quantity,
        minStock: item.minStock,
        soldLast90Days,
        coverage,
      });

      let supplierId: string | null = null;
      let supplierName = 'تأمین‌کننده تعیین‌نشده';
      let supplierSource: ReorderSuggestionItem['supplierSource'] = 'unassigned';

      if (item.supplier) {
        supplierId = item.supplier.id;
        supplierName = item.supplier.name;
        supplierSource = 'assigned';
      } else if (lastPurchase) {
        supplierId = lastPurchase.supplierId;
        supplierName = lastPurchase.supplierName;
        supplierSource = 'last_purchase';
      } else if (item.brand?.id && bestSupplierByBrand.has(item.brand.id)) {
        const inferred = bestSupplierByBrand.get(item.brand.id)!;
        supplierId = inferred.supplierId;
        supplierName = inferred.supplierName;
        supplierSource = 'brand_history';
      }

      if (filters.supplierId && supplierId !== filters.supplierId) continue;

      const basePurchase = Number(item.purchasePrice ?? 0);
      const lastPrice = lastPurchase && lastPurchase.unitPrice > 0 ? lastPurchase.unitPrice : null;
      const estimatedUnitPrice = lastPrice ?? basePurchase;

      const locationLabel = [
        item.location?.parent?.name,
        item.location?.name,
        item.location?.code,
        item.basket?.name,
      ]
        .filter(Boolean)
        .join(' / ');

      suggestions.push({
        itemId: item.id,
        productId: item.product.id,
        productName: item.product.name,
        productCode: item.product.code ?? null,
        partNumber: item.product.partNumber ?? null,
        brandId: item.brand?.id ?? null,
        brandName: item.brand?.name ?? 'بدون برند',
        barcode: item.barcode,
        locationLabel,
        currentQty: item.quantity,
        minStock: item.minStock ?? 0,
        soldLast90Days,
        urgency,
        suggestedQty,
        estimatedUnitPrice,
        estimatedTotalCost: suggestedQty * estimatedUnitPrice,
        supplierId,
        supplierName,
        supplierSource,
        lastPurchasePrice: lastPrice,
      });
    }

    suggestions.sort((a, b) => {
      if (urgencyRank[a.urgency] !== urgencyRank[b.urgency]) {
        return urgencyRank[a.urgency] - urgencyRank[b.urgency];
      }
      return b.estimatedTotalCost - a.estimatedTotalCost || a.productName.localeCompare(b.productName, 'fa');
    });

    // Group by supplier
    const supplierMetaById = new Map(allSuppliers.map((s) => [s.id, s]));
    const groupMap = new Map<string, ReorderSupplierGroup>();
    for (const item of suggestions) {
      const key = item.supplierId ?? '__unassigned__';
      const supMeta = item.supplierId ? supplierMetaById.get(item.supplierId) : undefined;
      const existing = groupMap.get(key) ?? {
        supplierId: item.supplierId,
        supplierName: item.supplierName,
        supplierPhone: supMeta?.phone ?? null,
        supplierMobile: supMeta?.mobile ?? null,
        supplierSource: item.supplierSource,
        itemCount: 0,
        urgentCount: 0,
        totalSuggestedQty: 0,
        estimatedTotalCost: 0,
        items: [],
      };
      existing.itemCount += 1;
      if (item.urgency === 'out_of_stock' || item.urgency === 'critical') existing.urgentCount += 1;
      existing.totalSuggestedQty += item.suggestedQty;
      existing.estimatedTotalCost += item.estimatedTotalCost;
      existing.items.push(item);
      groupMap.set(key, existing);
    }

    const groups = [...groupMap.values()].sort((a, b) => {
      if (a.supplierId === null && b.supplierId !== null) return 1;
      if (b.supplierId === null && a.supplierId !== null) return -1;
      return b.estimatedTotalCost - a.estimatedTotalCost || b.urgentCount - a.urgentCount;
    });

    return {
      ok: true,
      data: {
        coverage,
        generatedAt: new Date().toISOString(),
        summary: {
          totalItems: suggestions.length,
          outOfStockCount: suggestions.filter((s) => s.urgency === 'out_of_stock').length,
          criticalCount: suggestions.filter((s) => s.urgency === 'critical').length,
          lowCount: suggestions.filter((s) => s.urgency === 'low').length,
          totalSuggestedQty: suggestions.reduce((sum, s) => sum + s.suggestedQty, 0),
          totalEstimatedCost: suggestions.reduce((sum, s) => sum + s.estimatedTotalCost, 0),
          supplierCount: groups.filter((g) => g.supplierId !== null).length,
          unassignedCount: suggestions.filter((s) => s.supplierId === null).length,
        },
        groups,
        suppliers: allSuppliers,
        items: suggestions,
      },
    };
  }

  async exportWorkbook(filters: ReorderQueryFilters = {}): Promise<Buffer> {
    const { data } = await this.suggestions(filters);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'فروشگاه سلیم‌وند';
    const sheet = workbook.addWorksheet('پیشنهاد خرید از تأمین‌کننده');
    sheet.views = [{ rightToLeft: true, state: 'frozen', ySplit: 1 }];

    sheet.addRow([
      'تأمین‌کننده',
      'نام کالا',
      'برند',
      'کد کالا',
      'بارکد',
      'موجودی فعلی',
      'نقطه سفارش',
      'فروش ۹۰ روز اخیر',
      'اولویت',
      'تعداد پیشنهادی خرید',
      'آخرین قیمت خرید (ریال)',
      'برآورد مبلغ خرید (ریال)',
      'مکان انبار',
    ]);

    const urgencyFa = { out_of_stock: 'ناموجود (بحرانی)', critical: 'فوری', low: 'زیر نقطه سفارش' };
    for (const group of data.groups) {
      for (const item of group.items) {
        sheet.addRow([
          group.supplierName,
          item.productName,
          item.brandName,
          item.productCode ?? '',
          item.barcode,
          item.currentQty,
          item.minStock,
          item.soldLast90Days,
          urgencyFa[item.urgency],
          item.suggestedQty,
          item.estimatedUnitPrice,
          item.estimatedTotalCost,
          item.locationLabel,
        ]);
      }
    }

    const header = sheet.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF143A5C' } };
    header.alignment = { vertical: 'middle', horizontal: 'right' };
    header.height = 30;

    const widths = [24, 30, 16, 14, 16, 12, 12, 15, 16, 16, 18, 18, 22];
    widths.forEach((w, idx) => {
      sheet.getColumn(idx + 1).width = w;
    });

    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  async exportCsv(filters: ReorderQueryFilters = {}): Promise<string> {
    const { data } = await this.suggestions(filters);
    const urgencyFa = { out_of_stock: 'ناموجود (بحرانی)', critical: 'فوری', low: 'زیر نقطه سفارش' };
    return [
      [
        'تأمین‌کننده',
        'نام کالا',
        'برند',
        'کد کالا',
        'بارکد',
        'موجودی فعلی',
        'نقطه سفارش',
        'اولویت',
        'تعداد پیشنهادی',
        'قیمت خرید برآوردی',
        'برآورد کل (ریال)',
      ]
        .map(csvCell)
        .join(','),
      ...data.items.map((item) =>
        [
          item.supplierName,
          item.productName,
          item.brandName,
          item.productCode ?? '',
          item.barcode,
          item.currentQty,
          item.minStock,
          urgencyFa[item.urgency],
          item.suggestedQty,
          item.estimatedUnitPrice,
          item.estimatedTotalCost,
        ]
          .map(csvCell)
          .join(','),
      ),
    ].join('\n');
  }

  validateCoverage(raw?: string): ReorderCoverageMode | undefined {
    if (!raw) return undefined;
    if (raw === 'min_only' || raw === 'standard' || raw === 'monthly') return raw;
    throw new BadRequestException('حالت پوشش پیشنهاد خرید نامعتبر است');
  }
}
