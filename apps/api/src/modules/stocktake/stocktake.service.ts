import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { writeAudit } from '../../common/audit/audit-log';
import { toAsciiDigits } from '@salimvand/shared';

@Injectable()
export class StocktakeService {
  constructor(private readonly prisma: PrismaService) {}

  private itemInclude = {
    product: { select: { id: true, name: true, code: true, partNumber: true } },
    brand: { select: { id: true, name: true } },
    location: { select: { id: true, code: true, name: true } },
    basket: { select: { id: true, code: true, name: true } },
  } as const;

  /** Universal mobile/Android barcode lookup: matches a shelf/basket code OR an inventory item barcode/product code/partNumber. */
  async lookupBarcode(rawCode: string) {
    const code = toAsciiDigits(String(rawCode ?? '')).trim();
    if (!code) throw new BadRequestException('کد بارکد یا قفسه الزامی است');

    // 1. Check if barcode matches a shelf or basket code
    const locations = await this.prisma.location.findMany({
      where: {
        OR: [
          { code: { equals: code, mode: 'insensitive' } },
          { name: { contains: code, mode: 'insensitive' } },
        ],
      },
      include: {
        parent: { select: { id: true, code: true, name: true } },
        items: { where: { isActive: true }, include: this.itemInclude, orderBy: { barcode: 'asc' } },
        basketItems: { where: { isActive: true }, include: this.itemInclude, orderBy: { barcode: 'asc' } },
      },
      take: 3,
    });
    const exactLoc = locations.find((l) => l.code.toLowerCase() === code.toLowerCase()) ?? locations[0];
    if (exactLoc) {
      const items =
        exactLoc.type === 'basket'
          ? exactLoc.basketItems
          : exactLoc.items;
      return {
        ok: true,
        data: {
          matchType: exactLoc.type === 'basket' ? ('basket' as const) : ('location' as const),
          location: {
            id: exactLoc.id,
            type: exactLoc.type,
            code: exactLoc.code,
            name: exactLoc.name,
            parent: exactLoc.parent,
          },
          items: items.map((item) => this.formatItemForScan(item)),
        },
      };
    }

    // 2. Check exact barcode match on InventoryItem
    const directItem = await this.prisma.inventoryItem.findFirst({
      where: {
        isActive: true,
        OR: [
          { barcode: code },
          { product: { code: { equals: code, mode: 'insensitive' } } },
          { product: { partNumber: { equals: code, mode: 'insensitive' } } },
        ],
      },
      include: this.itemInclude,
    });
    if (directItem) {
      return {
        ok: true,
        data: {
          matchType: 'item' as const,
          item: this.formatItemForScan(directItem),
          items: [this.formatItemForScan(directItem)],
        },
      };
    }

    // 3. Fuzzy fallback by name / partNumber / barcode partial
    const fuzzyItems = await this.prisma.inventoryItem.findMany({
      where: {
        isActive: true,
        OR: [
          { barcode: { contains: code } },
          { product: { name: { contains: code, mode: 'insensitive' } } },
          { product: { code: { contains: code, mode: 'insensitive' } } },
          { product: { partNumber: { contains: code, mode: 'insensitive' } } },
        ],
      },
      include: this.itemInclude,
      take: 20,
    });

    return {
      ok: true,
      data: {
        matchType: fuzzyItems.length > 0 ? ('search' as const) : ('none' as const),
        items: fuzzyItems.map((item) => this.formatItemForScan(item)),
      },
    };
  }

  private formatItemForScan(item: {
    id: string;
    barcode: string;
    quantity: number;
    purchasePrice: bigint;
    salePrice: bigint;
    minStock: number | null;
    product: { id: string; name: string; code: string; partNumber: string | null };
    brand: { id: string; name: string } | null;
    location: { id: string; code: string; name: string } | null;
    basket: { id: string; code: string; name: string } | null;
  }) {
    return {
      id: item.id,
      inventoryItemId: item.id,
      productId: item.product.id,
      productName: item.product.name,
      productCode: item.product.code,
      partNumber: item.product.partNumber,
      barcode: item.barcode,
      brandName: item.brand?.name ?? null,
      location: item.location,
      basket: item.basket,
      expectedQty: item.quantity,
      purchasePrice: String(item.purchasePrice),
      salePrice: String(item.salePrice),
      minStock: item.minStock,
    };
  }

