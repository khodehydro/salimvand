import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';

/**
 * Historical capital (sale value of stock) reconstructed from the ledgers
 * that already exist: InventoryTransaction carries quantityAfter per move
 * and InventoryPriceHistory carries every sale-price change. For any past
 * Tehran day-end we can therefore replay quantity and sale price per stock
 * line and value the warehouse exactly as it stood that day.
 *
 * Universe matches InventoryService.summary(): active lines whose product
 * is not deleted. A line counts from its first ledger activity (first
 * transaction or price change, whichever is earlier; lines with neither
 * count from their product's creation). Purchase prices have no history
 * table, so only sale value is reconstructed — by design.
 */

export type CapitalDayRow = {
  date: string;
  saleValue: string;
  totalQuantity: number;
  productCount: number;
  itemCount: number;
  lowStockCount: number;
  outOfStockCount: number;
};

export type CapitalMover = {
  itemId: string;
  productId: string;
  productName: string;
  productCode: string;
  brandName: string | null;
  barcode: string;
  quantityFrom: number;
  quantityTo: number;
  salePriceFrom: string;
  salePriceTo: string;
  valueFrom: string;
  valueTo: string;
  deltaValue: string;
  quantityEffect: string;
  priceEffect: string;
  interactionEffect: string;
};

type TxnPoint = { at: number; change: number; after: number };
type PricePoint = { at: number; oldPrice: bigint | null; newPrice: bigint };

type ItemHistory = {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  brandName: string | null;
  barcode: string;
  currentQuantity: number;
  currentSalePrice: bigint;
  minStock: number | null;
  firstActivityAt: number;
  txns: TxnPoint[];
  prices: PricePoint[];
};

type ItemState = { existed: boolean; quantity: number; salePrice: bigint; value: bigint };

export type CapitalTotals = Omit<CapitalDayRow, 'date'>;

/** Tehran is fixed at UTC+03:30 since DST was abolished in 2022. */
const TEHRAN_OFFSET_MS = (3 * 60 + 30) * 60_000;
const DAY_MS = 86_400_000;
const MAX_SERIES_DAYS = 366;

function tehranDayRange(value: string | undefined, label: string) {
  const raw = (value ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) throw new BadRequestException(`${label} معتبر نیست`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMidnight = Date.UTC(year, month - 1, day);
  const check = new Date(utcMidnight);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new BadRequestException(`${label} معتبر نیست`);
  }
  const startMs = utcMidnight - TEHRAN_OFFSET_MS;
  return { date: raw, startMs, endMs: startMs + DAY_MS };
}

function tehranToday() {
  return new Date(Date.now() + TEHRAN_OFFSET_MS).toISOString().slice(0, 10);
}

function addDays(date: string, days: number) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Index of the first point at or after `endMs` (points sorted ascending). */
function upperBound(points: Array<{ at: number }>, endMs: number) {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].at < endMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function quantityAt(item: ItemHistory, endMs: number): number {
  if (!item.txns.length) return item.currentQuantity;
  const idx = upperBound(item.txns, endMs);
  if (idx === 0) return item.txns[0].after - item.txns[0].change;
  return item.txns[idx - 1].after;
}

function salePriceAt(item: ItemHistory, endMs: number): bigint {
  if (!item.prices.length) return item.currentSalePrice;
  const idx = upperBound(item.prices, endMs);
  if (idx === 0) return item.prices[0].oldPrice ?? item.prices[0].newPrice;
  return item.prices[idx - 1].newPrice;
}

