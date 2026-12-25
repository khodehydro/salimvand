import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  buildSmartProductSeo,
  calculateProductSeoScore,
  createEan13,
  formatPersianNumber,
  formatRial,
  normalizeDigits,
  normalizePersianText,
  parseColloquialPartQuery,
  parseQuickProductInput,
  rankProductsForColloquialQuery,
  vehicleHref,
  type QuickProductCatalogRefs,
} from '@salimvand/shared';
import { PrismaService } from '../../prisma.service';
import { writeAudit } from '../../common/audit/audit-log';
import { AiProviderService } from './ai-provider.service';

@Injectable()
export class AiCopilotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly aiProvider: AiProviderService,
  ) {}

  /** ------------------------------------------------------------------
   * 1) Public & Admin Colloquial Smart Part Search
   *    e.g. «آینه بغل شاگرد پژو ۴۰۵ اس‌ال‌ایکس سفید می‌خوام»
   * ------------------------------------------------------------------ */
  async smartPartSearch(rawQuery: string, options?: { inStockOnly?: boolean; limit?: number }) {
    const trimmed = String(rawQuery ?? '').trim();
    if (trimmed.length < 2) {
      return {
        ok: true,
        data: {
          query: trimmed,
          parsed: parseColloquialPartQuery(trimmed),
          answer: 'نام قطعه یا خودروی خود را به زبان ساده بنویسید (مثلاً «لنت جلو پژو ۲۰۶ تیپ ۵»).',
          results: [],
          source: 'local' as const,
        },
      };
    }

    const parsed = parseColloquialPartQuery(trimmed);
    const inStockOnly = Boolean(options?.inStockOnly || parsed.inStockOnly);
    const limit = Math.min(16, Math.max(1, options?.limit ?? 8));

    const [products, pricingSetting] = await Promise.all([
      this.prisma.product.findMany({
        where: { status: 'active', deletedAt: null },
        include: {
          category: { select: { id: true, name: true, slug: true } },
          images: { orderBy: { sort: 'asc' }, take: 1, select: { path: true, alt: true } },
          compatibilities: {
            include: {
              model: { include: { make: true } },
              trim: true,
            },
          },
          inventoryItems: {
            where: { isActive: true },
            include: {
              brand: { select: { id: true, name: true } },
              location: { select: { code: true, name: true } },
              basket: { select: { code: true, name: true } },
            },
          },
        },
        take: 500,
      }),
      this.prisma.setting.findUnique({ where: { key: 'store.pricing' } }),
    ]);

    const showGlobalPrices =
      (pricingSetting?.value as { showPrices?: boolean } | null)?.showPrices === true;

    const searchable = products.map((product) => {
      const activeItems = product.inventoryItems;
      const inStockItems = activeItems.filter((item) => item.quantity > 0);
      const inStock = inStockItems.length > 0;
      const minPrice = inStockItems
        .map((item) => item.salePrice)
        .filter((p) => p > 0n)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))[0];
      const showPrice =
        product.priceDisplay === 'show' ||
        (product.priceDisplay !== 'hide' && showGlobalPrices);
      const brandsMap = new Map<string, { name: string; inStock: boolean }>();
      for (const item of activeItems) {
        const name = item.brand?.name ?? 'متفرقه';
        const prev = brandsMap.get(name);
        brandsMap.set(name, { name, inStock: Boolean(prev?.inStock || item.quantity > 0) });
      }
      return {
        raw: product,
        item: {
          id: product.id,
          slug: product.slug,
          name: product.name,
          code: product.code,
          partNumber: product.partNumber,
          description: product.description,
          categoryName: product.category?.name ?? null,
          categorySlug: product.category?.slug ?? null,
          brands: [...brandsMap.values()],
          compatibilities: product.compatibilities.map((c) => ({
            makeName: c.model.make.name,
            modelName: c.model.name,
            trimName: c.trim?.name ?? null,
            href: vehicleHref(c.model.make.name, c.model.name),
          })),
          minPriceRial: minPrice ? Number(minPrice) : undefined,
          showPrice,
          inStock,
          image: product.images[0] ? { ...product.images[0], thumbnailPath: product.images[0].path.endsWith('/large.webp') ? product.images[0].path.replace(/\/large\.webp$/, '/small.webp') : product.images[0].path } : null,
          totalQty: activeItems.reduce((sum, i) => sum + i.quantity, 0),
          shelves: activeItems
            .map((i) => [i.location?.code, i.basket?.code].filter(Boolean).join('/'))
            .filter(Boolean),
        },
      };
    });

    const ranked = rankProductsForColloquialQuery(
      parsed,
      searchable.map((s) => s.item),
    );

    const filtered = (inStockOnly ? ranked.filter((r) => r.product.inStock) : ranked).slice(0, limit);

    const byId = new Map(searchable.map((s) => [s.item.id, s.item]));
    const results = filtered.map((match) => {
      const full = byId.get(match.product.id)!;
      return {
        id: full.id,
        slug: full.slug,
        name: full.name,
        code: full.code,
        partNumber: full.partNumber,
        categoryName: full.categoryName,
        categorySlug: full.categorySlug,
        inStock: full.inStock,
        totalQty: full.totalQty,
        price: full.showPrice && full.minPriceRial ? String(full.minPriceRial) : null,
        brands: full.brands,
        compatibilities: full.compatibilities.slice(0, 4),
        image: full.image,
        score: match.score,
        reasons: match.reasons,
      };
    });

    // Natural Persian conversational summary
    const chipSummary = parsed.summaryChips.length
      ? ` (${parsed.summaryChips.join(' · ')})`
      : '';
    let answer: string;
    if (results.length > 0) {
      const inStockCount = results.filter((r) => r.inStock).length;
      answer = `${formatPersianNumber(results.length)} قطعهٔ مرتبط با «${trimmed}»${chipSummary} پیدا شد${
        inStockCount > 0 ? ` که ${formatPersianNumber(inStockCount)} مورد همین الان در انبار موجود است.` : '.'
      }`;
    } else {
      answer = `قطعه‌ای با مشخصات «${trimmed}»${chipSummary} در کاتالوگ پیدا نشد. می‌توانید با شماره فنی یا تماس مستقیم با فروشگاه استعلام بگیرید.`;
    }

    let source: 'ai' | 'local' = 'local';
    const aiConfig = await this.aiProvider.getConfig();
    if (aiConfig.enabledForSearch && this.aiProvider.isExternalConfigured(aiConfig) && results.length > 0) {
      const aiReply = await this.aiProvider.complete(
        `عبارت جست‌وجوی مشتری: «${trimmed}»\nقطعات پیدا شده: ${results.map((r) => `${r.name} (${r.inStock ? 'موجود' : 'ناموجود'})`).join('، ')}\nیک جملهٔ کوتاه و محترمانه فارسی برای راهنمایی مشتری بنویس.`,
        { timeoutMs: 5_000 },
      );
      if (aiReply?.text) {
        answer = aiReply.text.slice(0, 220);
        source = 'ai';
      }
    }

    return {
      ok: true,
      data: {
        query: trimmed,
        parsed,
        answer,
        results,
        source,
      },
    };
  }

  /** ------------------------------------------------------------------
   * 2) Voice / Text Quick Product Entry Parser & Instant Creation
   * ------------------------------------------------------------------ */
  private async loadCatalogRefs(): Promise<QuickProductCatalogRefs> {
    const [categories, brands, makes] = await Promise.all([
      this.prisma.category.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { sort: 'asc' } }),
      this.prisma.brand.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.vehicleMake.findMany({
        select: {
          name: true,
          models: {
            select: {
              id: true,
              name: true,
              trims: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);
    return {
      categories,
      brands,
      vehicles: makes.flatMap((m) =>
        m.models.map((model) => ({
          id: model.id,
          makeName: m.name,
          modelName: model.name,
          trims: model.trims,
        })),
      ),
    };
  }

  async parseQuickProductInput(rawText: string) {
    const text = String(rawText ?? '').trim();
    if (text.length < 3) throw new BadRequestException('متن یا گفتار محصول را وارد کنید');
    const refs = await this.loadCatalogRefs();
    const parsed = parseQuickProductInput(text, refs);
    return {
      ok: true,
      data: {
        ...parsed,
        refs,
      },
    };
  }

  async quickCreateProduct(
    input: {
      name: string;
      categoryId: string;
      brandName?: string;
      brandId?: string;
      compatibilities?: Array<{ modelId: string; trimId?: string | null }>;
      purchasePriceRial?: number | string;
      salePriceRial?: number | string;
      quantity?: number;
      locationCode?: string;
      partNumber?: string;
      code?: string;
      description?: string;
      seoTitle?: string;
      seoDescription?: string;
      seoKeywords?: string[];
    },
    ctx?: { userId?: string; ip?: string },
  ) {
    const name = String(input.name ?? '').trim();
    if (name.length < 2) throw new BadRequestException('نام محصول الزامی است');
    if (!input.categoryId) throw new BadRequestException('دسته‌بندی محصول را انتخاب کنید');

    const category = await this.prisma.category.findUnique({ where: { id: input.categoryId } });
    if (!category) throw new NotFoundException('دسته‌بندی انتخاب‌شده یافت نشد');

    const storeProfileRow = await this.prisma.setting.findUnique({ where: { key: 'store.profile' } });
    const storeProfile = (storeProfileRow?.value ?? {}) as { name?: string; address?: string };

    const vehicleModels = input.compatibilities?.length
      ? await this.prisma.vehicleModel.findMany({
          where: { id: { in: input.compatibilities.map((c) => c.modelId) } },
          select: { id: true, name: true, trims: { select: { id: true, name: true } } },
        })
      : [];
    const vehicleNames = (input.compatibilities ?? []).map((c) => {
      const m = vehicleModels.find((vm) => vm.id === c.modelId);
      const tr = m?.trims.find((t) => t.id === c.trimId);
      return [m?.name, tr?.name].filter(Boolean).join(' ');
    }).filter(Boolean);

    const brandNameClean = input.brandName?.trim() || '';
    const autoSeo = buildSmartProductSeo({
      name,
      categoryName: category.name,
      vehicleNames,
      brandNames: brandNameClean ? [brandNameClean] : [],
      partNumber: input.partNumber,
      storeName: storeProfile.name,
      city: storeProfile.address?.split('،')[0],
    });

    const baseCode = (input.code?.trim() || `PRT-${String(Date.now()).slice(-6)}`).toUpperCase();
    const slugCandidate = `${autoSeo.slug}-${String(Date.now()).slice(-4)}`;
    const salePriceBigInt = input.salePriceRial ? BigInt(Math.max(0, Math.round(Number(input.salePriceRial)))) : 0n;
    const purchasePriceBigInt = input.purchasePriceRial ? BigInt(Math.max(0, Math.round(Number(input.purchasePriceRial)))) : 0n;
    const qty = Math.max(0, Math.floor(Number(input.quantity ?? 0)));

    const created = await this.prisma.$transaction(async (tx) => {
      let brandId = input.brandId || null;
      if (!brandId && brandNameClean) {
        const existing = await tx.brand.findFirst({ where: { name: brandNameClean } });
        if (existing) {
          brandId = existing.id;
        } else {
          const newBrand = await tx.brand.create({ data: { name: brandNameClean, isActive: true } });
          brandId = newBrand.id;
        }
      }

      let locationId: string | null = null;
      if (input.locationCode?.trim()) {
        const loc = await tx.location.findFirst({
          where: { code: { equals: input.locationCode.trim(), mode: 'insensitive' } },
        });
        locationId = loc?.id ?? null;
      }

      const product = await tx.product.create({
        data: {
          code: baseCode,
          slug: slugCandidate,
          name,
          categoryId: category.id,
          partNumber: input.partNumber?.trim() || null,
          description: input.description?.trim() || autoSeo.description,
          seoTitle: input.seoTitle?.trim() || autoSeo.seoTitle,
          seoDescription: input.seoDescription?.trim() || autoSeo.seoDescription,
          seoKeywords: input.seoKeywords?.length ? input.seoKeywords : autoSeo.seoKeywords,
          status: 'active',
          priceDisplay: 'inherit',
        },
      });

      for (const comp of input.compatibilities ?? []) {
        if (!comp.modelId) continue;
        await tx.productVehicleCompat.create({
          data: {
            productId: product.id,
            modelId: comp.modelId,
            trimId: comp.trimId || null,
          },
        });
      }

      const barcode = createEan13(product.id);
      const invItem = await tx.inventoryItem.create({
        data: {
          productId: product.id,
          brandId,
          barcode,
          quantity: qty,
          purchasePrice: purchasePriceBigInt,
          salePrice: salePriceBigInt,
          locationId,
          priceUpdatedAt: salePriceBigInt > 0n ? new Date() : null,
          isActive: true,
        },
      });

      if (qty > 0 && ctx?.userId) {
        await tx.inventoryTransaction.create({
          data: {
            itemId: invItem.id,
            type: 'initial',
            quantityChange: qty,
            quantityAfter: qty,
            reason: 'ورود سریع با دستیار هوشمند',
            userId: ctx.userId,
          },
        });
      }

      await writeAudit(tx, {
        userId: ctx?.userId,
        ip: ctx?.ip,
        action: 'create',
        entityType: 'product',
        entityId: product.id,
        after: { name: product.name, code: product.code, source: 'ai_copilot_quick_entry' },
      });

      return { product, invItem };
    });

    return { ok: true, data: created };
  }

  /** ------------------------------------------------------------------
   * 3) Smart Inventory Intelligence (Dead stock, Fast movers,
   *    Complementary suggestions, Most profitable brands/categories)
   * ------------------------------------------------------------------ */
  async inventoryInsights() {
    const now = Date.now();
    const days60Ago = new Date(now - 60 * 24 * 60 * 60 * 1000);
    const days90Ago = new Date(now - 90 * 24 * 60 * 60 * 1000);
    const days30Ago = new Date(now - 30 * 24 * 60 * 60 * 1000);

    const [items, saleItems60, invoicesForPairs] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: { isActive: true, product: { deletedAt: null } },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              code: true,
              slug: true,
              category: { select: { id: true, name: true } },
            },
          },
          brand: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
          location: { select: { code: true, name: true } },
        },
      }),
      this.prisma.invoiceItem.findMany({
        where: {
          invoice: { status: 'issued', issuedAt: { gte: days90Ago } },
        },
        select: {
          inventoryItemId: true,
          productName: true,
          quantity: true,
          lineTotal: true,
          invoice: { select: { issuedAt: true } },
          inventoryItem: {
            select: {
              purchasePrice: true,
              product: { select: { category: { select: { id: true, name: true } }, id: true, name: true } },
              brand: { select: { id: true, name: true } },
              supplier: { select: { id: true, name: true } },
            },
          },
        },
      }),
      this.prisma.invoice.findMany({
        where: { status: 'issued', issuedAt: { gte: days90Ago } },
        select: {
          id: true,
          items: {
            select: {
              inventoryItem: {
                select: {
                  productId: true,
                  product: { select: { id: true, name: true, categoryId: true } },
                },
              },
            },
          },
        },
        take: 300,
      }),
    ]);

    const soldQty60 = new Map<string, number>();
    const soldQty30 = new Map<string, number>();
    const lastSoldAt = new Map<string, Date>();
    const brandProfit = new Map<string, { name: string; revenue: bigint; cost: bigint; soldQty: number }>();
    const categoryProfit = new Map<string, { name: string; revenue: bigint; cost: bigint; soldQty: number }>();

    for (const line of saleItems60) {
      const issuedAt = line.invoice.issuedAt;
      soldQty60.set(line.inventoryItemId, (soldQty60.get(line.inventoryItemId) ?? 0) + line.quantity);
      if (issuedAt >= days30Ago) {
        soldQty30.set(line.inventoryItemId, (soldQty30.get(line.inventoryItemId) ?? 0) + line.quantity);
      }
      const prev = lastSoldAt.get(line.inventoryItemId);
      if (!prev || issuedAt > prev) lastSoldAt.set(line.inventoryItemId, issuedAt);

      const lineRevenue = line.lineTotal;
      const lineCost = (line.inventoryItem?.purchasePrice ?? 0n) * BigInt(line.quantity);
      const bName = line.inventoryItem?.brand?.name ?? 'بدون برند';
      const bPrev = brandProfit.get(bName) ?? { name: bName, revenue: 0n, cost: 0n, soldQty: 0 };
      bPrev.revenue += lineRevenue;
      bPrev.cost += lineCost;
      bPrev.soldQty += line.quantity;
      brandProfit.set(bName, bPrev);

      const cName = line.inventoryItem?.product?.category?.name ?? 'عمومی';
      const cPrev = categoryProfit.get(cName) ?? { name: cName, revenue: 0n, cost: 0n, soldQty: 0 };
      cPrev.revenue += lineRevenue;
      cPrev.cost += lineCost;
      cPrev.soldQty += line.quantity;
      categoryProfit.set(cName, cPrev);
    }

    // 1) Dead stock (خوابیده: quantity > 0, zero sales in 60 or 90 days)
    const deadStock = items
      .filter((item) => item.quantity > 0 && (soldQty60.get(item.id) ?? 0) === 0)
      .map((item) => {
        const unitCost = item.purchasePrice > 0n ? item.purchasePrice : item.salePrice;
        const lockedCapital = unitCost * BigInt(item.quantity);
        const lastSale = lastSoldAt.get(item.id) ?? null;
        const daysIdle = lastSale
          ? Math.floor((now - lastSale.getTime()) / (24 * 60 * 60 * 1000))
          : item.priceUpdatedAt
            ? Math.max(60, Math.floor((now - item.priceUpdatedAt.getTime()) / (24 * 60 * 60 * 1000)))
            : 90;
        return {
          id: item.id,
          productId: item.product.id,
          name: item.product.name,
          code: item.product.code,
          brandName: item.brand?.name ?? '—',
          categoryName: item.product.category?.name ?? '—',
          locationCode: item.location?.code ?? null,
          quantity: item.quantity,
          salePrice: item.salePrice.toString(),
          lockedCapital: lockedCapital.toString(),
          daysIdle,
          isCriticalDead: daysIdle >= 90 && lockedCapital >= 50_000_000n,
          suggestion:
            item.salePrice > 0n && item.purchasePrice > 0n && item.salePrice <= item.purchasePrice * 112n / 100n
              ? 'حراج با تخفیف ملایم برای آزادسازی نقدینگی'
              : daysIdle >= 90
                ? 'پیشنهاد حراج ۱۵٪ یا معرفی در کانال تلگرام/بله'
                : 'عدم خرید مجدد تا فروش موجودی فعلی',
        };
      })
      .sort((a, b) => Number(BigInt(b.lockedCapital) - BigInt(a.lockedCapital)))
      .slice(0, 20);

    // 2) Fast movers & reorder priority (پرفروش‌ها و نیازمند تأمین)
    const fastMovers = items
      .map((item) => {
        const s60 = soldQty60.get(item.id) ?? 0;
        const s30 = soldQty30.get(item.id) ?? 0;
        const minStock = item.minStock ?? 3;
        const daysOfCover = s30 > 0 ? Math.round((item.quantity / (s30 / 30)) * 10) / 10 : null;
        const suggestedOrder = s60 > 0 ? Math.max(0, Math.ceil(s60 * 1.2) - item.quantity) : 0;
        return {
          id: item.id,
          productId: item.product.id,
          name: item.product.name,
          code: item.product.code,
          brandName: item.brand?.name ?? '—',
          supplierName: item.supplier?.name ?? null,
          quantity: item.quantity,
          minStock,
          sold30d: s30,
          sold60d: s60,
          daysOfCover,
          suggestedOrder,
          urgentReorder: item.quantity <= minStock && (s60 > 0 || item.quantity === 0),
        };
      })
      .filter((x) => x.sold60d > 0 || x.urgentReorder)
      .sort((a, b) => b.sold60d - a.sold60d || Number(b.urgentReorder) - Number(a.urgentReorder))
      .slice(0, 15);

    // 3) Low margin / loss alerts (هشدار حاشیه سود پایین یا زیان)
    const marginAlerts = items
      .filter((i) => i.purchasePrice > 0n && i.salePrice > 0n && i.quantity > 0)
      .map((i) => {
        const marginPct = Number(((i.salePrice - i.purchasePrice) * 10000n) / i.purchasePrice) / 100;
        return {
          id: i.id,
          productId: i.product.id,
          name: i.product.name,
          brandName: i.brand?.name ?? '—',
          quantity: i.quantity,
          purchasePrice: i.purchasePrice.toString(),
          salePrice: i.salePrice.toString(),
          marginPercent: Math.round(marginPct * 10) / 10,
        };
      })
      .filter((i) => i.marginPercent < 10)
      .sort((a, b) => a.marginPercent - b.marginPercent)
      .slice(0, 15);

    // 4) Complementary product associations from real invoice co-occurrence
    const pairCounts = new Map<string, { aId: string; aName: string; bId: string; bName: string; count: number }>();
    const productMeta = new Map<string, { id: string; name: string; inStock: boolean }>();
    for (const inv of invoicesForPairs) {
      const uniqueProds = new Map<string, { id: string; name: string }>();
      for (const li of inv.items) {
        if (li.inventoryItem?.product) {
          uniqueProds.set(li.inventoryItem.product.id, {
            id: li.inventoryItem.product.id,
            name: li.inventoryItem.product.name,
          });
        }
      }
      const list = [...uniqueProds.values()];
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          const [a, b] = [list[i], list[j]].sort((x, y) => x.id.localeCompare(y.id));
          const key = `${a.id}::${b.id}`;
          const cur = pairCounts.get(key) ?? { aId: a.id, aName: a.name, bId: b.id, bName: b.name, count: 0 };
          cur.count += 1;
          pairCounts.set(key, cur);
        }
      }
    }
    for (const item of items) {
      const cur = productMeta.get(item.product.id);
      productMeta.set(item.product.id, {
        id: item.product.id,
        name: item.product.name,
        inStock: Boolean(cur?.inStock || item.quantity > 0),
      });
    }
    const invoiceAssociations = [...pairCounts.values()]
      .filter((p) => p.count >= 2)
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
      .map((p) => ({
        productA: p.aName,
        productB: p.bName,
        coPurchasedCount: p.count,
        label: `هم‌خرید: «${p.aName}» + «${p.bName}» (${formatPersianNumber(p.count)} فاکتور مشترک)`,
      }));

    // Category-level smart restock & complementary suggestions
    const categoryRestockSuggestions: Array<{ title: string; detail: string; tone: 'warn' | 'info' | 'ok' }> = [];
    const deadByCategory = new Map<string, number>();
    for (const d of deadStock) {
      deadByCategory.set(d.categoryName, (deadByCategory.get(d.categoryName) ?? 0) + 1);
    }
    for (const [cat, count] of deadByCategory.entries()) {
      if (count >= 2) {
        categoryRestockSuggestions.push({
          title: `توقف خرید اضافی در دسته «${cat}»`,
          detail: `${formatPersianNumber(count)} قلم کم‌گردش در این دسته دارید؛ ابتدا با حراج یا پکیج مکمل موجودی را آزاد کنید.`,
          tone: 'warn',
        });
      }
    }
    const topFast = fastMovers.filter((f) => f.urgentReorder);
    if (topFast.length > 0) {
      categoryRestockSuggestions.push({
        title: `پیشنهاد سفارش فوری ${formatPersianNumber(topFast.length)} کالای پرفروش`,
        detail: `اقلام پرتقاضا مانند «${topFast.slice(0, 3).map((f) => f.name).join('، ')}» زیر نقطه سفارش هستند.`,
        tone: 'warn',
      });
    }
    if (invoiceAssociations.length === 0 && items.length > 0) {
      categoryRestockSuggestions.push({
        title: 'فرصت فروش مکمل (Cross-sell)',
        detail: 'هنگام صدور فاکتور لنت ترمز، دیسک چرخ و کالیپر؛ و هنگام فروش فیلتر روغن، فیلتر هوا و فیلتر کابین را به‌عنوان پیشنهاد مکمل به مشتری ارائه دهید.',
        tone: 'info',
      });
    }

    const formatProfitList = (map: Map<string, { name: string; revenue: bigint; cost: bigint; soldQty: number }>) =>
      [...map.values()]
        .map((row) => {
          const profit = row.revenue - row.cost;
          const marginPct = row.revenue > 0n ? Math.round((Number(profit) / Number(row.revenue)) * 1000) / 10 : 0;
          return {
            name: row.name,
            soldQty: row.soldQty,
            revenue: row.revenue.toString(),
            profit: profit.toString(),
            marginPercent: marginPct,
          };
        })
        .sort((a, b) => Number(BigInt(b.profit) - BigInt(a.profit)))
        .slice(0, 10);

    const totalLockedDeadCapital = deadStock.reduce((sum, d) => sum + BigInt(d.lockedCapital), 0n);
    const totalStockValue = items.reduce(
      (sum, i) => sum + (i.purchasePrice > 0n ? i.purchasePrice : i.salePrice) * BigInt(i.quantity),
      0n,
    );

    return {
      ok: true,
      data: {
        summary: {
          totalSkus: items.length,
          deadStockCount: deadStock.length,
          totalLockedDeadCapital: totalLockedDeadCapital.toString(),
          totalStockValue: totalStockValue.toString(),
          urgentReorderCount: fastMovers.filter((f) => f.urgentReorder).length,
          lowMarginCount: marginAlerts.length,
          windowFrom: days90Ago.toISOString(),
        },
        deadStock,
        fastMovers,
        marginAlerts,
        topBrandsByProfit: formatProfitList(brandProfit),
        topCategoriesByProfit: formatProfitList(categoryProfit),
        invoiceAssociations,
        restockSuggestions: categoryRestockSuggestions,
      },
    };
  }

  /** ------------------------------------------------------------------
   * 4) Admin Conversational Copilot Chat (live store data + optional LLM)
   * ------------------------------------------------------------------ */
  async adminChat(rawMessage: string) {
    const message = String(rawMessage ?? '').trim();
    if (!message) throw new BadRequestException('پرسش خود را بنویسید');
    const norm = normalizePersianText(message);
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const [todayInvoices, monthInvoices, lowStockCount, pendingChecksCount, deadCount, debtorTotal] =
      await Promise.all([
        this.prisma.invoice.aggregate({
          where: { status: 'issued', issuedAt: { gte: todayStart } },
          _sum: { total: true, paidAmount: true },
          _count: { id: true },
        }),
        this.prisma.invoice.aggregate({
          where: { status: 'issued', issuedAt: { gte: monthStart } },
          _sum: { total: true, paidAmount: true },
          _count: { id: true },
        }),
        this.prisma.inventoryItem.count({
          where: {
            isActive: true,
            OR: [{ quantity: 0 }, { AND: [{ minStock: { not: null } }, { quantity: { lte: 3 } }] }],
          },
        }),
        this.prisma.paymentCheck.count({ where: { status: 'pending' } }),
        this.prisma.inventoryItem.count({ where: { isActive: true, quantity: { gt: 0 } } }),
        this.prisma.invoice.aggregate({
          where: { status: 'issued', paymentStatus: { in: ['unpaid', 'partial'] } },
          _sum: { total: true, paidAmount: true },
        }),
      ]);

    const todaySales = todayInvoices._sum.total ?? 0n;
    const monthSales = monthInvoices._sum.total ?? 0n;
    const totalDebt = (debtorTotal._sum.total ?? 0n) - (debtorTotal._sum.paidAmount ?? 0n);
    const salesTotalQueries = /(فروش|درآمد|درامد|امروز|این ماه|ماه)/.test(norm);
    const stockQueries = /(انبار|موجود|کمبود|زیر نقطه سفارش|خوابیده|پرفروش|سود|برند)/.test(norm);
    const checkOrDebtQueries = /(چک|بدهکار|بدهی|طلب|دکی|قسط|نسیه)/.test(norm);

    const bullets: string[] = [];
    let answer = '';

    if (salesTotalQueries) {
      answer = `امروز ${formatPersianNumber(todayInvoices._count.id)} فاکتور به مبلغ ${formatRial(todaySales)} صادر شده است. مجموع فروش این ماه ${formatRial(monthSales)} در ${formatPersianNumber(monthInvoices._count.id)} فاکتور بوده است.`;
      bullets.push(`فروش امروز: ${formatRial(todaySales)} (${formatPersianNumber(todayInvoices._count.id)} فاکتور)`);
      bullets.push(`فروش ماه جاری: ${formatRial(monthSales)} (${formatPersianNumber(monthInvoices._count.id)} فاکتور)`);
    } else if (checkOrDebtQueries) {
      answer = `در حال حاضر ${formatPersianNumber(pendingChecksCount)} چک وصول‌نشده در دفتر چک‌ها دارید و مجموع مانده مطالبات مشتریان ${formatRial(totalDebt > 0n ? totalDebt : 0n)} است.`;
      bullets.push(`چک‌های باز: ${formatPersianNumber(pendingChecksCount)} فقره`);
      bullets.push(`مجموع مطالبات از مشتریان: ${formatRial(totalDebt > 0n ? totalDebt : 0n)}`);
    } else if (stockQueries) {
      const insights = await this.inventoryInsights();
      const s = insights.data.summary;
      answer = `در انبار ${formatPersianNumber(s.totalSkus)} قلم کالا ثبت شده که ${formatPersianNumber(s.deadStockCount)} قلم خوابیده (سرمایهٔ قفل‌شده ${formatRial(BigInt(s.totalLockedDeadCapital))}) و ${formatPersianNumber(s.urgentReorderCount)} قلم زیر نقطه سفارش هستند.`;
      if (insights.data.topBrandsByProfit[0]) {
        const tb = insights.data.topBrandsByProfit[0];
        bullets.push(`سودآورترین برند اخیر: ${tb.name} (سود ${formatRial(BigInt(tb.profit))})`);
      }
      if (insights.data.deadStock[0]) {
        bullets.push(`بیشترین سرمایهٔ خوابیده: ${insights.data.deadStock[0].name} (${formatRial(BigInt(insights.data.deadStock[0].lockedCapital))})`);
      }
      if (insights.data.fastMovers[0]) {
        bullets.push(`پرفروش‌ترین اخیر: ${insights.data.fastMovers[0].name} (${formatPersianNumber(insights.data.fastMovers[0].sold60d)} فروش در ۶۰ روز)`);
      }
    } else {
      answer = `خلاصهٔ وضعیت فروشگاه: امروز ${formatPersianNumber(todayInvoices._count.id)} فاکتور (${formatRial(todaySales)})، ${formatPersianNumber(lowStockCount)} قلم کم‌موجود، ${formatPersianNumber(pendingChecksCount)} چک باز و ${formatRial(totalDebt > 0n ? totalDebt : 0n)} مطالبات از مشتریان.`;
      bullets.push(`فروش ماه جاری: ${formatRial(monthSales)}`);
      bullets.push(`اقلام موجود انبار: ${formatPersianNumber(deadCount)} ردیف فعال`);
      bullets.push(`می‌توانید دربارهٔ «فروش»، «اقلام خوابیده»، «پرفروش‌ها»، «چک‌ها» یا «ورود سریع محصول» بپرسید.`);
    }

    let source: 'ai' | 'local' = 'local';
    const aiRes = await this.aiProvider.complete(
      `داده‌های زندهٔ فروشگاه:\n- فروش امروز: ${formatRial(todaySales)} (${todayInvoices._count.id} فاکتور)\n- فروش ماه: ${formatRial(monthSales)} (${monthInvoices._count.id} فاکتور)\n- اقلام کم‌موجود: ${lowStockCount}\n- چک‌های باز: ${pendingChecksCount}\n- مطالبات مشتریان: ${formatRial(totalDebt > 0n ? totalDebt : 0n)}\n\nپرسش مدیر: ${message}\nپاسش دقیق، کوتاه و عملی به فارسی بده.`,
      { timeoutMs: 8_000 },
    );
    if (aiRes?.text) {
      answer = aiRes.text;
      source = 'ai';
    }

    return {
      ok: true,
      data: {
        answer,
        bullets,
        source,
        stats: {
          todaySales: todaySales.toString(),
          monthSales: monthSales.toString(),
          lowStockCount,
          pendingChecksCount,
          customerDebt: (totalDebt > 0n ? totalDebt : 0n).toString(),
        },
      },
    };
  }

  /** ------------------------------------------------------------------
   * 5) SEO Audit + Single & Bulk AI-Enhanced Meta Generation
   * ------------------------------------------------------------------ */
  async seoAudit() {
    const products = await this.prisma.product.findMany({
      where: { deletedAt: null },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        images: { select: { alt: true } },
        compatibilities: { select: { id: true } },
        inventoryItems: { where: { isActive: true }, select: { quantity: true, brand: { select: { name: true } } } },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const rows = products.map((product) => {
      const evalResult = calculateProductSeoScore(product);
      return {
        id: product.id,
        name: product.name,
        code: product.code,
        slug: product.slug,
        categoryName: product.category.name,
        hasSeoTitle: Boolean(product.seoTitle?.trim()),
        hasSeoDescription: Boolean(product.seoDescription?.trim()),
        hasDescription: Boolean(product.description?.trim()),
        keywordsCount: product.seoKeywords.length,
        ...evalResult,
      };
    });

    const avgScore = rows.length ? Math.round(rows.reduce((s, r) => s + r.score, 0) / rows.length) : 0;
    const missingMetaCount = rows.filter((r) => !r.hasSeoTitle || !r.hasSeoDescription || !r.hasDescription).length;

    return {
      ok: true,
      data: {
        summary: {
          totalProducts: rows.length,
          averageScore: avgScore,
          excellentCount: rows.filter((r) => r.grade === 'excellent').length,
          goodCount: rows.filter((r) => r.grade === 'good').length,
          weakCount: rows.filter((r) => r.grade === 'weak').length,
          missingMetaCount,
        },
        weakest: rows.sort((a, b) => a.score - b.score).slice(0, 40),
      },
    };
  }

  /** Generate high-precision Persian SEO title, description, keywords & product description.
   * Uses external AI when `useAi=true` and configured, otherwise gracefully falls back to local smart Persian engine. */
  async generateProductSeo(productId: string, options?: { useAi?: boolean; apply?: boolean }) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: {
        category: true,
        compatibilities: { include: { model: { include: { make: true } }, trim: true } },
        inventoryItems: { where: { isActive: true }, include: { brand: true } },
      },
    });
    if (!product || product.deletedAt) throw new NotFoundException('محصول یافت نشد');

    const storeProfileRow = await this.prisma.setting.findUnique({ where: { key: 'store.profile' } });
    const storeProfile = (storeProfileRow?.value ?? {}) as { name?: string; address?: string };
    const vehicleNames = product.compatibilities.map((c) =>
      [c.model.make.name, c.model.name, c.trim?.name].filter(Boolean).join(' '),
    );
    const brandNames = [...new Set(product.inventoryItems.map((i) => i.brand?.name).filter((n): n is string => Boolean(n)))];

    const local = buildSmartProductSeo({
      name: product.name,
      categoryName: product.category?.name,
      vehicleNames,
      brandNames,
      partNumber: product.partNumber,
      storeName: storeProfile.name,
      city: storeProfile.address?.split('،')[0],
    });

    let generated = {
      seoTitle: local.seoTitle,
      seoDescription: local.seoDescription,
      seoKeywords: local.seoKeywords,
      description: local.description,
    };
    let source: 'ai' | 'local' = 'local';

    if (options?.useAi) {
      const prompt = `مشخصات قطعه خودرو:
- نام محصول: ${product.name}
- دسته‌بندی: ${product.category?.name ?? 'لوازم یدکی خودرو'}
- کد محصول: ${product.code}
- شماره فنی: ${product.partNumber ?? 'ندارد'}
- خودروهای سازگار: ${vehicleNames.join('، ') || 'خودروهای داخلی'}
- برندهای موجود: ${brandNames.join('، ') || 'برندهای معتبر'}
- فروشگاه: ${storeProfile.name ?? 'فروشگاه آذین خودرو سلیم وند'} (میاندوآب / قوشاچای)

یک JSON دقیق با کلیدهای زیر برای سئوی فارسی گوگل بنویس:
{
  "seoTitle": "حداکثر ۸۵ کاراکتر شامل نام قطعه، خودرو و نام فروشگاه",
  "seoDescription": "بین ۱۲۰ تا ۲۶۰ کاراکتر، جذاب و طبیعی شامل استعلام قیمت و ارسال به سراسر ایران",
  "description": "توضیحات کامل و فنی محصول بین ۲ تا ۴ جمله به فارسی روان",
  "seoKeywords": ["آرایه‌ای از ۶ تا ۱۰ کلمه کلیدی مرتبط فارسی"]
}`;
      const aiRes = await this.aiProvider.complete(prompt, {
        jsonMode: true,
        systemPrompt: 'تو متخصص سئوی فروشگاه‌های لوازم یدکی خودرو در ایران هستی. فقط JSON معتبر فارسی برگردان.',
      });
      if (aiRes?.text) {
        try {
          const cleaned = aiRes.text.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
          const parsed = JSON.parse(cleaned) as Partial<typeof generated>;
          if (parsed.seoTitle && parsed.seoDescription) {
            generated = {
              seoTitle: String(parsed.seoTitle).trim().slice(0, 250),
              seoDescription: String(parsed.seoDescription).trim().slice(0, 310),
              description: String(parsed.description ?? local.description).trim(),
              seoKeywords: Array.isArray(parsed.seoKeywords) && parsed.seoKeywords.length
                ? parsed.seoKeywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 16)
                : local.seoKeywords,
            };
            source = 'ai';
          }
        } catch {
          // Keep local smart Persian fallback if AI returned non-JSON
        }
      }
    }

    if (options?.apply) {
      await this.prisma.product.update({
        where: { id: product.id },
        data: {
          seoTitle: generated.seoTitle,
          seoDescription: generated.seoDescription,
          seoKeywords: generated.seoKeywords,
          description: generated.description,
        },
      });
    }

    const nextScore = calculateProductSeoScore({
      ...product,
      ...generated,
    });

    return {
      ok: true,
      data: {
        productId: product.id,
        productName: product.name,
        source,
        applied: Boolean(options?.apply),
        ...generated,
        score: nextScore,
      },
    };
  }

  /** Bulk fill missing / weak SEO metadata across products in one click. */
  async bulkFillSeo(options?: {
    useAi?: boolean;
    productIds?: string[];
    onlyMissing?: boolean;
    limit?: number;
  }) {
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50));
    const where =
      options?.productIds?.length
        ? { id: { in: options.productIds.slice(0, limit) }, deletedAt: null }
        : { deletedAt: null };

    const products = await this.prisma.product.findMany({
      where,
      include: {
        category: true,
        compatibilities: { include: { model: { include: { make: true } }, trim: true } },
        inventoryItems: { where: { isActive: true }, include: { brand: true } },
      },
      take: limit,
      orderBy: { updatedAt: 'desc' },
    });

    const storeProfileRow = await this.prisma.setting.findUnique({ where: { key: 'store.profile' } });
    const storeProfile = (storeProfileRow?.value ?? {}) as { name?: string; address?: string };

    let updatedCount = 0;
    let aiUsedCount = 0;
    const updatedIds: string[] = [];

    for (const product of products) {
      if (
        options?.onlyMissing &&
        product.seoTitle?.trim() &&
        product.seoDescription?.trim() &&
        product.description?.trim() &&
        product.seoKeywords.length >= 3
      ) {
        continue;
      }

      let nextSeo: { seoTitle: string; seoDescription: string; seoKeywords: string[]; description: string };
      let usedAi = false;

      if (options?.useAi) {
        const res = await this.generateProductSeo(product.id, { useAi: true, apply: false });
        nextSeo = {
          seoTitle: res.data.seoTitle,
          seoDescription: res.data.seoDescription,
          seoKeywords: res.data.seoKeywords,
          description: res.data.description,
        };
        usedAi = res.data.source === 'ai';
      } else {
        const vehicleNames = product.compatibilities.map((c) =>
          [c.model.make.name, c.model.name, c.trim?.name].filter(Boolean).join(' '),
        );
        const brandNames = [...new Set(product.inventoryItems.map((i) => i.brand?.name).filter((n): n is string => Boolean(n)))];
        const local = buildSmartProductSeo({
          name: product.name,
          categoryName: product.category?.name,
          vehicleNames,
          brandNames,
          partNumber: product.partNumber,
          storeName: storeProfile.name,
          city: storeProfile.address?.split('،')[0],
        });
        nextSeo = {
          seoTitle: local.seoTitle,
          seoDescription: local.seoDescription,
          seoKeywords: local.seoKeywords,
          description: product.description?.trim() && product.description.trim().length >= 60 ? product.description : local.description,
        };
      }

      await this.prisma.product.update({
        where: { id: product.id },
        data: {
          seoTitle: nextSeo.seoTitle,
          seoDescription: nextSeo.seoDescription,
          seoKeywords: nextSeo.seoKeywords,
          description: nextSeo.description,
        },
      });
      updatedCount += 1;
      if (usedAi) aiUsedCount += 1;
      updatedIds.push(product.id);
    }

    return {
      ok: true,
      data: {
        processed: products.length,
        updatedCount,
        aiUsedCount,
        updatedIds,
      },
    };
  }

  /** ------------------------------------------------------------------
   * 6) Combined SEO Pages Inventory (populated Category×Vehicle & Brand pages)
   * ------------------------------------------------------------------ */
  async seoCombinations() {
    const products = await this.prisma.product.findMany({
      where: { status: 'active', deletedAt: null },
      select: {
        id: true,
        category: { select: { id: true, name: true, slug: true } },
        compatibilities: {
          select: {
            model: { select: { id: true, name: true, make: { select: { name: true } } } },
          },
        },
        inventoryItems: {
          where: { isActive: true },
          select: { quantity: true, brand: { select: { id: true, name: true } } },
        },
        updatedAt: true,
      },
    });

    const catVehicleMap = new Map<
      string,
      { categoryName: string; categorySlug: string; vehicleName: string; makeName: string; vehicleBareSlug: string; vehicleSlug: string; productCount: number; inStockCount: number; updatedAt: Date }
    >();
    const brandMap = new Map<
      string,
      { brandId: string; brandName: string; slug: string; productCount: number; inStockCount: number; updatedAt: Date }
    >();

    for (const p of products) {
      const inStock = p.inventoryItems.some((i) => i.quantity > 0);
      const seenModels = new Set<string>();
      for (const c of p.compatibilities) {
        const key = `${p.category.slug}::${c.model.id}`;
        if (seenModels.has(c.model.id)) continue;
        seenModels.add(c.model.id);
        const bare = vehicleHref('', c.model.name).replace('/vehicle/', '').replace(/^-/, '');
        const full = vehicleHref(c.model.make.name, c.model.name).replace('/vehicle/', '');
        const existing = catVehicleMap.get(key);
        if (existing) {
          existing.productCount += 1;
          if (inStock) existing.inStockCount += 1;
          if (p.updatedAt > existing.updatedAt) existing.updatedAt = p.updatedAt;
        } else {
          catVehicleMap.set(key, {
            categoryName: p.category.name,
            categorySlug: p.category.slug,
            vehicleName: c.model.name,
            makeName: c.model.make.name,
            vehicleBareSlug: bare,
            vehicleSlug: full,
            productCount: 1,
            inStockCount: inStock ? 1 : 0,
            updatedAt: p.updatedAt,
          });
        }
      }

      const seenBrands = new Set<string>();
      for (const inv of p.inventoryItems) {
        if (!inv.brand?.name || seenBrands.has(inv.brand.id)) continue;
        seenBrands.add(inv.brand.id);
        const slug = inv.brand.name.trim().replace(/[\s\u200c]+/g, '-');
        const existing = brandMap.get(inv.brand.id);
        if (existing) {
          existing.productCount += 1;
          if (inv.quantity > 0) existing.inStockCount += 1;
          if (p.updatedAt > existing.updatedAt) existing.updatedAt = p.updatedAt;
        } else {
          brandMap.set(inv.brand.id, {
            brandId: inv.brand.id,
            brandName: inv.brand.name,
            slug,
            productCount: 1,
            inStockCount: inv.quantity > 0 ? 1 : 0,
            updatedAt: p.updatedAt,
          });
        }
      }
    }

    return {
      ok: true,
      data: {
        categoryVehicles: [...catVehicleMap.values()].sort((a, b) => b.productCount - a.productCount),
        brands: [...brandMap.values()].sort((a, b) => b.productCount - a.productCount),
      },
    };
  }
}