  async listSessions() {
    const sessions = await this.prisma.stocktakeSession.findMany({
      orderBy: { startedAt: 'desc' },
      take: 40,
      include: {
        items: {
          select: { id: true, expectedQty: true, countedQty: true, variance: true },
        },
      },
    });
    return {
      ok: true,
      data: sessions.map((s) => {
        const totalItems = s.items.length;
        const countedItems = s.items.filter((i) => i.countedQty > 0 || i.variance !== 0).length;
        const discrepancyItems = s.items.filter((i) => i.variance !== 0).length;
        return {
          id: s.id,
          title: s.title,
          scopeType: s.scopeType,
          scopeId: s.scopeId,
          scopeLabel: s.scopeLabel,
          status: s.status,
          notes: s.notes,
          startedById: s.startedById,
          completedById: s.completedById,
          startedAt: s.startedAt,
          completedAt: s.completedAt,
          updatedAt: s.updatedAt,
          summary: { totalItems, countedItems, discrepancyItems },
        };
      }),
    };
  }

  async createSession(
    input: {
      title?: string;
      scopeType?: 'all' | 'shelf' | 'basket' | 'scan';
      scopeId?: string;
      notes?: string;
    },
    actorId: string,
    ip?: string,
  ) {
    const scopeType = input.scopeType ?? 'scan';
    let scopeLabel = 'کل انبار';
    let preloadItems: Array<{ id: string; quantity: number }> = [];

    if (scopeType === 'shelf' && input.scopeId) {
      const loc = await this.prisma.location.findUnique({ where: { id: input.scopeId } });
      if (!loc) throw new NotFoundException('قفسه یافت نشد');
      scopeLabel = `قفسه ${loc.name} (${loc.code})`;
      preloadItems = await this.prisma.inventoryItem.findMany({
        where: { isActive: true, locationId: loc.id },
        select: { id: true, quantity: true },
      });
    } else if (scopeType === 'basket' && input.scopeId) {
      const loc = await this.prisma.location.findUnique({ where: { id: input.scopeId } });
      if (!loc) throw new NotFoundException('سبد یافت نشد');
      scopeLabel = `سبد ${loc.name} (${loc.code})`;
      preloadItems = await this.prisma.inventoryItem.findMany({
        where: { isActive: true, basketId: loc.id },
        select: { id: true, quantity: true },
      });
    } else if (scopeType === 'all') {
      scopeLabel = 'کل انبار';
      preloadItems = await this.prisma.inventoryItem.findMany({
        where: { isActive: true },
        select: { id: true, quantity: true },
      });
    } else {
      scopeLabel = 'اسکن آزاد با بارکد موبایل';
    }

    const title =
      input.title?.trim() ||
      `انبارگردانی ${scopeLabel} — ${new Date().toLocaleDateString('fa-IR')}`;

    const session = await this.prisma.$transaction(async (tx) => {
      const created = await tx.stocktakeSession.create({
        data: {
          title,
          scopeType,
          scopeId: input.scopeId || null,
          scopeLabel,
          status: 'open',
          notes: input.notes?.trim() || null,
          startedById: actorId,
          items:
            preloadItems.length > 0
              ? {
                  create: preloadItems.map((i) => ({
                    inventoryItemId: i.id,
                    expectedQty: i.quantity,
                    countedQty: 0,
                    variance: -i.quantity,
                  })),
                }
              : undefined,
        },
        include: { items: true },
      });
      await writeAudit(tx, {
        userId: actorId,
        ip,
        action: 'create',
        entityType: 'stocktake_session',
        entityId: created.id,
        after: { title, scopeType, scopeLabel, preloadedCount: preloadItems.length },
      });
      return created;
    });

    return this.getSession(session.id);
  }