function snapshotAt(items: ItemHistory[], endMs: number) {
  let saleValue = 0n;
  let totalQuantity = 0;
  let itemCount = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  const productIds = new Set<string>();
  const perItem = new Map<string, ItemState>();
  for (const item of items) {
    const existed = item.firstActivityAt < endMs;
    if (!existed) {
      perItem.set(item.id, { existed: false, quantity: 0, salePrice: 0n, value: 0n });
      continue;
    }
    const quantity = quantityAt(item, endMs);
    const salePrice = salePriceAt(item, endMs);
    const value = BigInt(quantity) * salePrice;
    perItem.set(item.id, { existed: true, quantity, salePrice, value });
    saleValue += value;
    totalQuantity += quantity;
    itemCount += 1;
    productIds.add(item.productId);
    if (quantity <= 0) outOfStockCount += 1;
    else if (quantity <= (item.minStock ?? 0)) lowStockCount += 1;
  }
  const totals: CapitalTotals = {
    saleValue: saleValue.toString(),
    totalQuantity,
    productCount: productIds.size,
    itemCount,
    lowStockCount,
    outOfStockCount,
  };
  return { totals, perItem };
}

@Injectable()
export class CapitalHistoryService {
  constructor(private readonly prisma: PrismaService) {}

  private async loadItems(): Promise<ItemHistory[]> {
    const [items, txns, prices] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: { isActive: true, product: { deletedAt: null } },
        select: {
          id: true,
          productId: true,
          barcode: true,
          quantity: true,
          salePrice: true,
          minStock: true,
          product: { select: { name: true, code: true, createdAt: true } },
          brand: { select: { name: true } },
        },
        orderBy: { id: 'asc' },
      }),
      this.prisma.inventoryTransaction.findMany({
        select: { itemId: true, quantityChange: true, quantityAfter: true, createdAt: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.inventoryPriceHistory.findMany({
        select: { itemId: true, oldSalePrice: true, newSalePrice: true, createdAt: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const txnByItem = new Map<string, TxnPoint[]>();
    for (const row of txns) {
      const point = {
        at: row.createdAt.getTime(),
        change: row.quantityChange,
        after: row.quantityAfter,
      };
      const list = txnByItem.get(row.itemId);
      if (list) list.push(point);
      else txnByItem.set(row.itemId, [point]);
    }
    const priceByItem = new Map<string, PricePoint[]>();
    for (const row of prices) {
      const point = {
        at: row.createdAt.getTime(),
        oldPrice: row.oldSalePrice == null ? null : BigInt(row.oldSalePrice),
        newPrice: BigInt(row.newSalePrice),
      };
      const list = priceByItem.get(row.itemId);
      if (list) list.push(point);
      else priceByItem.set(row.itemId, [point]);
    }
    return items.map(
      (
        item: {
          id: string;
          productId: string;
          barcode: string;
          quantity: number;
          salePrice: bigint;
          minStock: number | null;
          product: { name: string; code: string; createdAt: Date };
          brand: { name: string } | null;
        },
      ): ItemHistory => {
      const itemTxns = txnByItem.get(item.id) ?? [];
      const itemPrices = priceByItem.get(item.id) ?? [];
      const firstCandidates = [itemTxns[0]?.at, itemPrices[0]?.at].filter(
        (value): value is number => value != null,
      );
      return {
        id: item.id,
        productId: item.productId,
        productName: item.product.name,
        productCode: item.product.code,
        brandName: item.brand?.name ?? null,
        barcode: item.barcode,
        currentQuantity: item.quantity,
        currentSalePrice: BigInt(item.salePrice),
        minStock: item.minStock,
        firstActivityAt: firstCandidates.length
          ? Math.min(...firstCandidates)
          : item.product.createdAt.getTime(),
        txns: itemTxns,
        prices: itemPrices,
      };
      },
    );
  }

  private resolveRange(from?: string, to?: string, fromLabel = 'از تاریخ', toLabel = 'تا تاریخ') {
    const today = tehranToday();
    const start = tehranDayRange(from?.trim() ? from : addDays(today, -29), fromLabel);
    const end = tehranDayRange(to?.trim() ? to : today, toLabel);
    if (start.startMs > end.startMs) {
      throw new BadRequestException('بازهٔ تاریخ نامعتبر است');
    }
    return { start, end };
  }

  /** End-of-day capital snapshot for every Tehran day in [from, to]. */
  async series(from?: string, to?: string) {
    const { start, end } = this.resolveRange(from, to);
    const dayCount = Math.round((end.startMs - start.startMs) / DAY_MS) + 1;
    if (dayCount > MAX_SERIES_DAYS) {
      throw new BadRequestException('بازهٔ سری زمانی حداکثر ۳۶۶ روز است');
    }
    const items = await this.loadItems();
    const days: CapitalDayRow[] = [];
    for (let i = 0; i < dayCount; i += 1) {
      const { totals } = snapshotAt(items, start.startMs + (i + 1) * DAY_MS);
      days.push({ date: addDays(start.date, i), ...totals });
    }
    return { ok: true, data: { from: start.date, to: end.date, days } };
  }

  /**
   * Two-date comparison with the change decomposed per line into a quantity
   * effect (Δqty × price-from), a price effect (qty-from × Δprice) and the
   * interaction term (Δqty × Δprice). Lines that did not exist at `from`
   * contribute their whole value to the quantity effect.
   */
  async compare(from?: string, to?: string, limit?: string) {
    const { start, end } = this.resolveRange(from, to);
    const parsedLimit = Math.floor(Number(limit ?? 25));
    const take = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 25;
    const items = await this.loadItems();
    const snapFrom = snapshotAt(items, start.endMs);
    const snapTo = snapshotAt(items, end.endMs);
    let quantityEffect = 0n;
    let priceEffect = 0n;
    let interactionEffect = 0n;
    const movers: CapitalMover[] = [];
    for (const item of items) {
      const a = snapFrom.perItem.get(item.id) ?? {
        existed: false,
        quantity: 0,
        salePrice: 0n,
        value: 0n,
      };
      const b = snapTo.perItem.get(item.id) ?? {
        existed: false,
        quantity: 0,
        salePrice: 0n,
        value: 0n,
      };
      const quantityFrom = a.existed ? a.quantity : 0;
      const quantityTo = b.existed ? b.quantity : 0;
      const salePriceFrom = a.existed ? a.salePrice : b.salePrice;
      const salePriceTo = b.salePrice;
      const deltaQuantity = BigInt(quantityTo - quantityFrom);
      const deltaPrice = salePriceTo - salePriceFrom;
      const itemQuantityEffect = deltaQuantity * salePriceFrom;
      const itemPriceEffect = BigInt(quantityFrom) * deltaPrice;
      const itemInteraction = deltaQuantity * deltaPrice;
      quantityEffect += itemQuantityEffect;
      priceEffect += itemPriceEffect;
      interactionEffect += itemInteraction;
      const deltaValue = b.value - a.value;
      if (deltaValue === 0n) continue;
      movers.push({
        itemId: item.id,
        productId: item.productId,
        productName: item.productName,
        productCode: item.productCode,
        brandName: item.brandName,
        barcode: item.barcode,
        quantityFrom,
        quantityTo,
        salePriceFrom: salePriceFrom.toString(),
        salePriceTo: salePriceTo.toString(),
        valueFrom: a.value.toString(),
        valueTo: b.value.toString(),
        deltaValue: deltaValue.toString(),
        quantityEffect: itemQuantityEffect.toString(),
        priceEffect: itemPriceEffect.toString(),
        interactionEffect: itemInteraction.toString(),
      });
    }
    movers.sort((left, right) => {
      const a = BigInt(left.deltaValue);
      const b = BigInt(right.deltaValue);
      const absA = a < 0n ? -a : a;
      const absB = b < 0n ? -b : b;
      return absB > absA ? 1 : absB < absA ? -1 : 0;
    });
    const valueFrom = BigInt(snapFrom.totals.saleValue);
    const valueTo = BigInt(snapTo.totals.saleValue);
    const deltaValue = valueTo - valueFrom;
    return {
      ok: true,
      data: {
        from: start.date,
        to: end.date,
        start: { date: start.date, ...snapFrom.totals },
        end: { date: end.date, ...snapTo.totals },
        deltaValue: deltaValue.toString(),
        deltaPercent: valueFrom === 0n ? null : (Number(deltaValue) * 100) / Number(valueFrom),
        quantityEffect: quantityEffect.toString(),
        priceEffect: priceEffect.toString(),
        interactionEffect: interactionEffect.toString(),
        movers: movers.slice(0, take),
      },
    };
  }
}
