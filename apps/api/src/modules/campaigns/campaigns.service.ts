import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../prisma.service';
import { writeAudit } from '../../common/audit/audit-log';
import { NotificationsService } from '../notifications/notifications.service';
import { applyFlashSaleDiscount, createSlug, formatRial } from '@salimvand/shared';

export type SmsSegmentType = 'all' | 'vehicle' | 'debtors' | 'wholesale' | 'inactive' | 'category_buyers';

@Injectable()
export class CampaignsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  // ==================== TARGETED SMS CAMPAIGNS ====================

  private async resolveSmsAudience(input: {
    segmentType?: SmsSegmentType;
    vehicleModelId?: string;
    vehicleTrimId?: string;
    categoryId?: string;
    inactiveDays?: number;
  }): Promise<Array<{ id: string; name: string; mobile: string; debtRial?: string; vehicleLabel?: string }>> {
    const segmentType = input.segmentType ?? 'all';

    const customers = await this.prisma.customer.findMany({
      where: { isActive: true },
      include: {
        vehicles: {
          include: {
            trim: {
              include: {
                model: { include: { make: true } },
              },
            },
          },
        },
        invoices: {
          where: { status: 'issued' },
          select: {
            issuedAt: true,
            total: true,
            paidAmount: true,
            items: {
              select: {
                inventoryItem: {
                  select: {
                    product: { select: { categoryId: true } },
                  },
                },
              },
            },
          },
        },
        payments: { select: { amount: true } },
      },
      orderBy: { name: 'asc' },
    });

    const inactiveDays = Math.max(7, Number(input.inactiveDays ?? 90));
    const cutoff = new Date(Date.now() - inactiveDays * 86_400_000);

    const results: Array<{ id: string; name: string; mobile: string; debtRial?: string; vehicleLabel?: string }> = [];
    const seenMobiles = new Set<string>();

    for (const c of customers) {
      const mobile = c.mobile?.replace(/\D/g, '') ?? '';
      if (mobile.length < 10 || seenMobiles.has(mobile)) continue;

      const totalInvoiced = c.invoices.reduce((s, i) => s + i.total, 0n);
      const totalPaid =
        c.invoices.reduce((s, i) => s + i.paidAmount, 0n) + c.payments.reduce((s, p) => s + p.amount, 0n);
      const debt = totalInvoiced > totalPaid ? totalInvoiced - totalPaid : 0n;

      let vehicleLabel: string | undefined;
      let matched = false;

      if (segmentType === 'all') {
        matched = true;
      } else if (segmentType === 'vehicle') {
        const vMatch = c.vehicles.find((cv) => {
          if (!cv.trim) return false;
          if (input.vehicleTrimId && cv.trimId === input.vehicleTrimId) return true;
          if (input.vehicleModelId && cv.trim.modelId === input.vehicleModelId) return true;
          return false;
        });
        if (vMatch?.trim) {
          matched = true;
          vehicleLabel = `${vMatch.trim.model.make.name} ${vMatch.trim.model.name} ${vMatch.trim.name}`;
        }
      } else if (segmentType === 'debtors') {
        matched = debt > 0n;
      } else if (segmentType === 'wholesale') {
        matched = Boolean(c.isWholesalePartner);
      } else if (segmentType === 'inactive') {
        const latestInvoice = c.invoices
          .map((i) => new Date(i.issuedAt).getTime())
          .sort((a, b) => b - a)[0];
        matched = !latestInvoice || latestInvoice < cutoff.getTime();
      } else if (segmentType === 'category_buyers') {
        if (!input.categoryId) {
          matched = true;
        } else {
          matched = c.invoices.some((inv) =>
            inv.items.some((it) => it.inventoryItem?.product?.categoryId === input.categoryId),
          );
        }
      }

      if (matched) {
        seenMobiles.add(mobile);
        results.push({
          id: c.id,
          name: c.name,
          mobile,
          debtRial: debt > 0n ? String(debt) : undefined,
          vehicleLabel,
        });
      }
    }

    return results;
  }

  async previewSmsAudience(input: {
    segmentType?: SmsSegmentType;
    vehicleModelId?: string;
    vehicleTrimId?: string;
    categoryId?: string;
    inactiveDays?: number;
  }) {
    const audience = await this.resolveSmsAudience(input);
    return {
      ok: true,
      data: {
        recipientCount: audience.length,
        sample: audience.slice(0, 25),
      },
    };
  }

  async sendSmsCampaign(
    input: {
      title?: string;
      segmentType?: SmsSegmentType;
      vehicleModelId?: string;
      vehicleTrimId?: string;
      categoryId?: string;
      inactiveDays?: number;
      message?: string;
      dryRun?: boolean;
    },
    actorId: string,
    ip?: string,
  ) {
    const messageTemplate = String(input.message ?? '').trim();
    if (messageTemplate.length < 5) throw new BadRequestException('متن پیامک باید حداقل ۵ کاراکتر باشد');
    if (messageTemplate.length > 900) throw new BadRequestException('متن پیامک بیش از حد طولانی است');

    const segmentType = input.segmentType ?? 'all';
    const audience = await this.resolveSmsAudience({
      segmentType,
      vehicleModelId: input.vehicleModelId,
      vehicleTrimId: input.vehicleTrimId,
      categoryId: input.categoryId,
      inactiveDays: input.inactiveDays,
    });

    if (!audience.length) {
      return {
        ok: true,
        data: {
          recipientCount: 0,
          sentCount: 0,
          failedCount: 0,
          status: 'empty',
          message: 'هیچ مخاطبی با این فیلتر یافت نشد.',
          previewMessages: [],
        },
      };
    }

    const renderFor = (person: (typeof audience)[number]) =>
      messageTemplate
        .replace(/\{name\}/g, person.name)
        .replace(/\{store\}/g, 'فروشگاه سلیم‌وند میاندوآب')
        .replace(/\{amount\}/g, person.debtRial ? formatRial(person.debtRial) : '۰ ریال');

    if (input.dryRun || !this.notifications) {
      return {
        ok: true,
        data: {
          recipientCount: audience.length,
          sentCount: 0,
          failedCount: 0,
          status: 'preview',
          previewMessages: audience.slice(0, 5).map((p) => ({
            mobile: p.mobile,
            name: p.name,
            text: renderFor(p),
          })),
        },
      };
    }

    let sentCount = 0;
    let failedCount = 0;
    for (const person of audience.slice(0, 200)) {
      const res = await this.notifications.sendDirectMessage({
        channels: ['sms'],
        mobile: person.mobile,
        message: renderFor(person),
        template: 'sms.campaign',
      });
      const smsRes = res.results[0];
      if (smsRes?.sent) sentCount += 1;
      else failedCount += 1;
    }

    const title =
      input.title?.trim() ||
      `کمپین پیامکی (${segmentType}) — ${new Date().toLocaleDateString('fa-IR')}`;

    const campaign = await this.prisma.smsCampaign.create({
      data: {
        title,
        segmentType,
        segmentFilter: {
          vehicleModelId: input.vehicleModelId ?? null,
          vehicleTrimId: input.vehicleTrimId ?? null,
          categoryId: input.categoryId ?? null,
          inactiveDays: input.inactiveDays ?? null,
        },
        message: messageTemplate,
        recipientCount: audience.length,
        sentCount,
        failedCount,
        status: sentCount > 0 ? 'completed' : 'failed',
        createdById: actorId,
        sentAt: new Date(),
      },
    });

    await writeAudit(this.prisma as never, {
      userId: actorId,
      ip,
      action: 'create',
      entityType: 'sms_campaign',
      entityId: campaign.id,
      after: { title, segmentType, recipientCount: audience.length, sentCount, failedCount },
    });

    return {
      ok: true,
      data: {
        campaign,
        recipientCount: audience.length,
        sentCount,
        failedCount,
        status: campaign.status,
      },
    };
  }

  async listSmsCampaigns() {
    const rows = await this.prisma.smsCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { ok: true, data: rows };
  }

  // ==================== TIMED FLASH SALE CAMPAIGNS ====================

  async listFlashSales() {
    const now = new Date();
    const campaigns = await this.prisma.flashSaleCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                code: true,
                slug: true,
                inventoryItems: {
                  where: { isActive: true },
                  select: { salePrice: true, quantity: true },
                },
              },
            },
          },
        },
      },
    });

    return {
      ok: true,
      data: campaigns.map((c) => {
        const status = !c.isActive
          ? 'inactive'
          : now < c.startsAt
            ? 'scheduled'
            : now > c.endsAt
              ? 'expired'
              : 'active';
        return {
          id: c.id,
          title: c.title,
          slug: c.slug,
          description: c.description,
          startsAt: c.startsAt,
          endsAt: c.endsAt,
          discountPercent: c.discountPercent,
          isActive: c.isActive,
          status,
          notifyTelegram: c.notifyTelegram,
          notifyBale: c.notifyBale,
          createdAt: c.createdAt,
          remainingSeconds: status === 'active' ? Math.max(0, Math.floor((c.endsAt.getTime() - now.getTime()) / 1000)) : 0,
          items: c.items.map((it) => {
            const orig = it.product.inventoryItems[0]?.salePrice ?? 0n;
            const discPct = it.discountPercent ?? c.discountPercent;
            const calc = applyFlashSaleDiscount(orig, discPct, it.specialPrice);
            return {
              id: it.id,
              productId: it.product.id,
              productName: it.product.name,
              productCode: it.product.code,
              productSlug: it.product.slug,
              discountPercent: calc.discountPercent,
              specialPrice: it.specialPrice ? String(it.specialPrice) : null,
              originalPriceRial: String(calc.originalPriceRial),
              finalPriceRial: String(calc.finalPriceRial),
            };
          }),
        };
      }),
    };
  }

  async createFlashSale(
    input: {
      title?: string;
      description?: string;
      startsAt?: string;
      endsAt?: string;
      durationHours?: number;
      discountPercent?: number;
      productIds?: string[];
      items?: Array<{ productId: string; discountPercent?: number; specialPrice?: number | string }>;
      notifyTelegram?: boolean;
      notifyBale?: boolean;
    },
    actorId: string,
    ip?: string,
  ) {
    const title = String(input.title ?? '').trim();
    if (!title) throw new BadRequestException('عنوان کمپین حراج الزامی است');
    const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
    const durationHours = Math.max(1, Math.min(720, Number(input.durationHours ?? 48)));
    const endsAt = input.endsAt ? new Date(input.endsAt) : new Date(startsAt.getTime() + durationHours * 3_600_000);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
      throw new BadRequestException('بازهٔ زمانی کمپین معتبر نیست');
    }
    const discountPercent = Math.max(1, Math.min(90, Math.round(Number(input.discountPercent ?? 20))));

    const itemInputs: Array<{ productId: string; discountPercent?: number; specialPrice?: bigint }> = [];
    if (Array.isArray(input.items) && input.items.length) {
      for (const it of input.items) {
        if (!it.productId) continue;
        const spec =
          it.specialPrice !== undefined && it.specialPrice !== '' && Number(it.specialPrice) > 0
            ? BigInt(String(it.specialPrice).replace(/\D/g, ''))
            : undefined;
        itemInputs.push({
          productId: it.productId,
          discountPercent: it.discountPercent ? Math.max(1, Math.min(90, Math.round(it.discountPercent))) : undefined,
          specialPrice: spec,
        });
      }
    } else if (Array.isArray(input.productIds) && input.productIds.length) {
      for (const pid of input.productIds) {
        if (pid) itemInputs.push({ productId: pid });
      }
    }

    if (!itemInputs.length) throw new BadRequestException('حداقل یک محصول برای حراج انتخاب کنید');

    const slug = `${createSlug(title) || 'flash-sale'}-${randomBytes(2).toString('hex')}`;

    const campaign = await this.prisma.flashSaleCampaign.create({
      data: {
        title,
        slug,
        description: input.description?.trim() || null,
        startsAt,
        endsAt,
        discountPercent,
        isActive: true,
        notifyTelegram: Boolean(input.notifyTelegram),
        notifyBale: Boolean(input.notifyBale),
        items: {
          create: itemInputs.map((it) => ({
            productId: it.productId,
            discountPercent: it.discountPercent ?? null,
            specialPrice: it.specialPrice ?? null,
          })),
        },
      },
      include: { items: { include: { product: { select: { name: true, code: true } } } } },
    });

    if ((input.notifyTelegram || input.notifyBale) && this.notifications) {
      const chs: Array<'telegram' | 'bale'> = [];
      if (input.notifyTelegram) chs.push('telegram');
      if (input.notifyBale) chs.push('bale');
      const msg = `کمپین حراج جدید فعال شد: «${title}»\nتخفیف تا ${discountPercent}٪ روی ${itemInputs.length} محصول\nپایان اعتبار: ${endsAt.toLocaleString('fa-IR')}`;
      void this.notifications.sendDirectMessage({ channels: chs, message: msg }).catch(() => undefined);
    }

    await writeAudit(this.prisma as never, {
      userId: actorId,
      ip,
      action: 'create',
      entityType: 'flash_sale_campaign',
      entityId: campaign.id,
      after: { title, discountPercent, itemCount: itemInputs.length, startsAt, endsAt },
    });

    return { ok: true, data: campaign };
  }

  async toggleFlashSale(id: string, input: { isActive?: boolean; extendHours?: number }, actorId: string, ip?: string) {
    const existing = await this.prisma.flashSaleCampaign.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('کمپین حراج یافت نشد');
    const nextEndsAt = input.extendHours
      ? new Date(Math.max(existing.endsAt.getTime(), Date.now()) + Number(input.extendHours) * 3_600_000)
      : existing.endsAt;
    const updated = await this.prisma.flashSaleCampaign.update({
      where: { id },
      data: {
        isActive: input.isActive !== undefined ? Boolean(input.isActive) : existing.isActive,
        endsAt: nextEndsAt,
      },
    });
    await writeAudit(this.prisma as never, {
      userId: actorId,
      ip,
      action: 'update',
      entityType: 'flash_sale_campaign',
      entityId: id,
      after: { isActive: updated.isActive, endsAt: updated.endsAt },
    });
    return { ok: true, data: updated };
  }

  async deleteFlashSale(id: string, actorId: string, ip?: string) {
    const existing = await this.prisma.flashSaleCampaign.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('کمپین حراج یافت نشد');
    await this.prisma.flashSaleCampaign.delete({ where: { id } });
    await writeAudit(this.prisma as never, {
      userId: actorId,
      ip,
      action: 'delete',
      entityType: 'flash_sale_campaign',
      entityId: id,
      before: { title: existing.title },
    });
    return { ok: true, data: { deleted: true } };
  }

  /** Public active flash sales for storefront banner & live Persian countdown timer. */
  async getActivePublicFlashSales() {
    const now = new Date();
    const [campaigns, pricingSetting] = await Promise.all([
      this.prisma.flashSaleCampaign.findMany({
        where: {
          isActive: true,
          startsAt: { lte: now },
          endsAt: { gte: now },
        },
        orderBy: { endsAt: 'asc' },
        include: {
          items: {
            include: {
              product: {
                include: {
                  category: { select: { name: true, slug: true } },
                  images: { orderBy: { sort: 'asc' }, take: 1, select: { path: true, alt: true } },
                  inventoryItems: { where: { isActive: true }, select: { salePrice: true, quantity: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.setting.findUnique({ where: { key: 'store.pricing' } }),
    ]);

    const showPrices = (pricingSetting?.value as { showPrices?: boolean } | null)?.showPrices === true;

    return {
      ok: true,
      data: {
        serverTime: now.toISOString(),
        showPrices,
        campaigns: campaigns.map((c) => ({
          id: c.id,
          title: c.title,
          slug: c.slug,
          description: c.description,
          startsAt: c.startsAt.toISOString(),
          endsAt: c.endsAt.toISOString(),
          discountPercent: c.discountPercent,
          remainingSeconds: Math.max(0, Math.floor((c.endsAt.getTime() - now.getTime()) / 1000)),
          items: c.items
            .map((it) => {
              const stockQty = it.product.inventoryItems.reduce((s, i) => s + i.quantity, 0);
              const orig = it.product.inventoryItems[0]?.salePrice ?? 0n;
              const discPct = it.discountPercent ?? c.discountPercent;
              const calc = applyFlashSaleDiscount(orig, discPct, it.specialPrice);
              return {
                productId: it.product.id,
                slug: it.product.slug,
                name: it.product.name,
                code: it.product.code,
                categoryName: it.product.category.name,
                image: it.product.images[0] ?? null,
                inStock: stockQty > 0,
                stockQty,
                discountPercent: calc.discountPercent,
                originalPrice: showPrices && calc.originalPriceRial > 0n ? String(calc.originalPriceRial) : null,
                salePrice: showPrices && calc.finalPriceRial > 0n ? String(calc.finalPriceRial) : null,
                campaignTitle: c.title,
                endsAt: c.endsAt.toISOString(),
              };
            })
            .filter((i) => i.inStock),
        })),
      },
    };
  }

  /** Helper called by CatalogService to enrich product cards & detail pages with active Flash Sale badge & price. */
  async getActiveFlashSaleMap(): Promise<
    Map<
      string,
      {
        campaignId: string;
        campaignTitle: string;
        endsAt: string;
        discountPercent: number;
        originalPrice: string | null;
        salePrice: string | null;
      }
    >
  > {
    const map = new Map<
      string,
      {
        campaignId: string;
        campaignTitle: string;
        endsAt: string;
        discountPercent: number;
        originalPrice: string | null;
        salePrice: string | null;
      }
    >();
    if (!this.prisma?.flashSaleCampaign?.findMany) return map;
    try {
      const now = new Date();
      const active = await this.prisma.flashSaleCampaign.findMany({
        where: { isActive: true, startsAt: { lte: now }, endsAt: { gte: now } },
        include: {
          items: {
            select: {
              productId: true,
              discountPercent: true,
              specialPrice: true,
            },
          },
        },
        orderBy: { endsAt: 'asc' },
      });
      for (const c of active) {
        for (const it of c.items) {
          if (!map.has(it.productId)) {
            map.set(it.productId, {
              campaignId: c.id,
              campaignTitle: c.title,
              endsAt: c.endsAt.toISOString(),
              discountPercent: it.discountPercent ?? c.discountPercent,
              originalPrice: null,
              salePrice: null,
            });
          }
        }
      }
    } catch {
      // ignore in unit tests with partial prisma mock
    }
    return map;
  }
}