  async getSession(id: string) {
    const session = await this.prisma.stocktakeSession.findUnique({
      where: { id },
      include: { items: { orderBy: { updatedAt: 'desc' } } },
    });
    if (!session) throw new NotFoundException('جلسه انبارگردانی یافت نشد');

    const invItems = await this.prisma.inventoryItem.findMany({
      where: { id: { in: session.items.map((i) => i.inventoryItemId) } },
      include: this.itemInclude,
    });
    const invMap = new Map(invItems.map((i) => [i.id, i]));

    let totalVarianceUnits = 0;
    let totalVarianceCostRial = 0n;
    let missingItemsCount = 0;
    let extraItemsCount = 0;
    let matchedItemsCount = 0;
    let countedLinesCount = 0;

    const lines = session.items.map((row) => {
      const inv = invMap.get(row.inventoryItemId);
      const purchasePrice = inv?.purchasePrice ?? 0n;
      const variance = row.countedQty - row.expectedQty;
      const varianceCostRial = BigInt(variance) * purchasePrice;
      totalVarianceUnits += variance;
      totalVarianceCostRial += varianceCostRial;
      const wasTouched = Boolean(row.countedById);
      if (wasTouched) countedLinesCount += 1;
      if (variance < 0) missingItemsCount += 1;
      else if (variance > 0) extraItemsCount += 1;
      else matchedItemsCount += 1;

      return {
        id: row.id,
        inventoryItemId: row.inventoryItemId,
        expectedQty: row.expectedQty,
        countedQty: row.countedQty,
        variance,
        counted: wasTouched,
        notes: row.notes,
        scannedAt: row.scannedAt,
        updatedAt: row.updatedAt,
        varianceCostRial: String(varianceCostRial),
        purchasePrice: String(purchasePrice),
        salePrice: String(inv?.salePrice ?? 0n),
        barcode: inv?.barcode ?? null,
        productName: inv?.product.name ?? 'محصول حذف‌شده',
        productCode: inv?.product.code ?? '',
        partNumber: inv?.product.partNumber ?? null,
        brandName: inv?.brand?.name ?? null,
        location: inv?.location ?? null,
        basket: inv?.basket ?? null,
      };
    });

    return {
      ok: true,
      data: {
        session: {
          id: session.id,
          title: session.title,
          scopeType: session.scopeType,
          scopeId: session.scopeId,
          scopeLabel: session.scopeLabel,
          status: session.status,
          notes: session.notes,
          startedById: session.startedById,
          completedById: session.completedById,
          startedAt: session.startedAt,
          completedAt: session.completedAt,
          updatedAt: session.updatedAt,
        },
        summary: {
          totalLines: lines.length,
          countedLines: countedLinesCount,
          matchedItemsCount,
          missingItemsCount,
          extraItemsCount,
          discrepancyCount: missingItemsCount + extraItemsCount,
          totalVarianceUnits,
          totalVarianceCostRial: String(totalVarianceCostRial),
        },
        lines,
        androidSyncContract: {
          operationsEndpoint: '/api/v1/sync/operations',
          batchEndpoint: '/api/v1/sync/queue',
          supportedOperations: ['stocktake.count', 'stocktake.commit'],
          idempotencyHeader: 'X-Operation-Id',
        },
      },
    };
  }

