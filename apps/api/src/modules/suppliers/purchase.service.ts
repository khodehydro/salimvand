import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../../prisma.service';
import { writeAudit } from '../../common/audit/audit-log';
import {
  calculateWeightedAverageCost,
  createEan13,
  toAsciiDigits,
} from '@salimvand/shared';
import {
  extractExcelRows,
  parseDelimitedText,
  type ParsedExcelRow,
} from '../../common/inventory/excel-parse';

type PurchaseLine = {
  inventoryItemId?: string;
  barcode?: string;
  productName?: string;
  brandName?: string;
  categoryId?: string;
  quantity?: number;
  unitPrice?: number | string;
  newSalePrice?: number | string;
};

function parseMoney(value: number | string | undefined, label: string): bigint {
  const text = toAsciiDigits(String(value ?? 0)).trim();
  if (!/^\d+$/.test(text)) throw new BadRequestException(`${label} معتبر نیست`);
  return BigInt(text);
}

export function calculatePurchaseDebt(total: bigint, paidAmount: bigint): bigint {
  return total > paidAmount ? total - paidAmount : 0n;
}

@Injectable()
export class PurchaseService {
  constructor(private readonly prisma: PrismaService) {}

  async list(supplierId?: string) {
    const invoices = await this.prisma.purchaseInvoice.findMany({
      where: supplierId ? { supplierId } : undefined,
      orderBy: { issuedAt: 'desc' },
      include: { supplier: true, items: true },
    });
    return { ok: true, data: invoices };
  }

