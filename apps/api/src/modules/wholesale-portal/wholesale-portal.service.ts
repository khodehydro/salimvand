import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from '../../prisma.service';
import { writeAudit } from '../../common/audit/audit-log';
import { NotificationsService } from '../notifications/notifications.service';
import { randomBytes } from 'node:crypto';
import { toAsciiDigits } from '@salimvand/shared';

type PartnerTokenPayload = {
  sub: string;
  kind: 'wholesale_partner';
  mobile: string;
};

function partnerJwtSecret(): string {
  return process.env.JWT_ACCESS_SECRET ?? 'development-access-secret-change-me';
}

export function resolvePartnerUnitPrice(
  baseSalePrice: bigint,
  productWholesalePrice: bigint | null | undefined,
  overridePrice: bigint | undefined,
  partnerDiscountPercent: number,
): { unitPrice: bigint; source: 'override' | 'wholesale' | 'partner_discount' | 'sale' } {
  if (overridePrice !== undefined && overridePrice > 0n) {
    return { unitPrice: overridePrice, source: 'override' };
  }
  if (productWholesalePrice !== null && productWholesalePrice !== undefined && productWholesalePrice > 0n) {
    return { unitPrice: productWholesalePrice, source: 'wholesale' };
  }
  if (partnerDiscountPercent > 0 && partnerDiscountPercent < 100 && baseSalePrice > 0n) {
    const discount = (baseSalePrice * BigInt(Math.min(70, partnerDiscountPercent))) / 100n;
    return { unitPrice: baseSalePrice - discount, source: 'partner_discount' };
  }
  return { unitPrice: baseSalePrice, source: 'sale' };
}