  /** Scan a barcode (or shelf/basket) directly into an open stocktake session and increment/open its count. */
  async scanIntoSession(
    sessionId: string,
    input: {
      barcode?: string;
      inventoryItemId?: string;
      countedQty?: number;
      incrementBy?: number;
      addLocationItems?: boolean;
    },
    actorId: string,
  ) {
    const session = await this.prisma.stocktakeSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('جلسه انبارگردانی یافت نشد');
    if (session.status !== 'open') throw new BadRequestException('این جلسه انبارگردانی بسته شده است');

    if (input.barcode) {
      const lookup = await this.lookupBarcode(input.barcode);
      if (lookup.data.matchType === 'location' || lookup.data.matchType === 'basket') {
        if (!input.addLocationItems) {
          return { ...lookup, data: { ...lookup.data, addedCount: 0 } };
        }
        let added = 0;
        for (const item of lookup.data.items) {
          await this.prisma.stocktakeItem.upsert({
            where: { sessionId_inventoryItemId: { sessionId, inventoryItemId: item.id } },
            create: {
              sessionId,
              inventoryItemId: item.id,
              expectedQty: item.expectedQty,
              countedQty: 0,
              variance: -item.expectedQty,
            },
            update: {},
          });
          added += 1;
        }
        return { ok: true, data: { ...lookup.data, addedCount: added } };
      }
      const target =
        lookup.data.item ??
        (lookup.data.matchType === 'search' && lookup.data.items.length === 1 ? lookup.data.items[0] : null);
      if (!target) return lookup;
      return this.recordCount(
        sessionId,
        {
          inventoryItemId: target.id,
          countedQty: input.countedQty,
          incrementBy: input.incrementBy,
        },
        actorId,
      );
    }

    if (input.inventoryItemId) {
      return this.recordCount(
        sessionId,
        {
          inventoryItemId: input.inventoryItemId,
          countedQty: input.countedQty,
          incrementBy: input.incrementBy,
        },
        actorId,
      );
    }

    throw new BadRequestException('بارکد یا شناسه قلم انبار الزامی است');
  }

  /** Record actual counted quantity for a stock line in a session (also used by Android sync `stocktake.count`). */
  async recordCount(
    sessionId: string,
    input: {
      inventoryItemId: string;
      countedQty?: number;
      incrementBy?: number;
      notes?: string;
      operationId?: string;
    },
    actorId: string,
  ) {
    const session = await this.prisma.stocktakeSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('جلسه انبارگردانی یافت نشد');
    if (session.status !== 'open') throw new BadRequestException('این جلسه انبارگردانی قبلاً نهایی یا لغو شده است');

    const inv = await this.prisma.inventoryItem.findUnique({
      where: { id: input.inventoryItemId },
      include: this.itemInclude,
    });
    if (!inv) throw new NotFoundException('قلم موجودی یافت نشد');

    const existing = await this.prisma.stocktakeItem.findUnique({
      where: { sessionId_inventoryItemId: { sessionId, inventoryItemId: inv.id } },
    });

    let nextCounted: number;
    if (typeof input.countedQty === 'number' && Number.isInteger(input.countedQty) && input.countedQty >= 0) {
      nextCounted = input.countedQty;
    } else if (typeof input.incrementBy === 'number' && Number.isInteger(input.incrementBy)) {
      const base = existing && existing.countedById ? existing.countedQty : 0;
      nextCounted = Math.max(0, base + input.incrementBy);
    } else if (typeof input.countedQty === 'number' && Number.isFinite(input.countedQty) && input.countedQty >= 0) {
      nextCounted = Math.floor(input.countedQty);
    } else {
      // Quick barcode tap increments by +1 if already started, else sets to 1
      const base = existing && existing.countedById ? existing.countedQty : 0;
      nextCounted = base + 1;
    }

    const expectedQty = existing ? existing.expectedQty : inv.quantity;
    const variance = nextCounted - expectedQty;

    const updated = await this.prisma.stocktakeItem.upsert({
      where: { sessionId_inventoryItemId: { sessionId, inventoryItemId: inv.id } },
      create: {
        sessionId,
        inventoryItemId: inv.id,
        expectedQty,
        countedQty: nextCounted,
        variance,
        notes: input.notes?.trim() || null,
        countedById: actorId,
      },
      update: {
        countedQty: nextCounted,
        variance,
        notes: input.notes !== undefined ? input.notes.trim() || null : existing?.notes,
        countedById: actorId,
        scannedAt: new Date(),
      },
    });

    return {
      ok: true,
      data: {
        line: {
          ...updated,
          productName: inv.product.name,
          productCode: inv.product.code,
          barcode: inv.barcode,
          brandName: inv.brand?.name ?? null,
          location: inv.location,
          basket: inv.basket,
        },
      },
    };
  }