  async pay(
    invoiceId: string,
    amount: number | string,
    method: 'cash' | 'card' | 'transfer' | 'credit',
    notes: string | undefined,
    actorId: string,
    ip?: string,
    check?: { checkNumber?: string; bank?: string; branch?: string; amount: string; dueDate: string },
    operationId?: string,
  ) {
    const paymentAmount = parseMoney(amount, 'مبلغ پرداخت');
    if (paymentAmount <= 0n) throw new BadRequestException('مبلغ پرداخت باید مثبت باشد');
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (operationId) {
        const previous = await tx.supplierPayment.findUnique({ where: { operationId } });
        if (previous) return { ok: true, data: { payment: previous, duplicate: true } };
      }
      const invoice = await tx.purchaseInvoice.findUnique({ where: { id: invoiceId } });
      if (!invoice || invoice.status !== 'issued')
        throw new NotFoundException('فاکتور خرید پیدا نشد');
      if (calculatePurchaseDebt(invoice.total, invoice.paidAmount) < paymentAmount)
        throw new BadRequestException('مبلغ پرداخت بیشتر از بدهی فاکتور است');
      const updatedCount = await tx.purchaseInvoice.updateMany({
        where: {
          id: invoiceId,
          status: 'issued',
          paidAmount: { lte: invoice.total - paymentAmount },
        },
        data: { paidAmount: { increment: paymentAmount } },
      });
      if (updatedCount.count !== 1)
        throw new ConflictException('فاکتور خرید هم‌زمان تغییر کرده است؛ دوباره تلاش کنید');
      const updated = await tx.purchaseInvoice.findUnique({ where: { id: invoiceId } });
      if (!updated) throw new NotFoundException('فاکتور خرید پیدا نشد');
      const payment = await tx.supplierPayment.create({
        data: {
          supplierId: invoice.supplierId,
          invoiceId,
          amount: paymentAmount,
          method,
          notes: notes?.trim() || null,
          receivedById: actorId,
          operationId,
        },
      });
      if (method === 'credit') {
        if (!check?.dueDate) throw new BadRequestException('تاریخ سررسید چک تأمین‌کننده الزامی است');
        const checkAmount = BigInt(check.amount || String(paymentAmount));
        if (checkAmount !== paymentAmount) throw new BadRequestException('مبلغ چک باید با مبلغ پرداختی برابر باشد');
        await tx.supplierCheck.create({ data: { paymentId: payment.id, amount: checkAmount, dueDate: new Date(check.dueDate), checkNumber: check.checkNumber, bank: check.bank, branch: check.branch } });
      }
      await writeAudit(tx, {
        userId: actorId,
        ip,
        action: 'pay',
        entityType: 'purchase_invoice',
        entityId: invoiceId,
        before: { paidAmount: String(invoice.paidAmount) },
        after: { paidAmount: String(updated.paidAmount), paymentId: payment.id },
      });
      return { ok: true, data: { invoice: updated, payment } };
    });
  }

  async updateCheckStatus(checkId: string, status: 'pending' | 'cleared' | 'bounced' | 'cancelled', actorId?: string, ip?: string) {
    if (!['pending', 'cleared', 'bounced', 'cancelled'].includes(status)) throw new BadRequestException('وضعیت چک معتبر نیست');
    const check = await this.prisma.supplierCheck.findUnique({ where: { id: checkId } });
    if (!check) throw new NotFoundException('چک تأمین‌کننده پیدا نشد');
    const now = new Date();
    const updated = await this.prisma.supplierCheck.update({ where: { id: checkId }, data: { status, clearedAt: status === 'cleared' ? now : null, bouncedAt: status === 'bounced' ? now : null } });
    if (actorId) await writeAudit(this.prisma as never, { userId: actorId, ip, action: 'update', entityType: 'supplier_check', entityId: checkId, before: { status: check.status }, after: { status: updated.status, clearedAt: updated.clearedAt, bouncedAt: updated.bouncedAt } });
    return { ok: true, data: updated };
  }

  async get(id: string) {
    const invoice = await this.prisma.purchaseInvoice.findUnique({
      where: { id },
      include: { supplier: true, items: true, payments: { orderBy: { paidAt: 'desc' }, include: { check: true } } },
    });
    if (!invoice) throw new NotFoundException('فاکتور خرید پیدا نشد');
    return {
      ok: true,
      data: { ...invoice, debt: calculatePurchaseDebt(invoice.total, invoice.paidAmount) },
    };
  }

  /** Fast barcode scan lookup for purchase entry (Android & mobile scanner ready). */
  async scanBarcodeForPurchase(rawCode: string, markupPercent = 30) {
    const code = toAsciiDigits(String(rawCode ?? '')).trim();
    if (!code) throw new BadRequestException('بارکد الزامی است');
    const item = await this.prisma.inventoryItem.findFirst({
      where: {
        isActive: true,
        OR: [
          { barcode: code },
          { product: { code: { equals: code, mode: 'insensitive' } } },
          { product: { partNumber: { equals: code, mode: 'insensitive' } } },
        ],
      },
      include: {
        product: { select: { id: true, name: true, code: true, partNumber: true, wholesalePrice: true } },
        brand: { select: { id: true, name: true } },
        location: { select: { id: true, code: true, name: true } },
        basket: { select: { id: true, code: true, name: true } },
      },
    });
    if (!item) return { ok: true, data: { found: false as const, barcode: code } };
    const curPurchase = Number(item.purchasePrice);
    const suggestedSale =
      curPurchase > 0 ? Math.round((curPurchase * (1 + Math.max(0, markupPercent) / 100)) / 10_000) * 10_000 : Number(item.salePrice);
    return {
      ok: true,
      data: {
        found: true as const,
        barcode: code,
        item: {
          id: item.id,
          inventoryItemId: item.id,
          barcode: item.barcode,
          productId: item.product.id,
          productName: item.product.name,
          productCode: item.product.code,
          partNumber: item.product.partNumber,
          brandName: item.brand?.name ?? null,
          currentQty: item.quantity,
          currentPurchasePrice: String(item.purchasePrice),
          currentSalePrice: String(item.salePrice),
          suggestedSalePrice: String(suggestedSale),
          location: item.location,
          basket: item.basket,
        },
      },
    };
  }

  /** Parse supplier Excel (.xlsx base64) or CSV file, match to inventory, and preview Weighted Average Cost & sale price. */
  async previewSupplierExcel(input: {
    fileBase64?: string;
    csvText?: string;
    fileName?: string;
    supplierId?: string;
    markupPercent?: number;
  }) {
    const markupPercent = Math.max(0, Math.min(500, Number(input.markupPercent ?? 30)));
    let parsedRows: ParsedExcelRow[] = [];
    if (input.csvText && input.csvText.trim()) {
      parsedRows = extractExcelRows(parseDelimitedText(input.csvText));
    } else if (input.fileBase64) {
      const cleanBase64 = input.fileBase64.replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
      const sheet = workbook.worksheets[0];
      if (!sheet) throw new BadRequestException('فایل اکسل خالی است');
      const rawRows: unknown[][] = [];
      sheet.eachRow({ includeEmpty: false }, (row) => {
        const values: unknown[] = [];
        for (let c = 1; c <= Math.max(12, row.cellCount); c += 1) {
          values.push(row.getCell(c).value);
        }
        rawRows.push(values);
      });
      parsedRows = extractExcelRows(rawRows);
    } else {
      throw new BadRequestException('فایل اکسل یا متن CSV الزامی است');
    }

    if (!parsedRows.length) throw new BadRequestException('هیچ ردیف معتبری در فایل یافت نشد');

    const inventory = await this.prisma.inventoryItem.findMany({
      where: { isActive: true },
      include: {
        product: { select: { id: true, name: true, code: true, partNumber: true } },
        brand: { select: { id: true, name: true } },
        location: { select: { id: true, code: true, name: true } },
      },
    });

    const byBarcode = new Map<string, (typeof inventory)[number]>();
    const byCode = new Map<string, (typeof inventory)[number]>();
    const byNameBrand = new Map<string, (typeof inventory)[number]>();
    const byName = new Map<string, (typeof inventory)[number]>();

    const norm = (v?: string | null) =>
      toAsciiDigits(String(v ?? ''))
        .replace(/[\u200c\s]+/g, ' ')
        .trim()
        .toLowerCase();

    for (const item of inventory) {
      if (item.barcode) byBarcode.set(norm(item.barcode), item);
      if (item.product.code) byCode.set(norm(item.product.code), item);
      if (item.product.partNumber) byCode.set(norm(item.product.partNumber), item);
      const nb = `${norm(item.product.name)}::${norm(item.brand?.name)}`;
      byNameBrand.set(nb, item);
      if (!byName.has(norm(item.product.name))) byName.set(norm(item.product.name), item);
    }

    let matchedCount = 0;
    let totalInvoiceRial = 0n;
    const rows = parsedRows.slice(0, 300).map((r, index) => {
      const qty = Math.max(1, Math.round(r.quantity ?? 1));
      const unitPrice = Math.max(0, Math.round(r.purchasePrice ?? r.salePrice ?? 0));
      const matched =
        (r.barcode ? byBarcode.get(norm(r.barcode)) : undefined) ??
        (r.code ? byCode.get(norm(r.code)) : undefined) ??
        (r.productName && r.brandName ? byNameBrand.get(`${norm(r.productName)}::${norm(r.brandName)}`) : undefined) ??
        (r.productName ? byName.get(norm(r.productName)) : undefined);

      if (matched) matchedCount += 1;
      const currentQty = matched?.quantity ?? 0;
      const currentPurchasePrice = Number(matched?.purchasePrice ?? 0n);
      const currentSalePrice = Number(matched?.salePrice ?? 0n);
      const newWac =
        matched && unitPrice > 0
          ? Number(calculateWeightedAverageCost(currentQty, currentPurchasePrice, qty, unitPrice).weightedAverageCost)
          : unitPrice;
      const suggestedSalePrice =
        newWac > 0 ? Math.round((newWac * (1 + markupPercent / 100)) / 10_000) * 10_000 : currentSalePrice;
      const lineTotal = BigInt(qty) * BigInt(unitPrice);
      totalInvoiceRial += lineTotal;

      return {
        rowNumber: r.rowNumber || index + 1,
        matched: Boolean(matched),
        matchedBy: matched
          ? r.barcode && byBarcode.has(norm(r.barcode))
            ? 'barcode'
            : r.code && byCode.has(norm(r.code))
              ? 'code'
              : 'name'
          : null,
        inventoryItemId: matched?.id ?? null,
        barcode: r.barcode || matched?.barcode || '',
        productName: matched?.product.name || r.productName || `ردیف ${index + 1}`,
        brandName: matched?.brand?.name || r.brandName || '',
        currentQty,
        incomingQty: qty,
        currentPurchasePrice,
        incomingUnitPrice: unitPrice,
        newWacPrice: newWac,
        currentSalePrice,
        suggestedSalePrice,
        lineTotalRial: String(lineTotal),
      };
    });

    return {
      ok: true,
      data: {
        fileName: input.fileName ?? 'supplier-purchase.xlsx',
        markupPercent,
        totalRows: rows.length,
        matchedCount,
        unmatchedCount: rows.length - matchedCount,
        totalInvoiceRial: String(totalInvoiceRial),
        rows,
      },
    };
  }

  /** Fast purchase creation by barcode or Excel rows: auto-increases stock + applies Weighted Average Cost (WAC). */
  async fastCreate(
    input: {
      supplierId: string;
      lines: PurchaseLine[];
      paidAmount?: number | string;
      pricingMode?: 'wac' | 'latest';
      autoUpdateSalePrice?: boolean;
      markupPercent?: number;
      createMissing?: boolean;
      defaultCategoryId?: string;
      operationId?: string;
    },
    actorId: string,
    ip?: string,
  ) {
    if (!input.supplierId || !Array.isArray(input.lines) || !input.lines.length)
      throw new BadRequestException('تأمین‌کننده و حداقل یک قلم خرید الزامی است');

    const supplier = await this.prisma.supplier.findFirst({
      where: { id: input.supplierId, isActive: true, deletedAt: null },
    });
    if (!supplier) throw new NotFoundException('تأمین‌کننده پیدا نشد');

    const resolvedLines: Array<{
      inventoryItemId: string;
      quantity: number;
      unitPrice: bigint;
      newSalePrice?: bigint;
    }> = [];

    let fallbackCategoryId = input.defaultCategoryId;
    if (!fallbackCategoryId && input.createMissing) {
      const firstCat = await this.prisma.category.findFirst({ where: { isActive: true }, orderBy: { name: 'asc' } });
      fallbackCategoryId = firstCat?.id;
    }

    for (const line of input.lines) {
      const quantity = Math.round(Number(line.quantity));
      if (!Number.isInteger(quantity) || quantity <= 0)
        throw new BadRequestException('تعداد خرید باید عدد مثبت باشد');
      const unitPrice = parseMoney(line.unitPrice, 'قیمت خرید');
      let itemId = line.inventoryItemId?.trim() || '';

      if (!itemId && line.barcode) {
        const scanned = toAsciiDigits(line.barcode).trim();
        const found = await this.prisma.inventoryItem.findFirst({
          where: {
            isActive: true,
            OR: [
              { barcode: scanned },
              { product: { code: { equals: scanned, mode: 'insensitive' } } },
              { product: { partNumber: { equals: scanned, mode: 'insensitive' } } },
            ],
          },
          select: { id: true },
        });
        if (found) itemId = found.id;
      }

      if (!itemId && input.createMissing && line.productName?.trim()) {
        const catId = line.categoryId || fallbackCategoryId;
        if (!catId) throw new BadRequestException('برای ساخت کالای جدید، دسته‌بندی پیش‌فرض الزامی است');
        let brandId: string | null = null;
        if (line.brandName?.trim()) {
          const existingBrand = await this.prisma.brand.findFirst({
            where: { name: { equals: line.brandName.trim(), mode: 'insensitive' } },
          });
          brandId = existingBrand
            ? existingBrand.id
            : (await this.prisma.brand.create({ data: { name: line.brandName.trim(), isActive: true } })).id;
        }
        const tempBarcode =
          line.barcode && /^\d{8,14}$/.test(toAsciiDigits(line.barcode))
            ? toAsciiDigits(line.barcode)
            : createEan13(`${Date.now()}${Math.floor(Math.random() * 900 + 100)}`);
        const markup = Math.max(0, Number(input.markupPercent ?? 30));
        const estSale = BigInt(Math.round((Number(unitPrice) * (1 + markup / 100)) / 10_000) * 10_000 || Number(unitPrice));
        const code = `PRD-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
        const createdProduct = await this.prisma.product.create({
          data: {
            name: line.productName.trim(),
            code,
            slug: `p-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
            categoryId: catId,
            status: 'active',
          },
        });
        const createdItem = await this.prisma.inventoryItem.create({
          data: {
            productId: createdProduct.id,
            brandId,
            supplierId: input.supplierId,
            barcode: tempBarcode,
            quantity: 0,
            purchasePrice: 0n,
            salePrice: estSale,
            isActive: true,
          },
        });
        itemId = createdItem.id;
      }

      if (!itemId) {
        throw new BadRequestException(
          `قلم خرید «${line.productName || line.barcode || 'نامشخص'}» در انبار پیدا نشد`,
        );
      }

      const explicitSale =
        line.newSalePrice !== undefined && line.newSalePrice !== ''
          ? parseMoney(line.newSalePrice, 'قیمت فروش جدید')
          : undefined;

      resolvedLines.push({ inventoryItemId: itemId, quantity, unitPrice, newSalePrice: explicitSale });
    }

    return this.create(
      input.supplierId,
      resolvedLines.map((l) => ({
        inventoryItemId: l.inventoryItemId,
        quantity: l.quantity,
        unitPrice: String(l.unitPrice),
        newSalePrice: l.newSalePrice !== undefined ? String(l.newSalePrice) : undefined,
      })),
      input.paidAmount,
      actorId,
      ip,
      input.operationId,
      {
        pricingMode: input.pricingMode ?? 'wac',
        autoUpdateSalePrice: Boolean(input.autoUpdateSalePrice),
        markupPercent: input.markupPercent ?? 30,
      },
    );
  }

  async create(
    supplierId: string,
    lines: PurchaseLine[],
    paidAmount: number | string | undefined,
    actorId: string,
    ip?: string,
    operationId?: string,
    pricingOptions?: {
      pricingMode?: 'wac' | 'latest';
      autoUpdateSalePrice?: boolean;
      markupPercent?: number;
    },
  ) {
    if (!supplierId || !Array.isArray(lines) || !lines.length)
      throw new BadRequestException('تأمین‌کننده و حداقل یک قلم خرید الزامی است');
    const amounts = lines.map((line) => ({
      itemId: line.inventoryItemId,
      barcode: line.barcode ? toAsciiDigits(line.barcode).trim() : undefined,
      productName: line.productName,
      brandName: line.brandName,
      categoryId: line.categoryId,
      quantity: Number(line.quantity),
      unitPrice: parseMoney(line.unitPrice, 'قیمت خرید'),
      newSalePrice:
        line.newSalePrice !== undefined && line.newSalePrice !== ''
          ? parseMoney(line.newSalePrice, 'قیمت فروش جدید')
          : undefined,
    }));
    if (
      amounts.some(
        (line) =>
          (!line.itemId && !line.barcode) || !Number.isInteger(line.quantity) || line.quantity <= 0,
      )
    )
      throw new BadRequestException('اقلام خرید معتبر نیستند');
    const unique = new Map<
      string,
      { itemId: string; quantity: number; unitPrice: bigint; newSalePrice?: bigint }
    >();
    for (const line of amounts) {
      const key = line.itemId || line.barcode || '';
      const current = unique.get(key);
      if (current && current.unitPrice !== line.unitPrice)
        throw new BadRequestException('برای هر قلم فقط یک قیمت خرید مجاز است');
      unique.set(
        key,
        current
          ? {
              ...current,
              quantity: current.quantity + line.quantity,
              newSalePrice: line.newSalePrice ?? current.newSalePrice,
            }
          : {
              itemId: line.itemId || key,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              newSalePrice: line.newSalePrice,
            },
      );
    }
    const normalized = [...unique.values()];
    const paid = parseMoney(paidAmount, 'مبلغ پرداخت');
    if (paid < 0n) throw new BadRequestException('مبلغ پرداخت معتبر نیست');

    const pricingMode = pricingOptions?.pricingMode ?? 'wac';
    const autoUpdateSalePrice = Boolean(pricingOptions?.autoUpdateSalePrice);
    const markupPercent = Math.max(0, Number(pricingOptions?.markupPercent ?? 30));

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (operationId) {
        const previous = await tx.purchaseInvoice.findUnique({ where: { operationId }, include: { items: true } });
        if (previous) return { ok: true, data: previous, duplicate: true };
      }
      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, isActive: true, deletedAt: null },
      });
      if (!supplier) throw new NotFoundException('تأمین‌کننده پیدا نشد');
      const inventory = await Promise.all(
        normalized.map((line) =>
          tx.inventoryItem.findUnique({ where: { id: line.itemId }, include: { product: true } }),
        ),
      );
      if (inventory.some((item) => !item)) throw new NotFoundException('قلم موجودی پیدا نشد');
      const total = normalized.reduce(
        (sum, line) => sum + BigInt(line.quantity) * line.unitPrice,
        0n,
      );
      if (paid > total) throw new BadRequestException('مبلغ پرداخت بیشتر از مبلغ فاکتور است');
      const invoice = await tx.purchaseInvoice.create({
        data: {
          number: `PUR-${Date.now()}`,
          supplierId,
          supplierName: supplier.name,
          subtotal: total,
          total,
          paidAmount: paid,
          operationId,
          issuedById: actorId,
          items: {
            create: normalized.map((line, index) => ({
              inventoryItemId: line.itemId,
              productName: inventory[index]!.product.name,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              lineTotal: BigInt(line.quantity) * line.unitPrice,
            })),
          },
        },
        include: { items: true },
      });
      if (paid > 0n)
        await tx.supplierPayment.create({
          data: {
            supplierId,
            invoiceId: invoice.id,
            amount: paid,
            method: 'cash',
            receivedById: actorId,
            notes: 'پرداخت هنگام ثبت خرید',
          },
        });

      const pricingUpdates: Array<{
        inventoryItemId: string;
        productName: string;
        oldPurchasePrice: string;
        newPurchasePrice: string;
        oldSalePrice: string;
        newSalePrice: string;
        newQuantity: number;
      }> = [];

      for (const line of normalized) {
        const current = await tx.inventoryItem.findUnique({
          where: { id: line.itemId },
          select: { quantity: true, purchasePrice: true, salePrice: true },
        });
        const currentQty = current!.quantity;
        const currentPurchasePrice = Number(current!.purchasePrice);
        const incomingUnitPrice = Number(line.unitPrice);
        const nextQty = currentQty + line.quantity;

        // Weighted Average Cost (میانگین موزون قیمت خرید)
        const nextPurchasePrice =
          pricingMode === 'latest'
            ? BigInt(Math.max(0, Math.round(incomingUnitPrice)))
            : calculateWeightedAverageCost(currentQty, current!.purchasePrice, line.quantity, line.unitPrice).weightedAverageCost;

        let nextSalePrice = current!.salePrice;
        let salePriceChanged = false;
        if (line.newSalePrice !== undefined && line.newSalePrice > 0n) {
          nextSalePrice = line.newSalePrice;
          salePriceChanged = nextSalePrice !== current!.salePrice;
        } else if (autoUpdateSalePrice && nextPurchasePrice > 0n) {
          const computedSale = BigInt(
            Math.round((Number(nextPurchasePrice) * (1 + markupPercent / 100)) / 10_000) * 10_000,
          );
          if (computedSale > 0n) {
            nextSalePrice = computedSale;
            salePriceChanged = nextSalePrice !== current!.salePrice;
          }
        }

        await tx.inventoryItem.update({
          where: { id: line.itemId },
          data: {
            quantity: nextQty,
            purchasePrice: nextPurchasePrice,
            supplierId,
            ...(salePriceChanged ? { salePrice: nextSalePrice, priceUpdatedAt: new Date() } : {}),
          },
        });
        if (salePriceChanged && tx.inventoryPriceHistory) {
          await tx.inventoryPriceHistory.create({
            data: {
              itemId: line.itemId,
              oldSalePrice: current!.salePrice,
              newSalePrice: nextSalePrice,
              userId: actorId,
              source: 'purchase_wac',
            },
          });
        }
        await tx.inventoryTransaction.create({
          data: {
            itemId: line.itemId,
            type: 'purchase',
            quantityChange: line.quantity,
            quantityAfter: nextQty,
            refType: 'purchase_invoice',
            refId: invoice.id,
            userId: actorId,
            reason: `خرید ${invoice.number} (${pricingMode === 'latest' ? 'آخرین قیمت' : 'میانگین موزون'})`,
          },
        });
        pricingUpdates.push({
          inventoryItemId: line.itemId,
          productName: inventory.find((i) => i?.id === line.itemId)?.product.name ?? '',
          oldPurchasePrice: String(current!.purchasePrice),
          newPurchasePrice: String(nextPurchasePrice),
          oldSalePrice: String(current!.salePrice),
          newSalePrice: String(nextSalePrice),
          newQuantity: nextQty,
        });
      }

      await writeAudit(tx, {
        userId: actorId,
        ip,
        action: 'create',
        entityType: 'purchase_invoice',
        entityId: invoice.id,
        after: { number: invoice.number, supplierId, total: String(total), pricingMode },
      });
      return { ok: true, data: { ...invoice, pricingUpdates } };
    });
  }
}