@Injectable()
export class WholesalePortalService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  // --- Admin: Partners CRUD ---

  async listPartners() {
    const partners = await this.prisma.wholesalePartner.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        customer: { select: { id: true, name: true, mobile: true, creditLimit: true } },
        priceOverrides: { select: { id: true } },
        orders: { select: { id: true, total: true, status: true } },
      },
    });
    return {
      ok: true,
      data: partners.map((p) => ({
        id: p.id,
        customerId: p.customerId,
        name: p.name,
        shopName: p.shopName,
        mobile: p.mobile,
        portalCode: p.portalCode,
        discountPercent: p.discountPercent,
        creditLimit: String(p.creditLimit),
        address: p.address,
        notes: p.notes,
        isActive: p.isActive,
        lastLoginAt: p.lastLoginAt,
        createdAt: p.createdAt,
        overrideCount: p.priceOverrides.length,
        orderCount: p.orders.length,
        totalOrderedRial: String(p.orders.reduce((s, o) => s + o.total, 0n)),
      })),
    };
  }

  async createPartner(
    input: {
      name?: string;
      shopName?: string;
      mobile?: string;
      portalCode?: string;
      discountPercent?: number;
      creditLimit?: number | string;
      address?: string;
      notes?: string;
      customerId?: string;
    },
    actorId: string,
    ip?: string,
  ) {
    const name = String(input.name ?? '').trim();
    const mobile = toAsciiDigits(String(input.mobile ?? '')).replace(/\D/g, '');
    if (!name) throw new BadRequestException('نام تعمیرکار یا همکار الزامی است');
    if (mobile.length < 10) throw new BadRequestException('شماره موبایل معتبر الزامی است');

    const existing = await this.prisma.wholesalePartner.findUnique({ where: { mobile } });
    if (existing) throw new BadRequestException('همکاری با این شماره موبایل قبلاً ثبت شده است');

    const portalCode =
      String(input.portalCode ?? '').trim().toUpperCase() ||
      `MK-${Math.floor(1000 + Math.random() * 9000)}`;

    const discountPercent = Math.max(0, Math.min(70, Math.round(Number(input.discountPercent ?? 10))));
    const cleanedLimit = toAsciiDigits(String(input.creditLimit ?? '0')).replace(/\D/g, '');
    const creditLimit = BigInt(cleanedLimit || '0');

    // Auto-link or create customer record for unified accounting & invoicing
    let customerId = input.customerId?.trim() || null;
    if (!customerId) {
      const existingCustomer = await this.prisma.customer.findUnique({ where: { mobile } });
      if (existingCustomer) {
        const updatedCust = await this.prisma.customer.update({
          where: { id: existingCustomer.id },
          data: {
            isWholesalePartner: true,
            partnerDiscountPercent: discountPercent,
            creditLimit,
          },
        });
        customerId = updatedCust.id;
      } else {
        const createdCust = await this.prisma.customer.create({
          data: {
            name,
            mobile,
            address: input.address?.trim() || null,
            notes: input.notes?.trim() || 'همکار / تعمیرکار',
            isWholesalePartner: true,
            partnerDiscountPercent: discountPercent,
            creditLimit,
          },
        });
        customerId = createdCust.id;
      }
    }

    const partner = await this.prisma.wholesalePartner.create({
      data: {
        customerId,
        name,
        shopName: input.shopName?.trim() || null,
        mobile,
        portalCode,
        discountPercent,
        creditLimit,
        address: input.address?.trim() || null,
        notes: input.notes?.trim() || null,
        isActive: true,
      },
    });

    await writeAudit(this.prisma as never, {
      userId: actorId,
      ip,
      action: 'create',
      entityType: 'wholesale_partner',
      entityId: partner.id,
      after: { name, mobile, portalCode, discountPercent, creditLimit: String(creditLimit) },
    });

    return { ok: true, data: partner };
  }

  async updatePartner(
    id: string,
    input: {
      name?: string;
      shopName?: string;
      portalCode?: string;
      regenerateCode?: boolean;
      discountPercent?: number;
      creditLimit?: number | string;
      address?: string;
      notes?: string;
      isActive?: boolean;
    },
    actorId: string,
    ip?: string,
  ) {
    const existing = await this.prisma.wholesalePartner.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('همکار یافت نشد');

    const cleanedLimit =
      input.creditLimit !== undefined
        ? toAsciiDigits(String(input.creditLimit)).replace(/\D/g, '')
        : undefined;
    const nextLimit = cleanedLimit !== undefined ? BigInt(cleanedLimit || '0') : existing.creditLimit;
    const nextDiscount =
      input.discountPercent !== undefined
        ? Math.max(0, Math.min(70, Math.round(Number(input.discountPercent) || 0)))
        : existing.discountPercent;
    const nextCode = input.regenerateCode
      ? `MK-${Math.floor(1000 + Math.random() * 9000)}`
      : input.portalCode?.trim().toUpperCase() || existing.portalCode;

    const updated = await this.prisma.wholesalePartner.update({
      where: { id },
      data: {
        name: input.name?.trim() || existing.name,
        shopName: input.shopName !== undefined ? input.shopName.trim() || null : existing.shopName,
        portalCode: nextCode,
        discountPercent: nextDiscount,
        creditLimit: nextLimit >= 0n ? nextLimit : 0n,
        address: input.address !== undefined ? input.address.trim() || null : existing.address,
        notes: input.notes !== undefined ? input.notes.trim() || null : existing.notes,
        isActive: input.isActive !== undefined ? Boolean(input.isActive) : existing.isActive,
      },
    });

    if (updated.customerId) {
      await this.prisma.customer.update({
        where: { id: updated.customerId },
        data: { creditLimit: updated.creditLimit, partnerDiscountPercent: updated.discountPercent, isWholesalePartner: true },
      }).catch(() => undefined);
    }

    await writeAudit(this.prisma as never, {
      userId: actorId,
      ip,
      action: 'update',
      entityType: 'wholesale_partner',
      entityId: id,
      after: { portalCode: updated.portalCode, discountPercent: updated.discountPercent, isActive: updated.isActive },
    });
    return { ok: true, data: updated };
  }

  /** List active products with base wholesale price + partner's custom per-product overrides. */
  async getPartnerPrices(partnerId: string) {
    const partner = await this.prisma.wholesalePartner.findUnique({
      where: { id: partnerId },
      include: { priceOverrides: true },
    });
    if (!partner) throw new NotFoundException('همکار یافت نشد');

    const products = await this.prisma.product.findMany({
      where: { status: 'active', deletedAt: null },
      orderBy: { name: 'asc' },
      include: {
        category: { select: { name: true } },
        compatibilities: { include: { model: { select: { name: true, make: { select: { name: true } } } } } },
        inventoryItems: {
          where: { isActive: true },
          select: { id: true, salePrice: true, purchasePrice: true, quantity: true, brand: { select: { name: true } } },
        },
      },
    });

    const overrideMap = new Map(partner.priceOverrides.map((o) => [o.productId, o.wholesalePrice]));

    return {
      ok: true,
      data: {
        partner: {
          id: partner.id,
          name: partner.name,
          shopName: partner.shopName,
          discountPercent: partner.discountPercent,
          portalCode: partner.portalCode,
        },
        products: products.map((p) => {
          const primaryInv = p.inventoryItems.find((i) => i.quantity > 0) ?? p.inventoryItems[0];
          const baseSale = primaryInv?.salePrice ?? 0n;
          const overridePrice = overrideMap.get(p.id);
          const effective = resolvePartnerUnitPrice(baseSale, p.wholesalePrice, overridePrice, partner.discountPercent);
          return {
            productId: p.id,
            name: p.name,
            code: p.code,
            categoryName: p.category.name,
            brands: p.inventoryItems.map((i) => i.brand?.name).filter(Boolean) as string[],
            stockQty: p.inventoryItems.reduce((s, i) => s + i.quantity, 0),
            baseSalePrice: String(baseSale),
            productWholesalePrice: p.wholesalePrice ? String(p.wholesalePrice) : null,
            overridePrice: overridePrice ? String(overridePrice) : null,
            effectivePrice: String(effective.unitPrice),
            priceSource: effective.source,
          };
        }),
      },
    };
  }

  async savePartnerPriceOverrides(
    partnerId: string,
    overrides: Array<{ productId: string; wholesalePriceRial: number | string | null }>,
    actorId: string,
    ip?: string,
  ) {
    const partner = await this.prisma.wholesalePartner.findUnique({ where: { id: partnerId } });
    if (!partner) throw new NotFoundException('همکار یافت نشد');

    await this.prisma.$transaction(async (tx) => {
      for (const item of overrides) {
        if (!item.productId) continue;
        if (item.wholesalePriceRial === null || item.wholesalePriceRial === '' || Number(item.wholesalePriceRial) <= 0) {
          await tx.partnerPriceOverride.deleteMany({ where: { partnerId, productId: item.productId } });
        } else {
          const cleaned = toAsciiDigits(String(item.wholesalePriceRial)).replace(/\D/g, '');
          const price = BigInt(cleaned || '0');
          await tx.partnerPriceOverride.upsert({
            where: { partnerId_productId: { partnerId, productId: item.productId } },
            create: { partnerId, productId: item.productId, wholesalePrice: price },
            update: { wholesalePrice: price },
          });
        }
      }
      await writeAudit(tx, {
        userId: actorId,
        ip,
        action: 'update',
        entityType: 'wholesale_partner_prices',
        entityId: partnerId,
        after: { updatedCount: overrides.length },
      });
    });

    return this.getPartnerPrices(partnerId);
  }

  async setProductWholesalePrice(productId: string, wholesalePriceRial: number | string | null) {
    const product = await this.prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw new NotFoundException('محصول یافت نشد');
    if (wholesalePriceRial === null || wholesalePriceRial === '' || Number(wholesalePriceRial) <= 0) {
      const updated = await this.prisma.product.update({ where: { id: productId }, data: { wholesalePrice: null } });
      return { ok: true, data: { id: updated.id, wholesalePrice: null } };
    }
    const cleaned = toAsciiDigits(String(wholesalePriceRial)).replace(/\D/g, '');
    const updated = await this.prisma.product.update({
      where: { id: productId },
      data: { wholesalePrice: BigInt(cleaned || '0') },
    });
    return { ok: true, data: { id: updated.id, wholesalePrice: String(updated.wholesalePrice) } };
  }

  // --- Admin: Wholesale Orders ---

  async listOrders(status?: string) {
    const orders = await this.prisma.wholesaleOrder.findMany({
      where: status && status !== 'all' ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        partner: { select: { id: true, name: true, shopName: true, mobile: true, portalCode: true, discountPercent: true } },
        items: true,
      },
    });
    return { ok: true, data: orders };
  }

  async updateOrderStatus(orderId: string, status: string, actorId: string, ip?: string) {
    const allowed = ['pending', 'confirmed', 'ready', 'delivered', 'cancelled', 'invoiced'];
    if (!allowed.includes(status)) throw new BadRequestException('وضعیت سفارش معتبر نیست');
    const order = await this.prisma.wholesaleOrder.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('سفارش یافت نشد');
    const updated = await this.prisma.wholesaleOrder.update({ where: { id: orderId }, data: { status } });
    await writeAudit(this.prisma as never, {
      userId: actorId,
      ip,
      action: 'update',
      entityType: 'wholesale_order',
      entityId: orderId,
      before: { status: order.status },
      after: { status },
    });
    return { ok: true, data: updated };
  }

  /** One-click conversion of a mechanic's mobile order into an official store sales Invoice! */
  async convertOrderToInvoice(orderId: string, actorId: string, ip?: string, paidNow?: number | string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.wholesaleOrder.findUnique({
        where: { id: orderId },
        include: { partner: true, items: true },
      });
      if (!order) throw new NotFoundException('سفارش همکار یافت نشد');
      if (order.invoiceId) {
        const existingInv = await tx.invoice.findUnique({ where: { id: order.invoiceId } });
        return { ok: true, data: { order, invoice: existingInv, alreadyInvoiced: true } };
      }
      if (!order.items.length) throw new BadRequestException('سفارش فاقد قلم کالا است');

      // Ensure partner has a linked Customer record
      let customerId = order.partner.customerId;
      if (!customerId) {
        const existingCust = await tx.customer.findUnique({ where: { mobile: order.partner.mobile } });
        if (existingCust) {
          customerId = existingCust.id;
        } else {
          const created = await tx.customer.create({
            data: {
              name: order.partner.name,
              mobile: order.partner.mobile,
              address: order.partner.address,
              isWholesalePartner: true,
              partnerDiscountPercent: order.partner.discountPercent,
              creditLimit: order.partner.creditLimit,
            },
          });
          customerId = created.id;
        }
        await tx.wholesalePartner.update({ where: { id: order.partnerId }, data: { customerId } });
      }

      const customer = await tx.customer.findUnique({ where: { id: customerId } });
      const subtotal = order.subtotal;
      const total = order.total;
      const paidCleaned = toAsciiDigits(String(paidNow ?? '0')).replace(/\D/g, '');
      const paidAmount = BigInt(paidCleaned || '0') > total ? total : BigInt(paidCleaned || '0');

      const invoiceItemsData: Array<{
        inventoryItemId: string;
        productName: string;
        quantity: number;
        unitPrice: bigint;
        lineTotal: bigint;
      }> = [];

      for (const item of order.items) {
        let invId = item.inventoryItemId;
        if (!invId) {
          const found = await tx.inventoryItem.findFirst({
            where: { productId: item.productId, isActive: true },
            orderBy: { quantity: 'desc' },
          });
          invId = found?.id ?? null;
        }
        if (!invId) {
          // Fallback: ensure an inventory line exists for this product
          const createdInv = await tx.inventoryItem.create({
            data: {
              productId: item.productId,
              barcode: `629${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 90 + 10)}`,
              quantity: 0,
              salePrice: item.unitPrice,
              isActive: true,
            },
          });
          invId = createdInv.id;
        }
        const inv = await tx.inventoryItem.findUnique({ where: { id: invId } });
        if (inv && inv.quantity > 0) {
          const nextQty = Math.max(0, inv.quantity - item.quantity);
          await tx.inventoryItem.update({ where: { id: inv.id }, data: { quantity: nextQty } });
          await tx.inventoryTransaction.create({
            data: {
              itemId: inv.id,
              type: 'sale',
              quantityChange: -Math.min(inv.quantity, item.quantity),
              quantityAfter: nextQty,
              refType: 'wholesale_order',
              refId: order.id,
              reason: `سفارش همکار ${order.number}`,
              userId: actorId,
            },
          });
        }
        invoiceItemsData.push({
          inventoryItemId: invId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.lineTotal,
        });
      }

      const invoiceNumber = `INV-W${Date.now().toString().slice(-7)}`;
      const invoice = await tx.invoice.create({
        data: {
          number: invoiceNumber,
          publicTokenHash: randomBytes(24).toString('hex'),
          status: 'issued',
          customerId,
          customerName: customer?.name ?? order.partner.name,
          customerMobile: customer?.mobile ?? order.partner.mobile,
          customerAddress: customer?.address ?? order.partner.address,
          subtotal,
          discount: order.discount,
          total,
          paidAmount,
          paymentStatus: paidAmount >= total ? 'paid' : paidAmount > 0n ? 'partial' : 'unpaid',
          paymentMethod: paidAmount > 0n ? 'cash' : 'credit',
          issuedById: actorId,
          items: { create: invoiceItemsData },
        },
        include: { items: true },
      });

      if (paidAmount > 0n && customerId) {
        await tx.customerPayment.create({
          data: {
            customerId,
            invoiceId: invoice.id,
            amount: paidAmount,
            method: 'cash',
            notes: `تسویه سفارش همکار ${order.number}`,
            receivedById: actorId,
          },
        });
      }

      const updatedOrder = await tx.wholesaleOrder.update({
        where: { id: order.id },
        data: {
          status: 'invoiced',
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
        },
        include: { items: true, partner: true },
      });

      await writeAudit(tx, {
        userId: actorId,
        ip,
        action: 'update',
        entityType: 'wholesale_order',
        entityId: order.id,
        after: { status: 'invoiced', invoiceId: invoice.id, invoiceNumber: invoice.number },
      });

      const share = this.buildOrderShareMessage(updatedOrder, invoice.number);
      return { ok: true, data: { order: updatedOrder, invoice, share } };
    });
  }

  private buildOrderShareMessage(
    order: {
      number: string;
      total: bigint;
      discount: bigint;
      createdAt: Date;
      partner: { name: string; mobile: string };
      items: Array<{ productName: string; quantity: number; unitPrice: bigint; lineTotal: bigint }>;
    },
    invoiceNumber?: string | null,
  ) {
    const lines = order.items
      .map((i) => `• ${i.productName} × ${i.quantity.toLocaleString('fa-IR')} — ${Number(i.lineTotal).toLocaleString('fa-IR')} ریال`)
      .join('\n');
    const text = [
      `فروشگاه لوازم یدکی سلیم‌وند (میاندوآب)`,
      `فاکتور همکاری / سفارش: ${invoiceNumber || order.number}`,
      `همکار گرامی: ${order.partner.name}`,
      `تاریخ: ${new Date(order.createdAt).toLocaleDateString('fa-IR')}`,
      `----------------`,
      lines,
      `----------------`,
      `جمع کل قابل پرداخت: ${Number(order.total).toLocaleString('fa-IR')} ریال`,
      `با تشکر از همکاری شما`,
    ].join('\n');
    const digits = order.partner.mobile.replace(/\D/g, '');
    const intl = digits.startsWith('0') ? `98${digits.slice(1)}` : digits;
    return {
      message: text,
      whatsappUrl: `https://wa.me/${intl}?text=${encodeURIComponent(text)}`,
      baleUrl: `https://ble.ir/${intl}`,
    };
  }

  async shareOrderToPartner(
    orderId: string,
    input: { channels?: Array<'bale' | 'sms' | 'telegram'> },
  ) {
    const order = await this.prisma.wholesaleOrder.findUnique({
      where: { id: orderId },
      include: { partner: true, items: true },
    });
    if (!order) throw new NotFoundException('سفارش یافت نشد');
    const share = this.buildOrderShareMessage(order, order.invoiceNumber);
    const channels = input.channels?.length ? input.channels : (['bale'] as const);
    const deliveries: Array<{ channel: string; sent: boolean; error?: string }> = [];
    if (this.notifications) {
      for (const ch of channels) {
        const res = await this.notifications.sendDirectMessage({
          channels: [ch],
          mobile: order.partner.mobile,
          message: share.message,
          template: 'wholesale.order',
        });
        deliveries.push(...res.results);
      }
    }
    return { ok: true, data: { ...share, deliveries } };
  }

  // --- Public Mobile Portal for Mechanics & Wholesale Partners ---

  async partnerLogin(rawMobile: string, rawPortalCode: string) {
    const mobile = toAsciiDigits(String(rawMobile ?? '')).replace(/\D/g, '');
    const portalCode = toAsciiDigits(String(rawPortalCode ?? '')).trim().toUpperCase();
    if (!mobile || !portalCode) throw new BadRequestException('شماره موبایل و کد همکاری الزامی است');

    const partner = await this.prisma.wholesalePartner.findUnique({ where: { mobile } });
    if (!partner || !partner.isActive || partner.portalCode.toUpperCase() !== portalCode) {
      throw new UnauthorizedException('شماره موبایل یا کد همکاری اشتباه است یا حساب غیرفعال است');
    }

    await this.prisma.wholesalePartner.update({
      where: { id: partner.id },
      data: { lastLoginAt: new Date() },
    });

    const token = jwt.sign(
      { sub: partner.id, kind: 'wholesale_partner', mobile: partner.mobile } satisfies PartnerTokenPayload,
      partnerJwtSecret(),
      { expiresIn: '30d' },
    );

    return {
      ok: true,
      data: {
        token,
        partner: {
          id: partner.id,
          name: partner.name,
          shopName: partner.shopName,
          mobile: partner.mobile,
          discountPercent: partner.discountPercent,
          creditLimit: String(partner.creditLimit),
          address: partner.address,
        },
      },
    };
  }

  verifyPartnerToken(token: string): PartnerTokenPayload {
    try {
      const decoded = jwt.verify(token, partnerJwtSecret()) as PartnerTokenPayload;
      if (decoded.kind !== 'wholesale_partner' || !decoded.sub) {
        throw new UnauthorizedException('توکن همکاری نامعتبر است');
      }
      return decoded;
    } catch {
      throw new UnauthorizedException('نشست همکاری منقضی شده است؛ دوباره وارد شوید');
    }
  }

  /** Mobile partner catalog showing personalized per-partner prices. */
  async getPartnerCatalog(partnerId: string, query?: { q?: string; categoryId?: string; vehicle?: string; inStock?: boolean }) {
    const partner = await this.prisma.wholesalePartner.findUnique({
      where: { id: partnerId },
      include: { priceOverrides: true },
    });
    if (!partner || !partner.isActive) throw new UnauthorizedException('حساب همکار فعال نیست');

    const [products, categories, settingProfile] = await Promise.all([
      this.prisma.product.findMany({
        where: {
          status: 'active',
          deletedAt: null,
          ...(query?.categoryId ? { categoryId: query.categoryId } : {}),
          ...(query?.q?.trim()
            ? {
                OR: [
                  { name: { contains: query.q.trim(), mode: 'insensitive' } },
                  { code: { contains: query.q.trim(), mode: 'insensitive' } },
                  { partNumber: { contains: query.q.trim(), mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: { updatedAt: 'desc' },
        take: 200,
        include: {
          category: { select: { id: true, name: true } },
          images: { orderBy: { sort: 'asc' }, take: 1 },
          compatibilities: { include: { model: { select: { id: true, name: true, make: { select: { name: true } } } }, trim: { select: { name: true } } } },
          inventoryItems: {
            where: { isActive: true },
            include: { brand: { select: { id: true, name: true } } },
          },
        },
      }),
      this.prisma.category.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      this.prisma.setting.findUnique({ where: { key: 'store.profile' } }),
    ]);

    const overrideMap = new Map(partner.priceOverrides.map((o) => [o.productId, o.wholesalePrice]));
    const storeProfile = (settingProfile?.value ?? {}) as { name?: string; phones?: string; address?: string };

    const rows = products
      .map((p) => {
        const invItems = p.inventoryItems;
        const stockQty = invItems.reduce((s, i) => s + i.quantity, 0);
        if (query?.inStock && stockQty <= 0) return null;
        const vehicles = p.compatibilities.map((c) => `${c.model.make.name} ${c.model.name}${c.trim ? ` ${c.trim.name}` : ''}`);
        if (query?.vehicle?.trim() && !vehicles.some((v) => v.includes(query.vehicle!.trim()))) return null;
        const primaryInv = invItems.find((i) => i.quantity > 0) ?? invItems[0];
        const baseSale = primaryInv?.salePrice ?? 0n;
        const overridePrice = overrideMap.get(p.id);
        const effective = resolvePartnerUnitPrice(baseSale, p.wholesalePrice, overridePrice, partner.discountPercent);
        return {
          productId: p.id,
          inventoryItemId: primaryInv?.id ?? null,
          code: p.code,
          partNumber: p.partNumber,
          name: p.name,
          category: p.category,
          image: p.images[0] ?? null,
          brands: invItems.map((i) => ({ inventoryItemId: i.id, name: i.brand?.name ?? 'متفرقه', quantity: i.quantity, salePrice: String(i.salePrice) })),
          vehicles,
          inStock: stockQty > 0,
          stockQty,
          baseSalePrice: String(baseSale),
          partnerPrice: String(effective.unitPrice),
          priceSource: effective.source,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return {
      ok: true,
      data: {
        partner: {
          id: partner.id,
          name: partner.name,
          shopName: partner.shopName,
          mobile: partner.mobile,
          discountPercent: partner.discountPercent,
          creditLimit: String(partner.creditLimit),
        },
        store: {
          name: storeProfile.name ?? 'فروشگاه سلیم‌وند',
          phone: storeProfile.phones ?? '09355217757',
          address: storeProfile.address ?? 'میاندوآب (قوشاچای)',
        },
        categories,
        items: rows,
      },
    };
  }

  /** Mechanic submits a direct wholesale order from mobile. */
  async createPartnerOrder(
    partnerId: string,
    input: {
      items?: Array<{ productId: string; inventoryItemId?: string; quantity: number }>;
      customerNote?: string;
      notes?: string;
    },
  ) {
    const partner = await this.prisma.wholesalePartner.findUnique({
      where: { id: partnerId },
      include: { priceOverrides: true },
    });
    if (!partner || !partner.isActive) throw new UnauthorizedException('حساب همکار فعال نیست');
    if (!Array.isArray(input.items) || !input.items.length)
      throw new BadRequestException('سبد سفارش خالی است');

    const overrideMap = new Map(partner.priceOverrides.map((o) => [o.productId, o.wholesalePrice]));
    let subtotal = 0n;
    let total = 0n;
    const preparedItems: Array<{
      productId: string;
      inventoryItemId: string | null;
      productName: string;
      brandName: string | null;
      quantity: number;
      unitPrice: bigint;
      lineTotal: bigint;
    }> = [];

    for (const reqItem of input.items) {
      const qty = Math.max(1, Math.min(500, Math.round(Number(reqItem.quantity) || 1)));
      const product = await this.prisma.product.findUnique({
        where: { id: reqItem.productId },
        include: {
          inventoryItems: {
            where: { isActive: true },
            include: { brand: true },
          },
        },
      });
      if (!product) throw new NotFoundException('یکی از محصولات سفارش یافت نشد');
      const inv =
        (reqItem.inventoryItemId
          ? product.inventoryItems.find((i) => i.id === reqItem.inventoryItemId)
          : null) ??
        product.inventoryItems.find((i) => i.quantity > 0) ??
        product.inventoryItems[0];

      const baseSale = inv?.salePrice ?? 0n;
      const effective = resolvePartnerUnitPrice(
        baseSale,
        product.wholesalePrice,
        overrideMap.get(product.id),
        partner.discountPercent,
      );
      const baseLine = baseSale * BigInt(qty);
      const lineTotal = effective.unitPrice * BigInt(qty);
      subtotal += baseLine;
      total += lineTotal;
      preparedItems.push({
        productId: product.id,
        inventoryItemId: inv?.id ?? null,
        productName: product.name,
        brandName: inv?.brand?.name ?? null,
        quantity: qty,
        unitPrice: effective.unitPrice,
        lineTotal,
      });
    }

    const discount = subtotal > total ? subtotal - total : 0n;
    const number = `WH-${Date.now().toString().slice(-7)}`;

    const order = await this.prisma.wholesaleOrder.create({
      data: {
        number,
        partnerId: partner.id,
        status: 'pending',
        subtotal,
        discount,
        total,
        customerNote: input.customerNote?.trim() || null,
        notes: input.notes?.trim() || null,
        items: { create: preparedItems },
      },
      include: { items: true, partner: true },
    });

    // Notify store on Telegram/Bale best-effort
    if (this.notifications) {
      const summaryText = [
        `سفارش جدید همکار / تعمیرکار (${order.number})`,
        `همکار: ${partner.name}${partner.shopName ? ` — ${partner.shopName}` : ''} (${partner.mobile})`,
        ...preparedItems.slice(0, 6).map((i) => `• ${i.productName} × ${i.quantity}`),
        `مبلغ کل: ${Number(total).toLocaleString('fa-IR')} ریال`,
        input.customerNote ? `یادداشت: ${input.customerNote}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      void this.notifications.sendDirectMessage({ channels: ['telegram'], message: summaryText }).catch(() => undefined);
    }

    return {
      ok: true,
      data: {
        order,
        share: this.buildOrderShareMessage(order),
      },
    };
  }

  async getPartnerOrders(partnerId: string) {
    const orders = await this.prisma.wholesaleOrder.findMany({
      where: { partnerId },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: { items: true, partner: true },
    });
    return {
      ok: true,
      data: orders.map((o) => ({
        ...o,
        share: this.buildOrderShareMessage(o, o.invoiceNumber),
      })),
    };
  }
}