  /** Auto-adjust inventory quantities from the stocktake session and close it (idempotent, Android-ready). */
  async commitSession(
    sessionId: string,
    options: { applyAdjustment?: boolean; onlyCounted?: boolean; operationId?: string },
    actorId: string,
    ip?: string,
  ) {
    const applyAdjustment = options.applyAdjustment ?? true;
    const onlyCounted = options.onlyCounted ?? true;

    return this.prisma.$transaction(async (tx) => {
      const session = await tx.stocktakeSession.findUnique({
        where: { id: sessionId },
        include: { items: true },
      });
      if (!session) throw new NotFoundException('جلسه انبارگردانی یافت نشد');
      if (session.status === 'completed') {
        return { ok: true, data: { alreadyCompleted: true, sessionId: session.id, adjustedItems: 0 } };
      }
      if (session.status !== 'open') throw new BadRequestException('این جلسه قابل نهایی‌سازی نیست');

      const targetLines = onlyCounted
        ? session.items.filter((i) => i.countedById !== null)
        : session.items;

      let adjustedCount = 0;
      let totalVarianceUnits = 0;

      for (const line of targetLines) {
        const inv = await tx.inventoryItem.findUnique({ where: { id: line.inventoryItemId } });
        if (!inv) continue;
        const delta = line.countedQty - inv.quantity;
        const variance = line.countedQty - line.expectedQty;
        totalVarianceUnits += variance;

        if (applyAdjustment && delta !== 0) {
          const nextQty = line.countedQty;
          await tx.inventoryItem.update({
            where: { id: inv.id },
            data: { quantity: nextQty },
          });
          await tx.inventoryTransaction.create({
            data: {
              itemId: inv.id,
              type: 'adjustment',
              quantityChange: delta,
              quantityAfter: nextQty,
              refType: 'stocktake_session',
              refId: session.id,
              reason: `اصلاح خودکار انبارگردانی: ${session.title}`,
              operationId: options.operationId
                ? `${options.operationId}:${inv.id.slice(0, 8)}`
                : undefined,
              userId: actorId,
            },
          });
          adjustedCount += 1;
        }
      }

      const completed = await tx.stocktakeSession.update({
        where: { id: sessionId },
        data: {
          status: 'completed',
          completedById: actorId,
          completedAt: new Date(),
        },
      });

      await writeAudit(tx, {
        userId: actorId,
        ip,
        action: 'update',
        entityType: 'stocktake_session',
        entityId: sessionId,
        before: { status: 'open' },
        after: { status: 'completed', applyAdjustment, adjustedCount, totalVarianceUnits },
      });

      return {
        ok: true,
        data: {
          sessionId: completed.id,
          status: completed.status,
          completedAt: completed.completedAt,
          applyAdjustment,
          adjustedItems: adjustedCount,
          totalVarianceUnits,
        },
      };
    });
  }

  async cancelSession(sessionId: string, actorId: string, ip?: string) {
    const session = await this.prisma.stocktakeSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('جلسه انبارگردانی یافت نشد');
    if (session.status !== 'open') throw new BadRequestException('فقط جلسه باز قابل لغو است');
    const updated = await this.prisma.stocktakeSession.update({
      where: { id: sessionId },
      data: { status: 'cancelled' },
    });
    await writeAudit(this.prisma, {
      userId: actorId,
      ip,
      action: 'update',
      entityType: 'stocktake_session',
      entityId: sessionId,
      before: { status: 'open' },
      after: { status: 'cancelled' },
    });
    return { ok: true, data: updated };
  }
}
